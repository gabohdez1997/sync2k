#!/usr/bin/env node
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { createClient } from '@supabase/supabase-js';

const { Pool } = pg;

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > 0) {
      args[a.slice(2, eq)] = a.slice(eq + 1);
    } else {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[a.slice(2)] = true;
      } else {
        args[a.slice(2)] = next;
        i++;
      }
    }
  }
  return args;
}

function normalizeStringArray(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean);
  if (typeof val === 'string') {
    const s = val.trim();
    if (!s) return [];
    if (s.startsWith('[') && s.endsWith(']')) {
      try {
        const parsed = JSON.parse(s);
        if (Array.isArray(parsed)) return parsed.map((v) => String(v).trim()).filter(Boolean);
      } catch {}
    }
    return s
      .replace(/^\{|\}$/g, '')
      .split(',')
      .map((v) => v.replace(/^["']|["']$/g, '').trim())
      .filter(Boolean);
  }
  return [];
}

async function fetchOpenApiTables(supabaseUrl, supabaseKey) {
  const res = await fetch(`${supabaseUrl}/rest/v1/`, {
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      Accept: 'application/openapi+json',
    },
  });
  if (!res.ok) {
    throw new Error(`No se pudo leer esquema Supabase (${res.status}): ${await res.text()}`);
  }
  const spec = await res.json();
  return new Set(Object.keys(spec.definitions || {}));
}

async function fetchAllRows(supabaseUrl, supabaseKey, table, orderCol) {
  const rows = [];
  const pageSize = 1000;
  let offset = 0;
  const orderQuery = orderCol ? `&order=${encodeURIComponent(orderCol)}` : '';
  while (true) {
    const res = await fetch(`${supabaseUrl}/rest/v1/${table}?select=*${orderQuery}`, {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Range: `${offset}-${offset + pageSize - 1}`,
      },
    });
    if (!res.ok) {
      throw new Error(`Error leyendo ${table} (${res.status}): ${await res.text()}`);
    }
    const batch = await res.json();
    if (!Array.isArray(batch)) break;
    rows.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }
  return rows;
}

async function listAllStorageObjects(supabase, bucket, prefix = '') {
  const files = [];
  let offset = 0;
  const limit = 1000;

  while (true) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, {
      limit,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) {
      console.warn(`[STORAGE] Error listando ${bucket}/${prefix}:`, error.message);
      break;
    }
    if (!data || data.length === 0) break;

    for (const entry of data) {
      if (!entry.name || entry.name === '.emptyFolderPlaceholder') continue;
      const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null) {
        const sub = await listAllStorageObjects(supabase, bucket, fullPath);
        files.push(...sub);
      } else {
        files.push(fullPath);
      }
    }

    if (data.length < limit) break;
    offset += limit;
  }
  return files;
}

async function downloadBucketImages(supabase, bucket, targetDir) {
  await fs.mkdir(targetDir, { recursive: true });
  const objectPaths = await listAllStorageObjects(supabase, bucket);
  console.log(`[STORAGE] ${bucket}: ${objectPaths.length} objeto(s) encontrado(s) en nube.`);

  let downloaded = 0;
  let skipped = 0;
  let failed = 0;
  const concurrency = 8;
  let idx = 0;

  async function worker() {
    while (idx < objectPaths.length) {
      const currentIdx = idx++;
      const remotePath = objectPaths[currentIdx];
      const safeName = remotePath.replace(/[\\/]+/g, '__');
      const localPath = path.join(targetDir, safeName);

      try {
        const st = await fs.stat(localPath).catch(() => null);
        if (st && st.size > 0) {
          skipped++;
          continue;
        }
        const { data, error } = await supabase.storage.from(bucket).download(remotePath);
        if (error || !data) {
          failed++;
          console.warn(`[STORAGE] Fallo descargando ${remotePath}:`, error?.message || 'sin datos');
          continue;
        }
        const buf = Buffer.from(await data.arrayBuffer());
        await fs.writeFile(localPath, buf);
        downloaded++;
      } catch (err) {
        failed++;
        console.warn(`[STORAGE] Excepción descargando ${remotePath}:`, err?.message || err);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, objectPaths.length)) }, worker));
  return { total: objectPaths.length, downloaded, skipped, failed };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const supabaseUrl = String(args['supabase-url'] || process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const supabaseKey = String(args['supabase-key'] || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const targetDb = String(args['target-db'] || '').trim();
  const companyCode = String(args['company-code'] || '').trim().toLowerCase();
  const uploadsDir = path.resolve(String(args['uploads-dir'] || 'uploads'));
  const basePgUrl = String(args['pg-url'] || 'postgresql://sync2k:sync2k_secret@localhost:5432').trim().replace(/\/+$/, '');
  const defaultPassword = String(args['default-password'] || 'Sync2k2026*');
  const imagesOnly = Boolean(args['images-only']);

  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Debes indicar --supabase-url y --supabase-key.');
  }

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  if (!imagesOnly) {
    if (!targetDb) {
      throw new Error('Debes indicar --target-db (o usar --images-only).');
    }

    const remoteTables = await fetchOpenApiTables(supabaseUrl, supabaseKey);
    const pool = new Pool({ connectionString: `${basePgUrl}/${targetDb}` });
    const defaultPwHash = await bcrypt.hash(defaultPassword, 10);

    try {
      // 1. branches
      if (remoteTables.has('branches')) {
        const branches = await fetchAllRows(supabaseUrl, supabaseKey, 'branches', 'id.asc');
        for (const b of branches) {
          await pool.query(
            `INSERT INTO branches (
               id, name, business_name, rif, address, phone, logo_url,
               latitude, longitude, agent_url, agent_token, profit_branch_codes,
               profit_server_id, local_dns_alias, default_warehouse, default_seller,
               allow_decimals_units, sql_config, active, sort_order, updated_at, created_at
             ) VALUES (
               $1::uuid, $2, $3, $4, $5, $6, $7,
               $8, $9, $10, COALESCE($11, gen_random_uuid()::text), $12::jsonb,
               $13, $14, $15, COALESCE($16, '01'),
               $17::text[], $18::jsonb, COALESCE($19, true), COALESCE($20, 0),
               COALESCE($21::timestamptz, now()), COALESCE($22::timestamptz, now())
             )
             ON CONFLICT (id) DO UPDATE SET
               name = EXCLUDED.name,
               business_name = EXCLUDED.business_name,
               rif = EXCLUDED.rif,
               address = EXCLUDED.address,
               phone = EXCLUDED.phone,
               logo_url = EXCLUDED.logo_url,
               agent_url = EXCLUDED.agent_url,
               agent_token = EXCLUDED.agent_token,
               profit_branch_codes = EXCLUDED.profit_branch_codes,
               profit_server_id = EXCLUDED.profit_server_id,
               local_dns_alias = EXCLUDED.local_dns_alias,
               default_warehouse = EXCLUDED.default_warehouse,
               default_seller = EXCLUDED.default_seller,
               allow_decimals_units = EXCLUDED.allow_decimals_units,
               sql_config = EXCLUDED.sql_config,
               active = EXCLUDED.active,
               sort_order = EXCLUDED.sort_order`,
            [
              b.id,
              b.name || 'Sede',
              b.business_name ?? null,
              b.rif ?? null,
              b.address ?? null,
              b.phone ?? null,
              b.logo_url ?? null,
              b.latitude ?? null,
              b.longitude ?? null,
              b.agent_url ?? null,
              b.agent_token ?? null,
              JSON.stringify(b.profit_branch_codes ?? []),
              b.profit_server_id ?? null,
              b.local_dns_alias ?? null,
              b.default_warehouse ?? null,
              b.default_seller ?? '01',
              normalizeStringArray(b.allow_decimals_units),
              JSON.stringify(b.sql_config ?? {}),
              b.active ?? true,
              b.sort_order ?? 0,
              b.updated_at ?? null,
              b.created_at ?? null,
            ]
          );
        }
        console.log(`[DB] branches migradas: ${branches.length}`);
      }

      // 2. roles (con remapeo si existe rol con mismo nombre bajo distinto UUID)
      const roleIdRemap = new Map();
      if (remoteTables.has('roles')) {
        const existingRolesRes = await pool.query('SELECT id::text AS id, LOWER(name) AS lname FROM roles');
        const existingRoleByName = new Map(existingRolesRes.rows.map((x) => [x.lname, x.id]));
        const roles = await fetchAllRows(supabaseUrl, supabaseKey, 'roles', 'id.asc');
        for (const r of roles) {
          const matchedId = existingRoleByName.get(String(r.name || '').trim().toLowerCase());
          const targetRoleId = matchedId || r.id;
          roleIdRemap.set(r.id, targetRoleId);
          await pool.query(
            `INSERT INTO roles (id, name, permissions, branch_ids, warehouse_ids, updated_at, created_at)
             VALUES ($1::uuid, $2, $3::jsonb, $4::uuid[], $5::text[], COALESCE($6::timestamptz, now()), COALESCE($7::timestamptz, now()))
             ON CONFLICT (id) DO UPDATE SET
               name = EXCLUDED.name,
               permissions = EXCLUDED.permissions,
               branch_ids = EXCLUDED.branch_ids,
               warehouse_ids = EXCLUDED.warehouse_ids`,
            [
              targetRoleId,
              r.name,
              JSON.stringify(r.permissions ?? {}),
              normalizeStringArray(r.branch_ids),
              normalizeStringArray(r.warehouse_ids),
              r.updated_at ?? null,
              r.created_at ?? null,
            ]
          );
        }
        // Asegurar llaves de inventario físico en roles migrados
        await pool.query(`
          UPDATE roles
          SET permissions = jsonb_set(
            COALESCE(permissions, '{}'::jsonb),
            '{inv_physical_count}',
            '{"read": true, "create": true, "update": true, "delete": true, "others": false}'::jsonb,
            true
          )
          WHERE (name ILIKE '%admin%' OR name ILIKE '%root%' OR name ILIKE '%almac%' OR name ILIKE '%invent%')
            AND NOT (COALESCE(permissions, '{}'::jsonb) ? 'inv_physical_count');

          UPDATE roles
          SET permissions = jsonb_set(
            COALESCE(permissions, '{}'::jsonb),
            '{inv_physical_admin}',
            '{"read": true, "create": true, "update": true, "delete": true, "others": true, "authorize": true}'::jsonb,
            true
          )
          WHERE (name ILIKE '%admin%' OR name ILIKE '%root%')
            AND NOT (COALESCE(permissions, '{}'::jsonb) ? 'inv_physical_admin');
        `);
        console.log(`[DB] roles migrados: ${roles.length}`);
      }

      // 3. profiles (preserva password_hash existente y remapea por email si ya existe localmente)
      const profileIdRemap = new Map();
      if (remoteTables.has('profiles')) {
        const existingProfilesRes = await pool.query('SELECT id::text AS id, LOWER(email) AS lemail FROM profiles');
        const existingProfileByEmail = new Map(existingProfilesRes.rows.map((x) => [x.lemail, x.id]));
        const profiles = await fetchAllRows(supabaseUrl, supabaseKey, 'profiles', 'id.asc');
        for (const p of profiles) {
          const email = String(p.email || '').trim();
          if (!email) continue;
          const matchedId = existingProfileByEmail.get(email.toLowerCase());
          const targetProfileId = matchedId || p.id;
          profileIdRemap.set(p.id, targetProfileId);
          const incomingHash = p.password_hash ? String(p.password_hash) : defaultPwHash;
          await pool.query(
            `INSERT INTO profiles (
               id, full_name, email, password_hash, profit_user, profit_pass,
               theme_config, active, updated_at, synced_at, created_at
             ) VALUES (
               $1::uuid, $2, $3, $4, $5, $6,
               $7::jsonb, COALESCE($8, true),
               COALESCE($9::timestamptz, now()), $10::timestamptz, COALESCE($11::timestamptz, now())
             )
             ON CONFLICT (id) DO UPDATE SET
               full_name = EXCLUDED.full_name,
               email = EXCLUDED.email,
               password_hash = COALESCE(profiles.password_hash, EXCLUDED.password_hash),
               profit_user = EXCLUDED.profit_user,
               profit_pass = EXCLUDED.profit_pass,
               theme_config = EXCLUDED.theme_config,
               active = EXCLUDED.active`,
            [
              targetProfileId,
              p.full_name || email,
              email,
              incomingHash,
              p.profit_user ?? null,
              p.profit_pass ?? null,
              p.theme_config ? JSON.stringify(p.theme_config) : null,
              p.active ?? true,
              p.updated_at ?? null,
              p.synced_at ?? null,
              p.created_at ?? null,
            ]
          );
        }
        console.log(`[DB] profiles migrados: ${profiles.length}`);
      }

      // 4. user_roles (usa IDs remapeados si hubo coincidencia por email/nombre)
      if (remoteTables.has('user_roles')) {
        const userRoles = await fetchAllRows(supabaseUrl, supabaseKey, 'user_roles', 'user_id.asc,role_id.asc');
        for (const ur of userRoles) {
          const mappedUserId = profileIdRemap.get(ur.user_id) || ur.user_id;
          const mappedRoleId = roleIdRemap.get(ur.role_id) || ur.role_id;
          await pool.query(
            `INSERT INTO user_roles (user_id, role_id, assigned_at)
             SELECT $1::uuid, $2::uuid, COALESCE($3::timestamptz, now())
             WHERE EXISTS (SELECT 1 FROM profiles WHERE id = $1::uuid)
               AND EXISTS (SELECT 1 FROM roles WHERE id = $2::uuid)
             ON CONFLICT (user_id, role_id) DO NOTHING`,
            [mappedUserId, mappedRoleId, ur.assigned_at ?? null]
          );
        }
        console.log(`[DB] user_roles migrados: ${userRoles.length}`);
      }

      // 5. printers
      if (remoteTables.has('printers')) {
        const printers = await fetchAllRows(supabaseUrl, supabaseKey, 'printers', 'id.asc');
        for (const pr of printers) {
          await pool.query(
            `INSERT INTO printers (id, name, ip_address, port, branch_id, sublines, is_active, created_at)
             SELECT $1::uuid, $2, $3, COALESCE($4, 9100), $5::uuid, $6::text[], COALESCE($7, true), COALESCE($8::timestamptz, now())
             WHERE EXISTS (SELECT 1 FROM branches WHERE id = $5::uuid)
             ON CONFLICT (id) DO UPDATE SET
               name = EXCLUDED.name,
               ip_address = EXCLUDED.ip_address,
               port = EXCLUDED.port,
               branch_id = EXCLUDED.branch_id,
               sublines = EXCLUDED.sublines,
               is_active = EXCLUDED.is_active`,
            [
              pr.id,
              pr.name,
              pr.ip_address,
              pr.port ?? 9100,
              pr.branch_id,
              normalizeStringArray(pr.sublines),
              pr.is_active ?? true,
              pr.created_at ?? null,
            ]
          );
        }
        console.log(`[DB] printers migradas: ${printers.length}`);
      }

      // 6. system_settings
      if (remoteTables.has('system_settings')) {
        const settingsRows = await fetchAllRows(supabaseUrl, supabaseKey, 'system_settings', 'id.asc');
        for (const s of settingsRows) {
          await pool.query(
            `INSERT INTO system_settings (
               id, app_name, app_title, app_logo_url, app_logo_width,
               primary_color, footer_text, pwa_enabled, updated_at
             ) VALUES (
               $1, COALESCE($2, 'Sync2K'), COALESCE($3, 'Sync2K'), COALESCE($4, '/logo.png'),
               COALESCE($5, 200), COALESCE($6, '#3b82f6'), COALESCE($7, ''), COALESCE($8, true),
               COALESCE($9::timestamptz, now())
             )
             ON CONFLICT (id) DO UPDATE SET
               app_name = EXCLUDED.app_name,
               app_title = EXCLUDED.app_title,
               app_logo_url = EXCLUDED.app_logo_url,
               app_logo_width = EXCLUDED.app_logo_width,
               primary_color = EXCLUDED.primary_color,
               footer_text = EXCLUDED.footer_text,
               pwa_enabled = EXCLUDED.pwa_enabled`,
            [
              s.id ?? 1,
              s.app_name ?? null,
              s.app_title ?? null,
              s.app_logo_url ?? null,
              s.app_logo_width ?? 200,
              s.primary_color ?? '#3b82f6',
              s.footer_text ?? null,
              s.pwa_enabled ?? true,
              s.updated_at ?? null,
            ]
          );
        }
        console.log(`[DB] system_settings migrados: ${settingsRows.length}`);
      }

      // 7. global_consecutivos
      if (remoteTables.has('global_consecutivos')) {
        const cons = await fetchAllRows(supabaseUrl, supabaseKey, 'global_consecutivos', 'tipo.asc');
        for (const c of cons) {
          await pool.query(
            `INSERT INTO global_consecutivos (tipo, prox_n, updated_at)
             VALUES ($1, $2, COALESCE($3::timestamptz, now()))
             ON CONFLICT (tipo) DO UPDATE SET
               prox_n = GREATEST(global_consecutivos.prox_n, EXCLUDED.prox_n)`,
            [c.tipo, c.prox_n, c.updated_at ?? null]
          );
        }
        console.log(`[DB] global_consecutivos migrados: ${cons.length}`);
      }

      // 8. api_integrations
      if (remoteTables.has('api_integrations')) {
        const integs = await fetchAllRows(supabaseUrl, supabaseKey, 'api_integrations', 'id.asc');
        for (const it of integs) {
          await pool.query(
            `INSERT INTO api_integrations (
               id, provider, category, name, description, environment, base_url,
               is_active, credentials, options, last_tested_at, last_test_status, last_test_message, updated_at
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $7, COALESCE($8, false),
               COALESCE($9::jsonb, '{}'::jsonb), COALESCE($10::jsonb, '{}'::jsonb),
               $11::timestamptz, $12, $13, COALESCE($14::timestamptz, now())
             )
             ON CONFLICT (id) DO UPDATE SET
               provider = EXCLUDED.provider,
               category = EXCLUDED.category,
               name = EXCLUDED.name,
               description = EXCLUDED.description,
               environment = EXCLUDED.environment,
               base_url = EXCLUDED.base_url,
               is_active = EXCLUDED.is_active,
               credentials = EXCLUDED.credentials,
               options = EXCLUDED.options`,
            [
              it.id,
              it.provider ?? null,
              it.category ?? null,
              it.name ?? null,
              it.description ?? null,
              it.environment ?? 'production',
              it.base_url ?? null,
              it.is_active ?? false,
              JSON.stringify(it.credentials ?? {}),
              JSON.stringify(it.options ?? {}),
              it.last_tested_at ?? null,
              it.last_test_status ?? null,
              it.last_test_message ?? null,
              it.updated_at ?? null,
            ]
          );
        }
        console.log(`[DB] api_integrations migradas: ${integs.length}`);
      }

      // 9. stock_transfers & stock_transfer_items
      if (remoteTables.has('stock_transfers')) {
        const transfers = await fetchAllRows(supabaseUrl, supabaseKey, 'stock_transfers', 'created_at.asc,id.asc');
        for (const t of transfers) {
          await pool.query(
            `INSERT INTO stock_transfers (
               id, transfer_number, source_branch_id, target_branch_id,
               source_ajue_num, target_ajue_num, status, motivo,
               created_by, accepted_by, accepted_at, created_at, updated_at
             )
             SELECT $1::uuid, $2, $3::uuid, $4::uuid, $5, $6, COALESCE($7, 'TRANSITO'), $8, $9, $10, $11::timestamptz, COALESCE($12::timestamptz, now()), COALESCE($13::timestamptz, now())
             WHERE EXISTS (SELECT 1 FROM branches WHERE id = $3::uuid)
               AND EXISTS (SELECT 1 FROM branches WHERE id = $4::uuid)
             ON CONFLICT (id) DO NOTHING`,
            [
              t.id,
              t.transfer_number,
              t.source_branch_id,
              t.target_branch_id,
              t.source_ajue_num ?? null,
              t.target_ajue_num ?? null,
              t.status ?? 'TRANSITO',
              t.motivo ?? 'Traslado de inventario entre sedes',
              t.created_by,
              t.accepted_by ?? null,
              t.accepted_at ?? null,
              t.created_at ?? null,
              t.updated_at ?? null,
            ]
          );
        }
        console.log(`[DB] stock_transfers migrados: ${transfers.length}`);

        if (remoteTables.has('stock_transfer_items')) {
          const items = await fetchAllRows(supabaseUrl, supabaseKey, 'stock_transfer_items', 'created_at.asc,id.asc');
          for (const it of items) {
            await pool.query(
              `INSERT INTO stock_transfer_items (
                 id, transfer_id, co_art, art_des, co_alma_source,
                 co_alma_target, total_art, accepted_art, costo_unit, co_uni, created_at
               )
               SELECT $1::uuid, $2::uuid, $3, $4, COALESCE($5, '01'), COALESCE($6, '01'), COALESCE($7, 1), COALESCE($8, 0), COALESCE($9, 0), COALESCE($10, 'UND'), COALESCE($11::timestamptz, now())
               WHERE EXISTS (SELECT 1 FROM stock_transfers WHERE id = $2::uuid)
               ON CONFLICT (id) DO NOTHING`,
              [
                it.id,
                it.transfer_id,
                it.co_art,
                it.art_des ?? null,
                it.co_alma_source ?? '01',
                it.co_alma_target ?? '01',
                it.total_art ?? 1,
                it.accepted_art ?? 0,
                it.costo_unit ?? 0,
                it.co_uni ?? 'UND',
                it.created_at ?? null,
              ]
            );
          }
          console.log(`[DB] stock_transfer_items migrados: ${items.length}`);
        }
      }

      // 10. hka_emitted_invoices
      if (remoteTables.has('hka_emitted_invoices')) {
        const hkaRows = await fetchAllRows(supabaseUrl, supabaseKey, 'hka_emitted_invoices', 'id.asc');
        for (const row of hkaRows) {
          await pool.query(
            `INSERT INTO hka_emitted_invoices (
               id, profit_doc_num, id_servicio, periodo, cliente_nombre, cliente_cedula,
               tipo_identificacion, numero_identificacion, tipo_documento, serie,
               numero_documento, numero_control, rango_asignado, url_consulta, imprenta_digital,
               monto_usd, monto_ves, base_imponible_ves, iva_ves, tasa_bcv, tasa_bcv_fecha,
               hka_codigo, hka_mensaje, hka_fecha_asignacion, hka_hora_asignacion,
               created_at, created_by, raw_resultado
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28::jsonb)
             ON CONFLICT (id) DO NOTHING`,
            [
              row.id,
              row.profit_doc_num ?? null,
              row.id_servicio ?? null,
              row.periodo ?? '',
              row.cliente_nombre ?? '',
              row.cliente_cedula ?? '',
              row.tipo_identificacion ?? null,
              row.numero_identificacion ?? null,
              row.tipo_documento ?? '01',
              row.serie ?? '',
              row.numero_documento ?? '',
              row.numero_control ?? '',
              row.rango_asignado ?? null,
              row.url_consulta ?? null,
              row.imprenta_digital ?? null,
              row.monto_usd ?? null,
              row.monto_ves ?? 0,
              row.base_imponible_ves ?? 0,
              row.iva_ves ?? 0,
              row.tasa_bcv ?? null,
              row.tasa_bcv_fecha ?? null,
              row.hka_codigo ?? '',
              row.hka_mensaje ?? '',
              row.hka_fecha_asignacion ?? null,
              row.hka_hora_asignacion ?? null,
              row.created_at ?? new Date().toISOString(),
              row.created_by ?? null,
              row.raw_resultado ? JSON.stringify(row.raw_resultado) : null,
            ]
          );
        }
        console.log(`[DB] hka_emitted_invoices migradas: ${hkaRows.length}`);
      }
    } finally {
      await pool.end();
    }
  }

  // Descargar imágenes del bucket articulos al volumen aislado por empresa
  if (companyCode) {
    const articulosDir = path.join(uploadsDir, companyCode, 'articulos');
    const imgStats = await downloadBucketImages(supabase, 'articulos', articulosDir);
    console.log(`[STORAGE] ${companyCode}/articulos ->`, imgStats);
  }
}

main().catch((err) => {
  console.error('MIGRATION FAILED:', err);
  process.exit(1);
});
