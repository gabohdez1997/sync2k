<script lang="ts">
    import dayjs from "dayjs";
    import "dayjs/locale/es";
    import { onMount } from "svelte";
    import { estimateRowWeight, paginatePrintItems } from "$lib/utils/printPagination";
    import type { PageData } from "./$types";

    dayjs.locale("es");

    let { data }: { data: PageData } = $props();
    const { order, branch, settings } = data;
    const printMode: "all" | "received" | "pending" =
        (data as any).printMode === "received" || (data as any).printMode === "pending"
            ? (data as any).printMode
            : "all";

    const logoUrl = branch?.logo_url || settings?.app_logo_url;
    const rawItems = order?.renglones || [];

    const isUSD =
        (order?.co_mone || "").toUpperCase().includes("US") ||
        (order?.co_mone || "").includes("$");

    // Si el documento fue editado, tomamos la fecha de modificación (fec_us_mo) para emisión y vencimiento
    const displayFecEmis = order?.fec_us_mo ? order.fec_us_mo : order?.fec_emis;
    const displayFecVenc = order?.fec_us_mo
        ? order.fec_us_mo
        : order?.fec_venc || order?.fec_emis;

    const cleanObs = String(order?.comentario || "")
        .replace(/\s*\|\s*EDITADO V[IÍ]A API/gi, "")
        .replace(/\s*\|\s*CREADO V[IÍ]A API/gi, "")
        .replace(/\s*\|\s*EDITADO VIA API/gi, "")
        .replace(/\s*\|\s*CREADO VIA API/gi, "")
        .trim();

    function formatCurrency(val: number | string) {
        return Number(val || 0).toLocaleString("de-DE", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });
    }

    const rawBruto = Number(order?.total_bruto || 0);
    const rawImp = Number(order?.monto_imp || 0);
    const rawNeto = Number(order?.total_neto || 0);

    const tasaDoc = Number(order?.tasa) > 0 ? Number(order.tasa) : 1;
    const tasaRef = Number(
        order?.tasa_actual && Number(order?.tasa) === 1
            ? order.tasa_actual
            : order?.tasa || 1,
    );

    function getUnitPrice(item: any, inUsd: boolean) {
        if (inUsd) {
            return Number(item?.cost_unit_om) > 0
                ? Number(item.cost_unit_om)
                : Number(item?.cost_unit || item?.precio || 0) / tasaDoc;
        }
        return Number(item?.cost_unit || item?.precio || 0) ||
            (Number(item?.cost_unit_om || 0) * tasaDoc);
    }

    const allItems = rawItems
        .map((item: any) => {
            const totalQty = Math.max(0, Number(item?.cantidad ?? item?.total_art ?? 0));
            const pendingQty = Math.max(0, Number(item?.pendiente ?? totalQty));
            const receivedQty = Math.max(0, totalQty - pendingQty);
            const displayQty =
                printMode === "received"
                    ? receivedQty
                    : printMode === "pending"
                        ? pendingQty
                        : totalQty;
            return {
                ...item,
                totalQty,
                pendingQty,
                receivedQty,
                displayQty,
            };
        })
        .filter((item: any) => {
            if (printMode === "received") return item.receivedQty > 0;
            if (printMode === "pending") return item.pendingQty > 0;
            return true;
        });

    let calcSubUSD = 0;
    let calcIvaUSD = 0;
    let calcSubBS = 0;
    let calcIvaBS = 0;

    if (printMode !== "all") {
        for (const item of allItems) {
            const qty = Number(item.displayQty || 0);
            const lineUSD = qty * getUnitPrice(item, true);
            const lineBS = qty * getUnitPrice(item, false);
            const impRate =
                item?.porc_imp != null
                    ? Number(item.porc_imp || 0)
                    : String(item?.tipo_imp || "").trim() === "1" && rawImp > 0
                        ? 16
                        : 0;
            calcSubUSD += lineUSD;
            calcIvaUSD += lineUSD * (impRate / 100);
            calcSubBS += lineBS;
            calcIvaBS += lineBS * (impRate / 100);
        }
    }

    // USD Mode
    const subtotalUSD = printMode === "all" ? rawBruto / tasaDoc : calcSubUSD;
    const ivaUSD = printMode === "all" ? rawImp / tasaDoc : calcIvaUSD;
    const totalUSD = printMode === "all" ? rawNeto / tasaDoc : subtotalUSD + ivaUSD;

    // Bs Mode
    const subtotalBS = printMode === "all" ? rawBruto : calcSubBS;
    const ivaBS = printMode === "all" ? rawImp : calcIvaBS;
    const totalBS = printMode === "all" ? rawNeto : subtotalBS + ivaBS;
    const totalUSDRef = totalBS / tasaRef;

    // --- PAGINACIÓN INTELIGENTE CALIBRADA (peso real por líneas + reserva para totalizador y firmas) ---
    const pages = paginatePrintItems(allItems, {
        capacityWithTotals: 30,
        capacityWithoutTotals: 41,
        minItemsOnLastPage: 2,
        getWeight: (item: any) =>
            estimateRowWeight({
                text: item?.art_des || "",
                charsPerLine: 56,
            }),
    });

    onMount(() => {
        window.scrollTo(0, 0);
    });
</script>

<svelte:head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title
        >Orden de Compra {order?.doc_num} - {branch?.business_name ||
            branch?.name ||
            "Profit Cloud"}</title
    >
</svelte:head>

<!-- FLOATING ACTIONS (NO PRINT) -->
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
            <path
                d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"
            /><rect width="12" height="8" x="6" y="14" rx="1" /><path
                d="M6 8V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4"
            />
        </svg>
        IMPRIMIR ORDEN DE COMPRA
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
                <!-- HEADER FISCAL -->
                <div class="header-section">
                    <div class="brand-info">
                        {#if logoUrl}
                            <img src={logoUrl} alt="Logo" class="logo-img" />
                        {/if}
                        <div class="company-details">
                            <h1 class="business-name">
                                {branch?.business_name ||
                                    branch?.name ||
                                    "EMPRESA"}
                            </h1>
                            <p class="fiscal-id">RIF: {branch?.rif || "---"}</p>
                            <p class="address">{branch?.address || ""}</p>
                        </div>
                    </div>

                    <div class="doc-info">
                        <div class="doc-badge">
                            <span class="label">Orden de Compra N°</span>
                            <span class="number text-red-600"
                                >{order?.doc_num}</span
                            >
                        </div>
                        <div class="dates mt-2">
                            <p>
                                Emisión: <strong
                                    >{dayjs(displayFecEmis).format(
                                        "DD/MM/YYYY",
                                    )}</strong
                                >
                            </p>
                            <p class="currency-line uppercase">
                                Moneda: <strong
                                    >{isUSD
                                        ? "DÓLARES (USD)"
                                        : "BOLÍVARES (BS.)"}</strong
                                >
                            </p>
                            {#if printMode !== "all"}
                                <p class="currency-line uppercase text-blue-800 font-bold">
                                    Vista: <strong>
                                        {printMode === "received"
                                            ? "SOLO ARTÍCULOS RECEPCIONADOS"
                                            : "SOLO ARTÍCULOS PENDIENTES"}
                                    </strong>
                                </p>
                            {/if}
                            <!-- {#if order?.buyer_name || order?.co_us_in}
                                <p class="currency-line font-medium text-slate-700">
                                    Comprador: <strong class="text-slate-900 font-bold"
                                        >{order.buyer_name || order.co_us_in}</strong
                                    >
                                </p>
                            {/if}
                            {#if order?.editor_name}
                                <p class="currency-line font-medium text-amber-800">
                                    Editado por: <strong class="font-bold"
                                        >{order.editor_name}</strong
                                    >
                                </p>
                            {/if} -->
                        </div>
                    </div>
                </div>

                <!-- PROVIDER & LOGISTICS -->
                <div class="info-grid">
                    <div class="client-box">
                        <h3 class="section-title">Datos del Proveedor</h3>
                        <p class="client-name">
                            {order?.prov_des ||
                                order?.co_prov ||
                                "SIN PROVEEDOR"}
                        </p>
                        <p class="client-rif">
                            RIF: {order?.rif || order?.co_prov}
                        </p>
                        <p class="client-address font-medium">
                            DIRECCIÓN: {order?.prov_dir ||
                                order?.direc1 ||
                                "Dirección no registrada"}
                        </p>
                        {#if order?.telefonos}
                            <p
                                class="client-phone font-bold mt-1 text-slate-700"
                            >
                                TELÉFONO: {order.telefonos}
                            </p>
                        {/if}
                    </div>
                    <div class="logistic-box">
                        <h3 class="section-title">Condiciones y Entrega</h3>
                        {#if order?.buyer_name || order?.co_us_in}
                            <div class="info-row">
                                <span class="label">Comprador:</span>
                                <span class="val text-blue-900 font-black"
                                    >{order.buyer_name || order.co_us_in}</span
                                >
                            </div>
                        {/if}
                        {#if order?.editor_name}
                            <div class="info-row">
                                <span class="label">Editado por:</span>
                                <span class="val text-amber-800 font-bold"
                                    >{order.editor_name}</span
                                >
                            </div>
                        {/if}
                        <div class="info-row">
                            <span class="label">Cond. Pago:</span>
                            <span class="val"
                                >{order?.prov_cond_des ||
                                    order?.cond_des ||
                                    order?.co_cond ||
                                    "CONTADO"}</span
                            >
                        </div>
                        {#if order?.n_control}
                            <div class="info-row">
                                <span class="label">N° Control / Ref:</span>
                                <span class="val">{order.n_control}</span>
                            </div>
                        {/if}
                        {#if order?.dir_ent}
                            <div class="info-row">
                                <span class="label">Entrega:</span>
                                <span class="val">{order.dir_ent}</span>
                            </div>
                        {/if}
                    </div>
                </div>

                <!-- ITEMS TABLE -->
                <div class="table-container">
                    <table class="items-table">
                        <thead>
                            <tr>
                                <th class="col-code">Codigo</th>
                                <th class="col-desc">Descripcion</th>
                                <th class="col-model">Modelo</th>
                                <th class="col-qty">Cant.</th>
                                <th class="col-uni">Uni.</th>
                                <th class="col-price"
                                    >Costo Unit. ({isUSD ? "$" : "Bs."})</th
                                >
                                <th class="col-total"
                                    >Total ({isUSD ? "$" : "Bs."})</th
                                >
                            </tr>
                        </thead>
                        <tbody>
                            {#if page.items.length === 0}
                                <tr>
                                    <td
                                        colspan="7"
                                        class="text-center font-bold py-6 text-slate-500"
                                    >
                                        {printMode === "received"
                                            ? "No hay artículos recepcionados en esta orden de compra."
                                            : "No hay artículos pendientes por recepcionar en esta orden de compra."}
                                    </td>
                                </tr>
                            {:else}
                                {#each page.items as item}
                                    {@const unitPrice = getUnitPrice(item, isUSD)}
                                    {@const displayQty = Number(item.displayQty ?? item.cantidad ?? 0)}
                                    {@const totalLine =
                                        printMode === "all" && !isUSD
                                            ? Number(item.total_renglon) ||
                                              displayQty * unitPrice
                                            : displayQty * unitPrice}
                                    <tr>
                                        <td class="font-mono">{item.co_art}</td>
                                        <td class="font-bold uppercase text-left">
                                            {item.art_des}
                                        </td>
                                        <td class="font-mono text-center">
                                            {item.modelo ? item.modelo.trim() : "-"}
                                        </td>
                                        <td>{displayQty}</td>
                                        <td class="font-black"
                                            >{item.unidad ||
                                                item.co_uni ||
                                                "UND"}</td
                                        >
                                        <td class="text-right">
                                            {formatCurrency(unitPrice)}
                                        </td>
                                        <td class="text-right font-bold">
                                            {formatCurrency(totalLine)}
                                        </td>
                                    </tr>
                                {/each}
                            {/if}
                            {#if Math.max(0, page.emptyRowsCount - (page.items.length === 0 ? 1 : 0)) > 0}
                                {#each Array(Math.max(0, page.emptyRowsCount - (page.items.length === 0 ? 1 : 0))) as _}
                                    <tr class="empty-row"
                                        ><td colspan="7">&nbsp;</td></tr
                                    >
                                {/each}
                            {/if}
                        </tbody>
                    </table>
                    {#if !page.showTotals}
                        <p class="continue-msg">
                            CONTINUA EN LA SIGUIENTE PAGINA...
                        </p>
                    {/if}
                </div>

                {#if page.showTotals}
                    <!-- SUMMARY & FOOTER -->
                    <div class="footer-block mt-auto">
                        <!-- SIGNATURES BLOCK (ABOVE OBSERVATIONS AND TOTALS) -->
                        <div class="signatures-section">
                            <div class="signature-box">
                                <div class="signature-line"></div>
                                <span class="signature-label"
                                    >Elaborado por: {order?.buyer_name ||
                                        order?.co_us_in ||
                                        ""}</span
                                >
                            </div>
                            <div class="signature-box">
                                <div class="signature-line"></div>
                                <span class="signature-label"
                                    >Autorizado por:</span
                                >
                            </div>
                        </div>

                        <div class="footer-grid">
                            <div class="remarks">
                                {#if cleanObs}
                                    <h4 class="section-title">Observaciones</h4>
                                    <div class="remarks-content">
                                        {cleanObs}
                                    </div>
                                {/if}
                                <div class="disclaimer mt-1">
                                    <p>
                                        * Esta orden de compra autoriza la
                                        adquisición y despacho de los renglones
                                        detallados.
                                    </p>
                                    <p>
                                        * Tasa referencial del documento: <strong
                                            >Bs. {formatCurrency(
                                                tasaRef,
                                            )}</strong
                                        > por 1 USD.
                                    </p>
                                </div>
                            </div>

                            <div class="totals-box">
                                {#if isUSD}
                                    <div class="total-row">
                                        <span>Subtotal ($)</span>
                                        <span
                                            >{formatCurrency(subtotalUSD)}</span
                                        >
                                    </div>
                                    {#if ivaUSD > 0}
                                        <div class="total-row">
                                            <span>IVA (16%)</span>
                                            <span>{formatCurrency(ivaUSD)}</span
                                            >
                                        </div>
                                    {/if}
                                    <div class="grand-total-outline">
                                        <div class="bs-total">
                                            <span class="label"
                                                >Total General</span
                                            >
                                            <span class="val"
                                                >$ {formatCurrency(
                                                    totalUSD,
                                                )}</span
                                            >
                                        </div>
                                    </div>
                                {:else}
                                    <div class="total-row">
                                        <span>Subtotal (Bs.)</span>
                                        <span>{formatCurrency(subtotalBS)}</span
                                        >
                                    </div>
                                    {#if ivaBS > 0}
                                        <div class="total-row">
                                            <span>IVA (16%)</span>
                                            <span>{formatCurrency(ivaBS)}</span>
                                        </div>
                                    {/if}
                                    <div class="grand-total-outline">
                                        <div class="bs-total">
                                            <span class="label"
                                                >Total General</span
                                            >
                                            <span class="val"
                                                >Bs. {formatCurrency(
                                                    totalBS,
                                                )}</span
                                            >
                                        </div>
                                        <div class="usd-reference">
                                            <span>Referencia</span>
                                            <strong
                                                >$ {formatCurrency(
                                                    totalUSDRef,
                                                )}</strong
                                            >
                                        </div>
                                    </div>
                                {/if}
                            </div>
                        </div>
                    </div>
                {/if}

                <!-- PAGE INDICATOR -->
                <div class="page-footer">
                    <span>Pagina {i + 1} de {pages.length}</span>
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
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto,
            Helvetica, Arial, sans-serif;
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
        padding-bottom: 0;
        margin-bottom: 5px;
    }

    .brand-info {
        display: flex;
        gap: 12px;
        max-width: 65%;
        align-items: center;
    }
    .logo-img {
        /*height: 52px;*/
        max-width: 100px;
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
        font-size: 12px;
        font-weight: 700;
        margin: 0;
        color: #1e293b;
    }
    .address {
        font-size: 12px;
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
        font-size: 8.5px;
        font-weight: 800;
        text-transform: uppercase;
        color: #475569;
        letter-spacing: 0.5px;
    }
    .doc-badge .number {
        font-size: 18px;
        font-weight: 900;
        color: #dc2626 !important;
        letter-spacing: 0.5px;
        line-height: 1.1;
    }
    .dates {
        font-size: 10px;
        color: #334155;
        line-height: 1.3;
        margin-top: 4px;
    }
    .dates p {
        margin: 1px 0;
    }
    .currency-line {
        font-size: 10px;
        color: #1e293b;
        margin-top: 0px;
    }

    .info-grid {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 10px;
        margin-bottom: 5px;
        width: 100%;
        box-sizing: border-box;
    }
    .section-title {
        font-size: 10px;
        font-weight: 900;
        text-transform: uppercase;
        border-bottom: 1.5px solid #cbd5e1;
        padding-bottom: 3px;
        margin-bottom: 4px;
        color: #0f172a;
        letter-spacing: 0.3px;
    }
    .client-box,
    .logistic-box {
        background: #f8fafc;
        padding: 7px 10px;
        border-radius: 5px;
        border: 1px solid #cbd5e1;
        min-width: 0;
        overflow: hidden;
        word-break: break-word;
    }
    .client-name {
        font-size: 11.5px;
        font-weight: 900;
        margin: 0 0 2px 0;
        text-transform: uppercase;
        color: #000;
        word-break: break-word;
        line-height: 1.2;
    }
    .client-rif,
    .client-address,
    .client-phone {
        font-size: 9.5px;
        margin: 1.5px 0;
        line-height: 1.3;
        word-break: break-word;
    }
    .client-rif {
        font-weight: 700;
        color: #1e293b;
    }
    .client-address {
        color: #334155;
    }
    .client-phone {
        font-weight: 800;
        color: #0f172a;
    }
    .info-row {
        display: flex;
        gap: 6px;
        font-size: 9.5px;
        margin-bottom: 3px;
        align-items: flex-start;
        line-height: 1.3;
    }
    .info-row .label {
        font-weight: 700;
        color: #475569;
        width: 78px;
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
        font-size: 9px;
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
    .col-code {
        width: 14%;
    }
    .col-desc {
        width: 32%;
    }
    .col-model {
        width: 14%;
    }
    .col-qty {
        width: 7%;
    }
    .col-uni {
        width: 7%;
    }
    .col-price {
        width: 13%;
    }
    .col-total {
        width: 13%;
    }

    .continue-msg {
        font-size: 8px;
        font-weight: bold;
        text-align: right;
        color: #64748b;
        margin-top: 3px;
        font-style: italic;
    }

    .signatures-section {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 60px;
        margin-top: 2px;
        margin-bottom: 4px;
        padding: 0 40px;
    }
    .signature-box {
        display: flex;
        flex-direction: column;
        align-items: center;
    }
    .signature-line {
        width: 100%;
        border-top: 1px solid #000;
        margin-bottom: 2px;
        height: 2px; /* space for stamp / seal / signature */
    }
    .signature-label {
        font-size: 9.5px;
        font-weight: 800;
        text-transform: uppercase;
        color: #0f172a;
        letter-spacing: 0.3px;
    }

    .footer-grid {
        display: grid;
        grid-template-columns: 1fr 220px;
        gap: 14px;
        align-items: start;
    }
    .remarks-content {
        font-size: 10px;
        font-weight: 600;
        background: #f8fafc;
        padding: 6px 8px;
        border: 1px solid #cbd5e1;
        border-radius: 4px;
        min-height: 24px;
        text-transform: uppercase;
        color: #0f172a;
        line-height: 1.35;
    }
    .disclaimer {
        font-size: 9px;
        color: #475569;
        line-height: 1.4;
        margin-top: 4px;
    }
    .disclaimer p {
        margin: 1px 0;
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
        padding: 3px 8px;
        border-bottom: 1px solid #e2e8f0;
        font-size: 10px;
        font-weight: 700;
        color: #1e293b;
    }
    .grand-total-outline {
        padding: 4px 8px;
        text-align: right;
        border-top: 2px solid #000;
        background: #f8fafc;
    }
    .bs-total .label {
        font-size: 9px;
        font-weight: 900;
        text-transform: uppercase;
        color: #475569;
        letter-spacing: 0.5px;
    }
    .bs-total .val {
        font-size: 17px;
        font-weight: 900;
        color: #000;
        line-height: 1.1;
    }
    .usd-reference {
        margin-top: 3px;
        padding-top: 3px;
        border-top: 1px dashed #cbd5e1;
        display: flex;
        justify-content: space-between;
        font-size: 9.5px;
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
