<!-- src/routes/dashboard/cash/payments/history/+page.svelte -->
<script lang="ts">
  import { page } from '$app/stores';
  import { goto, invalidateAll } from '$app/navigation';
  import { enhance } from '$app/forms';
  import { 
    Wallet, Search, Filter, Plus, Calendar, Eye, X, Trash2,
    AlertCircle, RefreshCw, Printer, AlertTriangle, Building, CreditCard, Landmark, CheckCircle,
    FileText, ChevronLeft, ChevronRight, Ban, Pen, Store, Lock, Check, Loader2
  } from 'lucide-svelte';
  import { fade } from 'svelte/transition';
  import SearchBar from "$lib/components/ui/SearchBar.svelte";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import {
    isContribuyenteEspecialClient,
    getEffectivePorcEsp,
    canClientRetainIslr,
  } from "$lib/retention-eligibility";

  let { data } = $props();

  let showVoidModal = $state(false);
  let paymentToVoid = $state<any>(null);
  let voidPassword = $state('');
  let isVoiding = $state(false);

  function openVoidModal(payment: any) {
    paymentToVoid = payment;
    voidPassword = '';
    showVoidModal = true;
  }

  let showDeleteModal = $state(false);
  let paymentToDelete = $state<any>(null);
  let deletePassword = $state('');
  let isDeleting = $state(false);

  function openDeleteModal(payment: any) {
    paymentToDelete = payment;
    deletePassword = '';
    showDeleteModal = true;
  }

  let searchInput = $state('');
  let selectedBranch = $state(data.selectedBranchId);
  let filterFecD = $state('');
  let filterFecH = $state('');

  // Sincronizar inputs si cambian desde la URL
  $effect(() => {
    selectedBranch = data.selectedBranchId;
    searchInput = data.filters?.search || $page.url.searchParams.get('search') || '';
    filterFecD = data.filters?.fec_d || $page.url.searchParams.get('fec_d') || '';
    filterFecH = data.filters?.fec_h || $page.url.searchParams.get('fec_h') || '';
  });

  // Funciones de navegación y filtrado
  function applyFilters(pageNumber = 1) {
    const qParams = new URLSearchParams();
    qParams.set('branch_id', selectedBranch);
    qParams.set('page', String(pageNumber));
    if (searchInput) qParams.set('search', searchInput);
    if (filterFecD) qParams.set('fec_d', filterFecD);
    if (filterFecH) qParams.set('fec_h', filterFecH);
    
    goto(`?${qParams.toString()}`);
  }

  function clearFilters() {
    searchInput = '';
    filterFecD = '';
    filterFecH = '';
    applyFilters(1);
  }

  // Modal de Detalle
  let detailModalOpen = $state(false);
  let loadingDetail = $state(false);
  let detailData = $state<any>(null);
  let detailError = $state<string | null>(null);

  async function openDetail(cobNum: string) {
    isEditingPayment = false;
    detailModalOpen = true;
    loadingDetail = true;
    detailError = null;
    detailData = null;
    try {
      const res = await fetch(`/api/agent/payments/${cobNum}?branch_id=${data.selectedBranchId}`);
      if (res.ok) {
        const resJson = await res.json();
        if (resJson.success && resJson.data && resJson.data.length > 0) {
          detailData = resJson.data[0];
        } else {
          detailError = resJson.message || 'No se pudo obtener el detalle del cobro.';
        }
      } else {
        detailError = `Error al consultar: ${res.statusText}`;
      }
    } catch (e: any) {
      detailError = `Error de red: ${e.message}`;
    } finally {
      loadingDetail = false;
    }
  }

  async function openEditDirectly(cobNum: string) {
    isEditingPayment = true;
    detailModalOpen = true;
    loadingDetail = true;
    detailError = null;
    detailData = null;
    try {
      const res = await fetch(`/api/agent/payments/${cobNum}?branch_id=${data.selectedBranchId}`);
      if (res.ok) {
        const resJson = await res.json();
        if (resJson.success && resJson.data && resJson.data.length > 0) {
          detailData = resJson.data[0];
          if (!detailData.anulado && data.canEdit) {
            await startEditing();
          } else {
            isEditingPayment = false;
          }
        } else {
          detailError = resJson.message || 'No se pudo obtener el detalle del cobro.';
        }
      } else {
        detailError = `Error al consultar: ${res.statusText}`;
      }
    } catch (e: any) {
      detailError = `Error de red: ${e.message}`;
    } finally {
      loadingDetail = false;
    }
  }

  function isDocumentoFiscal(co_sucu_in: string, monto_imp: number, sede_id: string, impfis?: string | null) {
    if (Boolean((impfis || '').trim())) return true;
    if (monto_imp > 0) return true;
    
    const bConfig = data.branches?.find((b: any) => String(b.id).toLowerCase() === String(sede_id).toLowerCase());
    if (!bConfig) return false;
    
    let codes = bConfig.profit_branch_codes;
    if (typeof codes === "string") {
      try { codes = JSON.parse(codes); } catch (e) {}
    }
    if (!Array.isArray(codes)) return false;
    
    const found = codes.find(
      (c: any) =>
        c.is_default === true ||
        String(c.is_default) === "true" ||
        c.default === true
    );
    if (!found) return false;
    
    return String(co_sucu_in || '').trim().toUpperCase() === String(found.code).trim().toUpperCase();
  }

  function parseDocumentosAsociados(docStr: string, sede_id: string) {
    if (!docStr || docStr === '---') return [];
    return docStr.split(',').map(s => {
      const parts = s.trim().split(':');
      const docTypeAndNum = parts[0]?.trim() || '';
      const docSucu = parts[1]?.trim() || '';
      const docMontoImp = Number(parts[2]?.trim() || '0');
      
      const docParts = docTypeAndNum.split(' ');
      const co_tipo_doc = docParts[0]?.trim() || '';
      const nro_doc = docParts[1]?.trim() || '';
      const isFiscal = isDocumentoFiscal(docSucu, docMontoImp, sede_id);
      return { co_tipo_doc, nro_doc, isFiscal };
    });
  }

  const CREDIT_DOC_TYPES = ['N/CR', 'NCR', 'AJNA', 'AJNM', 'ADEL'];
  const DEBIT_RETENTION_DOC_TYPES = ['FACT', 'NDEB', 'N/DB'];
  const isCreditDoc = (t: string | undefined | null) => CREDIT_DOC_TYPES.includes((t || '').trim().toUpperCase());
  const isCreditNote = (t: string | undefined | null) => ['N/CR', 'NCR'].includes((t || '').trim().toUpperCase());
  const isDebitRetentionDocType = (t: string | undefined | null) => DEBIT_RETENTION_DOC_TYPES.includes((t || '').trim().toUpperCase());

  function isEditNcrOriginFiscal(r: any): boolean {
    if (!r || !isCreditNote(r.co_tipo_doc)) return false;
    const sedeId = detailData?.sede_id || selectedBranch;
    const origNum = String(r.num_doc_orig || r.numero_documento_afectado || '').trim();
    if (!origNum || origNum === '0') {
      if (String(r.nro_orig || '').trim()) {
        return isDocumentoFiscal(r.co_sucu_in || '', Number(r.monto_imp || 0), sedeId, r.impfis);
      }
      return false;
    }
    if (r.co_sucu_in_orig !== undefined || r.monto_imp_orig !== undefined || r.impfisfac_orig !== undefined) {
      return isDocumentoFiscal(r.co_sucu_in_orig || '', Number(r.monto_imp_orig || 0), sedeId, r.impfisfac_orig);
    }
    return isDocumentoFiscal(r.co_sucu_in || '', Number(r.monto_imp || 0), sedeId, r.impfis);
  }

  function canApplyEditIvaRetention(r: any): boolean {
    if (!r || !detailData) return false;
    if (!isContribuyenteEspecialClient(detailData)) return false;
    if (Number(r.monto_imp || 0) <= 0) return false;
    const sedeId = detailData?.sede_id || selectedBranch;
    if (isCreditDoc(r.co_tipo_doc)) {
      if (!isCreditNote(r.co_tipo_doc)) return false;
      return isEditNcrOriginFiscal(r);
    }
    if (!isDebitRetentionDocType(r.co_tipo_doc)) return false;
    return isDocumentoFiscal(r.co_sucu_in || '', Number(r.monto_imp || 0), sedeId, r.impfis);
  }

  function canApplyEditIslrRetention(r: any): boolean {
    if (!r || !detailData) return false;
    if (!canClientRetainIslr(detailData)) return false;
    if (!isDebitRetentionDocType(r.co_tipo_doc)) return false;
    const sedeId = detailData?.sede_id || selectedBranch;
    return isDocumentoFiscal(r.co_sucu_in || '', Number(r.monto_imp || 0), sedeId, r.impfis);
  }

  function getDocTypeBadge(co_tipo_doc: string, isFiscal: boolean) {
    const t = (co_tipo_doc || '').trim().toUpperCase();
    if (t === 'FACT') {
      return {
        label: isFiscal ? 'Factura' : 'Nota de Entrega',
        class: isFiscal
          ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20'
          : 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20'
      };
    }
    if (t === 'AJPA') {
      return {
        label: 'AJPA (Dif. Camb.)',
        class: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20'
      };
    }
    if (t === 'AJPM') {
      return {
        label: 'Reintegro',
        class: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20'
      };
    }
    if (t === 'AJNM' || t === 'AJNA') {
      return {
        label: 'Anticipo',
        class: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
      };
    }
    if (t === 'N/CR' || t === 'NCR') {
      return {
        label: 'Nota de Crédito',
        class: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
      };
    }
    if (t === 'N/DB' || t === 'NDEB') {
      return {
        label: 'Nota de Débito',
        class: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20'
      };
    }
    if (t === 'GIRO') {
      return {
        label: 'Giro',
        class: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20'
      };
    }
    if (t === 'ADEL') {
      return {
        label: 'Adelanto',
        class: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
      };
    }
    if (t === 'IVAN') {
      return {
        label: 'Ret. IVA',
        class: 'bg-green-500/10 text-green-600 dark:text-green-400 border border-green-500/20'
      };
    }
    if (t === 'IVAP') {
      return {
        label: 'Ret. IVA (N/CR)',
        class: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20'
      };
    }
    if (t === 'ISLR') {
      return {
        label: 'Ret. ISLR',
        class: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
      };
    }
    return {
      label: t || (isFiscal ? 'Factura' : 'Nota de Entrega'),
      class: isFiscal
        ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20'
        : 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20'
    };
  }

  function formatFormaPag(fp: string) {
    const mappings: Record<string, string> = {
      'EF': 'Efectivo',
      'TJ': 'Tarjeta',
      'CT': 'Cesta Ticket',
      'DP': 'Depósito',
      'CH': 'Cheque',
      'TP': 'Transferencia/Pago Móvil'
    };
    return mappings[fp] || fp;
  }

  function getPaymentAmounts(p: any) {
    if (!p) return { usd: 0, bs: 0, tasa: 1 };
    const tasa = Number(p.tasa) > 0 ? Number(p.tasa) : 1;
    const isUsd = ['USD', 'US$', 'US', '$'].includes((p.co_mone || '').trim().toUpperCase());

    if (p.monto_usd != null && p.monto_bs != null) {
      return {
        usd: Number(p.monto_usd),
        bs: Number(p.monto_bs),
        tasa
      };
    }

    const rawMonto = Number(p.monto || 0);
    if (isUsd) {
      return {
        usd: rawMonto,
        bs: Math.round(rawMonto * tasa * 100) / 100,
        tasa
      };
    } else {
      return {
        usd: Math.round((rawMonto / tasa) * 100) / 100,
        bs: rawMonto,
        tasa
      };
    }
  }

  // Edit State & Actions
  import { toast } from 'svelte-sonner';
  let isEditingPayment = $state(false);
  let editRenglones = $state<any[]>([]);
  let editFormasPago = $state<any[]>([]);
  let editTasa = $state(1);
  let isSavingEdit = $state(false);

  // Reactivo: Auto-distribuir el total de instrumentos de pago y créditos a las facturas seleccionadas en la edición
  $effect(() => {
    // 1. Extraer el crédito total de documentos de crédito presentes en la edición (N/CR, AJNM, etc.)
    let totalCreditsBs = 0;
    let totalCreditsUsd = 0;

    for (const r of editRenglones) {
      if (isCreditDoc(r.co_tipo_doc)) {
        totalCreditsBs += Number(r.mont_cob_bs) || 0;
        totalCreditsUsd += Number(r.mont_cob) || 0;
      }
    }

    // 2. Fondos totales disponibles para amortizar débitos = Instrumentos de pago + Créditos
    let remainingPaymentBs = Math.round((editTotalInstrumentosBs + totalCreditsBs) * 100) / 100;
    let remainingPaymentUsd = Math.round((editTotalInstrumentos + totalCreditsUsd) * 100) / 100;

    for (const r of editRenglones) {
      if (isCreditDoc(r.co_tipo_doc)) continue; // Los créditos son amortizadores, no se les distribuye instrumentos

      const docTasa = editTasa > 0 ? editTasa : 1;

      const retIvaBs = Number(r.reten_iva_bs) || 0;
      const retIslrBs = Number(r.reten_islr_bs) || 0;
      
      const retIvaUsd = Number(r.reten_iva) || 0;
      const retIslrUsd = Number(r.reten_islr) || 0;

      const maxAbonoBs = Math.max(0, Math.round((r.maxBalanceBs - retIvaBs - retIslrBs) * 100) / 100);
      const maxAbonoUsd = Math.max(0, Math.round((r.maxBalanceUsd - retIvaUsd - retIslrUsd) * 100) / 100);

      const appliedBs = Math.min(remainingPaymentBs, maxAbonoBs);
      const appliedUsd = Math.min(remainingPaymentUsd, maxAbonoUsd);

      r.mont_cob_bs = Math.round(appliedBs * 100) / 100;
      r.mont_cob = Math.round(appliedUsd * 100) / 100;

      remainingPaymentBs = Math.max(0, Math.round((remainingPaymentBs - appliedBs) * 100) / 100);
      remainingPaymentUsd = Math.max(0, Math.round((remainingPaymentUsd - appliedUsd) * 100) / 100);
    }
  });

  let cajas = $state<any[]>([]);
  let cuentasBancarias = $state<any[]>([]);
  let bancos = $state<any[]>([]);
  let tarjetasCredito = $state<any[]>([]);
  let catalogsLoaded = $state(false);

  async function loadCatalogs() {
    if (catalogsLoaded) return;
    try {
      const branchId = data.selectedBranchId;
      const [cRes, cbRes, bRes, tRes] = await Promise.all([
        fetch(`/api/agent/catalogos/cajas?branch_id=${branchId}`).then(r => r.json()),
        fetch(`/api/agent/catalogos/cuentas_bancarias?branch_id=${branchId}`).then(r => r.json()),
        fetch(`/api/agent/catalogos/bancos?branch_id=${branchId}`).then(r => r.json()),
        fetch(`/api/agent/catalogos/tarjetas_credito?branch_id=${branchId}`).then(r => r.json())
      ]);
      cajas = cRes.success && cRes.data ? cRes.data : [];
      cuentasBancarias = cbRes.success && cbRes.data ? cbRes.data : [];
      bancos = bRes.success && bRes.data ? bRes.data : [];
      tarjetasCredito = tRes.success && tRes.data ? tRes.data : [];
      catalogsLoaded = true;
    } catch (e) {
      console.error('Error loading catalogs:', e);
    }
  }

  function getEditRowCurrency(fp: any) {
    if (fp.forma_pag === "EF" || fp.forma_pag === "TJ" || fp.forma_pag === "CT") {
      if (fp.cod_caja) {
        const caja = cajas?.find((c: any) => c.cod_caja?.trim() === fp.cod_caja?.trim());
        const mone = caja?.co_mone?.trim()?.toUpperCase() || 'BS';
        return (mone === 'VES' || mone === 'BS') ? 'BS' : 'USD';
      }
    } else if (fp.forma_pag === "TE" || fp.forma_pag === "DP" || fp.forma_pag === "CH" || fp.forma_pag === "TP") {
      if (fp.cod_cta) {
        const cta = cuentasBancarias?.find((c: any) => c.cod_cta?.trim() === fp.cod_cta?.trim());
        const mone = cta?.co_mone?.trim()?.toUpperCase() || 'BS';
        return (mone === 'VES' || mone === 'BS') ? 'BS' : 'USD';
      }
    }
    return 'BS';
  }

  async function startEditing() {
    if (!detailData) return;
    await loadCatalogs();

    editTasa = Number(detailData.tasa) || 1;

    editRenglones = detailData.renglones.filter((r: any) => {
      const type = r.co_tipo_doc?.trim()?.toUpperCase();
      const isAutoDoc = ['IVAN', 'IVAP', 'ISLR'].includes(type) || 
                        (r.doc_orig?.trim()?.toUpperCase() === 'COBRO' && r.nro_orig?.trim() === detailData.cob_num?.trim());
      return !isAutoDoc;
    }).map((r: any) => {
      const retIvaMatch = detailData.retenciones_iva?.find((ri: any) =>
        ri.rowguid_reng_cob === r.rowguid ||
        ri.nro_doc?.trim() === r.nro_doc?.trim() ||
        ri.numero_documento?.trim() === r.nro_doc?.trim()
      );
      const retIslrMatch = detailData.retenciones_islr?.find((rn: any) => rn.rowguid_reng_cob === r.rowguid);

      const rawNetoBs = Number(r.mont_cob) - Number(r.monto_retencion_iva) - Number(r.monto_retencion);
      const montCobUsd = Math.round((rawNetoBs / editTasa) * 100) / 100;

      const computedBaseImpBs = Math.round((Number(r.total_neto) - Number(r.monto_imp) - Number(r.otros1 || 0)) * 100) / 100;
      const baseImpBs = retIvaMatch ? computedBaseImpBs : 0;
      const baseImpUsd = retIvaMatch ? Math.round((computedBaseImpBs / editTasa) * 100) / 100 : 0;

      const hasIva = Number(r.monto_retencion_iva) > 0;
      const hasIslr = Number(r.monto_retencion) > 0;

      return {
        rowguid: r.rowguid,
        co_tipo_doc: r.co_tipo_doc,
        nro_doc: r.nro_doc,
        mont_cob: montCobUsd,
        mont_cob_bs: rawNetoBs,
        monto_imp: Number(r.monto_imp) || 0,
        co_sucu_in: r.co_sucu_in || "",
        total_neto: Number(r.total_neto) || (rawNetoBs + Number(r.monto_retencion_iva) + Number(r.monto_retencion)),
        otros1: Number(r.otros1) || 0,
        
        impfis: r.impfis || r.impfisfac || "",
        doc_orig: r.doc_orig || "",
        nro_orig: r.nro_orig || "",
        n_control: r.n_control || retIvaMatch?.numero_control_documento || "",
        num_doc_orig: r.num_doc_orig || "",
        numero_documento_afectado: retIvaMatch?.numero_documento_afectado?.trim() || r.num_doc_orig?.trim() || "",
        hadSavedIva: hasIva,
        hadSavedIslr: hasIslr,
        showIvaDetails: hasIva,
        manual_override_iva: hasIva,
        reten_iva: Math.round((Number(r.monto_retencion_iva) / editTasa) * 100) / 100,
        reten_iva_bs: Number(r.monto_retencion_iva),
        num_comprobante_iva: retIvaMatch ? retIvaMatch.num_comprobante?.trim() : "",
        base_imponible_iva: baseImpUsd,
        base_imponible_iva_bs: baseImpBs,
        alicuota_iva: retIvaMatch ? retIvaMatch.alicuota : 16,

        showIslrDetails: hasIslr,
        manual_override_islr: hasIslr,
        reten_islr: Math.round((Number(r.monto_retencion) / editTasa) * 100) / 100,
        reten_islr_bs: Number(r.monto_retencion),
        co_islr: retIslrMatch ? retIslrMatch.co_islr?.trim() : "072",
        porc_islr: retIslrMatch ? Number(retIslrMatch.porc_retn) : 3,
        base_imponible_islr_bs: retIslrMatch ? Number(retIslrMatch.monto_obj) : 0,

        maxBalanceBs: rawNetoBs + Number(r.monto_retencion_iva) + Number(r.monto_retencion),
        maxBalanceUsd: montCobUsd + Math.round((Number(r.monto_retencion_iva) / editTasa) * 100) / 100 + Math.round((Number(r.monto_retencion) / editTasa) * 100) / 100
      };
    });

    try {
      const custDocsRes = await fetch(`/api/agent/customers/${encodeURIComponent(detailData.co_cli)}/documentos?branch_id=${data.selectedBranchId}`).then(r => r.json());
      if (custDocsRes.success && custDocsRes.data) {
        editRenglones = editRenglones.map((r: any) => {
          const matchedDoc = custDocsRes.data.find((d: any) => d.nro_doc?.trim() === r.nro_doc?.trim() && d.co_tipo_doc?.trim() === r.co_tipo_doc?.trim());
          const currentSaldoBs = matchedDoc ? Number(matchedDoc.saldo) : 0;
          
          const origReng = detailData.renglones.find((x: any) => x.nro_doc?.trim() === r.nro_doc?.trim() && x.co_tipo_doc?.trim() === r.co_tipo_doc?.trim());
          const totalRebajeOldBs = origReng ? Number(origReng.mont_cob || 0) : 0;
          
          const maxFactBalanceBs = currentSaldoBs + totalRebajeOldBs;
          const maxFactBalanceUsd = Math.round((maxFactBalanceBs / editTasa) * 100) / 100;
          
          return {
            ...r,
            impfis: r.impfis || matchedDoc?.impfisfac || "",
            num_doc_orig: r.num_doc_orig || matchedDoc?.num_doc_orig || "",
            co_sucu_in_orig: matchedDoc?.co_sucu_in_orig,
            monto_imp_orig: matchedDoc?.monto_imp_orig,
            impfisfac_orig: matchedDoc?.impfisfac_orig,
            maxBalanceBs: maxFactBalanceBs,
            maxBalanceUsd: maxFactBalanceUsd
          };
        });
      }
    } catch (e) {
      console.error("Error fetching current customer balances for editing:", e);
    }

    editFormasPago = detailData.formas_pago.map((f: any) => {
      const montDocBs = Number(f.mont_doc);
      const montDocUsd = Math.round((montDocBs / editTasa) * 100) / 100;

      return {
        forma_pag: f.forma_pag,
        cod_caja: f.cod_caja || "",
        cod_cta: f.cod_cta || "",
        co_ban: f.co_ban || "",
        co_tar: f.co_tar || "",
        num_doc: f.num_doc || "",
        mont_doc: montDocUsd,
        mont_doc_bs: montDocBs,
        fecha_che: f.fecha_che ? new Date(f.fecha_che).toISOString().substring(0, 10) : new Date().toISOString().substring(0, 10),
      };
    });

    isEditingPayment = true;
  }

  function addEditFormaPago() {
    const initialFp = {
      forma_pag: "EF",
      cod_caja: cajas[0]?.cod_caja || "",
      cod_cta: "",
      co_ban: "",
      co_tar: "",
      num_doc: "",
      mont_doc: 0,
      mont_doc_bs: 0,
      fecha_che: new Date().toISOString().substring(0, 10),
    };
    const isBs = getEditRowCurrency(initialFp) === 'BS';
    if (isBs) {
      initialFp.mont_doc_bs = editSaldoPendienteBs > 0 ? editSaldoPendienteBs : 0;
      initialFp.mont_doc = Math.round((initialFp.mont_doc_bs / editTasa) * 100) / 100;
    } else {
      initialFp.mont_doc = editSaldoPendiente > 0 ? editSaldoPendiente : 0;
      initialFp.mont_doc_bs = Math.round(initialFp.mont_doc * editTasa * 100) / 100;
    }
    editFormasPago.push(initialFp);
  }

  function removeEditFormaPago(index: number) {
    editFormasPago = editFormasPago.filter((_, i) => i !== index);
  }

  function handleEditFormaPagChange(index: number) {
    const fp = editFormasPago[index];
    if (fp.forma_pag === "EF") {
      fp.cod_caja = cajas[0]?.cod_caja || "";
      fp.cod_cta = "";
      fp.co_ban = "";
      fp.co_tar = "";
      fp.num_doc = "";
    } else if (fp.forma_pag === "TJ") {
      fp.cod_caja = cajas[0]?.cod_caja || "";
      fp.cod_cta = "";
      fp.co_ban = "";
      fp.co_tar = tarjetasCredito[0]?.co_tar || "";
      fp.num_doc = "";
    } else if (
      fp.forma_pag === "TE" ||
      fp.forma_pag === "DP" ||
      fp.forma_pag === "CH"
    ) {
      fp.cod_caja = "";
      fp.cod_cta = cuentasBancarias[0]?.cod_cta || "";
      fp.co_ban = bancos[0]?.co_ban || "";
      fp.co_tar = "";
    }
    handleEditCajaCtaChange(index);
  }

  function handleEditCajaCtaChange(index: number) {
    const fp = editFormasPago[index];
    const isBs = getEditRowCurrency(fp) === 'BS';
    if (isBs) {
      fp.mont_doc_bs = fp.mont_doc_bs || Math.round(fp.mont_doc * editTasa * 100) / 100;
      if (Math.abs(editDiferenciaCuadreBs) < 10.00 && editDiferenciaCuadreBs !== 0) {
        fp.mont_doc_bs = Math.round((fp.mont_doc_bs + editDiferenciaCuadreBs) * 100) / 100;
      }
      fp.mont_doc = Math.round((fp.mont_doc_bs / (editTasa > 0 ? editTasa : 1)) * 100) / 100;
    } else {
      fp.mont_doc = fp.mont_doc || Math.round((fp.mont_doc_bs / (editTasa > 0 ? editTasa : 1)) * 100) / 100;
      if (Math.abs(editDiferenciaCuadre) < 0.20 && editDiferenciaCuadre !== 0) {
        fp.mont_doc = Math.round((fp.mont_doc + editDiferenciaCuadre) * 100) / 100;
      }
      fp.mont_doc_bs = Math.round(fp.mont_doc * editTasa * 100) / 100;
    }
  }

  function recalculateEditDocAmounts(index: number) {
    const r = editRenglones[index];
    if (!r) return;

    const allowIva = canApplyEditIvaRetention(r) || Boolean(r.hadSavedIva);
    const allowIslr = canApplyEditIslrRetention(r) || Boolean(r.hadSavedIslr);

    if (!allowIva) {
      r.showIvaDetails = false;
    }
    if (!allowIslr) {
      r.showIslrDetails = false;
    }

    if (r.showIvaDetails && allowIva) {
      if (!r.manual_override_iva && r.reten_iva === 0) {
        const totalNetoBs = r.total_neto > 0 ? r.total_neto : r.maxBalanceBs;
        const montoImpBs = r.total_neto > 0 ? r.monto_imp : Math.round((totalNetoBs - (totalNetoBs / 1.16)) * 100) / 100;
        
        r.base_imponible_iva_bs = r.base_imponible_iva_bs || Math.round((totalNetoBs - montoImpBs - (r.otros1 || 0)) * 100) / 100;
        r.base_imponible_iva = Math.round((r.base_imponible_iva_bs / editTasa) * 100) / 100;
        const porc = getEffectivePorcEsp(detailData) || 75;
        r.reten_iva_bs = Math.round(montoImpBs * (porc / 100) * 100) / 100;
        r.reten_iva = Math.round((r.reten_iva_bs / editTasa) * 100) / 100;
      } else if (r.manual_override_iva) {
        r.reten_iva_bs = Math.round((r.reten_iva || 0) * editTasa * 100) / 100;
      }
    } else {
      r.reten_iva = 0;
      r.reten_iva_bs = 0;
      r.num_comprobante_iva = "";
    }

    if (r.showIslrDetails && allowIslr) {
      if (!r.manual_override_islr && r.reten_islr === 0) {
        const totalNetoBs = r.total_neto > 0 ? r.total_neto : r.maxBalanceBs;
        const baseBs = r.base_imponible_islr_bs > 0 ? r.base_imponible_islr_bs : (totalNetoBs - (r.monto_imp || 0));
        r.reten_islr_bs = Math.round(baseBs * (r.porc_islr / 100) * 100) / 100;
        r.reten_islr = Math.round((r.reten_islr_bs / editTasa) * 100) / 100;
      } else if (r.manual_override_islr) {
        r.reten_islr_bs = Math.round((r.reten_islr || 0) * editTasa * 100) / 100;
      }
    } else {
      r.reten_islr = 0;
      r.reten_islr_bs = 0;
    }
  }

  // Derived variables for Edit mode
  let editTotalCobrado = $derived(
    editRenglones.reduce((acc, r) => {
      const isCredit = isCreditDoc(r.co_tipo_doc);
      const val = Number(r.mont_cob) || 0;
      return isCredit ? acc - val : acc + val;
    }, 0)
  );

  let editTotalCobradoBs = $derived(
    editRenglones.reduce((acc, r) => {
      const isCredit = isCreditDoc(r.co_tipo_doc);
      const val = Number(r.mont_cob_bs) || 0;
      return isCredit ? acc - val : acc + val;
    }, 0)
  );

  let editTotalRetenidoIva = $derived(
    editRenglones.reduce((acc, r) => acc + (Number(r.reten_iva) || 0), 0)
  );

  let editTotalRetenidoIslr = $derived(
    editRenglones.reduce((acc, r) => acc + (Number(r.reten_islr) || 0), 0)
  );

  let editTotalRetenidoIvaVista = $derived(
    editRenglones.reduce((acc, r) => {
      if (isCreditDoc(r.co_tipo_doc) || !canApplyEditIvaRetention(r)) {
        return acc + (r.showIvaDetails ? (Number(r.reten_iva) || 0) : 0);
      }
      const docTasa = editTasa > 0 ? editTasa : 1;
      const porcIva = getEffectivePorcEsp(detailData);
      const theoreticalRetIvaBs = Math.round((r.monto_imp || 0) * (porcIva / 100) * 100) / 100;
      const theoreticalRetIvaUsd = Math.round((theoreticalRetIvaBs / docTasa) * 100) / 100;
      return acc + Math.max(r.reten_iva || 0, theoreticalRetIvaUsd);
    }, 0)
  );

  let editTotalRetenidoIslrVista = $derived(
    editRenglones.reduce((acc, r) => acc + (Number(r.reten_islr) || 0), 0)
  );

  let editTotalInstrumentos = $derived(
    editFormasPago.reduce((acc, curr) => acc + (Number(curr.mont_doc) || 0), 0)
  );

  let editSaldoPendiente = $derived(
    Math.max(
      0,
      editRenglones.reduce((acc, r) => {
        if (isCreditDoc(r.co_tipo_doc)) return acc;
        const docTasa = editTasa > 0 ? editTasa : 1;
        const porcIva = canApplyEditIvaRetention(r) ? getEffectivePorcEsp(detailData) : 0;
        const theoreticalRetIvaBs = Math.round((r.monto_imp || 0) * (porcIva / 100) * 100) / 100;
        const theoreticalRetIvaUsd = Math.round((theoreticalRetIvaBs / docTasa) * 100) / 100;
        
        const appliedRetIva = r.showIvaDetails ? Math.max(r.reten_iva || 0, theoreticalRetIvaUsd) : 0;
        const appliedRetIslr = r.showIslrDetails ? (r.reten_islr || 0) : 0;
        
        return acc + (Number(r.maxBalanceUsd) || 0) - appliedRetIva - appliedRetIslr - (Number(r.mont_cob) || 0);
      }, 0)
    )
  );

  let editSaldoPendienteBs = $derived(
    Math.max(
      0,
      editRenglones.reduce((acc, r) => {
        if (isCreditDoc(r.co_tipo_doc)) return acc;
        const porcIva = canApplyEditIvaRetention(r) ? getEffectivePorcEsp(detailData) : 0;
        const theoreticalRetIvaBs = Math.round((r.monto_imp || 0) * (porcIva / 100) * 100) / 100;
        
        const appliedRetIvaBs = r.showIvaDetails ? Math.max(r.reten_iva_bs || 0, theoreticalRetIvaBs) : 0;
        const appliedRetIslrBs = r.showIslrDetails ? (r.reten_islr_bs || 0) : 0;
        
        return acc + (Number(r.maxBalanceBs) || 0) - appliedRetIvaBs - appliedRetIslrBs - (Number(r.mont_cob_bs) || 0);
      }, 0)
    )
  );

  let hasPendingIvaVoucher = $derived(
    editRenglones.some(r => {
      if (r.showIvaDetails && (Number(r.reten_iva_bs) || 0) > 0) {
        return !String(r.num_comprobante_iva || '').trim();
      }
      if (!canApplyEditIvaRetention(r) || isCreditDoc(r.co_tipo_doc)) {
        return false;
      }
      const porcIva = getEffectivePorcEsp(detailData);
      const theoreticalRetIvaBs = Math.round((r.monto_imp || 0) * (porcIva / 100) * 100) / 100;
      return theoreticalRetIvaBs > 0 && !String(r.num_comprobante_iva || '').trim();
    })
  );

  let editTotalInstrumentosBs = $derived(
    editFormasPago.reduce((acc, fp) => {
      const isBs = getEditRowCurrency(fp) === 'BS';
      return acc + (isBs ? (Number(fp.mont_doc_bs) || 0) : Math.round(fp.mont_doc * editTasa * 100) / 100);
    }, 0)
  );

  let editDiferenciaCuadreBs = $derived(
    Math.round((editTotalCobradoBs - editTotalInstrumentosBs) * 100) / 100
  );

  let editDiferenciaCuadre = $derived(
    Math.round((editDiferenciaCuadreBs / (editTasa > 0 ? editTasa : 1)) * 100) / 100
  );

  async function saveEditPayment() {
    for (const r of editRenglones) {
      if (r.showIvaDetails && r.reten_iva_bs > 0) {
        if (!canApplyEditIvaRetention(r) && !r.hadSavedIva) {
          toast.error(`El cliente o el documento ${r.nro_doc} no califica para retención de IVA.`);
          return;
        }
        const compNum = (r.num_comprobante_iva || "").trim();
        if (!compNum || compNum.toUpperCase() === "S/N" || compNum.toUpperCase() === "SN") {
          toast.error(`Debe ingresar el número de comprobante para la retención de IVA del documento ${r.nro_doc}.`);
          return;
        }
      }
      if (r.showIslrDetails && r.reten_islr_bs > 0) {
        if (!canApplyEditIslrRetention(r) && !r.hadSavedIslr) {
          toast.error(`El cliente o el documento ${r.nro_doc} no califica para retención de ISLR.`);
          return;
        }
      }
    }

    isSavingEdit = true;

    const firstParentDoc = editRenglones.find((r: any) =>
      ['FACT', 'NDEB', 'N/DB', 'GIRO', 'AJPA', 'AJPM'].includes((r.co_tipo_doc || '').trim().toUpperCase())
    );
    const firstParentDocNo = firstParentDoc ? firstParentDoc.nro_doc?.trim() : null;

    const renglones = editRenglones.map(r => {
      const isParent = ['FACT', 'NDEB', 'N/DB', 'GIRO', 'AJPA', 'AJPM'].includes((r.co_tipo_doc || '').trim().toUpperCase());
      return {
        co_tipo_doc: r.co_tipo_doc,
        nro_doc: r.nro_doc,
        mont_cob: r.mont_cob_bs,
        monto_retencion_iva: r.reten_iva_bs,
        monto_retencion: r.reten_islr_bs,
        parent_doc: isParent ? null : (r.parent_doc ? r.parent_doc.trim() : firstParentDocNo)
      };
    });

    const retenciones_iva = editRenglones.filter(r => r.reten_iva_bs > 0).map(r => {
      const today = new Date();
      const periodStr = today.getFullYear() + String(today.getMonth() + 1).padStart(2, "0");
      const isNc = ['N/CR', 'NCR'].includes((r.co_tipo_doc || '').trim().toUpperCase());
      const affectedDoc = isNc
        ? ((r.numero_documento_afectado || r.num_doc_orig || '').trim() || '0')
        : '0';
      return {
        nro_doc_asoc: r.nro_doc,
        tipo_documento: isNc ? 'N/CR' : (r.co_tipo_doc?.trim()?.substring(0, 4) || 'FACT'),
        rif_contribuyente: detailData.rif,
        periodo_impositivo: Number(periodStr),
        fecha_documento: new Date().toISOString(),
        rif_comprador: "J000000000",
        numero_documento: r.nro_doc,
        numero_control_documento: r.n_control || "",
        monto_documento: r.total_neto || r.maxBalanceBs,
        base_imponible: r.base_imponible_iva_bs || 0,
        monto_ret_imp: r.reten_iva_bs || 0,
        numero_documento_afectado: affectedDoc,
        num_comprobante: r.num_comprobante_iva ? r.num_comprobante_iva.trim() : "",
        monto_excento: 0,
        alicuota: r.alicuota_iva
      };
    });

    const retenciones_islr = editRenglones.filter(r => r.reten_islr_bs > 0).map(r => {
      return {
        nro_doc_asoc: r.nro_doc,
        co_islr: r.co_islr,
        monto: r.mont_cob_bs,
        monto_reten: r.reten_islr_bs || 0,
        monto_obj: r.base_imponible_islr_bs > 0 ? r.base_imponible_islr_bs : r.mont_cob_bs,
        sustraendo: 0,
        porc_retn: r.porc_islr
      };
    });

    const formas_pago_cleaned = editFormasPago.map(fp => {
      const isBs = getEditRowCurrency(fp) === 'BS';
      const montDocBs = isBs ? (fp.mont_doc_bs || 0) : Math.round(fp.mont_doc * editTasa * 100) / 100;
      return {
        forma_pag: fp.forma_pag,
        cod_caja: fp.cod_caja || null,
        cod_cta: fp.cod_cta || null,
        co_ban: fp.co_ban || null,
        co_tar: fp.co_tar || null,
        num_doc: fp.num_doc || null,
        mont_doc: montDocBs,
        fecha_che: fp.fecha_che || null
      };
    });

    const payload = {
      co_cli: detailData.co_cli,
      co_ven: detailData.co_ven,
      co_mone: detailData.co_mone?.trim()?.toUpperCase() === 'US$' ? 'USD' : (detailData.co_mone || 'USD'),
      tasa: editTasa,
      descrip: detailData.descrip,
      renglones,
      formas_pago: formas_pago_cleaned,
      retenciones_iva,
      retenciones_islr
    };

    try {
      const res = await fetch(`/api/agent/payments/${detailData.cob_num}?branch_id=${data.selectedBranchId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const resJson = await res.json();
        if (resJson.success) {
          toast.success("¡Cobro actualizado con éxito!");
          isEditingPayment = false;
          detailModalOpen = false;
          detailData = null;
          await invalidateAll();
        } else {
          toast.error(resJson.message || "Error al actualizar el cobro.");
        }
      } else {
        toast.error(`Error HTTP: ${res.statusText}`);
      }
    } catch (e: any) {
      toast.error(`Error de red: ${e.message}`);
    } finally {
      isSavingEdit = false;
    }
  }
</script>

<div class="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
  <PageHeader title={data.title ?? "Historial de Cobros"} icon={Wallet}>
    {#snippet actions()}
      {#if data.canCreate}
        <a
          href="/dashboard/cash/payments?branch_id={selectedBranch}"
          class="header-btn-primary"
        >
          <Plus size={16} />
          Nuevo Cobro
        </a>
      {/if}
    {/snippet}
  </PageHeader>

  <!-- FILTROS -->
  <div
    class="glass p-4 rounded-3xl border border-border-subtle shadow-2xl grid grid-cols-1 md:grid-cols-4 gap-4 items-center mb-6 w-full relative z-20"
  >
    {#if data.branches && data.branches.length > 1}
      <div class="w-full">
        <Combobox
          options={data.branches.map((b: any) => ({ value: b.id, label: b.name }))}
          bind:value={selectedBranch}
          placeholder="Sucursal..."
          icon={Store}
          class="w-full h-12"
          onchange={() => applyFilters(1)}
        />
      </div>
    {/if}

    <div class="w-full {!(data.branches && data.branches.length > 1) ? 'md:col-span-2' : ''}">
      <SearchBar
        bind:value={searchInput}
        isSearching={false}
        onsubmit={() => applyFilters(1)}
        placeholder="Buscar por cliente, RIF, cobro o recibo..."
        className="w-full h-12"
      />
    </div>

    <!-- Date From -->
    <div class="w-full">
      <input
        type="date"
        bind:value={filterFecD}
        onchange={() => applyFilters(1)}
        placeholder="Desde"
        class="w-full h-12 px-4 bg-surface-soft border border-border-subtle rounded-2xl text-xs font-bold text-text-base focus:border-brand-500 outline-none transition-all"
        title="Fecha Cobro Desde"
      />
    </div>

    <!-- Date To -->
    <div class="w-full">
      <input
        type="date"
        bind:value={filterFecH}
        onchange={() => applyFilters(1)}
        placeholder="Hasta"
        class="w-full h-12 px-4 bg-surface-soft border border-border-subtle rounded-2xl text-xs font-bold text-text-base focus:border-brand-500 outline-none transition-all"
        title="Fecha Cobro Hasta"
      />
    </div>
  </div>

  <!-- TABLA DE MOVIMIENTOS -->
  {#if data.error}
    <ConnectionErrorCard error={data.error} onRetry={() => applyFilters(1)} />
  {:else if data.payments && data.payments.length > 0}
    <div class="glass rounded-[32px] border border-white/5 overflow-hidden">
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="border-b border-white/5 bg-white/[0.02] text-text-muted text-xs font-bold uppercase tracking-wider">
              <th class="px-6 py-5">Fecha</th>
              <th class="px-6 py-5">Nro. Cobro</th>
              <th class="px-6 py-5">Factura / Documento</th>
              <th class="px-6 py-5">Cliente</th>
              <th class="px-6 py-5 text-right">Monto</th>
              {#if data.canSeeOthers}
                <th class="px-6 py-5 text-center">Cajero</th>
              {/if}
              <th class="px-6 py-5">Estado</th>
              <th class="px-6 py-5 text-center">Acciones</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-white/5 text-sm text-text-base">
            {#each data.payments as p}
              {@const amounts = getPaymentAmounts(p)}
              <tr class="hover:bg-white/[0.02] transition-colors group">
                <td class="px-6 py-5">
                  <div class="font-bold text-text-base">{new Date(p.fecha).toLocaleDateString('es-VE')}</div>
                  <div class="text-xs text-text-muted/60 mt-0.5">{new Date(p.fecha).toLocaleTimeString('es-VE', {hour: '2-digit', minute:'2-digit'})}</div>
                </td>
                <td class="px-6 py-5">
                  <span
                    class="px-2.5 py-1 rounded-lg bg-surface-soft border border-border-subtle text-xs font-black text-brand-500 group-hover:bg-brand-500 group-hover:border-brand-500 group-hover:text-white transition-all inline-block"
                  >
                    {p.cob_num}
                  </span>
                  {#if p.recibo && p.recibo.trim() !== p.cob_num.trim()}
                    <div class="text-xs text-text-muted/60 mt-1">Recibo: {p.recibo}</div>
                  {/if}
                </td>
                <td class="px-6 py-5">
                  <div class="flex flex-col gap-1.5 items-start">
                    {#each parseDocumentosAsociados(p.documentos_asociados, p.sede_id) as doc}
                      {@const badge = getDocTypeBadge(doc.co_tipo_doc, doc.isFiscal)}
                      <div class="flex flex-col gap-1 items-start">
                        <span
                          class="px-2.5 py-1 rounded-lg bg-surface-soft border border-border-subtle text-xs font-black text-brand-500 group-hover:bg-brand-500 group-hover:border-brand-500 group-hover:text-white transition-all inline-block"
                        >
                          {doc.nro_doc}
                        </span>
                        <span class="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md {badge.class}">
                          {badge.label}
                        </span>
                      </div>
                    {:else}
                      <span class="text-xs text-text-muted/50">---</span>
                    {/each}
                  </div>
                </td>
                <td class="px-6 py-5 max-w-xs">
                  <div class="font-bold truncate">{p.cli_des}</div>
                  <div class="text-xs text-text-muted/60 mt-0.5">{p.co_cli} • {p.rif}</div>
                </td>
                <td class="px-6 py-5 text-right font-bold">
                  <div class="text-base text-text-base">
                    <span class="text-text-muted text-xs font-medium mr-1">USD</span>
                    {amounts.usd.toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                  </div>
                  <div class="text-xs text-text-muted/60 mt-0.5">
                    <span>Bs. </span>
                    {amounts.bs.toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                    <span class="text-[10px] text-text-muted/40 ml-1">(Tasa: {amounts.tasa.toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})})</span>
                  </div>
                </td>
                {#if data.canSeeOthers}
                  <td class="px-6 py-5 text-center">
                    <div class="relative group/tooltip inline-block">
                      <span
                        class="px-3 py-1 rounded-full bg-blue-500/10 text-blue-500 border border-blue-500/20 text-xs font-bold uppercase tracking-wider cursor-help"
                      >
                        {p.co_us_in || "---"}
                      </span>
                      <div class="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/tooltip:block bg-surface-raised border border-border-subtle px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider text-text-base whitespace-nowrap shadow-2xl z-30 pointer-events-none transition-all">
                        {String(p.cashier_name || p.co_us_in || "---").toUpperCase()}
                        <div class="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-border-subtle"></div>
                      </div>
                    </div>
                  </td>
                {/if}
                <td class="px-6 py-5">
                  {#if p.anulado}
                    <span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-red-500/10 text-red-400 border border-red-500/20">
                       Anulado
                    </span>
                  {:else}
                    <span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-green-500/10 text-green-400 border border-green-500/20">
                       Activo
                    </span>
                  {/if}
                </td>
                <td class="px-6 py-5">
                  <div class="flex items-center justify-center gap-2">
                    <!-- Ver Detalle -->
                    <button 
                      onclick={() => openDetail(p.cob_num)}
                      class="p-2 text-text-muted hover:text-brand-500 hover:bg-brand-500/10 rounded-xl transition-all cursor-pointer"
                      title="Ver Detalle"
                    >
                      <Eye size={18} />
                    </button>

                    <!-- Imprimir PDF -->
                    <a
                      href={`/dashboard/cash/payments/${encodeURIComponent(p.cob_num)}/print?branch_id=${encodeURIComponent(data.selectedBranchId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="p-2 text-text-muted hover:text-blue-500 hover:bg-blue-500/10 rounded-xl transition-all cursor-pointer inline-flex items-center justify-center"
                      title="Emitir Reporte PDF"
                    >
                      <Printer size={18} />
                    </a>

                    <!-- Editar -->
                    {#if data.canEdit && !p.anulado}
                      <button 
                        onclick={() => openEditDirectly(p.cob_num)}
                        class="p-2 text-text-muted hover:text-brand-500 hover:bg-brand-500/10 rounded-xl transition-all cursor-pointer"
                        title="Editar Cobro"
                      >
                        <Pen size={18} />
                      </button>
                    {/if}

                    <!-- Anular -->
                    {#if data.canVoid && !p.anulado}
                      <button 
                        onclick={() => openVoidModal(p)}
                        class="p-2 text-text-muted hover:text-amber-500 hover:bg-amber-500/10 rounded-xl transition-all cursor-pointer"
                        title="Anular Cobro"
                      >
                        <Ban size={18} />
                      </button>
                    {/if}

                    <!-- Eliminar -->
                    {#if data.canDelete}
                      <button 
                        onclick={() => openDeleteModal(p)}
                        class="p-2 text-text-muted hover:text-red-500 hover:bg-red-500/10 rounded-xl transition-all cursor-pointer"
                        title="Eliminar Cobro Permanentemente"
                      >
                        <Trash2 size={18} />
                      </button>
                    {/if}
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>

      <!-- PAGINACIÓN -->
      {#if data.pagination && data.pagination.totalPages > 1}
        <div
          class="px-8 py-6 bg-white/[0.02] border-t border-white/5 flex items-center justify-between"
        >
          <p class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted">
            Página <span class="text-text-base">{data.pagination.page}</span> de
            <span class="text-text-base">{data.pagination.totalPages}</span> (Total: {data.pagination.total})
          </p>

          <div class="flex items-center gap-2">
            <button
              disabled={data.pagination.page === 1}
              onclick={() => applyFilters(data.pagination.page - 1)}
              class="h-10 w-10 flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-all border border-white/5 text-text-muted cursor-pointer"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              disabled={data.pagination.page === data.pagination.totalPages}
              onclick={() => applyFilters(data.pagination.page + 1)}
              class="h-10 w-10 flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-all border border-white/5 text-text-muted cursor-pointer"
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </div>
      {/if}
    </div>
  {:else if !data.error}
    <div class="glass p-12 rounded-[40px] border border-white/5 flex flex-col items-center justify-center text-center space-y-4 min-h-[400px]">
      <div class="h-20 w-20 rounded-3xl bg-white/5 flex items-center justify-center text-text-muted/20">
        <Wallet size={48} />
      </div>
      <h2 class="text-2xl font-bold text-text-muted">Sin movimientos registrados</h2>
      <p class="text-text-muted/60 max-w-sm">No se encontraron cobros registrados con los filtros aplicados. Intenta modificarlos o registra uno nuevo.</p>
      <button 
        onclick={clearFilters}
        class="mt-2 text-brand-500 hover:underline text-sm font-bold cursor-pointer"
      >
        Limpiar filtros
      </button>
    </div>
  {/if}
</div>

<!-- MODAL DE DETALLE -->
{#if detailModalOpen}
  <div class="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 md:p-6" transition:fade={{ duration: 150 }}>
    <div class="bg-surface-raised max-w-4xl w-full max-h-[90vh] rounded-[32px] border border-border-bold shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-200 text-text-base">
      
      <!-- Cabecera Modal -->
      <div class="p-6 border-b border-border-subtle flex items-center justify-between bg-surface-soft/40">
        <div class="flex items-center gap-3">
          <div class="h-10 w-10 rounded-xl bg-brand-500/10 flex items-center justify-center text-brand-500">
            <Wallet size={20} />
          </div>
          <div>
            <h3 class="font-black text-xl text-text-base">{isEditingPayment ? "Editar Cobro" : "Detalle de Cobro"}</h3>
            <p class="text-xs text-text-muted">{isEditingPayment ? "Modificar registro en el Agente Profit Plus" : "Consulta de registros del Agente Profit Plus"}</p>
          </div>
        </div>
        <button 
          onclick={() => { detailModalOpen = false; detailData = null; }}
          class="p-2 rounded-xl text-text-muted hover:bg-surface-strong hover:text-text-base transition-all cursor-pointer"
        >
          <X size={20} />
        </button>
      </div>

      <!-- Contenido Modal -->
      <div class="flex-1 overflow-y-auto p-6 md:p-8 space-y-8 custom-scrollbar">
        {#if loadingDetail}
          <div class="flex flex-col items-center justify-center py-20 gap-4">
            <RefreshCw size={40} class="animate-spin text-brand-500" />
            <p class="text-sm font-bold text-text-muted">{isEditingPayment ? 'Preparando formulario de edición...' : 'Buscando información en la sede local...'}</p>
          </div>
        {:else if detailError}
          <div class="bg-red-500/10 border border-red-500/20 rounded-2xl p-6 flex gap-4 text-red-500">
            <AlertCircle size={24} class="shrink-0" />
            <div>
              <h4 class="font-bold">Error al Cargar Detalle</h4>
              <p class="text-sm mt-1">{detailError}</p>
            </div>
          </div>
        {:else if detailData}
          {#if isEditingPayment}
            <!-- MODE EDICIÓN -->
            <div class="space-y-8">
              <!-- Información General Fija -->
              <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div class="bg-surface-soft p-5 rounded-2xl border border-border-subtle">
                  <span class="text-xs text-text-muted uppercase font-bold tracking-wider">Identificador</span>
                  <div class="text-2xl font-black text-brand-500 mt-1">{detailData.cob_num}</div>
                </div>

                <div class="bg-surface-soft p-5 rounded-2xl border border-border-subtle">
                  <span class="text-xs text-text-muted uppercase font-bold tracking-wider">Cliente</span>
                  <div class="text-lg font-bold text-text-base mt-1 truncate">{detailData.cli_des}</div>
                  <div class="text-xs text-text-muted mt-1">{detailData.co_cli} • {detailData.rif}</div>
                </div>

                <div class="bg-surface-soft p-5 rounded-2xl border border-border-subtle">
                  <span class="text-xs text-text-muted uppercase font-bold tracking-wider">Tasa de Cambio</span>
                  <div class="text-2xl font-black text-text-base mt-1">
                    <span class="text-xs text-text-muted font-normal mr-1">Bs. / USD</span>
                    {Number(editTasa).toFixed(2)}
                  </div>
                </div>
              </div>

              <!-- Documentos Amortizados Editables -->
              <div class="space-y-4">
                <h4 class="font-black text-text-base text-lg flex items-center gap-2">
                  <FileText size={18} class="text-brand-500" />
                  Facturas y Deudas a Cobrar
                </h4>
                
                <div class="space-y-4">
                  {#each editRenglones as r, idx}
                    {@const badge = getDocTypeBadge(r.co_tipo_doc, isDocumentoFiscal(r.co_sucu_in, Number(r.monto_imp), detailData?.sede_id || selectedBranch, r.impfis))}
                    {@const showEditIva = canApplyEditIvaRetention(r) || Boolean(r.hadSavedIva)}
                    {@const showEditIslr = canApplyEditIslrRetention(r) || Boolean(r.hadSavedIslr)}
                    <div class="bg-surface-soft/20 rounded-2xl border border-border-subtle p-5 hover:border-white/10 transition-all space-y-4">
                      <!-- Fila Superior -->
                      <div class="flex items-center justify-between">
                        <div class="flex items-center gap-2">
                          <span class="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md {badge.class}">{badge.label}</span>
                          <span class="font-black text-text-base text-base">{r.nro_doc}</span>
                        </div>
                        <div class="flex items-center gap-6">
                          <div class="text-right">
                            <span class="text-[10px] text-text-muted/60 font-black block uppercase tracking-wider">Disponible en Factura</span>
                            <span class="text-sm font-bold text-brand-500">$ {r.maxBalanceUsd.toFixed(2)}</span>
                          </div>
                        </div>
                      </div>
                      
                      <!-- Controles de Abono e Impuestos -->
                      <div class="grid grid-cols-1 {showEditIva && showEditIslr ? 'md:grid-cols-4' : (showEditIva || showEditIslr ? 'md:grid-cols-3' : 'md:grid-cols-2')} gap-4">
                        <!-- Total Factura ($) (Solo Lectura) -->
                        <div>
                          <label class="block text-xs font-black text-text-muted uppercase mb-1.5">Total Factura</label>
                          <span class="block text-sm font-bold text-text-base py-1.5 font-mono">
                            $ {(r.total_neto / editTasa).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                          <span class="block text-xs text-text-muted font-bold mt-1.5">
                            Bs. {(r.total_neto || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>

                        <!-- Total IVA ($) (Solo Lectura) -->
                        <div>
                          <label class="block text-xs font-black text-text-muted uppercase mb-1.5">Total IVA</label>
                          <span class="block text-sm font-bold text-text-base py-1.5 font-mono">
                            $ {(r.monto_imp / editTasa).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                          <span class="block text-xs text-text-muted font-bold mt-1.5">
                            Bs. {(r.monto_imp || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>

                        <!-- Retención de IVA ($) -->
                        {#if showEditIva}
                        <div>
                          <div class="flex justify-between items-center mb-1.5">
                            <label class="block text-xs font-black text-text-muted uppercase">Reten. IVA ($)</label>
                            <button
                              type="button"
                              onclick={() => {
                                r.showIvaDetails = !r.showIvaDetails;
                                if (!r.showIvaDetails) {
                                  r.reten_iva_bs = 0;
                                  r.reten_iva = 0;
                                  r.manual_override_iva = true;
                                } else {
                                  r.manual_override_iva = false;
                                }
                                recalculateEditDocAmounts(idx);
                              }}
                              class="text-xs text-brand-500 font-bold hover:underline cursor-pointer"
                            >
                              {r.showIvaDetails ? "Cerrar" : "Agregar"}
                            </button>
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            value={r.showIvaDetails ? r.reten_iva : (() => {
                              const porcIva = canApplyEditIvaRetention(r) ? getEffectivePorcEsp(detailData) : 0;
                              const theoreticalRetIvaBs = Math.round((r.monto_imp || 0) * (porcIva / 100) * 100) / 100;
                              return Math.round((theoreticalRetIvaBs / (editTasa > 0 ? editTasa : 1)) * 100) / 100;
                            })()}
                            readonly={!r.showIvaDetails}
                            oninput={(e) => {
                              r.reten_iva = Number(e.currentTarget.value) || 0;
                              r.manual_override_iva = true;
                              recalculateEditDocAmounts(idx);
                            }}
                            class="w-full bg-surface-soft border border-border-subtle px-3 py-1.5 rounded-xl text-sm font-bold text-green-400 text-right focus:border-brand-500 focus:ring-0 focus:outline-hidden disabled:opacity-50"
                          />
                          <span class="block text-xs text-green-500 font-black text-right mt-1.5">
                            Bs. {(
                              r.showIvaDetails ? (r.reten_iva_bs || 0) : (() => {
                                const porcIva = canApplyEditIvaRetention(r) ? getEffectivePorcEsp(detailData) : 0;
                                return Math.round((r.monto_imp || 0) * (porcIva / 100) * 100) / 100;
                              })()
                            ).toLocaleString("de-DE", { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        {/if}

                        <!-- Retención de ISLR ($) -->
                        {#if showEditIslr}
                        <div>
                          <div class="flex justify-between items-center mb-1.5">
                            <label class="block text-xs font-black text-text-muted uppercase">Reten. ISLR ($)</label>
                            <button
                              type="button"
                              onclick={() => {
                                r.showIslrDetails = !r.showIslrDetails;
                                if (!r.showIslrDetails) {
                                  r.reten_islr_bs = 0;
                                  r.reten_islr = 0;
                                  r.manual_override_islr = true;
                                } else {
                                  r.manual_override_islr = false;
                                }
                                recalculateEditDocAmounts(idx);
                              }}
                              class="text-xs text-brand-500 font-bold hover:underline cursor-pointer"
                            >
                              {r.showIslrDetails ? "Cerrar" : "Agregar"}
                            </button>
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            bind:value={r.reten_islr}
                            readonly={!r.showIslrDetails}
                            oninput={() => {
                              r.manual_override_islr = true;
                              recalculateEditDocAmounts(idx);
                            }}
                            class="w-full bg-surface-soft border border-border-subtle px-3 py-1.5 rounded-xl text-sm font-bold text-amber-400 text-right focus:border-brand-500 focus:ring-0 focus:outline-hidden disabled:opacity-50"
                          />
                          <span class="block text-xs text-amber-400 font-black text-right mt-1.5">
                            Bs. {(r.reten_islr_bs || 0).toLocaleString("de-DE", { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        {/if}
                      </div>

                      <!-- Subpanel Comprobante IVA -->
                      {#if r.showIvaDetails && showEditIva}
                        <div class="bg-green-500/5 border border-green-500/20 p-4 rounded-2xl space-y-3 text-xs">
                          <span class="font-bold text-green-400">Datos Comprobante Retención IVA</span>
                          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <span class="text-[9px] text-text-muted font-bold block mb-1">NRO. COMPROBANTE</span>
                              <input
                                type="text"
                                placeholder="Ej: 2026060001"
                                bind:value={r.num_comprobante_iva}
                                class="w-full bg-surface-soft border border-border-subtle px-2 py-1.5 rounded-lg text-xs"
                              />
                            </div>
                            <div>
                              <span class="text-[9px] text-text-muted font-bold block mb-1">BASE IMPONIBLE ($)</span>
                              <input
                                type="number"
                                step="0.01"
                                readonly
                                bind:value={r.base_imponible_iva}
                                class="w-full bg-surface-soft/50 border border-border-subtle px-2 py-1.5 rounded-lg text-xs text-right opacity-70 cursor-not-allowed"
                              />
                            </div>
                            <div>
                              <span class="text-[9px] text-text-muted font-bold block mb-1">ALÍCUOTA (%)</span>
                              <input
                                type="number"
                                readonly
                                bind:value={r.alicuota_iva}
                                class="w-full bg-surface-soft/50 border border-border-subtle px-2 py-1.5 rounded-lg text-xs text-right opacity-70 cursor-not-allowed"
                              />
                            </div>
                          </div>
                        </div>
                      {/if}

                      <!-- Subpanel ISLR -->
                      {#if r.showIslrDetails && showEditIslr}
                        <div class="bg-amber-500/5 border border-amber-500/20 p-4 rounded-2xl space-y-3 text-xs">
                          <span class="font-bold text-amber-300">Datos Retención ISLR / Municipal</span>
                          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <span class="text-[9px] text-text-muted font-bold block mb-1">CONCEPTO</span>
                              <Combobox
                                options={[
                                  { value: "072", label: "072 = Servicio de Flete" },
                                  { value: "055", label: "055 = Servicio de Corte" },
                                ]}
                                bind:value={r.co_islr}
                                clearable={false}
                                searchable={false}
                                buttonClass="h-9 rounded-xl text-xs"
                                class="w-full"
                                onchange={() => {
                                  r.porc_islr = r.co_islr === '072' ? 3 : 2;
                                  r.manual_override_islr = false;
                                  r.reten_islr = 0;
                                  recalculateEditDocAmounts(idx);
                                }}
                              />
                            </div>
                            <div>
                              <span class="text-[9px] text-text-muted font-bold block mb-1">BASE IMPONIBLE (Bs.)</span>
                              <input
                                type="number"
                                step="0.01"
                                bind:value={r.base_imponible_islr_bs}
                                oninput={() => {
                                  r.manual_override_islr = false;
                                  r.reten_islr = 0;
                                  recalculateEditDocAmounts(idx);
                                }}
                                class="w-full bg-surface-soft border border-border-subtle px-2 py-1.5 rounded-lg text-xs text-right"
                              />
                            </div>
                            <div>
                              <span class="text-[9px] text-text-muted font-bold block mb-1">PORCENTAJE (%)</span>
                              <input
                                type="number"
                                step="0.1"
                                disabled
                                bind:value={r.porc_islr}
                                class="w-full bg-surface-soft/50 border border-border-subtle px-2 py-1.5 rounded-lg text-xs text-right opacity-70 cursor-not-allowed"
                              />
                            </div>
                          </div>
                        </div>
                      {/if}
                    </div>
                  {/each}
                </div>
              </div>

              <!-- Instrumentos de Pago Editables -->
              <div class="space-y-4">
                <div class="flex items-center justify-between">
                  <h4 class="font-black text-text-base text-lg flex items-center gap-2">
                    <CreditCard size={18} class="text-brand-500" />
                    Instrumentos de Pago Recibidos
                  </h4>
                  <button
                    type="button"
                    onclick={addEditFormaPago}
                    class="px-4 py-2 bg-brand-500/10 hover:bg-brand-500/20 border border-brand-500/30 text-brand-400 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus size={14} />
                    Agregar Instrumento
                  </button>
                </div>
                
                <div class="space-y-4">
                  {#each editFormasPago as fp, fpIdx}
                    <div class="bg-surface-soft/20 rounded-2xl border border-border-subtle p-5 hover:border-white/10 transition-all space-y-4 relative">
                      <button
                        type="button"
                        onclick={() => removeEditFormaPago(fpIdx)}
                        class="absolute top-4 right-4 text-text-muted hover:text-red-400 p-1.5 rounded-lg hover:bg-white/5 transition-all cursor-pointer"
                        title="Eliminar"
                      >
                        <Trash2 size={14} />
                      </button>

                      <div class="space-y-3 text-xs">
                        <!-- Tipo Instrumento -->
                        <div>
                          <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">Forma de Pago</span>
                          <Combobox
                            options={[
                              { value: "EF", label: "Efectivo" },
                              { value: "TJ", label: "Tarjeta de Débito/Crédito" },
                              { value: "TE", label: "Transferencia Bancaria" },
                              { value: "DP", label: "Depósito Bancario" },
                              { value: "CH", label: "Cheque" },
                            ]}
                            bind:value={fp.forma_pag}
                            compact={true}
                            clearable={false}
                            searchable={false}
                            buttonClass="rounded-xl text-xs"
                            class="w-full"
                            onchange={() => handleEditFormaPagChange(fpIdx)}
                          />
                        </div>

                        <!-- Caja (Para EF o TJ) -->
                        {#if fp.forma_pag === "EF" || fp.forma_pag === "TJ"}
                          <div>
                            <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">Caja Destino</span>
                            <Combobox
                              options={cajas.map((c: any) => ({
                                value: c.cod_caja,
                                label: `${c.descrip} (${c.co_mone?.trim()})`,
                              }))}
                              bind:value={fp.cod_caja}
                              compact={true}
                              clearable={false}
                              buttonClass="rounded-xl text-xs"
                              class="w-full"
                              onchange={() => handleEditCajaCtaChange(fpIdx)}
                            />
                          </div>
                        {/if}

                        <!-- Banco Emisor y Cuenta Destino (TE, DP, CH) -->
                        {#if fp.forma_pag === "TE" || fp.forma_pag === "DP" || fp.forma_pag === "CH"}
                          <div class="space-y-3">
                            <div>
                              <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">Banco Emisor</span>
                              <Combobox
                                options={bancos.map((b: any) => ({
                                  value: b.co_ban,
                                  label: `${String(b.co_ban || "").trim()} - ${String(b.ban_des || "").trim()}`,
                                }))}
                                bind:value={fp.co_ban}
                                compact={true}
                                clearable={false}
                                buttonClass="rounded-xl text-xs"
                                class="w-full"
                              />
                            </div>
                            <div>
                              <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">Cuenta Destino</span>
                              <Combobox
                                options={cuentasBancarias.map((cb: any) => ({
                                  value: cb.cod_cta,
                                  label: `${cb.cod_cta?.trim()} - ${cb.num_cta} (${cb.co_mone?.trim()})`,
                                }))}
                                bind:value={fp.cod_cta}
                                compact={true}
                                clearable={false}
                                buttonClass="rounded-xl text-xs"
                                class="w-full"
                                onchange={() => handleEditCajaCtaChange(fpIdx)}
                              />
                            </div>
                          </div>
                        {/if}

                        <!-- Tarjeta -->
                        {#if fp.forma_pag === "TJ"}
                          <div>
                            <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">Tipo Tarjeta</span>
                            <Combobox
                              options={tarjetasCredito.map((t: any) => ({
                                value: t.co_tar,
                                label: t.tar_des,
                              }))}
                              bind:value={fp.co_tar}
                              compact={true}
                              clearable={false}
                              buttonClass="rounded-xl text-xs"
                              class="w-full"
                            />
                          </div>
                        {/if}

                        <!-- Datos Referencia / Fecha -->
                        {#if fp.forma_pag !== "EF"}
                          <div class="grid grid-cols-2 gap-2">
                            <div>
                              <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">Nro. Referencia</span>
                              <input
                                type="text"
                                placeholder="Ej: 098765"
                                bind:value={fp.num_doc}
                                class="w-full h-10 px-3 bg-surface-soft border border-border-subtle rounded-xl focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 outline-none transition-all font-bold text-xs text-text-base"
                              />
                            </div>
                            <div>
                              <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">Fecha Cheque/Transf</span>
                              <input
                                type="date"
                                bind:value={fp.fecha_che}
                                class="w-full h-10 px-3 bg-surface-soft border border-border-subtle rounded-xl focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 outline-none transition-all font-bold text-xs text-text-base"
                              />
                            </div>
                          </div>
                        {/if}

                        <!-- Monto -->
                        <div>
                          <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">Monto Instrumento ({getEditRowCurrency(fp) === 'BS' ? 'Bs.' : 'USD'})</span>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="0.00"
                            value={getEditRowCurrency(fp) === 'BS' ? (fp.mont_doc_bs || 0) : fp.mont_doc}
                            oninput={(e) => {
                              const val = Number(e.currentTarget.value) || 0;
                              if (getEditRowCurrency(fp) === 'BS') {
                                fp.mont_doc_bs = val;
                                fp.mont_doc = Math.round((val / (editTasa > 0 ? editTasa : 1)) * 100) / 100;
                              } else {
                                fp.mont_doc = val;
                                fp.mont_doc_bs = Math.round(val * editTasa * 100) / 100;
                              }
                            }}
                            class="w-full h-10 px-3 bg-surface-soft border border-border-subtle rounded-xl focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 outline-none transition-all font-black text-xs text-text-base text-right"
                          />
                          <span class="block text-[9px] text-text-muted/60 text-right mt-1 font-bold">
                            {getEditRowCurrency(fp) === 'BS' ? 'Equivalente USD:' : 'Equivalente Bs.:'} {(
                              getEditRowCurrency(fp) === 'BS'
                                ? (fp.mont_doc || 0)
                                : (fp.mont_doc_bs || 0)
                            ).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>

                      </div>
                    </div>
                  {/each}
                </div>
              </div>

              <!-- Resumen y Diferencia de Cuadre -->
              <div class="glass p-6 rounded-2xl border border-white/10 grid grid-cols-1 md:grid-cols-5 gap-6 bg-brand-500/[0.01] text-xs">
                <div>
                  <span class="text-xs text-text-muted font-bold block">Saldo pendiente por cobrar ($)</span>
                  <span class="text-lg font-black text-brand-400 mt-1 block">$ {editSaldoPendiente.toFixed(2)}</span>
                  <span class="text-xs text-text-muted/60 mt-0.5 block">Bs. {editSaldoPendienteBs.toLocaleString("de-DE", { minimumFractionDigits: 2 })}</span>
                </div>
                <div>
                  <span class="text-xs text-text-muted font-bold block">Total Recibido ($)</span>
                  <span class="text-lg font-black text-text-base mt-1 block">$ {editTotalInstrumentos.toFixed(2)}</span>
                  <span class="text-xs text-text-muted/60 mt-0.5 block">Bs. {editTotalInstrumentosBs.toLocaleString("de-DE", { minimumFractionDigits: 2 })}</span>
                </div>
                {#if editTotalRetenidoIvaVista > 0 || hasPendingIvaVoucher}
                <div>
                  <span class="text-xs text-text-muted font-bold block">Retenciones IVA</span>
                  {#if hasPendingIvaVoucher}
                    <span class="inline-flex items-center gap-1 bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs font-bold px-2.5 py-1 rounded-full mt-1.5 font-mono">
                      Pendiente
                    </span>
                  {:else}
                    <span class="text-lg font-black text-green-400 mt-1 block font-mono">$ {editTotalRetenidoIvaVista.toFixed(2)}</span>
                  {/if}
                </div>
                {/if}
                {#if editTotalRetenidoIslrVista > 0}
                <div>
                  <span class="text-xs text-text-muted font-bold block">Retenciones ISLR</span>
                  <span class="text-lg font-black text-amber-300 mt-1 block font-mono">$ {editTotalRetenidoIslrVista.toFixed(2)}</span>
                </div>
                {/if}
                <div>
                  <span class="text-xs text-text-muted font-bold block">Diferencia de Cuadre</span>
                  {#if editDiferenciaCuadre === 0}
                    <span class="inline-flex items-center gap-1 bg-green-500/10 text-green-400 border border-green-500/20 text-xs font-bold px-2.5 py-1 rounded-full mt-1.5 font-mono">
                      <CheckCircle size={12} />
                      Cuadrado
                    </span>
                  {:else}
                    <span class="text-lg font-black text-red-400 mt-1 block font-mono">$ {editDiferenciaCuadre.toFixed(2)}</span>
                  {/if}
                </div>
              </div>
            </div>
          {:else}
            <!-- VISTA DETALLE ORIGINAL -->
            {@const detailAmounts = getPaymentAmounts(detailData)}
            <!-- Información General -->
            <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div class="bg-white/5 p-5 rounded-2xl border border-white/5">
                <span class="text-xs text-text-muted/60 uppercase font-bold tracking-wider">Identificador</span>
                <div class="text-2xl font-black text-brand-500 mt-1">{detailData.cob_num}</div>
                {#if detailData.recibo && detailData.recibo.trim() !== detailData.cob_num.trim()}
                  <div class="text-xs text-text-muted mt-1">Recibo: {detailData.recibo}</div>
                {/if}
              </div>

              <div class="bg-white/5 p-5 rounded-2xl border border-white/5">
                <span class="text-xs text-text-muted/60 uppercase font-bold tracking-wider">Cliente</span>
                <div class="text-lg font-bold text-text-base mt-1 truncate">{detailData.cli_des}</div>
                <div class="text-xs text-text-muted mt-1">{detailData.co_cli} • {detailData.rif}</div>
              </div>

              <div class="bg-white/5 p-5 rounded-2xl border border-white/5">
                <span class="text-xs text-text-muted/60 uppercase font-bold tracking-wider">Monto Total</span>
                <div class="text-2xl font-black text-text-base mt-1">
                  <span class="text-sm text-text-muted font-normal mr-1">USD</span>
                  {detailAmounts.usd.toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                </div>
                <div class="text-xs text-text-muted mt-1">
                  <span>Equivalente: Bs. </span>
                  {detailAmounts.bs.toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                </div>
                <div class="text-[10px] text-text-muted/50 mt-1">Tasa: {Number(detailData.tasa).toFixed(4)} • {new Date(detailData.fecha).toLocaleDateString('es-VE')}</div>
              </div>
            </div>

            <!-- Documentos Amortizados -->
            <div class="space-y-3">
              <h4 class="font-black text-text-base text-lg flex items-center gap-2">
                <FileText size={18} class="text-brand-500" />
                Documentos Amortizados
              </h4>
              <div class="glass rounded-2xl border border-white/5 overflow-hidden">
                <table class="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="bg-white/[0.02] border-b border-white/5 text-text-muted font-bold uppercase">
                      <th class="px-4 py-3">Reng</th>
                      <th class="px-4 py-3">Tipo Doc</th>
                      <th class="px-4 py-3">Nro Documento</th>
                      <th class="px-4 py-3 text-right">Abono Cobrado</th>
                      <th class="px-4 py-3 text-right">IGTF (3%)</th>
                      <th class="px-4 py-3 text-right">Retención IVA</th>
                      <th class="px-4 py-3 text-right">Retención ISLR</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-white/5 text-text-base">
                    {#each detailData.renglones || [] as r}
                      {@const badge = getDocTypeBadge(r.co_tipo_doc, isDocumentoFiscal(r.co_sucu_in, Number(r.monto_imp), detailData?.sede_id || selectedBranch))}
                      <tr class="hover:bg-white/[0.01]">
                        <td class="px-4 py-3.5 text-text-muted font-bold">{r.reng_num}</td>
                        <td class="px-4 py-3.5">
                          <span class="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md {badge.class}">{badge.label}</span>
                        </td>
                        <td class="px-4 py-3.5 font-bold text-brand-500">{r.nro_doc}</td>
                        <td class="px-4 py-3.5 text-right">
                          <div class="font-black {isCreditDoc(r.co_tipo_doc) ? 'text-emerald-600 dark:text-emerald-400' : 'text-text-base'}">
                            {isCreditDoc(r.co_tipo_doc) ? '-' : ''}$ {Number(r.mont_cob / (detailData.tasa > 0 ? detailData.tasa : 1)).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                          </div>
                          <div class="text-[10px] {isCreditDoc(r.co_tipo_doc) ? 'text-emerald-700 dark:text-emerald-500 font-bold' : 'text-text-muted/60'}">
                            {isCreditDoc(r.co_tipo_doc) ? '-' : ''}Bs. {Number(r.mont_cob).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                          </div>
                        </td>
                        <td class="px-4 py-3.5 text-right">
                          {#if r.otros1 > 0}
                            <div class="font-bold text-brand-400">
                              {Number(r.otros1 / (detailData.tasa > 0 ? detailData.tasa : 1)).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                            </div>
                            <div class="text-[10px] text-text-muted/60">
                              Bs. {Number(r.otros1).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                            </div>
                          {:else}
                            <span class="text-text-muted/50">—</span>
                          {/if}
                        </td>
                        <td class="px-4 py-3.5 text-right">
                          {#if r.monto_retencion_iva > 0}
                            <div class="font-bold text-green-400">
                              {Number(r.monto_retencion_iva / (detailData.tasa > 0 ? detailData.tasa : 1)).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                            </div>
                            <div class="text-[10px] text-text-muted/60">
                              Bs. {Number(r.monto_retencion_iva).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                            </div>
                          {:else}
                            <span class="text-text-muted/50">—</span>
                          {/if}
                        </td>
                        <td class="px-4 py-3.5 text-right">
                          {#if r.monto_retencion > 0}
                            <div class="font-bold text-amber-300">
                              {Number(r.monto_retencion / (detailData.tasa > 0 ? detailData.tasa : 1)).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                            </div>
                            <div class="text-[10px] text-text-muted/60">
                              Bs. {Number(r.monto_retencion).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                            </div>
                          {:else}
                            <span class="text-text-muted/50">—</span>
                          {/if}
                        </td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            </div>

            <!-- Formas de Pago / Cuadre -->
            <div class="space-y-3">
              <h4 class="font-black text-text-base text-lg flex items-center gap-2">
                <CreditCard size={18} class="text-brand-500" />
                Instrumentos de Pago Recibidos
              </h4>
              <div class="glass rounded-2xl border border-white/5 overflow-hidden">
                <table class="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="bg-white/[0.02] border-b border-white/5 text-text-muted font-bold uppercase">
                      <th class="px-4 py-3">Reng</th>
                      <th class="px-4 py-3">Forma de Pago</th>
                      <th class="px-4 py-3">Caja / Cuenta</th>
                      <th class="px-4 py-3">Banco / Tarjeta</th>
                      <th class="px-4 py-3">Nro. Ref</th>
                      <th class="px-4 py-3 text-right">Monto Recibido</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-white/5 text-text-base">
                    {#each detailData.formas_pago || [] as f}
                      <tr class="hover:bg-white/[0.01]">
                        <td class="px-4 py-3.5 text-text-muted font-bold">{f.reng_num}</td>
                        <td class="px-4 py-3.5">
                          <span class="font-bold">{formatFormaPag(f.forma_pag)}</span>
                        </td>
                        <td class="px-4 py-3.5">
                          {#if f.cod_caja}
                            <div class="font-medium text-text-base">{f.cod_caja}</div>
                            <div class="text-[10px] text-text-muted/60">{f.caja_des}</div>
                          {:else if f.cod_cta}
                            <div class="font-medium text-text-base">{f.cod_cta}</div>
                            <div class="text-[10px] text-text-muted/60">{f.cta_des}</div>
                          {:else}
                            <span class="text-text-muted/50">—</span>
                          {/if}
                        </td>
                        <td class="px-4 py-3.5">
                          {#if f.co_ban}
                            <div class="font-medium text-text-base">{f.co_ban}</div>
                            <div class="text-[10px] text-text-muted/60">{f.ban_des}</div>
                          {:else if f.co_tar}
                            <div class="font-medium text-text-base">{f.co_tar}</div>
                            <div class="text-[10px] text-text-muted/60">{f.tar_des}</div>
                          {:else}
                            <span class="text-text-muted/50">—</span>
                          {/if}
                        </td>
                        <td class="px-4 py-3.5 text-text-muted">{f.num_doc || '—'}</td>
                        <td class="px-4 py-3.5 text-right">
                          <div class="font-black text-brand-500">
                            {Number(f.mont_doc / (detailData.tasa > 0 ? detailData.tasa : 1)).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                          </div>
                          <div class="text-[10px] text-text-muted/60">
                            Bs. {Number(f.mont_doc).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                          </div>
                        </td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            </div>

            <!-- Desglose de Retenciones -->
            {#if (detailData.retenciones_iva && detailData.retenciones_iva.length > 0) || (detailData.retenciones_islr && detailData.retenciones_islr.length > 0)}
              <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                {#if detailData.retenciones_iva && detailData.retenciones_iva.length > 0}
                  <div class="space-y-3">
                    <h5 class="font-bold text-text-base text-sm flex items-center gap-1.5 text-green-400">
                      <CheckCircle size={16} />
                      Detalle Retenciones IVA
                    </h5>
                    <div class="bg-white/5 p-4 rounded-2xl border border-white/5 space-y-3 text-xs">
                      {#each detailData.retenciones_iva as ri}
                        <div class="border-b border-white/5 pb-2 last:border-b-0 last:pb-0">
                          <div class="flex justify-between font-bold text-text-base">
                            <span>Comprobante: {ri.num_comprobante}</span>
                            <span class="text-green-400">USD {Number(ri.monto_ret_imp / (detailData.tasa > 0 ? detailData.tasa : 1)).toFixed(2)}</span>
                          </div>
                          <div class="flex justify-between text-text-muted/70 mt-1">
                            <span>Base Imponible: USD {Number(ri.base_imponible / (detailData.tasa > 0 ? detailData.tasa : 1)).toFixed(2)} ({ri.alicuota}%)</span>
                            <span>
                              {#if ri.tipo_documento?.trim() === 'N/CR'}
                                N/CR: {ri.numero_documento || ri.nro_doc} → Origen: {ri.numero_documento_afectado}
                              {:else}
                                Doc: {ri.nro_doc || ri.numero_documento || ri.numero_documento_afectado}
                              {/if}
                            </span>
                          </div>
                          <div class="flex justify-between text-[10px] text-text-muted/50 mt-0.5">
                            <span>Base Imp. Bs: {Number(ri.base_imponible).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                            <span>Ret. Imp. Bs: {Number(ri.monto_ret_imp).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                          </div>
                        </div>
                      {/each}
                    </div>
                  </div>
                {/if}

                {#if detailData.retenciones_islr && detailData.retenciones_islr.length > 0}
                  <div class="space-y-3">
                    <h5 class="font-bold text-text-base text-sm flex items-center gap-1.5 text-amber-300">
                      <CheckCircle size={16} />
                      Detalle Retenciones ISLR / Mun.
                    </h5>
                    <div class="bg-white/5 p-4 rounded-2xl border border-white/5 space-y-3 text-xs">
                      {#each detailData.retenciones_islr as rn}
                        <div class="border-b border-white/5 pb-2 last:border-b-0 last:pb-0">
                          <div class="flex justify-between font-bold text-text-base">
                            <span>Concepto: {rn.co_islr}</span>
                            <span class="text-amber-300">USD {Number(rn.monto_reten / (detailData.tasa > 0 ? detailData.tasa : 1)).toFixed(2)}</span>
                          </div>
                          <div class="flex justify-between text-text-muted/70 mt-1">
                            <span>Monto Objeto: USD {Number(rn.monto_obj / (detailData.tasa > 0 ? detailData.tasa : 1)).toFixed(2)} ({rn.porc_retn}%)</span>
                          </div>
                          <div class="flex justify-between text-[10px] text-text-muted/50 mt-0.5">
                            <span>Monto Obj. Bs: {Number(rn.monto_obj).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                            <span>Retenido Bs: {Number(rn.monto_reten).toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                          </div>
                        </div>
                      {/each}
                    </div>
                  </div>
                {/if}
              </div>
            {/if}
          {/if}
        {/if}
      </div>

      <!-- Pie Modal -->
      <div class="p-6 border-t border-white/5 flex justify-between bg-white/[0.02]">
        {#if isEditingPayment}
          <button 
            type="button"
            onclick={() => { isEditingPayment = false; detailModalOpen = false; detailData = null; }}
            disabled={isSavingEdit}
            class="px-6 py-3 rounded-xl font-bold bg-white/5 hover:bg-white/10 text-text-base transition-all text-sm disabled:opacity-50 cursor-pointer"
          >
            Cancelar
          </button>
          <button 
            type="button"
            onclick={saveEditPayment}
            disabled={isSavingEdit}
            class="px-6 py-3 rounded-xl font-bold bg-brand-600 hover:bg-brand-500 text-white transition-all text-sm disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
          >
            {#if isSavingEdit}
              <RefreshCw size={14} class="animate-spin" />
              Guardando...
            {:else}
              Guardar Cambios
            {/if}
          </button>
        {:else}
          <button 
            onclick={() => { detailModalOpen = false; detailData = null; }}
            class="px-6 py-3 rounded-xl font-bold bg-white/5 hover:bg-white/10 text-text-base transition-all text-sm cursor-pointer"
          >
            Cerrar
          </button>
          <div class="flex items-center gap-2">
            {#if detailData}
              <a
                href={`/dashboard/cash/payments/${encodeURIComponent(detailData.cob_num)}/print?branch_id=${encodeURIComponent(data.selectedBranchId)}`}
                target="_blank"
                rel="noopener noreferrer"
                class="px-5 py-3 rounded-xl font-bold bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/30 transition-all text-sm cursor-pointer inline-flex items-center gap-1.5"
              >
                <Printer size={15} />
                Imprimir PDF
              </a>
            {/if}
            {#if data.canEdit && detailData && (detailData.anulado === false || detailData.anulado === 0 || String(detailData.anulado).trim() === '0' || String(detailData.anulado).trim().toLowerCase() === 'false')}
              <button
                onclick={startEditing}
                class="px-6 py-3 rounded-xl font-bold bg-brand-500/10 hover:bg-brand-500/20 text-brand-400 border border-brand-500/30 transition-all text-sm cursor-pointer flex items-center gap-1.5"
              >
                Editar Cobro
              </button>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}

<!-- MODAL DE ANULACIÓN -->
{#if showVoidModal}
  <div class="fixed inset-0 z-[60] flex items-center justify-center p-4">
    <div 
      class="absolute inset-0 bg-black/60 backdrop-blur-sm"
      onclick={() => !isVoiding && (showVoidModal = false)}
      onkeydown={(e) => e.key === "Escape" && !isVoiding && (showVoidModal = false)}
      role="button"
      tabindex="-1"
    ></div>

    <div 
      class="bg-surface-raised w-full max-w-md rounded-[40px] border border-border-bold shadow-2xl relative z-10 overflow-hidden text-text-base"
    >
      <div class="p-8 text-center space-y-6">
        <div
          class="h-20 w-20 rounded-3xl bg-amber-500/20 text-amber-500 flex items-center justify-center mx-auto shadow-lg shadow-amber-500/10"
        >
          <Ban size={40} />
        </div>

        <div class="space-y-2">
          <h2 class="text-2xl font-black tracking-tight text-text-base">Confirmar Anulación</h2>
          <p class="text-text-muted text-sm px-2">
            ¿Estás seguro de que deseas anular el cobro 
            <span class="text-text-base font-bold">{paymentToVoid?.cob_num}</span>? Esta acción revertirá los saldos y documentos en Profit Plus.
          </p>
        </div>

        {#if paymentToVoid}
          {@const voidAmounts = getPaymentAmounts(paymentToVoid)}
          <div class="bg-surface-soft p-4 rounded-2xl border border-border-subtle text-left space-y-1 text-xs text-text-muted">
            <p><span class="font-bold text-text-base">Cliente:</span> {paymentToVoid.cli_des}</p>
            <p><span class="font-bold text-text-base">Fecha:</span> {new Date(paymentToVoid.fecha).toLocaleDateString('es-VE')}</p>
            <p>
              <span class="font-bold text-text-base">Monto:</span> USD {voidAmounts.usd.toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
              (Bs. {voidAmounts.bs.toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})})
            </p>
          </div>
        {/if}

        <form 
          method="POST" 
          action="?/voidPayment" 
          class="space-y-4 pt-2"
          use:enhance={() => {
            isVoiding = true;
            return async ({ result, update }) => {
              isVoiding = false;
              if (result.type === 'success') {
                showVoidModal = false;
                toast.success((result as any).data?.message || 'Cobro anulado exitosamente');
                await update();
              } else if (result.type === 'failure') {
                toast.error((result.data as any)?.message || 'Error al anular el cobro');
              } else if (result.type === 'error') {
                toast.error((result.error as any)?.message || 'Error inesperado al anular el cobro');
              }
            };
          }}
        >
          <input type="hidden" name="cob_num" value={paymentToVoid?.cob_num} />
          <input type="hidden" name="branch_id" value={data.selectedBranchId} />

          <div class="space-y-2 text-left">
            <label for="void-pass" class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1">
              Contraseña de Confirmación
            </label>
            <div class="relative">
              <Lock
                size={18}
                class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40"
              />
              <input 
                type="password" 
                id="void-pass" 
                name="password"
                required
                bind:value={voidPassword}
                placeholder="Introduzca su contraseña"
                class="w-full h-14 bg-surface-base border border-border-bold rounded-2xl pl-12 pr-5 focus:border-amber-500 outline-none transition-all text-text-base"
              />
            </div>
          </div>

          <div class="flex gap-3 pt-4">
            <button 
              type="button"
              onclick={() => (showVoidModal = false)}
              disabled={isVoiding}
              class="flex-1 h-14 rounded-2xl font-bold bg-surface-soft hover:bg-surface-strong transition-all text-text-muted hover:text-text-base border border-border-subtle cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button 
              type="submit"
              disabled={isVoiding || !voidPassword}
              class="flex-1 h-14 rounded-2xl font-bold bg-amber-500 hover:bg-amber-400 text-black shadow-lg shadow-amber-500/20 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {#if isVoiding}
                <Loader2 size={18} class="animate-spin" />
              {:else}
                <Check size={18} />
                Confirmar
              {/if}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
{/if}

<!-- MODAL DE CONFIRMACIÓN DE ELIMINACIÓN -->
{#if showDeleteModal && paymentToDelete}
  <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
    <div 
      class="absolute inset-0 bg-black/60 backdrop-blur-sm"
      onclick={() => !isDeleting && (showDeleteModal = false)}
      onkeydown={(e) => e.key === 'Escape' && !isDeleting && (showDeleteModal = false)}
      role="button"
      tabindex="-1"
    ></div>

    <div class="bg-surface-raised w-full max-w-md rounded-[40px] border border-red-500/20 shadow-2xl relative z-10 overflow-hidden text-text-base">
      <div class="p-8 text-center space-y-6">
        <div class="h-20 w-20 rounded-3xl bg-red-500/20 text-red-500 flex items-center justify-center mx-auto shadow-lg shadow-red-500/10">
          <Trash2 size={40} />
        </div>

        <div class="space-y-2">
          <h2 class="text-2xl font-black tracking-tight text-text-base">Confirmar Eliminación</h2>
          <p class="text-text-muted text-sm px-4">
            ¿Estás seguro de que deseas eliminar permanentemente el cobro 
            <span class="text-text-base font-bold font-mono">{paymentToDelete.cob_num}</span>?
            Esta acción eliminará el registro en Profit Plus y restaurará el saldo de las facturas asociadas.
          </p>
        </div>

        {#if paymentToDelete}
          {@const delAmounts = getPaymentAmounts(paymentToDelete)}
          <div class="bg-surface-soft/60 rounded-2xl p-4 text-xs text-left space-y-1.5 border border-border-subtle">
            <p><span class="font-bold text-text-base">Cliente:</span> {paymentToDelete.cli_des}</p>
            <p><span class="font-bold text-text-base">Fecha:</span> {new Date(paymentToDelete.fecha).toLocaleDateString('es-VE')}</p>
            <p>
              <span class="font-bold text-text-base">Monto:</span> USD {delAmounts.usd.toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
              (Bs. {delAmounts.bs.toLocaleString('de-DE', {minimumFractionDigits: 2, maximumFractionDigits: 2})})
            </p>
          </div>
        {/if}

        <form 
          method="POST" 
          action="?/deletePayment" 
          class="space-y-4 pt-2"
          use:enhance={() => {
            isDeleting = true;
            return async ({ result, update }) => {
              isDeleting = false;
              if (result.type === 'success') {
                showDeleteModal = false;
                toast.success((result as any).data?.message || 'Cobro eliminado exitosamente');
                await update();
              } else if (result.type === 'failure') {
                toast.error((result.data as any)?.message || 'Error al eliminar el cobro');
              } else if (result.type === 'error') {
                toast.error((result.error as any)?.message || 'Error inesperado al eliminar el cobro');
              }
            };
          }}
        >
          <input type="hidden" name="cob_num" value={paymentToDelete.cob_num} />
          <input type="hidden" name="branch_id" value={data.selectedBranchId} />

          <div class="space-y-2 text-left">
            <label for="delete-pass" class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1">
              Contraseña de Confirmación
            </label>
            <div class="relative">
              <Lock
                size={18}
                class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40"
              />
              <input 
                type="password" 
                id="delete-pass" 
                name="password"
                required
                bind:value={deletePassword}
                placeholder="Introduzca su contraseña"
                class="w-full h-14 bg-surface-base border border-border-bold rounded-2xl pl-12 pr-5 focus:border-red-500 outline-none transition-all text-text-base"
              />
            </div>
          </div>

          <div class="flex gap-3 pt-4">
            <button 
              type="button"
              onclick={() => (showDeleteModal = false)}
              disabled={isDeleting}
              class="flex-1 h-14 rounded-2xl font-bold bg-surface-soft hover:bg-surface-strong transition-all text-text-muted hover:text-text-base border border-border-subtle cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button 
              type="submit"
              disabled={isDeleting || !deletePassword}
              class="flex-1 h-14 rounded-2xl font-bold bg-red-500 hover:bg-red-600 text-white shadow-lg shadow-red-500/20 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {#if isDeleting}
                <Loader2 size={18} class="animate-spin" />
              {:else}
                <Trash2 size={18} />
                Eliminar Cobro
              {/if}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
{/if}
