<script lang="ts">
    import dayjs from "dayjs";
    import "dayjs/locale/es";
    import { onMount } from "svelte";
    import { estimateRowWeight, paginatePrintItems } from "$lib/utils/printPagination";
    import type { PageData } from "./$types";

    dayjs.locale("es");

    let { data }: { data: PageData } = $props();
    const { adjustment, branch, settings } = data;

    const logoUrl = branch?.logo_url || settings?.app_logo_url;
    const allItems = Array.isArray(adjustment?.renglones) ? adjustment.renglones : [];

    const isUSD =
        String(adjustment?.co_mone || "").toUpperCase().includes("US") ||
        String(adjustment?.co_mone || "").includes("$");
    const currSym = isUSD ? "$" : "Bs.";
    const tasaRef = Number(adjustment?.tasa || 1) > 0 ? Number(adjustment.tasa) : 1;

    function isSalidaRow(r: any): boolean {
        return String(r?.tipo_trans ?? (r?.co_tipo === "02" ? "1" : "0")) === "1";
    }

    const hasEntradas = allItems.some((r: any) => !isSalidaRow(r));
    const hasSalidas = allItems.some((r: any) => isSalidaRow(r));

    const typeSummary = (() => {
        if (hasEntradas && hasSalidas) return { label: "MIXTO (ENT / SAL)", badgeClass: "status-pending" };
        if (hasSalidas) return { label: "SALIDA", badgeClass: "status-void" };
        return { label: "ENTRADA", badgeClass: "status-confirmed" };
    })();

    const statusInfo = adjustment?.anulado
        ? { label: "ANULADO", badgeClass: "status-void" }
        : { label: "PROCESADO", badgeClass: "status-confirmed" };

    const displayEmission = adjustment?.fe_us_in || adjustment?.fecha;

    const totalEntradas = allItems.reduce(
        (acc: number, it: any) => acc + (!isSalidaRow(it) ? Number(it?.total_art || 0) : 0),
        0,
    );
    const totalSalidas = allItems.reduce(
        (acc: number, it: any) => acc + (isSalidaRow(it) ? Number(it?.total_art || 0) : 0),
        0,
    );
    const totalCosto = allItems.reduce(
        (acc: number, it: any) =>
            acc + Number(it?.total_art || 0) * Number(it?.cost_unit || 0),
        0,
    );

    const almacenesUnicos = Array.from(
        new Set(
            allItems
                .map((it: any) =>
                    it?.des_alma
                        ? `${it.des_alma} (${it.co_alma})`
                        : it?.co_alma || "",
                )
                .filter(Boolean),
        ),
    );

    const userInDisplay = adjustment?.user_in_name
        ? `${adjustment.user_in_name} (${adjustment.co_us_in})`
        : adjustment?.co_us_in || "---";
    const userMoDisplay = adjustment?.co_us_mo
        ? adjustment?.user_mo_name
            ? `${adjustment.user_mo_name} (${adjustment.co_us_mo})`
            : adjustment.co_us_mo
        : "---";

    const motivoDisplay = adjustment?.motivo_glo || adjustment?.motivo || "---";

    function formatNumber(val: number | string, decimals = 2) {
        return Number(val || 0).toLocaleString("de-DE", {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
        });
    }

    // --- PAGINACIÓN INTELIGENTE CALIBRADA ---
    const pages = paginatePrintItems(allItems, {
        capacityWithTotals: 30,
        capacityWithoutTotals: 40,
        minItemsOnLastPage: 2,
        getWeight: (item: any) =>
            estimateRowWeight({
                text: item?.art_des || "",
                charsPerLine: 48,
            }),
    });

    onMount(() => {
        window.scrollTo(0, 0);
    });
</script>

<svelte:head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>
        Ajuste {adjustment?.ajue_num || ""} - {branch?.business_name || branch?.name || "GalpeApp"}
    </title>
</svelte:head>

<!-- ACCIONES FLOTANTES (NO IMPRESO) -->
<div
    class="no-print fixed bottom-6 left-4 right-4 md:left-auto md:right-8 flex flex-col md:flex-row gap-3 pointer-events-auto z-[99999] select-none touch-manipulation"
>
    <button
        onclick={() => {
            window.focus();
            window.print();
        }}
        class="w-full md:w-auto justify-center bg-blue-600 text-white px-10 py-5 rounded-2xl font-black shadow-2xl shadow-blue-600/40 hover:bg-blue-500 transition-all active:scale-95 flex items-center gap-3 cursor-pointer"
    >
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="3"
            stroke-linecap="round"
            stroke-linejoin="round"
        >
            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
            <rect width="12" height="8" x="6" y="14" rx="1" />
            <path d="M6 8V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4" />
        </svg>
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
                <!-- HEADER FISCAL / EMPRESA -->
                <div class="header-section">
                    <div class="brand-info">
                        {#if logoUrl}
                            <img src={logoUrl} alt="Logo" class="logo-img" />
                        {/if}
                        <div class="company-details">
                            <h1 class="business-name">
                                {branch?.business_name || branch?.name || "EMPRESA"}
                            </h1>
                            <p class="fiscal-id">RIF: {branch?.rif || "---"}</p>
                            <p class="address">{branch?.address || ""}</p>
                        </div>
                    </div>

                    <div class="doc-info">
                        <div class="doc-badge">
                            <span class="label">Ajuste de Inventario N°</span>
                            <span class="number text-red-600">{adjustment?.ajue_num || "---"}</span>
                        </div>
                        <div class="dates mt-2">
                            <p>
                                Emisión: <strong>{displayEmission ? dayjs(displayEmission).format("DD/MM/YYYY hh:mm A") : "---"}</strong>
                            </p>
                            <p class="currency-line uppercase">
                                Tipo:
                                <span class="status-pill {typeSummary.badgeClass}">
                                    {typeSummary.label}
                                </span>
                                Estado:
                                <span class="status-pill {statusInfo.badgeClass}">
                                    {statusInfo.label}
                                </span>
                            </p>
                        </div>
                    </div>
                </div>

                <!-- DETALLES DEL AJUSTE -->
                <div class="info-grid">
                    <div class="box-panel">
                        <h3 class="section-title">Información del Ajuste</h3>
                        <div class="info-row">
                            <span class="label">Sucursal:</span>
                            <span class="val">{branch?.name || "---"}</span>
                        </div>
                        <div class="info-row">
                            <span class="label">Almacén(es):</span>
                            <span class="val">{almacenesUnicos.length > 0 ? almacenesUnicos.join(", ") : "---"}</span>
                        </div>
                        <div class="info-row">
                            <span class="label">Motivo:</span>
                            <span class="val">{motivoDisplay}</span>
                        </div>
                    </div>

                    <div class="box-panel">
                        <h3 class="section-title">Datos del Documento</h3>
                        <div class="info-row">
                            <span class="label">Moneda / Tasa:</span>
                            <span class="val">{adjustment?.co_mone || "USD"} ({formatNumber(tasaRef)})</span>
                        </div>
                        <div class="info-row">
                            <span class="label">Emitido por:</span>
                            <span class="val">{userInDisplay}</span>
                        </div>
                        <div class="info-row">
                            <span class="label">Modificado por:</span>
                            <span class="val">{userMoDisplay}</span>
                        </div>
                    </div>
                </div>

                <!-- TABLA DE RENGLONES -->
                <div class="table-container">
                    <table class="items-table">
                        <thead>
                            <tr>
                                <th class="col-reng">#</th>
                                <th class="col-code">Código</th>
                                <th class="col-desc">Artículo</th>
                                <th class="col-type">Tipo</th>
                                <th class="col-alm">Alm.</th>
                                <th class="col-qty">Cant.</th>
                                <th class="col-uni">Uni.</th>
                                <th class="col-price">Costo ({currSym})</th>
                                <th class="col-total">Total ({currSym})</th>
                            </tr>
                        </thead>
                        <tbody>
                            {#each page.items as item, idx}
                                {@const isSal = isSalidaRow(item)}
                                {@const qty = Number(item?.total_art || 0)}
                                {@const cost = Number(item?.cost_unit || 0)}
                                {@const rowTotal = qty * cost}
                                <tr>
                                    <td class="font-mono">{page.startIndex + idx + 1}</td>
                                    <td class="font-mono">{item?.co_art || "---"}</td>
                                    <td class="font-bold uppercase text-left">{item?.art_des || "---"}</td>
                                    <td class="font-black uppercase {isSal ? 'text-sal' : 'text-ent'}">
                                        {isSal ? "SAL" : "ENT"}
                                    </td>
                                    <td class="font-mono">{item?.co_alma || "---"}</td>
                                    <td class="font-mono font-bold {isSal ? 'text-sal' : 'text-ent'}">
                                        {isSal ? "-" : "+"}{formatNumber(qty, 2)}
                                    </td>
                                    <td class="font-black uppercase">{item?.des_uni || item?.co_uni || "UND"}</td>
                                    <td class="text-right font-mono">{formatNumber(cost, 2)}</td>
                                    <td class="text-right font-mono font-bold">{formatNumber(rowTotal, 2)}</td>
                                </tr>
                            {/each}
                            {#if page.emptyRowsCount > 0}
                                {#each Array(page.emptyRowsCount) as _}
                                    <tr class="empty-row"><td colspan="9">&nbsp;</td></tr>
                                {/each}
                            {/if}
                        </tbody>
                    </table>
                    {#if !page.showTotals}
                        <p class="continue-msg">CONTINÚA EN LA SIGUIENTE PÁGINA...</p>
                    {/if}
                </div>

                {#if page.showTotals}
                    <div class="footer-block mt-auto">
                        <div class="footer-grid">
                            <div class="remarks-col">
                                <h4 class="section-title">Observaciones / Motivo Global</h4>
                                <div class="remarks-content">
                                    {motivoDisplay}
                                </div>
                                <div class="disclaimer">
                                    <p>* Documento de control interno de ajuste de inventario de la sucursal {branch?.name || "---"}.</p>
                                </div>
                                <div class="signatures-grid">
                                    <div class="sig-box">
                                        <div class="sig-line"></div>
                                        <span>Elaborado por</span>
                                    </div>
                                    <div class="sig-box">
                                        <div class="sig-line"></div>
                                        <span>Verificado (Almacén)</span>
                                    </div>
                                    <div class="sig-box">
                                        <div class="sig-line"></div>
                                        <span>Autorizado por</span>
                                    </div>
                                </div>
                            </div>

                            <div class="totals-box">
                                <div class="total-row">
                                    <span>Renglones</span>
                                    <span class="font-mono font-bold">{allItems.length}</span>
                                </div>
                                {#if totalEntradas > 0}
                                    <div class="total-row">
                                        <span>Unid. Entrada</span>
                                        <span class="font-mono font-bold text-ent">+{formatNumber(totalEntradas, 2)}</span>
                                    </div>
                                {/if}
                                {#if totalSalidas > 0}
                                    <div class="total-row">
                                        <span>Unid. Salida</span>
                                        <span class="font-mono font-bold text-sal">-{formatNumber(totalSalidas, 2)}</span>
                                    </div>
                                {/if}
                                <div class="grand-total-outline">
                                    <div class="bs-total">
                                        <span class="label">Costo Total ({adjustment?.co_mone || "USD"})</span>
                                        <span class="val font-mono">{currSym} {formatNumber(totalCosto, 2)}</span>
                                    </div>
                                    {#if isUSD && tasaRef > 1}
                                        <div class="usd-reference font-mono">
                                            Ref. Bs.: {formatNumber(totalCosto * tasaRef, 2)}
                                        </div>
                                    {/if}
                                </div>
                            </div>
                        </div>
                    </div>
                {/if}

                <div class="page-number">
                    Página {i + 1} de {pages.length}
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
        gap: 30px;
        align-items: center;
        width: 100%;
        padding-bottom: 5rem;
    }

    .page-sheet {
        background: #fff;
        width: 21.59cm;
        height: 27.94cm;
        max-height: 27.94cm;
        padding: 0.6cm 0.8cm 0.8cm 0.8cm;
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
        padding-bottom: 6px;
        margin-bottom: 6px;
    }

    .brand-info {
        display: flex;
        gap: 12px;
        max-width: 62%;
        align-items: center;
    }
    .logo-img {
        max-width: 96px;
        width: auto;
        object-fit: contain;
    }
    .company-details {
        display: flex;
        flex-direction: column;
    }
    .business-name {
        font-size: 15px;
        font-weight: 900;
        margin: 0 0 2px 0;
        text-transform: uppercase;
        color: #000;
        line-height: 1.15;
    }
    .fiscal-id {
        font-size: 11.5px;
        font-weight: 700;
        margin: 0;
        color: #1e293b;
    }
    .address {
        font-size: 10.5px;
        margin: 1px 0;
        color: #334155;
        line-height: 1.25;
    }

    .doc-info {
        text-align: right;
    }
    .doc-badge {
        border: 2px solid #000;
        padding: 4px 10px;
        border-radius: 6px;
        display: flex;
        flex-direction: column;
        align-items: center;
        background: #fff;
    }
    .doc-badge .label {
        font-size: 8px;
        font-weight: 800;
        text-transform: uppercase;
        color: #475569;
        letter-spacing: 0.5px;
    }
    .doc-badge .number {
        font-size: 17px;
        font-weight: 900;
        color: #dc2626 !important;
        letter-spacing: 0.5px;
        line-height: 1.15;
    }
    .dates {
        font-size: 9.5px;
        color: #334155;
        line-height: 1.35;
        margin-top: 4px;
    }
    .dates p {
        margin: 1px 0;
    }
    .currency-line {
        font-size: 9px;
        color: #1e293b;
        margin-top: 2px;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 4px;
    }
    .status-pill {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 4px;
        font-size: 8px;
        font-weight: 900;
        border: 1px solid #94a3b8;
    }
    .status-confirmed {
        background: #dcfce7;
        color: #166534;
        border-color: #16a34a;
    }
    .status-pending {
        background: #fef3c7;
        color: #92400e;
        border-color: #d97706;
    }
    .status-void {
        background: #fee2e2;
        color: #991b1b;
        border-color: #dc2626;
    }

    .info-grid {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 10px;
        margin-bottom: 6px;
        width: 100%;
        box-sizing: border-box;
    }
    .section-title {
        font-size: 9.5px;
        font-weight: 900;
        text-transform: uppercase;
        border-bottom: 1.5px solid #cbd5e1;
        padding-bottom: 3px;
        margin-bottom: 4px;
        color: #0f172a;
        letter-spacing: 0.3px;
    }
    .box-panel {
        background: #f8fafc;
        padding: 7px 10px;
        border-radius: 5px;
        border: 1px solid #cbd5e1;
        min-width: 0;
        overflow: hidden;
        word-break: break-word;
    }
    .info-row {
        display: flex;
        gap: 6px;
        font-size: 9px;
        margin-bottom: 3px;
        align-items: flex-start;
        line-height: 1.3;
    }
    .info-row .label {
        font-weight: 700;
        color: #475569;
        width: 92px;
        flex-shrink: 0;
    }
    .info-row .val {
        font-weight: 800;
        text-transform: uppercase;
        color: #000;
        flex: 1;
        min-width: 0;
        word-break: break-word;
    }

    .table-container {
        flex: 1;
        margin-bottom: 6px;
    }
    .items-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 8.5px;
    }
    .items-table th {
        background: #f1f5f9;
        border: 1px solid #000;
        padding: 3.5px 4px;
        text-transform: uppercase;
        font-weight: 900;
        font-size: 8.5px;
        color: #0f172a;
    }
    .items-table td {
        border: 1px solid #cbd5e1;
        padding: 2.5px 5px;
        text-align: center;
        height: 15px;
        color: #000;
    }
    .items-table .empty-row td {
        border-left: 1px solid #cbd5e1;
        border-right: 1px solid #cbd5e1;
        border-bottom: none;
        border-top: none;
    }
    .text-left {
        text-align: left !important;
    }
    .text-right {
        text-align: right !important;
    }
    .text-ent {
        color: #166534 !important;
    }
    .text-sal {
        color: #991b1b !important;
    }
    .font-mono {
        font-family: monospace;
    }
    .col-reng {
        width: 4%;
    }
    .col-code {
        width: 13%;
    }
    .col-desc {
        width: 32%;
    }
    .col-type {
        width: 6%;
    }
    .col-alm {
        width: 7%;
    }
    .col-qty {
        width: 9%;
    }
    .col-uni {
        width: 8%;
    }
    .col-price {
        width: 10%;
    }
    .col-total {
        width: 11%;
    }

    .continue-msg {
        font-size: 8px;
        font-weight: bold;
        text-align: right;
        color: #64748b;
        margin-top: 3px;
        font-style: italic;
    }

    .footer-grid {
        display: grid;
        grid-template-columns: 1fr 220px;
        gap: 14px;
        align-items: start;
    }
    .remarks-content {
        font-size: 9.5px;
        font-weight: 600;
        background: #f8fafc;
        padding: 6px 8px;
        border: 1px solid #cbd5e1;
        border-radius: 4px;
        min-height: 20px;
        text-transform: uppercase;
        color: #0f172a;
        line-height: 1.35;
    }
    .disclaimer {
        font-size: 8.5px;
        color: #475569;
        line-height: 1.35;
        margin-top: 4px;
    }
    .disclaimer p {
        margin: 1px 0;
    }
    .signatures-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 14px;
        margin-top: 18px;
    }
    .sig-box {
        text-align: center;
        font-size: 8px;
        font-weight: 800;
        text-transform: uppercase;
        color: #334155;
    }
    .sig-line {
        border-top: 1px solid #0f172a;
        margin-bottom: 3px;
    }

    .totals-box {
        border: 2px solid #000;
        border-radius: 6px;
        overflow: hidden;
        background: #fff;
    }
    .total-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 6px;
        white-space: nowrap;
        padding: 3.5px 8px;
        border-bottom: 1px solid #e2e8f0;
        font-size: 9.5px;
        font-weight: 700;
        color: #1e293b;
    }
    .grand-total-outline {
        padding: 5px 8px;
        text-align: right;
        border-top: 2px solid #000;
        background: #f8fafc;
    }
    .bs-total {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
    }
    .bs-total .label {
        font-size: 8.5px;
        font-weight: 900;
        text-transform: uppercase;
        color: #475569;
        letter-spacing: 0.4px;
    }
    .bs-total .val {
        font-size: 16px;
        font-weight: 900;
        color: #000;
        line-height: 1.15;
    }
    .usd-reference {
        font-size: 8.5px;
        font-weight: 700;
        color: #475569;
        margin-top: 2px;
    }

    .page-number {
        position: absolute;
        bottom: 0.35cm;
        left: 0;
        right: 0;
        text-align: center;
        font-size: 9px;
        font-weight: 700;
        color: #475569;
    }

    @media print {
        :global(html, body) {
            background: #fff !important;
        }
        .no-print {
            display: none !important;
        }
        .report-wrapper {
            gap: 0 !important;
            padding: 0 !important;
        }
        .page-sheet {
            box-shadow: none !important;
            margin: 0 !important;
            page-break-after: always;
            break-after: page;
        }
        .page-sheet:last-child {
            page-break-after: auto;
            break-after: auto;
        }
    }
</style>
