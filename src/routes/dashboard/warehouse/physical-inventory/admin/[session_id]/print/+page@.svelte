<script lang="ts">
  import dayjs from "dayjs";
  import "dayjs/locale/es";
  import { onMount } from "svelte";
  import type { PageData } from "./$types";

  dayjs.locale("es");

  let { data }: { data: PageData } = $props();
  const { session, branch, settings, summary, rows, reportMode, filterMode } = data;

  const logoUrl = branch?.logo_url || settings?.app_logo_url;

  const reportTitle =
    reportMode === "r1_vs_sys"
      ? "REPORTE DE 1ER CONTEO VS SISTEMA"
      : reportMode === "r1_r2_vs_sys"
        ? "REPORTE DE 1ER Y 2DO CONTEO VS SISTEMA"
        : "REPORTE CONSOLIDADO DE TOMA FÍSICA VS SISTEMA";

  function formatNum(val: number | string | null | undefined, decimals = 2): string {
    if (val === null || val === undefined || val === "") return "---";
    return Number(val).toLocaleString("de-DE", {
      minimumFractionDigits: 0,
      maximumFractionDigits: decimals,
    });
  }

  function statusLabel(st: string): string {
    switch (st) {
      case "EXACTO":
        return "EXACTO";
      case "EXPLICADO_POR_DES":
        return "EXPLIC. DES";
      case "SOBRANTE":
        return "SOBRANTE";
      case "FALTANTE":
        return "FALTANTE";
      case "NO_CONTADO":
        return "NO CONTADO";
      case "PENDIENTE_C3":
        return "PEND. C3";
      default:
        return st;
    }
  }

  // Paginación Carta Horizontal (Landscape)
  const ROWS_PER_PAGE = 26;
  const ROWS_LAST_PAGE = 22;

  function paginate(all: any[]) {
    const pages: Array<{ items: any[]; startIndex: number; showTotals: boolean }> = [];
    if (all.length === 0) {
      return [{ items: [], startIndex: 0, showTotals: true }];
    }

    let offset = 0;
    while (offset < all.length) {
      const remaining = all.length - offset;
      if (remaining <= ROWS_LAST_PAGE) {
        pages.push({
          items: all.slice(offset),
          startIndex: offset,
          showTotals: true,
        });
        break;
      }
      const chunk = all.slice(offset, offset + ROWS_PER_PAGE);
      pages.push({
        items: chunk,
        startIndex: offset,
        showTotals: false,
      });
      offset += chunk.length;
    }

    if (pages.length > 0 && !pages[pages.length - 1].showTotals) {
      pages.push({ items: [], startIndex: offset, showTotals: true });
    }

    return pages;
  }

  const pages = paginate(rows);

  onMount(() => {
    window.scrollTo(0, 0);
  });
</script>

<svelte:head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{data.title}</title>
</svelte:head>

<div class="no-print fixed bottom-6 left-4 right-4 md:left-auto md:right-8 flex flex-col md:flex-row gap-3 pointer-events-auto z-[99999] select-none">
  <button
    onclick={() => {
      window.focus();
      window.print();
    }}
    class="w-full md:w-auto justify-center bg-blue-600 text-white px-10 py-5 rounded-2xl font-black shadow-2xl shadow-blue-600/40 hover:bg-blue-500 transition-all active:scale-95 flex items-center gap-3 cursor-pointer"
  >
    IMPRIMIR / PDF
  </button>
  <button
    onclick={() => window.close()}
    class="w-full md:w-auto text-center bg-gray-800/80 backdrop-blur-md text-white px-10 py-5 rounded-2xl font-black shadow-xl hover:bg-gray-700 transition-all active:scale-95 cursor-pointer"
  >
    CERRAR
  </button>
</div>

<div class="report-wrapper pb-20 pt-10">
  {#each pages as page, i}
    <div class="page-sheet">
      <div class="print-container">
        <div class="header-section">
          <div class="brand-info">
            {#if logoUrl}
              <img src={logoUrl} alt="Logo" class="logo-img" />
            {/if}
            <div>
              <h1 class="business-name">{branch?.business_name || branch?.name || session.branch_name}</h1>
              <p class="fiscal-id">RIF: {branch?.rif || "---"} · Almacén: {session.des_alma || session.co_alma} ({session.co_alma})</p>
              <p class="address">{reportTitle} — Filtro: {filterMode.toUpperCase()}</p>
            </div>
          </div>

          <div class="doc-info">
            <div class="doc-badge">
              <span class="label">Jornada Toma Física</span>
              <span class="number">{session.name}</span>
            </div>
            <div class="dates">
              <p>Foto Sistema: <strong>{dayjs(session.snapshot_taken_at).format("DD/MM/YYYY hh:mm A")}</strong></p>
              <p>Impresión: <strong>{dayjs().format("DD/MM/YYYY hh:mm A")}</strong></p>
            </div>
          </div>
        </div>

        <div class="table-container">
          <table class="items-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Código</th>
                <th>Descripción</th>
                <th>Und</th>
                <th>ACT</th>
                <th>DES</th>
                <th>ACT+DES</th>
                <th>C1</th>
                {#if reportMode !== "r1_vs_sys"}
                  <th>C2</th>
                {/if}
                {#if reportMode === "full"}
                  <th>C3</th>
                  <th>Real</th>
                  <th>Dif. ACT</th>
                  <th>Dif. Total</th>
                {:else}
                  <th>Dif C1-ACT</th>
                  <th>Dif C1-Tot</th>
                {/if}
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {#each page.items as row, idx}
                <tr>
                  <td class="font-mono">{page.startIndex + idx + 1}</td>
                  <td class="font-mono font-bold text-left">{row.co_art}</td>
                  <td class="text-left font-bold truncate-cell">{row.art_des}</td>
                  <td>{row.des_uni || row.co_uni}</td>
                  <td class="text-right font-mono">{formatNum(row.stock_act)}</td>
                  <td class="text-right font-mono">{formatNum(row.stock_des)}</td>
                  <td class="text-right font-mono font-bold">{formatNum(row.stock_teorico)}</td>
                  <td class="text-right font-mono">{row.c1_total !== null ? formatNum(row.c1_total) : "---"}</td>
                  {#if reportMode !== "r1_vs_sys"}
                    <td class="text-right font-mono">{row.c2_total !== null ? formatNum(row.c2_total) : "---"}</td>
                  {/if}
                  {#if reportMode === "full"}
                    <td class="text-right font-mono">{row.c3_total !== null ? formatNum(row.c3_total) : "---"}</td>
                    <td class="text-right font-mono font-bold">{row.final_qty !== null ? formatNum(row.final_qty) : "PEND"}</td>
                    <td class="text-right font-mono font-bold">{formatNum(row.diff_final_vs_act)}</td>
                    <td class="text-right font-mono">{formatNum(row.diff_final_vs_total)}</td>
                  {:else}
                    <td class="text-right font-mono font-bold">{formatNum(row.diff_r1_vs_act)}</td>
                    <td class="text-right font-mono">{formatNum(row.diff_r1_vs_total)}</td>
                  {/if}
                  <td class="font-bold">{statusLabel(row.status)}</td>
                </tr>
              {/each}
            </tbody>
          </table>

          {#if !page.showTotals}
            <p class="continue-msg">CONTINÚA EN LA SIGUIENTE PÁGINA...</p>
          {/if}
        </div>

        {#if page.showTotals}
          <div class="summary-bar">
            <span>Artículos listados: <strong>{rows.length}</strong></span>
            <span>Exactos: <strong>{summary.exact_skus}</strong></span>
            <span>Explic. DES: <strong>{summary.explained_by_des_skus}</strong></span>
            <span>Sobrantes: <strong>{summary.surplus_skus}</strong></span>
            <span>Faltantes: <strong>{summary.missing_skus}</strong></span>
            <span>No Contados: <strong>{summary.uncounted_with_stock_skus}</strong></span>
            <span>Pend. C3: <strong>{summary.pending_r3_skus}</strong></span>
          </div>
          <div class="signatures-row">
            <div><div class="sig-line"></div><span>Responsable Almacén</span></div>
            <div><div class="sig-line"></div><span>Supervisor Toma Física</span></div>
            <div><div class="sig-line"></div><span>Gerencia / Auditoría</span></div>
          </div>
        {/if}

        <div class="page-footer">
          <span>Página {i + 1} de {pages.length}</span>
        </div>
      </div>
    </div>
  {/each}
</div>

<style>
  :global(html, body) {
    margin: 0 !important;
    padding: 0 !important;
    background: #ced4da !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    color: #000;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
    overflow: auto !important;
  }

  .report-wrapper {
    display: flex;
    flex-direction: column;
    gap: 24px;
    align-items: center;
    width: 100%;
    padding-bottom: 5rem;
  }

  .page-sheet {
    background: #fff;
    width: 27.94cm;
    height: 21.59cm;
    max-height: 21.59cm;
    padding: 0.5cm 0.7cm 0.7cm 0.7cm;
    box-sizing: border-box;
    box-shadow: 0 15px 50px rgba(0, 0, 0, 0.3);
    display: flex;
    flex-direction: column;
    position: relative;
    flex-shrink: 0;
    overflow: hidden;
  }

  .print-container {
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  .header-section {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    border-bottom: 2px solid #000;
    padding-bottom: 5px;
    margin-bottom: 6px;
  }

  .brand-info {
    display: flex;
    gap: 10px;
    align-items: center;
    max-width: 65%;
  }
  .logo-img {
    max-width: 80px;
    object-fit: contain;
  }
  .business-name {
    font-size: 14px;
    font-weight: 900;
    margin: 0;
    text-transform: uppercase;
  }
  .fiscal-id,
  .address {
    font-size: 10px;
    margin: 1px 0;
    color: #1e293b;
    font-weight: 700;
  }

  .doc-info {
    text-align: right;
  }
  .doc-badge {
    border: 2px solid #000;
    padding: 3px 10px;
    border-radius: 5px;
    display: inline-flex;
    flex-direction: column;
    align-items: center;
  }
  .doc-badge .label {
    font-size: 8px;
    font-weight: 800;
    text-transform: uppercase;
    color: #475569;
  }
  .doc-badge .number {
    font-size: 13px;
    font-weight: 900;
    color: #0f172a;
  }
  .dates {
    font-size: 9px;
    color: #334155;
    margin-top: 3px;
  }
  .dates p {
    margin: 0;
  }

  .table-container {
    flex: 1;
  }
  .items-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 8px;
  }
  .items-table th {
    background: #f1f5f9;
    border: 1px solid #000;
    padding: 3px 4px;
    text-transform: uppercase;
    font-weight: 900;
    font-size: 8px;
  }
  .items-table td {
    border: 1px solid #cbd5e1;
    padding: 2px 4px;
    text-align: center;
    height: 15px;
  }
  .truncate-cell {
    max-width: 240px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .text-left {
    text-align: left !important;
  }
  .text-right {
    text-align: right !important;
  }
  .font-mono {
    font-family: monospace;
  }
  .continue-msg {
    font-size: 8px;
    font-weight: bold;
    text-align: right;
    color: #64748b;
    font-style: italic;
    margin-top: 4px;
  }

  .summary-bar {
    display: flex;
    justify-content: space-between;
    padding: 5px 8px;
    background: #f8fafc;
    border: 1px solid #000;
    border-radius: 4px;
    font-size: 9px;
    margin-bottom: 14px;
  }
  .signatures-row {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 24px;
    text-align: center;
    font-size: 8.5px;
    font-weight: 800;
    text-transform: uppercase;
    margin-bottom: 10px;
  }
  .sig-line {
    border-top: 1px solid #0f172a;
    margin-bottom: 3px;
  }

  .page-footer {
    position: absolute;
    bottom: 0.25cm;
    left: 0;
    right: 0;
    text-align: center;
    font-size: 8.5px;
    font-weight: 800;
    color: #64748b;
  }

  @media print {
    :global(html, body) {
      background: #fff !important;
      overflow: hidden !important;
    }
    .report-wrapper {
      gap: 0;
      padding: 0;
    }
    .page-sheet {
      box-shadow: none !important;
      margin: 0 !important;
      break-after: page;
      page-break-after: always;
    }
    .no-print {
      display: none !important;
    }
    @page {
      size: letter landscape;
      margin: 0;
    }
  }
</style>

