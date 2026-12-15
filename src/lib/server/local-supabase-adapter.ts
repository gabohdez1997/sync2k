import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { getActiveTenant, queryLocalDb } from '$lib/server/local-db';
import { getUploadsBaseDir } from '$lib/server/storage';

const SAFE_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UUID_CAPABLE_COLUMNS = new Set([
  'id',
  'user_id',
  'role_id',
  'branch_id',
  'source_branch_id',
  'target_branch_id',
  'transfer_id',
  'company_id',
  'session_id',
  'site_id',
  'group_id',
  'assignment_id',
  'created_by',
  'confirmed_by',
]);

const JSONB_COLUMNS = new Set([
  'profit_branch_codes',
  'sql_config',
  'permissions',
  'theme_config',
  'credentials',
  'options',
  'old_data',
  'new_data',
  'metadata',
  'raw_resultado',
  'details',
  'settings',
]);

const UUID_ARRAY_COLUMNS = new Set(['branch_ids']);

function assertSafeIdent(ident: string): string {
  const clean = ident.trim();
  if (!SAFE_IDENT_RE.test(clean)) {
    throw new Error(`Identificador SQL inválido: ${ident}`);
  }
  return `"${clean}"`;
}

function isUuid(val: string): boolean {
  return UUID_RE.test(val.trim());
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);

    if (ch === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function formatWriteValue(col: string, rawVal: any): { exprPlaceholder: (idx: number) => string; paramVal: any } {
  if (rawVal === undefined) {
    return { exprPlaceholder: (idx) => `$${idx}`, paramVal: null };
  }

  if (JSONB_COLUMNS.has(col)) {
    if (rawVal === null) {
      return { exprPlaceholder: (idx) => `$${idx}::jsonb`, paramVal: null };
    }
    const jsonStr = typeof rawVal === 'string' ? rawVal : JSON.stringify(rawVal);
    return { exprPlaceholder: (idx) => `$${idx}::jsonb`, paramVal: jsonStr };
  }

  if (UUID_ARRAY_COLUMNS.has(col) && Array.isArray(rawVal)) {
    const cleanUuids = rawVal.map((v) => String(v).trim()).filter((v) => isUuid(v));
    return { exprPlaceholder: (idx) => `$${idx}::uuid[]`, paramVal: cleanUuids };
  }

  return { exprPlaceholder: (idx) => `$${idx}`, paramVal: rawVal };
}

function parseJsonValue(val: any): any {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    try {
      JSON.parse(trimmed);
      return trimmed;
    } catch {
      return JSON.stringify(trimmed);
    }
  }
  return JSON.stringify(val);
}

interface FilterCondition {
  build: (params: any[]) => string;
}

interface QueryResult<T = any> {
  data: T | null;
  error: { message: string; code?: string } | null;
  count?: number | null;
}

class LocalQueryBuilder implements PromiseLike<QueryResult<any>> {
  private table: string;
  private mode: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private selectRaw = '*';
  private countMode: 'exact' | 'planned' | 'estimated' | null = null;
  private headOnly = false;
  private payload: any = null;
  private upsertConflict = 'id';
  private upsertIgnoreDuplicates = false;
  private filters: FilterCondition[] = [];
  private orders: Array<{ col: string; ascending: boolean; nullsFirst?: boolean }> = [];
  private limitVal: number | null = null;
  private offsetVal: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(table: string) {
    assertSafeIdent(table);
    this.table = table.trim();
  }

  select(columns = '*', opts?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }): this {
    this.selectRaw = columns || '*';
    if (opts?.count) this.countMode = opts.count;
    if (opts?.head) this.headOnly = true;
    return this;
  }

  insert(rows: any): this {
    this.mode = 'insert';
    this.payload = rows;
    return this;
  }

  update(values: Record<string, any>): this {
    this.mode = 'update';
    this.payload = values;
    return this;
  }

  upsert(rows: any, opts?: { onConflict?: string; ignoreDuplicates?: boolean }): this {
    this.mode = 'upsert';
    this.payload = rows;
    this.upsertIgnoreDuplicates = Boolean(opts?.ignoreDuplicates);
    if (opts?.onConflict) {
      this.upsertConflict = opts.onConflict;
    }
    return this;
  }

  delete(): this {
    this.mode = 'delete';
    return this;
  }

  private colRefForFilter(col: string, val: any): { sqlCol: string; paramVal: any } {
    const safeCol = assertSafeIdent(col);
    if (UUID_CAPABLE_COLUMNS.has(col) && val !== null && val !== undefined) {
      const strVal = String(val);
      if (!isUuid(strVal)) {
        return { sqlCol: `${safeCol}::text`, paramVal: strVal };
      }
    }
    return { sqlCol: safeCol, paramVal: val };
  }

  eq(col: string, val: any): this {
    this.filters.push({
      build: (params) => {
        if (val === null) return `${assertSafeIdent(col)} IS NULL`;
        const { sqlCol, paramVal } = this.colRefForFilter(col, val);
        params.push(paramVal);
        return `${sqlCol} = $${params.length}`;
      },
    });
    return this;
  }

  neq(col: string, val: any): this {
    this.filters.push({
      build: (params) => {
        if (val === null) return `${assertSafeIdent(col)} IS NOT NULL`;
        const { sqlCol, paramVal } = this.colRefForFilter(col, val);
        params.push(paramVal);
        return `${sqlCol} <> $${params.length}`;
      },
    });
    return this;
  }

  gt(col: string, val: any): this {
    this.filters.push({
      build: (params) => {
        params.push(val);
        return `${assertSafeIdent(col)} > $${params.length}`;
      },
    });
    return this;
  }

  gte(col: string, val: any): this {
    this.filters.push({
      build: (params) => {
        params.push(val);
        return `${assertSafeIdent(col)} >= $${params.length}`;
      },
    });
    return this;
  }

  lt(col: string, val: any): this {
    this.filters.push({
      build: (params) => {
        params.push(val);
        return `${assertSafeIdent(col)} < $${params.length}`;
      },
    });
    return this;
  }

  lte(col: string, val: any): this {
    this.filters.push({
      build: (params) => {
        params.push(val);
        return `${assertSafeIdent(col)} <= $${params.length}`;
      },
    });
    return this;
  }

  like(col: string, pattern: string): this {
    this.filters.push({
      build: (params) => {
        params.push(String(pattern).replace(/\*/g, '%'));
        return `${assertSafeIdent(col)}::text LIKE $${params.length}`;
      },
    });
    return this;
  }

  ilike(col: string, pattern: string): this {
    this.filters.push({
      build: (params) => {
        params.push(String(pattern).replace(/\*/g, '%'));
        return `${assertSafeIdent(col)}::text ILIKE $${params.length}`;
      },
    });
    return this;
  }

  is(col: string, val: null | boolean): this {
    this.filters.push({
      build: () => {
        const safeCol = assertSafeIdent(col);
        if (val === null) return `${safeCol} IS NULL`;
        if (val === true) return `${safeCol} IS TRUE`;
        return `${safeCol} IS FALSE`;
      },
    });
    return this;
  }

  not(col: string, op: string, val: any): this {
    this.filters.push({
      build: (params) => {
        const safeCol = assertSafeIdent(col);
        const cleanOp = op.trim().toLowerCase();
        if (cleanOp === 'is') {
          if (val === null) return `${safeCol} IS NOT NULL`;
          if (val === true) return `${safeCol} IS NOT TRUE`;
          return `${safeCol} IS NOT FALSE`;
        }
        if (cleanOp === 'eq') {
          const { sqlCol, paramVal } = this.colRefForFilter(col, val);
          params.push(paramVal);
          return `${sqlCol} <> $${params.length}`;
        }
        if (cleanOp === 'ilike') {
          params.push(String(val).replace(/\*/g, '%'));
          return `${safeCol}::text NOT ILIKE $${params.length}`;
        }
        if (cleanOp === 'in') {
          let list: string[] = [];
          if (Array.isArray(val)) {
            list = val.map(String);
          } else if (typeof val === 'string') {
            list = val
              .replace(/^\(|\)$/g, '')
              .split(',')
              .map((s) => s.trim().replace(/^["']|["']$/g, ''))
              .filter(Boolean);
          }
          if (list.length === 0) return '1 = 1';
          params.push(list);
          return `NOT (${safeCol}::text = ANY($${params.length}::text[]))`;
        }
        params.push(val);
        return `NOT (${safeCol} = $${params.length})`;
      },
    });
    return this;
  }

  in(col: string, vals: any[]): this {
    this.filters.push({
      build: (params) => {
        if (!Array.isArray(vals) || vals.length === 0) {
          return '1 = 0';
        }
        const safeCol = assertSafeIdent(col);
        params.push(vals.map((v) => String(v)));
        return `${safeCol}::text = ANY($${params.length}::text[])`;
      },
    });
    return this;
  }

  contains(col: string, val: any): this {
    this.filters.push({
      build: (params) => {
        const safeCol = assertSafeIdent(col);
        if (JSONB_COLUMNS.has(col) || (!Array.isArray(val) && typeof val === 'object')) {
          params.push(JSON.stringify(val));
          return `${safeCol} @> $${params.length}::jsonb`;
        }
        if (UUID_ARRAY_COLUMNS.has(col) && Array.isArray(val)) {
          params.push(val.map(String));
          return `${safeCol} @> $${params.length}::uuid[]`;
        }
        params.push(Array.isArray(val) ? val.map(String) : [String(val)]);
        return `${safeCol} @> $${params.length}::text[]`;
      },
    });
    return this;
  }

  or(expr: string): this {
    this.filters.push({
      build: (params) => {
        const clauses = splitTopLevelCommas(expr);
        if (clauses.length === 0) return '1 = 1';
        const sqlParts: string[] = [];

        for (const clause of clauses) {
          const firstDot = clause.indexOf('.');
          if (firstDot <= 0) continue;
          const col = clause.slice(0, firstDot).trim();
          const rest = clause.slice(firstDot + 1);
          const secondDot = rest.indexOf('.');
          if (secondDot <= 0) continue;
          const op = rest.slice(0, secondDot).trim().toLowerCase();
          const rawVal = rest.slice(secondDot + 1).trim();
          const safeCol = assertSafeIdent(col);

          if (op === 'eq') {
            const { sqlCol, paramVal } = this.colRefForFilter(col, rawVal);
            params.push(paramVal);
            sqlParts.push(`${sqlCol} = $${params.length}`);
          } else if (op === 'neq') {
            const { sqlCol, paramVal } = this.colRefForFilter(col, rawVal);
            params.push(paramVal);
            sqlParts.push(`${sqlCol} <> $${params.length}`);
          } else if (op === 'ilike') {
            params.push(rawVal.replace(/\*/g, '%'));
            sqlParts.push(`${safeCol}::text ILIKE $${params.length}`);
          } else if (op === 'like') {
            params.push(rawVal.replace(/\*/g, '%'));
            sqlParts.push(`${safeCol}::text LIKE $${params.length}`);
          } else if (op === 'gt') {
            params.push(rawVal);
            sqlParts.push(`${safeCol} > $${params.length}`);
          } else if (op === 'gte') {
            params.push(rawVal);
            sqlParts.push(`${safeCol} >= $${params.length}`);
          } else if (op === 'lt') {
            params.push(rawVal);
            sqlParts.push(`${safeCol} < $${params.length}`);
          } else if (op === 'lte') {
            params.push(rawVal);
            sqlParts.push(`${safeCol} <= $${params.length}`);
          } else if (op === 'is') {
            if (rawVal === 'null') sqlParts.push(`${safeCol} IS NULL`);
            else if (rawVal === 'true') sqlParts.push(`${safeCol} IS TRUE`);
            else if (rawVal === 'false') sqlParts.push(`${safeCol} IS FALSE`);
          } else if (op === 'in') {
            const list = rawVal
              .replace(/^\(|\)$/g, '')
              .split(',')
              .map((s) => s.trim().replace(/^["']|["']$/g, ''))
              .filter(Boolean);
            if (list.length > 0) {
              params.push(list);
              sqlParts.push(`${safeCol}::text = ANY($${params.length}::text[])`);
            }
          }
        }

        return sqlParts.length > 0 ? `(${sqlParts.join(' OR ')})` : '1 = 1';
      },
    });
    return this;
  }

  order(col: string, opts: { ascending?: boolean; nullsFirst?: boolean } = {}): this {
    assertSafeIdent(col);
    this.orders.push({
      col: col.trim(),
      ascending: opts.ascending !== false,
      nullsFirst: opts.nullsFirst,
    });
    return this;
  }

  limit(n: number): this {
    this.limitVal = Math.max(0, Math.trunc(n));
    return this;
  }

  range(from: number, to: number): this {
    const start = Math.max(0, Math.trunc(from));
    const end = Math.max(start, Math.trunc(to));
    this.offsetVal = start;
    this.limitVal = end - start + 1;
    return this;
  }

  single(): this {
    this.singleMode = 'single';
    return this;
  }

  maybeSingle(): this {
    this.singleMode = 'maybeSingle';
    return this;
  }

  private parseSelectSpec(): {
    baseColumnsSql: string;
    wantsProfileRoles: boolean;
    wantsAuditBranch: boolean;
    wantsTransferItems: boolean;
    wantsTransferSourceBranch: boolean;
    wantsTransferTargetBranch: boolean;
    wantsInventoryGroup: boolean;
    wantsInventorySession: boolean;
  } {
    const tokens = splitTopLevelCommas(this.selectRaw || '*');
    let wantsStar = false;
    let wantsProfileRoles = false;
    let wantsAuditBranch = false;
    let wantsTransferItems = false;
    let wantsTransferSourceBranch = false;
    let wantsTransferTargetBranch = false;
    let wantsInventoryGroup = false;
    let wantsInventorySession = false;
    const cols: string[] = [];

    for (const tok of tokens) {
      if (tok === '*') {
        wantsStar = true;
        continue;
      }
      if (tok.includes('(')) {
        if (this.table === 'profiles' && tok.startsWith('user_roles')) {
          wantsProfileRoles = true;
        } else if (this.table === 'audit_log' && tok.startsWith('branches')) {
          wantsAuditBranch = true;
        } else if (this.table === 'stock_transfers' && tok.startsWith('items:')) {
          wantsTransferItems = true;
        } else if (this.table === 'stock_transfers' && tok.startsWith('source_branch:')) {
          wantsTransferSourceBranch = true;
        } else if (this.table === 'stock_transfers' && tok.startsWith('target_branch:')) {
          wantsTransferTargetBranch = true;
        } else if (this.table === 'inventory_group_members' && /^inventory_groups\b/.test(tok)) {
          wantsInventoryGroup = true;
        } else if (this.table === 'inventory_assignments' && /^inventory_sessions\b/.test(tok)) {
          wantsInventorySession = true;
        }
        continue;
      }

      const aliasIdx = tok.indexOf(':');
      if (aliasIdx > 0) {
        const alias = assertSafeIdent(tok.slice(0, aliasIdx));
        const src = assertSafeIdent(tok.slice(aliasIdx + 1));
        cols.push(`${src} AS ${alias}`);
      } else {
        cols.push(assertSafeIdent(tok));
      }
    }

    if (!wantsStar && cols.length > 0) {
      if (wantsProfileRoles && !cols.includes('"id"')) cols.push('"id"');
      if (wantsAuditBranch && !cols.includes('"branch_id"')) cols.push('"branch_id"');
      if (wantsTransferItems && !cols.includes('"id"')) cols.push('"id"');
      if (wantsTransferSourceBranch && !cols.includes('"source_branch_id"')) cols.push('"source_branch_id"');
      if (wantsTransferTargetBranch && !cols.includes('"target_branch_id"')) cols.push('"target_branch_id"');
      if (wantsInventoryGroup && !cols.includes('"group_id"')) cols.push('"group_id"');
      if (wantsInventorySession && !cols.includes('"session_id"')) cols.push('"session_id"');
    }

    return {
      baseColumnsSql: wantsStar || cols.length === 0 ? '*' : cols.join(', '),
      wantsProfileRoles,
      wantsAuditBranch,
      wantsTransferItems,
      wantsTransferSourceBranch,
      wantsTransferTargetBranch,
      wantsInventoryGroup,
      wantsInventorySession,
    };
  }

  private buildWhereClause(params: any[]): string {
    if (this.filters.length === 0) return '';
    const clauses = this.filters.map((f) => f.build(params)).filter(Boolean);
    return clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '';
  }

  private async hydrateRelations(rows: any[], spec: ReturnType<LocalQueryBuilder['parseSelectSpec']>): Promise<any[]> {
    if (!rows.length) return rows;

    if (spec.wantsProfileRoles) {
      const profileIds = Array.from(new Set(rows.map((r) => String(r.id)).filter(Boolean)));
      const urMap = new Map<string, Array<{ role_id: string; roles: { id: string; name: string } | null }>>();
      if (profileIds.length > 0) {
        const urRes = await queryLocalDb(
          `SELECT ur.user_id::text AS user_id, ur.role_id::text AS role_id, r.id::text AS r_id, r.name AS r_name
           FROM user_roles ur
           LEFT JOIN roles r ON r.id = ur.role_id
           WHERE ur.user_id::text = ANY($1::text[])`,
          [profileIds]
        );
        for (const row of urRes.rows) {
          const uid = String(row.user_id);
          const arr = urMap.get(uid) || [];
          arr.push({
            role_id: String(row.role_id),
            roles: row.r_id ? { id: String(row.r_id), name: String(row.r_name) } : null,
          });
          urMap.set(uid, arr);
        }
      }
      for (const r of rows) {
        r.user_roles = urMap.get(String(r.id)) || [];
      }
    }

    if (spec.wantsAuditBranch) {
      const branchIds = Array.from(new Set(rows.map((r) => r.branch_id).filter(Boolean).map(String)));
      const bMap = new Map<string, { name: string }>();
      if (branchIds.length > 0) {
        const bRes = await queryLocalDb(
          `SELECT id::text AS id, name FROM branches WHERE id::text = ANY($1::text[])`,
          [branchIds]
        );
        for (const b of bRes.rows) {
          bMap.set(String(b.id), { name: String(b.name) });
        }
      }
      for (const r of rows) {
        r.branches = r.branch_id ? bMap.get(String(r.branch_id)) || null : null;
      }
    }

    if (spec.wantsTransferItems) {
      const transferIds = Array.from(new Set(rows.map((r) => String(r.id)).filter(Boolean)));
      const itemMap = new Map<string, any[]>();
      if (transferIds.length > 0) {
        const itRes = await queryLocalDb(
          `SELECT * FROM stock_transfer_items WHERE transfer_id::text = ANY($1::text[])`,
          [transferIds]
        );
        for (const it of itRes.rows) {
          const tid = String(it.transfer_id);
          const arr = itemMap.get(tid) || [];
          arr.push(it);
          itemMap.set(tid, arr);
        }
      }
      for (const r of rows) {
        r.items = itemMap.get(String(r.id)) || [];
      }
    }

    if (spec.wantsTransferSourceBranch || spec.wantsTransferTargetBranch) {
      const bIds = Array.from(
        new Set(
          rows
            .flatMap((r) => [r.source_branch_id, r.target_branch_id])
            .filter(Boolean)
            .map(String)
        )
      );
      const bMap = new Map<string, any>();
      if (bIds.length > 0) {
        const bRes = await queryLocalDb(
          `SELECT id::text AS id, name, agent_url, agent_token FROM branches WHERE id::text = ANY($1::text[])`,
          [bIds]
        );
        for (const b of bRes.rows) {
          bMap.set(String(b.id), b);
        }
      }
      for (const r of rows) {
        if (spec.wantsTransferSourceBranch) {
          r.source_branch = r.source_branch_id ? bMap.get(String(r.source_branch_id)) || null : null;
        }
        if (spec.wantsTransferTargetBranch) {
          r.target_branch = r.target_branch_id ? bMap.get(String(r.target_branch_id)) || null : null;
        }
      }
    }

    if (spec.wantsInventoryGroup) {
      const groupIds = Array.from(new Set(rows.map((r) => r.group_id).filter(Boolean).map(String)));
      const gMap = new Map<string, any>();
      if (groupIds.length > 0) {
        const gRes = await queryLocalDb(
          `SELECT id::text AS id, name, description, is_round3_group FROM inventory_groups WHERE id::text = ANY($1::text[])`,
          [groupIds]
        );
        for (const g of gRes.rows) {
          gMap.set(String(g.id), g);
        }
      }
      for (const r of rows) {
        r.inventory_groups = r.group_id ? gMap.get(String(r.group_id)) || null : null;
      }
    }

    if (spec.wantsInventorySession) {
      const sessionIds = Array.from(new Set(rows.map((r) => r.session_id).filter(Boolean).map(String)));
      const sMap = new Map<string, any>();
      if (sessionIds.length > 0) {
        const sRes = await queryLocalDb(
          `SELECT id::text AS id, status, branch_id, branch_name, co_alma, des_alma, name FROM inventory_sessions WHERE id::text = ANY($1::text[])`,
          [sessionIds]
        );
        for (const s of sRes.rows) {
          sMap.set(String(s.id), s);
        }
      }
      for (const r of rows) {
        r.inventory_sessions = r.session_id ? sMap.get(String(r.session_id)) || null : null;
      }
    }

    return rows;
  }

  private finalizeSingle(rows: any[], count: number | null): QueryResult<any> {
    if (this.singleMode === 'single') {
      if (rows.length === 0) {
        return {
          data: null,
          error: { message: 'No rows found', code: 'PGRST116' },
          count,
        };
      }
      return { data: rows[0], error: null, count };
    }
    if (this.singleMode === 'maybeSingle') {
      return { data: rows[0] ?? null, error: null, count };
    }
    return { data: rows, error: null, count };
  }

  private async execute(): Promise<QueryResult<any>> {
    try {
      const safeTable = assertSafeIdent(this.table);
      const spec = this.parseSelectSpec();

      if (this.mode === 'select') {
        const params: any[] = [];
        const whereSql = this.buildWhereClause(params);
        let count: number | null = null;

        if (this.countMode) {
          const countRes = await queryLocalDb(`SELECT COUNT(*)::int AS total FROM ${safeTable}${whereSql}`, params);
          count = Number(countRes.rows[0]?.total ?? 0);
        }

        if (this.headOnly) {
          return { data: null, error: null, count };
        }

        const orderSql =
          this.orders.length > 0
            ? ' ORDER BY ' +
              this.orders
                .map(
                  (o) =>
                    `${assertSafeIdent(o.col)} ${o.ascending ? 'ASC' : 'DESC'}${
                      o.nullsFirst === true ? ' NULLS FIRST' : o.nullsFirst === false ? ' NULLS LAST' : ''
                    }`
                )
                .join(', ')
            : '';

        const limitSql = this.limitVal !== null ? ` LIMIT ${this.limitVal}` : '';
        const offsetSql = this.offsetVal !== null ? ` OFFSET ${this.offsetVal}` : '';

        const sql = `SELECT ${spec.baseColumnsSql} FROM ${safeTable}${whereSql}${orderSql}${limitSql}${offsetSql}`;
        const res = await queryLocalDb(sql, params);
        const hydrated = await this.hydrateRelations(res.rows, spec);
        return this.finalizeSingle(hydrated, count);
      }

      if (this.mode === 'insert' || this.mode === 'upsert') {
        const rowsArr = Array.isArray(this.payload) ? this.payload : [this.payload];
        if (rowsArr.length === 0) {
          return { data: this.singleMode === 'none' ? [] : null, error: null, count: 0 };
        }

        const colSet = new Set<string>();
        for (const r of rowsArr) {
          if (r && typeof r === 'object') {
            for (const k of Object.keys(r)) colSet.add(k);
          }
        }
        const cols = Array.from(colSet);
        if (cols.length === 0) {
          throw new Error(`No se especificaron columnas para ${this.mode} en ${this.table}`);
        }

        const safeColsSql = cols.map(assertSafeIdent).join(', ');
        const params: any[] = [];
        const valuesTuples: string[] = [];

        for (const row of rowsArr) {
          const tuplePlaceholders: string[] = [];
          for (const col of cols) {
            const { exprPlaceholder, paramVal } = formatWriteValue(col, row[col]);
            params.push(paramVal);
            tuplePlaceholders.push(exprPlaceholder(params.length));
          }
          valuesTuples.push(`(${tuplePlaceholders.join(', ')})`);
        }

        let conflictSql = '';
        if (this.mode === 'upsert') {
          const conflictCols = this.upsertConflict
            .split(',')
            .map((c) => assertSafeIdent(c.trim()))
            .join(', ');
          const conflictColNames = new Set(this.upsertConflict.split(',').map((c) => c.trim()));
          const updateCols = cols.filter((c) => !conflictColNames.has(c));
          if (updateCols.length > 0 && !this.upsertIgnoreDuplicates) {
            const updateAssigns = updateCols
              .map((c) => `${assertSafeIdent(c)} = EXCLUDED.${assertSafeIdent(c)}`)
              .join(', ');
            conflictSql = ` ON CONFLICT (${conflictCols}) DO UPDATE SET ${updateAssigns}`;
          } else {
            conflictSql = ` ON CONFLICT (${conflictCols}) DO NOTHING`;
          }
        }

        const sql = `INSERT INTO ${safeTable} (${safeColsSql}) VALUES ${valuesTuples.join(', ')}${conflictSql} RETURNING ${spec.baseColumnsSql}`;
        const res = await queryLocalDb(sql, params);
        const hydrated = await this.hydrateRelations(res.rows, spec);
        return this.finalizeSingle(hydrated, res.rowCount ?? res.rows.length);
      }

      if (this.mode === 'update') {
        const dataObj = this.payload || {};
        const cols = Object.keys(dataObj);
        if (cols.length === 0) {
          return { data: this.singleMode === 'none' ? [] : null, error: null, count: 0 };
        }

        const params: any[] = [];
        const setParts: string[] = [];
        for (const col of cols) {
          const { exprPlaceholder, paramVal } = formatWriteValue(col, dataObj[col]);
          params.push(paramVal);
          setParts.push(`${assertSafeIdent(col)} = ${exprPlaceholder(params.length)}`);
        }

        const whereSql = this.buildWhereClause(params);
        const sql = `UPDATE ${safeTable} SET ${setParts.join(', ')}${whereSql} RETURNING ${spec.baseColumnsSql}`;
        const res = await queryLocalDb(sql, params);
        const hydrated = await this.hydrateRelations(res.rows, spec);
        return this.finalizeSingle(hydrated, res.rowCount ?? res.rows.length);
      }

      if (this.mode === 'delete') {
        const params: any[] = [];
        const whereSql = this.buildWhereClause(params);
        const sql = `DELETE FROM ${safeTable}${whereSql} RETURNING ${spec.baseColumnsSql}`;
        const res = await queryLocalDb(sql, params);
        return this.finalizeSingle(res.rows, res.rowCount ?? res.rows.length);
      }

      return { data: null, error: { message: `Operación no soportada: ${this.mode}` } };
    } catch (err: any) {
      return {
        data: null,
        error: {
          message: err?.message || 'Error ejecutando consulta en PostgreSQL local',
          code: err?.code ? String(err.code) : undefined,
        },
      };
    }
  }

  then<TResult1 = QueryResult<any>, TResult2 = never>(
    onfulfilled?: ((value: QueryResult<any>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

function sanitizeStorageName(filePath: string): string {
  const normalized = String(filePath || '')
    .trim()
    .replace(/^[\\/]+/, '')
    .replace(/[\\/]+/g, '__')
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  return normalized || `${crypto.randomUUID()}.bin`;
}

export function createLocalSupabaseAdmin() {
  return {
    from(table: string) {
      return new LocalQueryBuilder(table);
    },

    async rpc(fnName: string, params: Record<string, any> = {}) {
      try {
        if (fnName === 'log_action') {
          const userId = params.p_user_id && isUuid(String(params.p_user_id)) ? String(params.p_user_id) : null;
          const branchId = params.p_branch_id && isUuid(String(params.p_branch_id)) ? String(params.p_branch_id) : null;
          const res = await queryLocalDb(
            `SELECT log_action($1::uuid, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::uuid, $9) AS id`,
            [
              userId,
              params.p_user_email ?? null,
              params.p_action || 'VIEW',
              params.p_module || 'system',
              params.p_record_id ?? null,
              parseJsonValue(params.p_old_data),
              parseJsonValue(params.p_new_data),
              branchId,
              params.p_source || 'local',
            ]
          );
          return { data: res.rows[0]?.id ?? null, error: null };
        }

        const safeFn = assertSafeIdent(fnName);
        const entries = Object.entries(params || {});
        if (entries.length === 0) {
          const res = await queryLocalDb(`SELECT ${safeFn}() AS result`);
          return { data: res.rows[0]?.result ?? null, error: null };
        }
        const sqlParams: any[] = [];
        const argAssignments = entries.map(([k, v]) => {
          const safeArg = assertSafeIdent(k);
          sqlParams.push(v);
          return `${safeArg} => $${sqlParams.length}`;
        });
        const res = await queryLocalDb(`SELECT ${safeFn}(${argAssignments.join(', ')}) AS result`, sqlParams);
        return { data: res.rows[0]?.result ?? null, error: null };
      } catch (err: any) {
        return {
          data: null,
          error: {
            message: err?.message || `Error ejecutando RPC ${fnName}`,
            code: err?.code ? String(err.code) : undefined,
          },
        };
      }
    },

    auth: {
      admin: {
        async createUser(attrs: { email: string; password?: string; user_metadata?: { full_name?: string } }) {
          try {
            const cleanEmail = String(attrs?.email || '').trim().toLowerCase();
            if (!cleanEmail) {
              return { data: { user: null }, error: { message: 'El correo es obligatorio.' } };
            }
            const dup = await queryLocalDb(`SELECT 1 FROM profiles WHERE LOWER(email) = LOWER($1) LIMIT 1`, [
              cleanEmail,
            ]);
            if ((dup.rowCount ?? 0) > 0) {
              return {
                data: { user: null },
                error: { message: 'A user with this email address has already been registered' },
              };
            }
            return {
              data: {
                user: {
                  id: crypto.randomUUID(),
                  email: cleanEmail,
                  user_metadata: attrs.user_metadata || {},
                },
              },
              error: null,
            };
          } catch (err: any) {
            return { data: { user: null }, error: { message: err?.message || 'Error creando usuario local' } };
          }
        },

        async updateUserById(
          userId: string,
          attrs: { email?: string; password?: string; user_metadata?: { full_name?: string } }
        ) {
          try {
            const updates: string[] = [];
            const params: any[] = [userId];

            if (attrs?.password) {
              const hash = await bcrypt.hash(attrs.password, 10);
              params.push(hash);
              updates.push(`password_hash = $${params.length}`);
            }
            if (attrs?.email) {
              params.push(String(attrs.email).trim().toLowerCase());
              updates.push(`email = $${params.length}`);
            }
            if (attrs?.user_metadata?.full_name) {
              params.push(String(attrs.user_metadata.full_name).trim());
              updates.push(`full_name = $${params.length}`);
            }

            if (updates.length > 0) {
              updates.push('updated_at = now()');
              await queryLocalDb(`UPDATE profiles SET ${updates.join(', ')} WHERE id = $1::uuid`, params);
            }
            return { data: { user: { id: userId, email: attrs?.email } }, error: null };
          } catch (err: any) {
            return { data: { user: null }, error: { message: err?.message || 'Error actualizando usuario local' } };
          }
        },

        async deleteUser(userId: string) {
          try {
            await queryLocalDb(`DELETE FROM profiles WHERE id = $1::uuid`, [userId]);
            return { data: {}, error: null };
          } catch (err: any) {
            return { data: null, error: { message: err?.message || 'Error eliminando usuario local' } };
          }
        },

        async getUserById(userId: string) {
          try {
            const res = await queryLocalDb(
              `SELECT id::text, email, full_name, active FROM profiles WHERE id = $1::uuid LIMIT 1`,
              [userId]
            );
            const row = res.rows[0];
            return {
              data: {
                user: row
                  ? {
                      id: row.id,
                      email: row.email,
                      user_metadata: { full_name: row.full_name },
                    }
                  : null,
              },
              error: null,
            };
          } catch (err: any) {
            return { data: { user: null }, error: { message: err?.message || 'Error consultando usuario local' } };
          }
        },
      },
    },

    storage: {
      async createBucket(bucket: string, _opts?: any) {
        try {
          const safeBucket = sanitizeStorageName(bucket);
          const tenantCode = getActiveTenant()?.companyCode?.trim().toLowerCase() || '';
          const safeTenant = tenantCode.replace(/[^a-z0-9._-]/g, '_');
          const dir =
            safeTenant && safeTenant !== 'default' && safeBucket !== 'logos'
              ? path.join(getUploadsBaseDir(), safeTenant, safeBucket)
              : path.join(getUploadsBaseDir(), safeBucket);
          await fs.mkdir(dir, { recursive: true });
          return { data: { name: bucket }, error: null };
        } catch (err: any) {
          return { data: null, error: { message: err?.message || 'Error creando carpeta de almacenamiento' } };
        }
      },

      from(bucket: string) {
        const safeBucket = sanitizeStorageName(bucket);
        const tenantCode = getActiveTenant()?.companyCode?.trim().toLowerCase() || '';
        const safeTenant = tenantCode.replace(/[^a-z0-9._-]/g, '_');
        const fallbackDir = path.join(getUploadsBaseDir(), safeBucket);
        const bucketDir =
          safeTenant && safeTenant !== 'default' && safeBucket !== 'logos'
            ? path.join(getUploadsBaseDir(), safeTenant, safeBucket)
            : fallbackDir;

        return {
          async upload(filePath: string, body: any, _opts?: any) {
            try {
              await fs.mkdir(bucketDir, { recursive: true });
              const safeFile = sanitizeStorageName(filePath);
              const fullPath = path.join(bucketDir, safeFile);

              let buffer: Buffer;
              if (Buffer.isBuffer(body)) {
                buffer = body;
              } else if (body instanceof Uint8Array) {
                buffer = Buffer.from(body);
              } else if (body instanceof ArrayBuffer) {
                buffer = Buffer.from(body);
              } else if (body && typeof body.arrayBuffer === 'function') {
                buffer = Buffer.from(await body.arrayBuffer());
              } else {
                buffer = Buffer.from(String(body || ''));
              }

              await fs.writeFile(fullPath, buffer);
              return { data: { path: filePath }, error: null };
            } catch (err: any) {
              return { data: null, error: { message: err?.message || 'Error guardando archivo local' } };
            }
          },

          getPublicUrl(filePath: string) {
            const safeFile = sanitizeStorageName(filePath);
            return {
              data: {
                publicUrl: `/api/uploads/${encodeURIComponent(safeBucket)}/${encodeURIComponent(safeFile)}`,
              },
            };
          },

          async remove(paths: string[]) {
            try {
              for (const p of paths || []) {
                const safeFile = sanitizeStorageName(p);
                await fs.unlink(path.join(bucketDir, safeFile)).catch(() => {});
                if (bucketDir !== fallbackDir) {
                  await fs.unlink(path.join(fallbackDir, safeFile)).catch(() => {});
                }
              }
              return { data: {}, error: null };
            } catch (err: any) {
              return { data: null, error: { message: err?.message || 'Error eliminando archivo local' } };
            }
          },

          async list(_prefix?: string, opts?: { limit?: number; offset?: number }) {
            const names = new Set<string>();
            for (const dir of bucketDir === fallbackDir ? [bucketDir] : [bucketDir, fallbackDir]) {
              try {
                const entries = await fs.readdir(dir);
                for (const name of entries) names.add(name);
              } catch {}
            }
            const sorted = Array.from(names).sort();
            const offset = Math.max(0, Number(opts?.offset || 0));
            const limit = Number(opts?.limit || 0);
            const sliced = limit > 0 ? sorted.slice(offset, offset + limit) : sorted.slice(offset);
            return { data: sliced.map((name) => ({ name })), error: null };
          },
        };
      },
    },
  };
}
