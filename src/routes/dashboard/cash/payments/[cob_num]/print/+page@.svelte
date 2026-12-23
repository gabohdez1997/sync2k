<script lang="ts">
    import dayjs from "dayjs";
    import "dayjs/locale/es";
    import { onMount } from "svelte";
    import {
        isContribuyenteEspecialClient,
        getEffectivePorcEsp,
    } from "$lib/retention-eligibility";
    import type { PageData } from "./$types";

    dayjs.locale("es");

    let { data }: { data: PageData } = $props();
    const { payment, branch, settings } = data;

    const logoUrl = branch?.logo_url || settings?.app_logo_url;
    const docRows: any[] = Array.isArray(payment?.renglones) ? payment.renglones : [];
    const payRows: any[] = Array.isArray(payment?.formas_pago) ? payment.formas_pago : [];

    const isUSD =
        (payment?.co_mone || "").toUpperCase().includes("US") ||
        (payment?.co_mone || "").includes("$");

    const isVoided =
        payment?.anulado === true ||
        payment?.anulado === 1 ||
        String(payment?.anulado).trim() === "1" ||
        String(payment?.anulado).trim().toLowerCase() === "true";

    const tasaDoc = Number(payment?.tasa) > 0 ? Number(payment.tasa) : 1;
    const porcEsp = getEffectivePorcEsp(payment);
    const isContribEspecial = isContribuyenteEspecialClient(payment);

    const cleanObs = String(payment?.descrip || "")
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

    function isCreditDoc(coTipoDoc: string | undefined | null) {
        return ["N/CR", "NCR", "AJNA", "AJNM", "ADEL", "IVAN", "IVAP", "ISLR"].includes(
            String(coTipoDoc || "").trim().toUpperCase(),
        );
    }

    function isDocumentoFiscal(coSucuIn: string, montoImp: number, impfis?: string) {
        if (Boolean((impfis || "").trim())) return true;
        if (Number(montoImp || 0) > 0) return true;
        if (!branch) return false;
        let codes: any = (branch as any).profit_branch_codes;
        if (typeof codes === "string") {
            try {
                codes = JSON.parse(codes);
            } catch {
                return false;
            }
        }
        if (!Array.isArray(codes)) return false;
        const found = codes.find(
            (c: any) =>
                c.is_default === true ||
                String(c.is_default) === "true" ||
                c.default === true,
        );
        if (!found) return false;
        return (
            String(coSucuIn || "").trim().toUpperCase() ===
            String(found.code || "").trim().toUpperCase()
        );
    }

    function getDocTypeLabel(r: any) {
        const t = String(r?.co_tipo_doc || "").trim().toUpperCase();
        const fiscal = isDocumentoFiscal(r?.co_sucu_in || "", Number(r?.monto_imp || 0), r?.impfis);
        if (t === "FACT") return fiscal ? "FACTURA" : "NOTA DE ENTREGA";
        if (t === "AJPA") return "AJPA (DIF. CAMB.)";
        if (t === "AJPM") return "REINTEGRO";
        if (t === "AJNM" || t === "AJNA") return "ANTICIPO";
        if (t === "N/CR" || t === "NCR") return "NOTA DE CRÉDITO";
        if (t === "N/DB" || t === "NDEB") return "NOTA DE DÉBITO";
        if (t === "GIRO") return "GIRO";
        if (t === "ADEL") return "ADELANTO";
        if (t === "IVAN") return "RET. IVA";
        if (t === "IVAP") return "RET. IVA (N/CR)";
        if (t === "ISLR") return "RET. ISLR";
        return t || (fiscal ? "FACTURA" : "NOTA DE ENTREGA");
    }

    function formatFormaPag(fp: string) {
        const code = String(fp || "").trim().toUpperCase();
        const mappings: Record<string, string> = {
            EF: "Efectivo",
            TJ: "Tarjeta",
            CT: "Cesta Ticket",
            DP: "Depósito",
            CH: "Cheque",
            TE: "Transferencia / Pago Móvil",
            TR: "Transferencia / Pago Móvil",
            TP: "Transferencia / Pago Móvil",
        };
        return mappings[code] || code || "---";
    }

    // Totales desde instrumentos de pago y documentos
    const totalInstrumentosBs = payRows.reduce(
        (acc, f) => acc + Number(f?.mont_doc || 0),
        0,
    );
    const totalRecibidoBs =
        totalInstrumentosBs > 0 ? totalInstrumentosBs : Number(payment?.monto_bs || 0);
    const totalRecibidoUsd =
        totalInstrumentosBs > 0
            ? totalInstrumentosBs / tasaDoc
            : Number(payment?.monto_usd || totalRecibidoBs / tasaDoc);

    const totalIgtfBs = docRows.reduce((acc, r) => acc + Number(r?.otros1 || 0), 0);
    const totalRetIvaBs = docRows.reduce(
        (acc, r) => acc + Number(r?.monto_retencion_iva || 0),
        0,
    );
    const totalRetIslrBs = docRows.reduce(
        (acc, r) => acc + Number(r?.monto_retencion || 0),
        0,
    );

    const totalIgtfUsd = totalIgtfBs / tasaDoc;
    const totalRetIvaUsd = totalRetIvaBs / tasaDoc;
    const totalRetIslrUsd = totalRetIslrBs / tasaDoc;

    onMount(() => {
        window.scrollTo(0, 0);
    });
</script>

<svelte:head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>
        Cobro {payment?.cob_num} - {branch?.business_name ||
            branch?.name ||
            "Profit Cloud"}
    </title>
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
        IMPRIMIR COBRO
    </button>
    <button
        onclick={() => window.close()}
        class="w-full md:w-auto text-center bg-gray-800/80 backdrop-blur-md text-white px-10 py-5 rounded-2xl font-black shadow-xl hover:bg-gray-700 transition-all active:scale-95 cursor-pointer"
    >
        CERRAR
    </button>
</div>

<div class="report-wrapper pb-20 pt-10">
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
                            {branch?.business_name || branch?.name || "EMPRESA"}
                        </h1>
                        <p class="fiscal-id">RIF: {branch?.rif || "---"}</p>
                        <p class="address">{branch?.address || ""}</p>
                    </div>
                </div>

                <div class="doc-info">
                    <div class="doc-badge">
                        <span class="label">Cobro N°</span>
                        <span class="number">{payment?.cob_num}</span>
                        {#if isVoided}
                            <span class="void-badge">ANULADO</span>
                        {/if}
                    </div>
                    <div class="dates">
                        <p>
                            Emisión: <strong>{dayjs(payment?.fecha).format("DD/MM/YYYY hh:mm A")}</strong>
                        </p>
                        <p class="currency-line uppercase">
                            Moneda: <strong>{isUSD ? "DÓLARES (USD)" : "BOLÍVARES (BS.)"}</strong>
                        </p>
                        <p>
                            Tasa: <strong>Bs. {formatCurrency(tasaDoc)}</strong>
                        </p>
                    </div>
                </div>
            </div>

            <!-- CLIENT & PAYMENT INFO -->
            <div class="info-grid">
                <div class="client-box">
                    <h3 class="section-title">Datos del Cliente</h3>
                    <p class="client-name">
                        {payment?.cli_des || payment?.co_cli || "CLIENTE GENERAL"}
                    </p>
                    <p class="client-rif">
                        RIF: {payment?.rif || payment?.co_cli || "---"}
                    </p>
                    {#if payment?.cli_dir}
                        <p class="client-address font-medium">
                            DIRECCIÓN: {payment.cli_dir}
                        </p>
                    {/if}
                    {#if payment?.cli_tel}
                        <p class="client-phone">
                            TELÉFONO: {payment.cli_tel}
                        </p>
                    {/if}
                    <p class="client-rif mt-1 text-[8.5px]">
                        ESTATUS FISCAL:
                        <span class="status-fiscal">
                            {#if isContribEspecial}
                                CONTRIBUYENTE ESPECIAL ({porcEsp}%)
                            {:else if payment?.contrib === false || payment?.contrib === 0}
                                NO CONTRIBUYENTE
                            {:else}
                                CONTRIBUYENTE ORDINARIO
                            {/if}
                        </span>
                    </p>
                </div>

                <div class="logistic-box">
                    <h3 class="section-title">Datos del Cobro</h3>
                    <div class="info-row">
                        <span class="label">Vendedor:</span>
                        <span class="val">{payment?.ven_des || payment?.co_ven || "---"}</span>
                    </div>
                    <div class="info-row">
                        <span class="label">Cajero / Us.:</span>
                        <span class="val">{payment?.co_us_in || "---"}</span>
                    </div>
                    <div class="info-row">
                        <span class="label">Estado:</span>
                        <span class="val {isVoided ? 'text-void' : 'text-active'}">
                            {isVoided ? "ANULADO" : "ACTIVO"}
                        </span>
                    </div>
                    {#if payment?.recibo}
                        <div class="info-row">
                            <span class="label">N° Recibo:</span>
                            <span class="val">{payment.recibo}</span>
                        </div>
                    {/if}
                    <div class="info-row">
                        <span class="label">Tasa BCV:</span>
                        <span class="val">Bs. {formatCurrency(tasaDoc)} / USD</span>
                    </div>
                </div>
            </div>

            <!-- DOCUMENTOS AMORTIZADOS -->
            <div class="table-section">
                <h3 class="section-title">Documentos Amortizados ({docRows.length})</h3>
                <table class="items-table">
                    <thead>
                        <tr>
                            <th style="width: 6%;">Reng</th>
                            <th style="width: 19%;">Tipo Doc</th>
                            <th style="width: 16%;">Nro. Documento</th>
                            <th style="width: 12%;">Abono ($)</th>
                            <th style="width: 14%;">Abono (Bs.)</th>
                            <th style="width: 11%;">IGTF ($)</th>
                            <th style="width: 11%;">Ret. IVA ($)</th>
                            <th style="width: 11%;">Ret. ISLR ($)</th>
                        </tr>
                    </thead>
                    <tbody>
                        {#if docRows.length === 0}
                            <tr>
                                <td colspan="8" class="empty-note">Sin documentos amortizados</td>
                            </tr>
                        {:else}
                            {#each docRows as r}
                                {@const credit = isCreditDoc(r?.co_tipo_doc)}
                                {@const sign = credit ? "-" : ""}
                                <tr>
                                    <td class="font-bold">{r.reng_num}</td>
                                    <td class="text-left font-bold">{getDocTypeLabel(r)}</td>
                                    <td class="font-mono font-bold">{r.nro_doc}</td>
                                    <td class="text-right font-bold {credit ? 'text-credit' : ''}">
                                        {sign}{formatCurrency(Number(r.mont_cob || 0) / tasaDoc)}
                                    </td>
                                    <td class="text-right {credit ? 'text-credit' : ''}">
                                        {sign}{formatCurrency(Number(r.mont_cob || 0))}
                                    </td>
                                    <td class="text-right">
                                        {Number(r.otros1 || 0) > 0
                                            ? formatCurrency(Number(r.otros1) / tasaDoc)
                                            : "—"}
                                    </td>
                                    <td class="text-right">
                                        {Number(r.monto_retencion_iva || 0) > 0
                                            ? formatCurrency(Number(r.monto_retencion_iva) / tasaDoc)
                                            : "—"}
                                    </td>
                                    <td class="text-right">
                                        {Number(r.monto_retencion || 0) > 0
                                            ? formatCurrency(Number(r.monto_retencion) / tasaDoc)
                                            : "—"}
                                    </td>
                                </tr>
                            {/each}
                        {/if}
                    </tbody>
                </table>
            </div>

            <!-- INSTRUMENTOS DE PAGO RECIBIDOS -->
            <div class="table-section">
                <h3 class="section-title">Instrumentos de Pago Recibidos ({payRows.length})</h3>
                <table class="items-table">
                    <thead>
                        <tr>
                            <th style="width: 6%;">Reng</th>
                            <th style="width: 18%;">Forma de Pago</th>
                            <th style="width: 20%;">Caja / Cuenta</th>
                            <th style="width: 18%;">Banco / Tarjeta</th>
                            <th style="width: 14%;">Nro. Ref.</th>
                            <th style="width: 11%;">Monto ($)</th>
                            <th style="width: 13%;">Monto (Bs.)</th>
                        </tr>
                    </thead>
                    <tbody>
                        {#if payRows.length === 0}
                            <tr>
                                <td colspan="7" class="empty-note">Sin instrumentos registrados</td>
                            </tr>
                        {:else}
                            {#each payRows as f}
                                <tr>
                                    <td class="font-bold">{f.reng_num}</td>
                                    <td class="text-left font-bold">{formatFormaPag(f.forma_pag)}</td>
                                    <td class="text-left">
                                        {#if f.cod_caja}
                                            <span class="font-bold">{f.cod_caja}</span>
                                            {#if f.caja_des}
                                                <div class="sub-cell">{f.caja_des}</div>
                                            {/if}
                                        {:else if f.cod_cta}
                                            <span class="font-bold">{f.cod_cta}</span>
                                            {#if f.cta_des}
                                                <div class="sub-cell">{f.cta_des}</div>
                                            {/if}
                                        {:else}
                                            —
                                        {/if}
                                    </td>
                                    <td class="text-left">
                                        {#if f.co_ban}
                                            <span class="font-bold">{f.co_ban}</span>
                                            {#if f.ban_des}
                                                <div class="sub-cell">{f.ban_des}</div>
                                            {/if}
                                        {:else if f.co_tar}
                                            <span class="font-bold">{f.co_tar}</span>
                                            {#if f.tar_des}
                                                <div class="sub-cell">{f.tar_des}</div>
                                            {/if}
                                        {:else}
                                            —
                                        {/if}
                                    </td>
                                    <td class="font-mono">{f.num_doc || "—"}</td>
                                    <td class="text-right font-bold">
                                        {formatCurrency(Number(f.mont_doc || 0) / tasaDoc)}
                                    </td>
                                    <td class="text-right">
                                        {formatCurrency(Number(f.mont_doc || 0))}
                                    </td>
                                </tr>
                            {/each}
                        {/if}
                    </tbody>
                </table>
            </div>

            <!-- SUMMARY & FOOTER -->
            <div class="footer-block">
                <div class="footer-grid">
                    <div class="remarks">
                        {#if cleanObs}
                            <h4 class="section-title">Observaciones</h4>
                            <div class="remarks-content">{cleanObs}</div>
                        {/if}
                        <div class="disclaimer">
                            <p>* Comprobante de cobro emitido desde GalpeApp / Profit Plus.</p>
                            <p>
                                * Tasa referencial del documento:
                                <strong>Bs. {formatCurrency(tasaDoc)}</strong> por 1 USD.
                            </p>
                        </div>
                    </div>

                    <div class="totals-box">
                        <div class="total-row">
                            <span>Total Recibido ($)</span>
                            <span>{formatCurrency(totalRecibidoUsd)}</span>
                        </div>
                        <div class="total-row">
                            <span>Total Recibido (Bs.)</span>
                            <span>{formatCurrency(totalRecibidoBs)}</span>
                        </div>
                        {#if totalIgtfBs > 0}
                            <div class="total-row">
                                <span>IGTF (3%) ($)</span>
                                <span>{formatCurrency(totalIgtfUsd)}</span>
                            </div>
                        {/if}
                        {#if totalRetIvaBs > 0}
                            <div class="total-row text-ret">
                                <span>Retención IVA ($)</span>
                                <span>{formatCurrency(totalRetIvaUsd)}</span>
                            </div>
                        {/if}
                        {#if totalRetIslrBs > 0}
                            <div class="total-row text-ret">
                                <span>Retención ISLR ($)</span>
                                <span>{formatCurrency(totalRetIslrUsd)}</span>
                            </div>
                        {/if}
                        <div class="grand-total-outline">
                            <div class="bs-total">
                                <span class="label">Total Cobrado</span>
                                <span class="val">$ {formatCurrency(totalRecibidoUsd)}</span>
                            </div>
                            <div class="usd-reference">
                                <span>Referencia</span>
                                <strong>Bs. {formatCurrency(totalRecibidoBs)}</strong>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- FIRMAS -->
                <div class="signatures-grid">
                    <div class="sig-box">
                        <div class="sig-line"></div>
                        <span>Emitido por ({payment?.co_us_in || "---"})</span>
                    </div>
                    <div class="sig-box">
                        <div class="sig-line"></div>
                        <span>Recibí conforme / Cliente</span>
                    </div>
                </div>
            </div>

            <!-- PAGE INDICATOR -->
            <div class="page-footer">
                <span>Página 1 de 1</span>
            </div>
        </div>
    </div>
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
        min-height: 27.94cm;
        height: auto;
        padding: 0.6cm 0.8cm 1cm 0.8cm;
        box-sizing: border-box;
        box-shadow: 0 15px 50px rgba(0, 0, 0, 0.3);
        display: flex;
        flex-direction: column;
        position: relative;
        flex-shrink: 0;
    }

    .print-container {
        display: flex;
        flex-direction: column;
        flex: 1;
    }

    .header-section {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        border-bottom: 2px solid #000;
        padding-bottom: 6px;
        margin-bottom: 8px;
    }

    .brand-info {
        display: flex;
        gap: 12px;
        max-width: 65%;
        align-items: center;
    }
    .logo-img {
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
    .void-badge {
        margin-top: 2px;
        font-size: 9px;
        font-weight: 900;
        color: #fff;
        background: #dc2626;
        padding: 1px 6px;
        border-radius: 4px;
        letter-spacing: 0.6px;
    }
    .dates {
        font-size: 10px;
        color: #334155;
        line-height: 1.3;
        margin-top: 6px;
    }
    .dates p {
        margin: 1px 0;
    }
    .currency-line {
        font-size: 10px;
        color: #1e293b;
    }

    .info-grid {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 10px;
        margin-bottom: 10px;
        width: 100%;
        box-sizing: border-box;
    }
    .section-title {
        font-size: 10px;
        font-weight: 900;
        text-transform: uppercase;
        border-bottom: 1.5px solid #cbd5e1;
        padding-bottom: 3px;
        margin: 0 0 5px 0;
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
    .status-fiscal {
        color: #1e40af;
        font-weight: 800;
        text-transform: uppercase;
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
        width: 82px;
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
    .text-void {
        color: #dc2626 !important;
    }
    .text-active {
        color: #047857 !important;
    }

    .table-section {
        margin-bottom: 14px;
    }
    .items-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 9px;
    }
    .items-table th {
        background: #f1f5f9;
        border: 1px solid #000;
        padding: 4px 5px;
        text-transform: uppercase;
        font-weight: 900;
        font-size: 8.5px;
        color: #0f172a;
    }
    .items-table td {
        border: 1px solid #cbd5e1;
        padding: 4px 5px;
        text-align: center;
        color: #000;
        vertical-align: middle;
        word-break: break-word;
    }
    .sub-cell {
        font-size: 7.5px;
        color: #475569;
        font-weight: 600;
        line-height: 1.2;
    }
    .empty-note {
        padding: 12px !important;
        color: #64748b !important;
        font-style: italic;
    }
    .text-left {
        text-align: left !important;
    }
    .text-right {
        text-align: right !important;
    }
    .text-credit {
        color: #047857 !important;
    }
    .text-ret {
        color: #b45309 !important;
    }
    .font-mono {
        font-family: monospace;
    }
    .font-bold {
        font-weight: 700;
    }

    .footer-block {
        margin-top: auto;
        padding-top: 8px;
    }
    .footer-grid {
        display: grid;
        grid-template-columns: 1fr 240px;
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
        white-space: pre-wrap;
        word-break: break-word;
    }
    .disclaimer {
        font-size: 9px;
        color: #475569;
        line-height: 1.4;
        margin-top: 6px;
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
        align-items: center;
        gap: 6px;
        white-space: nowrap;
        padding: 3.5px 8px;
        border-bottom: 1px solid #e2e8f0;
        font-size: 10px;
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
        justify-content: space-between;
        align-items: baseline;
        gap: 6px;
    }
    .bs-total .label {
        font-size: 9px;
        font-weight: 900;
        text-transform: uppercase;
        color: #475569;
        letter-spacing: 0.5px;
    }
    .bs-total .val {
        font-size: 16px;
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

    .signatures-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 40px;
        margin-top: 36px;
        padding: 0 16px;
    }
    .sig-box {
        text-align: center;
        font-size: 9px;
        font-weight: 700;
        color: #334155;
        text-transform: uppercase;
    }
    .sig-line {
        border-top: 1px solid #000;
        margin-bottom: 4px;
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
            overflow: visible !important;
        }
        .report-wrapper {
            gap: 0;
            padding: 0;
        }
        .page-sheet {
            box-shadow: none !important;
            margin: 0 !important;
            min-height: 27.94cm;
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
