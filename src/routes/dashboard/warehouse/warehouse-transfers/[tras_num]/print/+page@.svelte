<script lang="ts">
    import dayjs from "dayjs";
    import "dayjs/locale/es";
    import { onMount } from "svelte";
    import type { PageData } from "./$types";

    dayjs.locale("es");

    let { data }: { data: PageData } = $props();
    const { transfer, branch, settings } = data;

    const logoUrl = branch?.logo_url || settings?.app_logo_url;
    const allItems = Array.isArray(transfer?.renglones) ? transfer.renglones : [];

    const isUSD =
        String(transfer?.co_mone || "").toUpperCase().includes("US") ||
        String(transfer?.co_mone || "").includes("$");
    const currSym = isUSD ? "$" : "Bs.";
    const tasaRef = Number(transfer?.tasa || 1) > 0 ? Number(transfer.tasa) : 1;

    const statusInfo = (() => {
        if (transfer?.anulado) {
            return { label: "ANULADO", badgeClass: "status-void" };
        }
        if (transfer?.confirma) {
            return { label: "CONFIRMADO", badgeClass: "status-confirmed" };
        }
        return { label: "EN TRÁNSITO", badgeClass: "status-pending" };
    })();

    const displayEmission = transfer?.fe_us_in || transfer?.fecha;
    const displayConfirm =
        transfer?.confirma && transfer?.fec_conf
            ? dayjs(transfer.fec_conf).format("DD/MM/YYYY hh:mm A")
            : "Pendiente";

    const totalUnidades = allItems.reduce(
        (acc: number, it: any) => acc + Number(it?.total_art || 0),
        0,
    );
    const totalCosto = allItems.reduce(
        (acc: number, it: any) =>
            acc + Number(it?.total_art || 0) * Number(it?.cost_unit || 0),
        0,
    );

    const userInDisplay = transfer?.user_in_name
        ? `${transfer.user_in_name} (${transfer.co_us_in})`
        : transfer?.co_us_in || "---";
    const userMoDisplay = transfer?.co_us_mo
        ? transfer?.user_mo_name
            ? `${transfer.user_mo_name} (${transfer.co_us_mo})`
            : transfer.co_us_mo
        : "---";

    function formatNumber(val: number | string, decimals = 2) {
        return Number(val || 0).toLocaleString("de-DE", {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
        });
    }

    // --- PAGINACIÓN DINÁMICA CALIBRADA (mismo esquema que Reporte de Pedidos) ---
    const CAPACITY_WITH_TOTALS = 24;
    const CAPACITY_WITHOUT_TOTALS = 38;

    function getItemWeight(item: any): number {
        const desc = String(item?.art_des || "").trim();
        if (desc.length > 95) return 2.2;
        if (desc.length > 48) return 1.5;
        return 1;
    }

    function paginate(items: any[]) {
        let pages: Array<{
            items: any[];
            startIndex: number;
            showTotals: boolean;
            emptyRowsCount: number;
        }> = [];
        let remaining = [...items];
        let offset = 0;

        const totalWeight = remaining.reduce((acc, it) => acc + getItemWeight(it), 0);
        if (totalWeight <= CAPACITY_WITH_TOTALS) {
            return [
                {
                    items: remaining,
                    startIndex: 0,
                    showTotals: true,
                    emptyRowsCount: Math.max(0, Math.floor(CAPACITY_WITH_TOTALS - totalWeight)),
                },
            ];
        }

        while (remaining.length > 0) {
            const remainingWeight = remaining.reduce((acc, it) => acc + getItemWeight(it), 0);
            if (remainingWeight <= CAPACITY_WITH_TOTALS) {
                pages.push({
                    items: remaining.splice(0, remaining.length),
                    startIndex: offset,
                    showTotals: true,
                    emptyRowsCount: Math.max(0, Math.floor(CAPACITY_WITH_TOTALS - remainingWeight)),
                });
                break;
            }

            let pageItems: any[] = [];
            let currentWeight = 0;
            const pageStart = offset;

            while (remaining.length > 0) {
                const nextWeight = getItemWeight(remaining[0]);
                if (pageItems.length > 0 && currentWeight + nextWeight > CAPACITY_WITHOUT_TOTALS) {
                    break;
                }
                const futureRemainingWeight = remaining
                    .slice(1)
                    .reduce((acc, it) => acc + getItemWeight(it), 0);
                if (
                    futureRemainingWeight > 0 &&
                    futureRemainingWeight <= CAPACITY_WITH_TOTALS &&
                    currentWeight + nextWeight >= 14
                ) {
                    pageItems.push(remaining.shift());
                    currentWeight += nextWeight;
                    offset++;
                    break;
                }

                currentWeight += nextWeight;
                pageItems.push(remaining.shift());
                offset++;
            }

            pages.push({
                items: pageItems,
                startIndex: pageStart,
                showTotals: false,
                emptyRowsCount: Math.max(0, Math.floor(CAPACITY_WITHOUT_TOTALS - currentWeight)),
            });
        }

        if (pages.length > 0 && !pages[pages.length - 1].showTotals) {
            pages.push({
                items: [],
                startIndex: offset,
                showTotals: true,
                emptyRowsCount: CAPACITY_WITH_TOTALS,
            });
        }

        if (pages.length === 0) {
            pages.push({
                items: [],
                startIndex: 0,
                showTotals: true,
                emptyRowsCount: CAPACITY_WITH_TOTALS,
            });
        }

        return pages;
    }

    const pages = paginate(allItems);

    onMount(() => {
        window.scrollTo(0, 0);
    });
</script>

<svelte:head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>
        Traslado {transfer?.tras_num} - {branch?.business_name || branch?.name || "GalpeApp"}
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
                            <span class="label">Traslado entre Almacenes N°</span>
                            <span class="number text-red-600">{transfer?.tras_num}</span>
                        </div>
                        <div class="dates mt-2">
                            <p>
                                Emisión: <strong>{dayjs(displayEmission).format("DD/MM/YYYY hh:mm A")}</strong>
                            </p>
                            <p>
                                Autorización: <strong>{displayConfirm}</strong>
                            </p>
                            <p class="currency-line uppercase">
                                Estado:
                                <span class="status-pill {statusInfo.badgeClass}">
                                    {statusInfo.label}
                                </span>
                            </p>
                        </div>
                    </div>
                </div>

                <!-- RUTA DE ALMACENES Y DETALLES -->
                <div class="info-grid">
                    <div class="box-panel">
                        <h3 class="section-title">Ruta de Almacenes</h3>
                        <div class="info-row">
                            <span class="label">Origen:</span>
                            <span class="val">{transfer?.des_orig || transfer?.alm_orig || "---"} ({transfer?.alm_orig || "---"})</span>
                        </div>
                        <div class="info-row">
                            <span class="label">Temporal:</span>
                            <span class="val">{transfer?.des_tmp || "TEMPORAL"} ({transfer?.alm_tmp || "999"})</span>
                        </div>
                        <div class="info-row">
                            <span class="label">Destino:</span>
                            <span class="val text-blue-900 font-black">
                                {#if transfer?.alm_dest}
                                    {transfer?.des_dest || transfer?.alm_dest} ({transfer.alm_dest})
                                {:else}
                                    PENDIENTE POR ASIGNAR
                                {/if}
                            </span>
                        </div>
                        <div class="info-row">
                            <span class="label">Motivo:</span>
                            <span class="val">{transfer?.motivo_glo || "---"}</span>
                        </div>
                    </div>

                    <div class="box-panel">
                        <h3 class="section-title">Datos del Documento</h3>
                        <div class="info-row">
                            <span class="label">Sucursal:</span>
                            <span class="val">{branch?.name || "---"}</span>
                        </div>
                        <div class="info-row">
                            <span class="label">Moneda / Tasa:</span>
                            <span class="val">
                                {transfer?.co_mone || "USD"} ({formatNumber(tasaRef)})
                            </span>
                        </div>
                        <div class="info-row">
                            <span class="label">Emitido por:</span>
                            <span class="val">{userInDisplay}</span>
                        </div>
                        <div class="info-row">
                            <span class="label">Autorizó / Modif.:</span>
                            <span class="val">{transfer?.confirma ? userMoDisplay : "Pendiente"}</span>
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
                                <th class="col-qty">Cant.</th>
                                <th class="col-uni">Unidad</th>
                                <th class="col-price">Costo Unit. ({currSym})</th>
                                <th class="col-total">Total ({currSym})</th>
                            </tr>
                        </thead>
                        <tbody>
                            {#each page.items as item, idx}
                                {@const lineQty = Number(item?.total_art || 0)}
                                {@const lineCost = Number(item?.cost_unit || 0)}
                                {@const lineTotal = lineQty * lineCost}
                                <tr>
                                    <td class="font-mono">{item?.reng_num || page.startIndex + idx + 1}</td>
                                    <td class="font-mono font-bold">{item?.co_art}</td>
                                    <td class="font-bold uppercase text-left">{item?.art_des}</td>
                                    <td class="font-mono font-bold">{formatNumber(lineQty)}</td>
                                    <td class="font-black uppercase">{item?.des_uni || item?.co_uni || "UND"}</td>
                                    <td class="text-right font-mono">{formatNumber(lineCost)}</td>
                                    <td class="text-right font-mono font-bold">{formatNumber(lineTotal)}</td>
                                </tr>
                            {/each}
                            {#if page.emptyRowsCount > 0}
                                {#each Array(page.emptyRowsCount) as _}
                                    <tr class="empty-row"><td colspan="7">&nbsp;</td></tr>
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
                            <div class="remarks">
                                <h4 class="section-title">Observaciones / Motivo Global</h4>
                                <div class="remarks-content">
                                    {transfer?.motivo_glo || "SIN OBSERVACIONES ADICIONALES"}
                                </div>
                                <div class="disclaimer mt-1">
                                    <p>
                                        * Documento de control interno de movimiento entre almacenes de la sucursal
                                        <strong>{branch?.name || "---"}</strong>.
                                    </p>
                                    <p>
                                        * Tasa referencial registrada: <strong>Bs. {formatNumber(tasaRef)}</strong> por 1 USD.
                                    </p>
                                </div>

                                <div class="signatures-grid">
                                    <div class="sig-box">
                                        <div class="sig-line"></div>
                                        <span>Despachado por (Origen)</span>
                                    </div>
                                    <div class="sig-box">
                                        <div class="sig-line"></div>
                                        <span>Recibido por (Destino)</span>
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
                                    <span>{allItems.length}</span>
                                </div>
                                <div class="total-row">
                                    <span>Total Unidades</span>
                                    <span>{formatNumber(totalUnidades)}</span>
                                </div>
                                <div class="grand-total-outline">
                                    <div class="bs-total">
                                        <span class="label">Costo Total ({transfer?.co_mone || "USD"})</span>
                                        <span class="val">{currSym} {formatNumber(totalCosto)}</span>
                                    </div>
                                    {#if tasaRef > 1}
                                        <div class="usd-reference">
                                            <span>{isUSD ? "Ref. Bs." : "Ref. USD"}</span>
                                            <strong>
                                                {isUSD
                                                    ? `Bs. ${formatNumber(totalCosto * tasaRef)}`
                                                    : `$ ${formatNumber(totalCosto / tasaRef)}`}
                                            </strong>
                                        </div>
                                    {/if}
                                </div>
                            </div>
                        </div>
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
        font-size: 9.5px;
        color: #1e293b;
        margin-top: 2px;
    }
    .status-pill {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 4px;
        font-size: 8.5px;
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
    .font-mono {
        font-family: monospace;
    }
    .col-reng {
        width: 5%;
    }
    .col-code {
        width: 15%;
    }
    .col-desc {
        width: 38%;
    }
    .col-qty {
        width: 9%;
    }
    .col-uni {
        width: 9%;
    }
    .col-price {
        width: 12%;
    }
    .col-total {
        width: 12%;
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
        margin-top: 3px;
        padding-top: 3px;
        border-top: 1px dashed #cbd5e1;
        display: flex;
        justify-content: space-between;
        font-size: 9px;
        font-weight: 800;
        color: #0f172a;
    }

    .page-footer {
        position: absolute;
        bottom: 0.3cm;
        left: 0;
        right: 0;
        text-align: center;
        font-size: 9px;
        font-weight: 800;
        color: #64748b;
        margin: 0 0.8cm;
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
            size: letter portrait;
            margin: 0;
        }
    }
</style>

