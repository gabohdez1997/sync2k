export interface InventorySnapshotRow {
  co_art: string;
  art_des: string;
  modelo?: string;
  ref?: string;
  co_uni?: string;
  des_uni?: string;
  co_lin?: string;
  lin_des?: string;
  co_cat?: string;
  cat_des?: string;
  campo7?: string;
  stock_act: number;
  stock_des: number;
  co_ubicacion?: string;
  co_ubicacion2?: string;
  co_ubicacion3?: string;
}

export interface InventoryCountEntryRow {
  id: string;
  session_id: string;
  assignment_id: string;
  round_number: 1 | 2 | 3 | number;
  site_id: string;
  group_id: string;
  co_art: string;
  art_des?: string;
  modelo?: string;
  ref?: string;
  co_uni?: string;
  des_uni?: string;
  campo7?: string;
  qty: number;
  co_ubicacion_profit?: string;
  des_ubicacion_profit?: string;
  user_id: string;
  user_name?: string;
  status: 'borrador' | 'confirmado' | string;
  notes?: string;
  created_at?: string;
}

export interface InventorySiteRow {
  id: string;
  name: string;
  code?: string;
  sort_order?: number;
}

export interface InventoryGroupRow {
  id: string;
  name: string;
  description?: string;
  is_round3_group?: boolean;
}

export interface InventoryRound3TargetRow {
  id?: string;
  co_art: string;
  site_id: string;
  status?: string;
}

export type ReconciliationStatus =
  | 'EXACTO'
  | 'EXPLICADO_POR_DES'
  | 'SOBRANTE'
  | 'FALTANTE'
  | 'NO_CONTADO'
  | 'PENDIENTE_C3';

export interface ProposedLocationSummary {
  code: string;
  desc: string;
  count: number;
  sites: string[];
}

export interface SiteBreakdownRow {
  site_id: string;
  site_name: string;
  c1_qty: number | null;
  c1_group: string;
  c2_qty: number | null;
  c2_group: string;
  c3_qty: number | null;
  c3_group: string;
  needs_round3: boolean;
  has_round3: boolean;
  pending_r3: boolean;
  site_final_qty: number | null;
  locations: string[];
}

export interface ReconciliationArticleRow {
  co_art: string;
  art_des: string;
  modelo: string;
  ref: string;
  co_uni: string;
  des_uni: string;
  co_lin: string;
  lin_des: string;
  co_cat: string;
  cat_des: string;
  campo7: string;
  stock_act: number;
  stock_des: number;
  stock_teorico: number;
  c1_total: number | null;
  c2_total: number | null;
  c3_total: number | null;
  final_qty: number | null;
  diff_c1_c2: number;
  diff_r1_vs_act: number;
  diff_r1_vs_total: number;
  diff_final_vs_act: number | null;
  diff_final_vs_total: number | null;
  needs_round3: boolean;
  has_round3: boolean;
  pending_r3: boolean;
  has_drafts: boolean;
  status: ReconciliationStatus;
  current_profit_locations: string[];
  proposed_locations: ProposedLocationSummary[];
  has_location_proposal: boolean;
  counted_group_ids: string[];
  site_breakdown: SiteBreakdownRow[];
}

export interface Round3Candidate {
  co_art: string;
  art_des: string;
  modelo: string;
  ref: string;
  co_uni: string;
  des_uni: string;
  campo7: string;
  site_id: string;
  site_name: string;
}

export interface ReconciliationDetailRow {
  id: string;
  co_art: string;
  art_des: string;
  modelo: string;
  ref: string;
  co_uni: string;
  des_uni: string;
  round_number: number;
  site_id: string;
  site_name: string;
  group_id: string;
  group_name: string;
  user_id: string;
  user_name: string;
  co_ubicacion_profit: string;
  des_ubicacion_profit: string;
  qty: number;
  status: string;
  created_at: string;
}

export interface ReconciliationReport {
  summary: {
    total_snapshot_skus: number;
    skus_with_stock: number;
    relevant_skus: number;
    counted_r1_skus: number;
    counted_r2_skus: number;
    counted_r3_skus: number;
    pending_r3_skus: number;
    exact_skus: number;
    explained_by_des_skus: number;
    surplus_skus: number;
    missing_skus: number;
    uncounted_with_stock_skus: number;
    location_proposal_skus: number;
    total_stock_act: number;
    total_stock_des: number;
    total_stock_teorico: number;
    total_r1_counted: number;
    total_r2_counted: number;
    total_final_counted: number;
    entries_count: number;
  };
  articles: ReconciliationArticleRow[];
  round3_candidates: Round3Candidate[];
  location_proposals: ReconciliationArticleRow[];
  detail_rows: ReconciliationDetailRow[];
}

const EPS = 0.0001;

function round5(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100000) / 100000;
}

function normCode(val: unknown): string {
  return String(val ?? '').trim();
}

function normKey(val: unknown): string {
  return normCode(val).toUpperCase();
}

/**
 * Pagina automáticamente consultas a Supabase (>1,000 filas por página)
 * para soportar catálogos de +8,000 artículos sin truncamientos de PostgREST.
 */
export async function fetchAllRows<T = any>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize = 1000
): Promise<T[]> {
  const all: T[] = [];
  let from = 0;

  while (true) {
    const to = from + pageSize - 1;
    const { data, error } = await buildQuery(from, to);
    if (error) {
      throw new Error(error.message || 'Error paginando registros en Supabase.');
    }
    const batch = Array.isArray(data) ? data : [];
    all.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }

  return all;
}

/**
 * Inserta lotes grandes en bloques de 500 filas en Supabase.
 */
export async function insertInChunks(
  supabase: any,
  table: string,
  rows: Record<string, any>[],
  chunkSize = 500
): Promise<void> {
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    if (chunk.length === 0) continue;
    const { error } = await supabase.from(table).insert(chunk);
    if (error) {
      throw new Error(`Error insertando lote en ${table}: ${error.message}`);
    }
  }
}

/**
 * Motor puro de conciliación de Toma Física:
 * - Suma silenciosamente múltiples entradas del mismo artículo en el mismo sitio y ronda.
 * - Mantiene ACT y DES separados y también expone Teórico (ACT + DES).
 * - Detecta discrepancias C1 != C2 por sitio o consolidado -> Round 3.
 * - Si Round 3 ya fue contado en los sitios con diferencia, define Cantidad Real Final.
 * - Incluye artículos no contados que tienen Stock ACT o Stock DES != 0.
 */
export function buildReconciliationReport(params: {
  snapshots: InventorySnapshotRow[];
  entries: InventoryCountEntryRow[];
  sites: InventorySiteRow[];
  groups: InventoryGroupRow[];
  round3Targets?: InventoryRound3TargetRow[];
  includeZeroUntouched?: boolean;
}): ReconciliationReport {
  const {
    snapshots = [],
    entries = [],
    sites = [],
    groups = [],
    round3Targets = [],
    includeZeroUntouched = false
  } = params;

  const siteMap = new Map<string, InventorySiteRow>();
  for (const s of sites) {
    siteMap.set(s.id, s);
  }

  const groupMap = new Map<string, InventoryGroupRow>();
  for (const g of groups) {
    groupMap.set(g.id, g);
  }

  const snapByKey = new Map<string, InventorySnapshotRow>();
  for (const snap of snapshots) {
    const key = normKey(snap.co_art);
    if (!key) continue;
    snapByKey.set(key, snap);
  }

  type SiteRoundAccum = {
    site_id: string;
    r1: number | null;
    r1_groups: Set<string>;
    r2: number | null;
    r2_groups: Set<string>;
    r3: number | null;
    r3_groups: Set<string>;
    locations: Set<string>;
    has_drafts: boolean;
  };

  type ArtAccum = {
    co_art: string;
    art_des: string;
    modelo: string;
    ref: string;
    co_uni: string;
    des_uni: string;
    co_lin: string;
    lin_des: string;
    co_cat: string;
    cat_des: string;
    campo7: string;
    bySite: Map<string, SiteRoundAccum>;
    propLocs: Map<string, { code: string; desc: string; count: number; sites: Set<string> }>;
    groupIds: Set<string>;
    r1Sum: number;
    r1Has: boolean;
    r2Sum: number;
    r2Has: boolean;
    r3Sum: number;
    r3Has: boolean;
    hasDrafts: boolean;
  };

  const artMap = new Map<string, ArtAccum>();
  const detailRows: ReconciliationDetailRow[] = [];

  const ensureArtAccum = (coArtRaw: string, fallback?: Partial<InventoryCountEntryRow & InventorySnapshotRow>): ArtAccum => {
    const key = normKey(coArtRaw);
    let acc = artMap.get(key);
    if (!acc) {
      const snap = snapByKey.get(key);
      acc = {
        co_art: normCode(snap?.co_art || coArtRaw),
        art_des: normCode(snap?.art_des || fallback?.art_des || coArtRaw),
        modelo: normCode(snap?.modelo || fallback?.modelo || ''),
        ref: normCode(snap?.ref || fallback?.ref || ''),
        co_uni: normCode(snap?.co_uni || fallback?.co_uni || 'UND'),
        des_uni: normCode(snap?.des_uni || fallback?.des_uni || snap?.co_uni || fallback?.co_uni || 'UND'),
        co_lin: normCode(snap?.co_lin || ''),
        lin_des: normCode(snap?.lin_des || ''),
        co_cat: normCode(snap?.co_cat || ''),
        cat_des: normCode(snap?.cat_des || ''),
        campo7: normCode(snap?.campo7 || fallback?.campo7 || ''),
        bySite: new Map(),
        propLocs: new Map(),
        groupIds: new Set(),
        r1Sum: 0,
        r1Has: false,
        r2Sum: 0,
        r2Has: false,
        r3Sum: 0,
        r3Has: false,
        hasDrafts: false
      };
      artMap.set(key, acc);
    }
    return acc;
  };

  let anyR2EntryExists = false;

  for (const entry of entries) {
    const key = normKey(entry.co_art);
    if (!key) continue;

    const acc = ensureArtAccum(entry.co_art, entry);
    const qty = Number(entry.qty || 0);
    const round = Number(entry.round_number || 1);
    const siteId = entry.site_id;
    const siteName = siteMap.get(siteId)?.name || 'Sitio';
    const groupName = groupMap.get(entry.group_id)?.name || 'Grupo';
    if (entry.group_id) acc.groupIds.add(entry.group_id);
    const locCode = normCode(entry.co_ubicacion_profit);
    const locDesc = normCode(entry.des_ubicacion_profit);

    if (entry.status !== 'confirmado') {
      acc.hasDrafts = true;
    }

    let siteAcc = acc.bySite.get(siteId);
    if (!siteAcc) {
      siteAcc = {
        site_id: siteId,
        r1: null,
        r1_groups: new Set(),
        r2: null,
        r2_groups: new Set(),
        r3: null,
        r3_groups: new Set(),
        locations: new Set(),
        has_drafts: false
      };
      acc.bySite.set(siteId, siteAcc);
    }
    if (entry.status !== 'confirmado') {
      siteAcc.has_drafts = true;
    }

    if (round === 1) {
      siteAcc.r1 = round5((siteAcc.r1 ?? 0) + qty);
      siteAcc.r1_groups.add(groupName);
      acc.r1Sum = round5(acc.r1Sum + qty);
      acc.r1Has = true;
    } else if (round === 2) {
      anyR2EntryExists = true;
      siteAcc.r2 = round5((siteAcc.r2 ?? 0) + qty);
      siteAcc.r2_groups.add(groupName);
      acc.r2Sum = round5(acc.r2Sum + qty);
      acc.r2Has = true;
    } else if (round === 3) {
      siteAcc.r3 = round5((siteAcc.r3 ?? 0) + qty);
      siteAcc.r3_groups.add(groupName);
      acc.r3Sum = round5(acc.r3Sum + qty);
      acc.r3Has = true;
    }

    if (locCode) {
      siteAcc.locations.add(locCode);
      const locKey = locCode.toUpperCase();
      let locEntry = acc.propLocs.get(locKey);
      if (!locEntry) {
        locEntry = {
          code: locCode,
          desc: locDesc || locCode,
          count: 0,
          sites: new Set()
        };
        acc.propLocs.set(locKey, locEntry);
      }
      locEntry.count += 1;
      locEntry.sites.add(siteName);
    }

    detailRows.push({
      id: entry.id,
      co_art: acc.co_art,
      art_des: acc.art_des,
      modelo: acc.modelo,
      ref: acc.ref,
      co_uni: acc.co_uni,
      des_uni: acc.des_uni,
      round_number: round,
      site_id: siteId,
      site_name: siteName,
      group_id: entry.group_id,
      group_name: groupName,
      user_id: entry.user_id,
      user_name: normCode(entry.user_name || 'Usuario'),
      co_ubicacion_profit: locCode,
      des_ubicacion_profit: locDesc,
      qty: round5(qty),
      status: entry.status,
      created_at: entry.created_at || ''
    });
  }

  // Asegurar que los targets explícitos de R3 también estén considerados aunque aún no tengan entrada R3
  const r3TargetsByArtSite = new Set<string>();
  for (const t of round3Targets) {
    const k = `${normKey(t.co_art)}::${t.site_id}`;
    r3TargetsByArtSite.add(k);
  }

  // Unir con snapshot: incluir no contados con ACT != 0 o DES != 0 (y opcionalmente catálogo completo)
  for (const snap of snapshots) {
    const key = normKey(snap.co_art);
    if (!key) continue;
    const act = Number(snap.stock_act || 0);
    const des = Number(snap.stock_des || 0);
    const hasStock = Math.abs(act) > EPS || Math.abs(des) > EPS;
    if (artMap.has(key) || hasStock || includeZeroUntouched) {
      ensureArtAccum(snap.co_art, snap);
    }
  }

  const articles: ReconciliationArticleRow[] = [];
  const round3Candidates: Round3Candidate[] = [];
  const locationProposals: ReconciliationArticleRow[] = [];

  const summary = {
    total_snapshot_skus: snapshots.length,
    skus_with_stock: 0,
    relevant_skus: 0,
    counted_r1_skus: 0,
    counted_r2_skus: 0,
    counted_r3_skus: 0,
    pending_r3_skus: 0,
    exact_skus: 0,
    explained_by_des_skus: 0,
    surplus_skus: 0,
    missing_skus: 0,
    uncounted_with_stock_skus: 0,
    location_proposal_skus: 0,
    total_stock_act: 0,
    total_stock_des: 0,
    total_stock_teorico: 0,
    total_r1_counted: 0,
    total_r2_counted: 0,
    total_final_counted: 0,
    entries_count: entries.length
  };

  // Totales globales sobre TODO el snapshot (incluyendo por las dudas si algún artículo tuvo stock)
  for (const snap of snapshots) {
    const sAct = Number(snap.stock_act || 0);
    const sDes = Number(snap.stock_des || 0);
    if (Math.abs(sAct) > EPS || Math.abs(sDes) > EPS) {
      summary.skus_with_stock += 1;
    }
    summary.total_stock_act = round5(summary.total_stock_act + sAct);
    summary.total_stock_des = round5(summary.total_stock_des + sDes);
  }
  summary.total_stock_teorico = round5(summary.total_stock_act + summary.total_stock_des);

  for (const [key, acc] of artMap.entries()) {
    const snap = snapByKey.get(key);
    const stockAct = round5(Number(snap?.stock_act || 0));
    const stockDes = round5(Number(snap?.stock_des || 0));
    const stockTeorico = round5(stockAct + stockDes);

    const c1Total = acc.r1Has ? round5(acc.r1Sum) : null;
    const c2Total = acc.r2Has ? round5(acc.r2Sum) : null;
    const c3Total = acc.r3Has ? round5(acc.r3Sum) : null;

    if (acc.r1Has) {
      summary.counted_r1_skus += 1;
      summary.total_r1_counted = round5(summary.total_r1_counted + acc.r1Sum);
    }
    if (acc.r2Has) {
      summary.counted_r2_skus += 1;
      summary.total_r2_counted = round5(summary.total_r2_counted + acc.r2Sum);
    }
    if (acc.r3Has) {
      summary.counted_r3_skus += 1;
    }

    const siteBreakdown: SiteBreakdownRow[] = [];
    let anySiteNeedsR3 = false;
    let anySitePendingR3 = false;
    let resolvedFinalSum = 0;

    // Iterar sitios con actividad para este artículo en orden del catálogo de sitios
    const orderedSiteIds = [
      ...sites.filter(s => acc.bySite.has(s.id)).map(s => s.id),
      ...[...acc.bySite.keys()].filter(id => !siteMap.has(id))
    ];

    for (const sId of orderedSiteIds) {
      const sAcc = acc.bySite.get(sId)!;
      const siteName = siteMap.get(sId)?.name || 'Sitio';
      const r1Val = sAcc.r1;
      const r2Val = sAcc.r2;
      const r3Val = sAcc.r3;

      const r1Num = r1Val ?? 0;
      const r2Num = r2Val ?? 0;
      const hasR3 = r3Val !== null;

      // Discrepancia por sitio: si hubo C1 y C2 (o si se forzó como target R3) y C1 != C2
      const explicitTarget = r3TargetsByArtSite.has(`${key}::${sId}`);
      const siteDiff = Math.abs(r1Num - r2Num) > EPS;
      const siteNeedsR3 = explicitTarget || (anyR2EntryExists ? siteDiff : false);
      const sitePendingR3 = siteNeedsR3 && !hasR3;

      if (siteNeedsR3) {
        anySiteNeedsR3 = true;
        round3Candidates.push({
          co_art: acc.co_art,
          art_des: acc.art_des,
          modelo: acc.modelo,
          ref: acc.ref,
          co_uni: acc.co_uni,
          des_uni: acc.des_uni,
          campo7: acc.campo7,
          site_id: sId,
          site_name: siteName
        });
      }
      if (sitePendingR3) {
        anySitePendingR3 = true;
      }

      let siteFinal: number | null = null;
      if (hasR3) {
        siteFinal = r3Val;
      } else if (!sitePendingR3) {
        siteFinal = r1Val !== null ? r1Num : r2Val !== null ? r2Num : 0;
      }

      if (siteFinal !== null) {
        resolvedFinalSum = round5(resolvedFinalSum + siteFinal);
      }

      siteBreakdown.push({
        site_id: sId,
        site_name: siteName,
        c1_qty: r1Val,
        c1_group: [...sAcc.r1_groups].join(', '),
        c2_qty: r2Val,
        c2_group: [...sAcc.r2_groups].join(', '),
        c3_qty: r3Val,
        c3_group: [...sAcc.r3_groups].join(', '),
        needs_round3: siteNeedsR3,
        has_round3: hasR3,
        pending_r3: sitePendingR3,
        site_final_qty: siteFinal,
        locations: [...sAcc.locations]
      });
    }

    const diffC1C2 = round5((c1Total ?? 0) - (c2Total ?? 0));
    const totalNeedsR3 = anySiteNeedsR3 || (anyR2EntryExists && Math.abs(diffC1C2) > EPS);
    const pendingR3 = anySitePendingR3;

    const anyCountRecorded = acc.r1Has || acc.r2Has || acc.r3Has;
    let finalQty: number | null = null;
    if (!anyCountRecorded) {
      finalQty = 0;
    } else if (pendingR3) {
      finalQty = null;
    } else {
      finalQty = resolvedFinalSum;
      summary.total_final_counted = round5(summary.total_final_counted + finalQty);
    }

    const r1NumTotal = c1Total ?? 0;
    const diffR1VsAct = round5(r1NumTotal - stockAct);
    const diffR1VsTotal = round5(r1NumTotal - stockTeorico);
    const diffFinalVsAct = finalQty !== null ? round5(finalQty - stockAct) : null;
    const diffFinalVsTotal = finalQty !== null ? round5(finalQty - stockTeorico) : null;

    let status: ReconciliationStatus = 'EXACTO';
    if (!anyCountRecorded) {
      if (Math.abs(stockAct) <= EPS && Math.abs(stockDes) <= EPS) {
        status = 'EXACTO';
        summary.exact_skus += 1;
      } else {
        status = 'NO_CONTADO';
        summary.uncounted_with_stock_skus += 1;
      }
    } else if (pendingR3 || finalQty === null) {
      status = 'PENDIENTE_C3';
      summary.pending_r3_skus += 1;
    } else {
      const dAct = finalQty - stockAct;
      const dTotal = finalQty - stockTeorico;
      if (Math.abs(dAct) <= EPS && Math.abs(stockDes) <= EPS) {
        status = 'EXACTO';
        summary.exact_skus += 1;
      } else if (
        stockDes > EPS &&
        (Math.abs(dTotal) <= EPS || Math.abs(dAct) <= EPS)
      ) {
        status = 'EXPLICADO_POR_DES';
        summary.explained_by_des_skus += 1;
      } else if (dAct > EPS) {
        status = 'SOBRANTE';
        summary.surplus_skus += 1;
      } else if (dAct < -EPS) {
        status = 'FALTANTE';
        summary.missing_skus += 1;
      } else {
        status = 'EXACTO';
        summary.exact_skus += 1;
      }
    }

    const currentProfitLocations = [
      normCode(snap?.co_ubicacion),
      normCode(snap?.co_ubicacion2),
      normCode(snap?.co_ubicacion3)
    ].filter(Boolean);

    const proposedLocations: ProposedLocationSummary[] = [...acc.propLocs.values()]
      .map(p => ({
        code: p.code,
        desc: p.desc,
        count: p.count,
        sites: [...p.sites].sort()
      }))
      .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));

    const currentSet = new Set(currentProfitLocations.map(c => c.toUpperCase()));
    const hasLocationProposal =
      proposedLocations.length > 0 &&
      proposedLocations.some(p => !currentSet.has(p.code.toUpperCase()));

    const row: ReconciliationArticleRow = {
      co_art: acc.co_art,
      art_des: acc.art_des,
      modelo: acc.modelo,
      ref: acc.ref,
      co_uni: acc.co_uni,
      des_uni: acc.des_uni,
      co_lin: acc.co_lin,
      lin_des: acc.lin_des,
      co_cat: acc.co_cat,
      cat_des: acc.cat_des,
      campo7: acc.campo7,
      stock_act: stockAct,
      stock_des: stockDes,
      stock_teorico: stockTeorico,
      c1_total: c1Total,
      c2_total: c2Total,
      c3_total: c3Total,
      final_qty: finalQty,
      diff_c1_c2: diffC1C2,
      diff_r1_vs_act: diffR1VsAct,
      diff_r1_vs_total: diffR1VsTotal,
      diff_final_vs_act: diffFinalVsAct,
      diff_final_vs_total: diffFinalVsTotal,
      needs_round3: totalNeedsR3,
      has_round3: acc.r3Has,
      pending_r3: pendingR3,
      has_drafts: acc.hasDrafts,
      status,
      current_profit_locations: currentProfitLocations,
      proposed_locations: proposedLocations,
      has_location_proposal: hasLocationProposal,
      counted_group_ids: [...acc.groupIds],
      site_breakdown: siteBreakdown
    };

    articles.push(row);
    if (hasLocationProposal) {
      locationProposals.push(row);
      summary.location_proposal_skus += 1;
    }
  }

  articles.sort((a, b) => a.co_art.localeCompare(b.co_art));
  detailRows.sort((a, b) => {
    const c = a.co_art.localeCompare(b.co_art);
    if (c !== 0) return c;
    return a.round_number - b.round_number || a.site_name.localeCompare(b.site_name);
  });

  summary.relevant_skus = articles.length;

  return {
    summary,
    articles,
    round3_candidates: round3Candidates,
    location_proposals: locationProposals,
    detail_rows: detailRows
  };
}

export type ReconciliationFilterMode =
  | 'all'
  | 'diffs'
  | 'missing'
  | 'surplus'
  | 'uncounted'
  | 'des_explained'
  | 'pending_c3'
  | 'exact';

export function filterReconciliationArticles(
  articles: ReconciliationArticleRow[],
  filterMode: string = 'all',
  reportMode: string = 'full',
  search: string = '',
  extraFilters?: {
    linea?: string;
    sublinea?: string;
    categoria?: string;
    ubicacion?: string;
    groupId?: string;
    siteCodeById?: Map<string, string>;
  }
): ReconciliationArticleRow[] {
  const q = search.trim().toLowerCase();
  const fLinea = String(extraFilters?.linea || '').trim().toUpperCase();
  const fSublinea = String(extraFilters?.sublinea || '').trim().toUpperCase();
  const fCategoria = String(extraFilters?.categoria || '').trim().toUpperCase();
  const fUbic = String(extraFilters?.ubicacion || '').trim().toUpperCase();
  const fGroup = String(extraFilters?.groupId || '').trim();
  const siteCodeById = extraFilters?.siteCodeById;

  return articles.filter((row) => {
    if (fLinea && String(row.co_lin || '').trim().toUpperCase() !== fLinea) {
      return false;
    }
    if (fSublinea && !String(row.co_art || '').trim().toUpperCase().startsWith(fSublinea)) {
      return false;
    }
    if (fCategoria && String(row.co_cat || '').trim().toUpperCase() !== fCategoria) {
      return false;
    }
    if (fGroup && !(row.counted_group_ids || []).includes(fGroup)) {
      return false;
    }
    if (fUbic) {
      const codes = new Set<string>();
      for (const c of row.current_profit_locations || []) {
        const nc = String(c || '').trim().toUpperCase();
        if (nc) codes.add(nc);
      }
      for (const p of row.proposed_locations || []) {
        const nc = String(p?.code || '').trim().toUpperCase();
        if (nc) codes.add(nc);
      }
      for (const s of row.site_breakdown || []) {
        for (const c of s.locations || []) {
          const nc = String(c || '').trim().toUpperCase();
          if (nc) codes.add(nc);
        }
        const sc = siteCodeById?.get(s.site_id);
        if (sc) codes.add(sc.trim().toUpperCase());
      }
      if (fUbic === '__NONE__') {
        if (codes.size > 0) return false;
      } else if (!codes.has(fUbic)) {
        return false;
      }
    }
    if (q) {
      const haystack = `${row.co_art} ${row.art_des} ${row.modelo} ${row.ref} ${row.lin_des} ${row.cat_des}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    if (reportMode === 'r1_vs_sys') {
      if (filterMode === 'diffs') {
        return Math.abs(row.diff_r1_vs_act) > EPS || Math.abs(row.diff_r1_vs_total) > EPS;
      }
      if (filterMode === 'missing') return row.diff_r1_vs_act < -EPS;
      if (filterMode === 'surplus') return row.diff_r1_vs_act > EPS;
      if (filterMode === 'uncounted') return row.c1_total === null && (Math.abs(row.stock_act) > EPS || Math.abs(row.stock_des) > EPS);
      if (filterMode === 'des_explained') {
        return row.stock_des > EPS && (Math.abs(row.diff_r1_vs_act) <= EPS || Math.abs(row.diff_r1_vs_total) <= EPS);
      }
      if (filterMode === 'exact') {
        return Math.abs(row.diff_r1_vs_act) <= EPS && Math.abs(row.stock_des) <= EPS;
      }
      return true;
    }

    if (reportMode === 'r1_r2_vs_sys') {
      if (filterMode === 'diffs' || filterMode === 'pending_c3') {
        return row.needs_round3 || Math.abs(row.diff_c1_c2) > EPS || row.status !== 'EXACTO';
      }
    }

    switch (filterMode) {
      case 'diffs':
        return row.status !== 'EXACTO';
      case 'missing':
        return row.status === 'FALTANTE';
      case 'surplus':
        return row.status === 'SOBRANTE';
      case 'uncounted':
        return row.status === 'NO_CONTADO';
      case 'des_explained':
        return row.status === 'EXPLICADO_POR_DES';
      case 'pending_c3':
        return row.status === 'PENDIENTE_C3' || row.pending_r3;
      case 'exact':
        return row.status === 'EXACTO';
      default:
        return true;
    }
  });
}

export async function loadSessionReconciliation(
  supabaseAdmin: any,
  sessionId: string,
  includeZeroUntouched = false
) {
  const [
    { data: sitesData, error: sitesErr },
    { data: groupsData, error: groupsErr },
    { data: r3Data, error: r3Err },
    snapshots,
    entries
  ] = await Promise.all([
    supabaseAdmin
      .from('inventory_sites')
      .select('id, name, code, sort_order, active')
      .eq('session_id', sessionId)
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true }),
    supabaseAdmin
      .from('inventory_groups')
      .select('id, name, description, is_round3_group')
      .eq('session_id', sessionId)
      .order('name', { ascending: true }),
    supabaseAdmin
      .from('inventory_round3_targets')
      .select('id, co_art, site_id, status')
      .eq('session_id', sessionId),
    fetchAllRows<InventorySnapshotRow>((from, to) =>
      supabaseAdmin
        .from('inventory_system_snapshots')
        .select('co_art, art_des, modelo, ref, co_uni, des_uni, co_lin, lin_des, co_cat, cat_des, campo7, stock_act, stock_des, co_ubicacion, co_ubicacion2, co_ubicacion3')
        .eq('session_id', sessionId)
        .order('co_art', { ascending: true })
        .range(from, to)
    ),
    fetchAllRows<InventoryCountEntryRow>((from, to) =>
      supabaseAdmin
        .from('inventory_count_entries')
        .select('id, session_id, assignment_id, round_number, site_id, group_id, co_art, art_des, modelo, ref, co_uni, des_uni, campo7, qty, co_ubicacion_profit, des_ubicacion_profit, user_id, user_name, status, notes, created_at')
        .eq('session_id', sessionId)
        .order('created_at', { ascending: true })
        .range(from, to)
    )
  ]);

  if (sitesErr) throw new Error(sitesErr.message);
  if (groupsErr) throw new Error(groupsErr.message);
  if (r3Err) throw new Error(r3Err.message);

  const sites = (sitesData || []) as InventorySiteRow[];
  const groups = (groupsData || []) as InventoryGroupRow[];
  const round3Targets = (r3Data || []) as InventoryRound3TargetRow[];

  const report = buildReconciliationReport({
    snapshots,
    entries,
    sites,
    groups,
    round3Targets,
    includeZeroUntouched
  });

  return {
    sites,
    groups,
    round3Targets,
    snapshots,
    entries,
    report
  };
}

