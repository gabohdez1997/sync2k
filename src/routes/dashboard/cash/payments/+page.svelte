<!-- src/routes/dashboard/cash/payments/+page.svelte -->
<script lang="ts">
  import { onMount } from "svelte";
  import { fade, slide } from "svelte/transition";
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import {
    Wallet,
    Plus,
    Calendar,
    X,
    Trash2,
    AlertCircle,
    RefreshCw,
    AlertTriangle,
    Building,
    CreditCard,
    Landmark,
    CheckCircle,
    Check,
    Info,
    User,
    Receipt,
    History,
    Store,
    ChevronDown,
    ShoppingBag,
    Clock,
    KeyRound,
    Coins,
  } from "lucide-svelte";
  import { toast } from "svelte-sonner";
  import ImportItemCard from "$lib/components/ui/ImportItemCard.svelte";
  import AuthorizeEditModal from "$lib/components/ui/AuthorizeEditModal.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import SearchBar from "$lib/components/ui/SearchBar.svelte";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import {
    isPersonaNaturalClient,
    isContribuyenteEspecialClient,
    getEffectivePorcEsp,
    canClientRetainIslr,
    isGubernamentalClient,
  } from "$lib/retention-eligibility";

  let { data } = $props();

  // Constantes y Helpers de Tipos de Documento
  const CREDIT_DOC_TYPES = ["N/CR", "NCR", "AJNA", "AJNM", "ADEL"];
  const DEBIT_DOC_TYPES = ["FACT", "NDEB", "N/DB", "GIRO", "AJPA", "AJPM"];
  const isCreditDoc = (t: string | undefined | null) =>
    CREDIT_DOC_TYPES.includes((t || "").trim().toUpperCase());
  const isCreditNote = (t: string | undefined | null) =>
    ["N/CR", "NCR"].includes((t || "").trim().toUpperCase());
  const isDebitDoc = (t: string | undefined | null) =>
    DEBIT_DOC_TYPES.includes((t || "").trim().toUpperCase());
  const DEBIT_RETENTION_DOC_TYPES = ["FACT", "NDEB", "N/DB"];
  const isDebitRetentionDocType = (t: string | undefined | null) =>
    DEBIT_RETENTION_DOC_TYPES.includes((t || "").trim().toUpperCase());

  function isDocumentoFiscal(
    co_sucu_in: string | undefined | null,
    monto_imp: number,
    sede_id: string | undefined | null,
    impfisfac?: string | undefined | null,
  ): boolean {
    if (Boolean((impfisfac || "").trim())) return true;
    if (Number(monto_imp) > 0) return true;

    const targetBranch = sede_id || selectedBranch;
    const bConfig = data.branches?.find(
      (b: any) =>
        String(b.id).toLowerCase() === String(targetBranch).toLowerCase(),
    );
    if (!bConfig) return false;

    let codes = bConfig.profit_branch_codes;
    if (typeof codes === "string") {
      try {
        codes = JSON.parse(codes);
      } catch (_) {}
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
      String(co_sucu_in || "")
        .trim()
        .toUpperCase() ===
      String(found.code || "")
        .trim()
        .toUpperCase()
    );
  }

  function getNcrOriginDocNum(doc: any): string {
    if (!doc) return "";
    const fromOrigJoin = String(doc.num_doc_orig || "").trim();
    if (fromOrigJoin) return fromOrigJoin;
    const rawDocOrig = String(doc.doc_orig || "")
      .trim()
      .toUpperCase();
    const rawNroOrig = String(doc.nro_orig || "").trim();
    if (["FACT", "N/DB", "NDEB"].includes(rawDocOrig) && rawNroOrig) {
      return rawNroOrig;
    }
    return "";
  }

  function isNcrOriginFiscal(doc: any): boolean {
    if (!doc || !isCreditNote(doc.co_tipo_doc)) return false;
    const origNum = getNcrOriginDocNum(doc);
    if (!origNum) {
      // Respaldo si el documento viene con nro_orig de DEVO pero sin campos enriquecidos aún
      if (String(doc.nro_orig || "").trim()) {
        return isDocumentoFiscal(
          doc.co_sucu_in,
          Number(doc.monto_imp || 0),
          doc.sede_id || selectedBranch,
          doc.impfisfac,
        );
      }
      return false;
    }

    const hasExplicitOrigMeta =
      doc.co_sucu_in_orig !== undefined ||
      doc.monto_imp_orig !== undefined ||
      doc.impfisfac_orig !== undefined;

    if (hasExplicitOrigMeta) {
      return isDocumentoFiscal(
        doc.co_sucu_in_orig,
        Number(doc.monto_imp_orig || 0),
        doc.sede_id || selectedBranch,
        doc.impfisfac_orig,
      );
    }

    return isDocumentoFiscal(
      doc.co_sucu_in,
      Number(doc.monto_imp || 0),
      doc.sede_id || selectedBranch,
      doc.impfisfac,
    );
  }

  function canApplyIvaRetentionOnDoc(doc: any): boolean {
    if (!doc || !selectedClient) return false;
    if (!isContribuyenteEspecialClient(selectedClient)) return false;
    if (Number(doc.monto_imp || 0) <= 0) return false;
    if (isCreditDoc(doc.co_tipo_doc)) {
      if (!isCreditNote(doc.co_tipo_doc)) return false;
      return isNcrOriginFiscal(doc);
    }
    if (!isDebitRetentionDocType(doc.co_tipo_doc)) return false;
    return isDocumentoFiscal(
      doc.co_sucu_in,
      Number(doc.monto_imp || 0),
      doc.sede_id || selectedBranch,
      doc.impfisfac,
    );
  }

  function canApplyIslrRetentionOnDoc(doc: any): boolean {
    if (!doc || !selectedClient) return false;
    if (!canClientRetainIslr(selectedClient)) return false;
    if (!isDebitRetentionDocType(doc.co_tipo_doc)) return false;
    return isDocumentoFiscal(
      doc.co_sucu_in,
      Number(doc.monto_imp || 0),
      doc.sede_id || selectedBranch,
      doc.impfisfac,
    );
  }

  function getDocBaseIslrBs(doc: any): number {
    if (!doc) return 0;
    if (Number(doc.base_islr_default) > 0) {
      return Math.round(Number(doc.base_islr_default) * 100) / 100;
    }
    const baseFromDoc =
      (Number(doc.total_neto) || 0) -
      (Number(doc.monto_imp) || 0) -
      (Number(doc.otros1) || 0);
    return Math.max(0, Math.round(baseFromDoc * 100) / 100);
  }

  function resolveTabulador(
    tab: string | undefined | null,
    rif: string | undefined | null,
    tipoPer: string | undefined | null,
  ): string {
    const cleanTab = String(tab || "").trim();
    if (cleanTab && cleanTab !== "" && cleanTab !== "0") return cleanTab;
    if (tipoPer === "1") return "5"; // Persona Natural Residente
    if (tipoPer === "2") return "6"; // Persona Natural No Residente
    if (tipoPer === "3") return "7"; // Persona Jurídica Domiciliada
    if (tipoPer === "4") return "8"; // Persona Jurídica No Domiciliada
    const cleanRif = String(rif || "")
      .trim()
      .toUpperCase();
    if (cleanRif.startsWith("V") || cleanRif.startsWith("E")) return "5";
    return "7";
  }

  function getTabDescription(tabCode: string): string {
    const t = (data.tabuladores || []).find(
      (x: any) => String(x.co_tab).trim() === String(tabCode).trim(),
    );
    if (t?.tab_des) return t.tab_des.trim();
    if (tabCode === "5") return "Persona Natural Residente (PNR)";
    if (tabCode === "6") return "Persona Natural No Residente (PNNR)";
    if (tabCode === "7") return "Persona Jurídica Domiciliada (PJD)";
    if (tabCode === "8") return "Persona Jurídica No Domiciliada (PJND)";
    return `Tabulador ${tabCode}`;
  }

  function getEffectiveClientTab(): string {
    return resolveTabulador(
      selectedClient?.co_tab,
      selectedClient?.rif || selectedClient?.co_cli,
      selectedClient?.tipo_per,
    );
  }

  function getConceptosForClient(): any[] {
    const currentTab = getEffectiveClientTab();
    const list = data.conceptosIslr || [];
    const filteredByTab = list.filter(
      (c: any) => String(c.co_tab || "").trim() === currentTab,
    );
    const candidateList = filteredByTab.length > 0 ? filteredByTab : list;

    const currentBranchObj = data.branches?.find(
      (b: any) => b.id === selectedBranch,
    );
    const allowed =
      currentBranchObj?.allowed_islr_concepts ||
      currentBranchObj?.sql_config?.profit_defaults?.allowed_islr_concepts;

    if (Array.isArray(allowed) && allowed.length > 0) {
      const filtered = candidateList.filter((c: any) =>
        allowed.includes(String(c.co_islr || "").trim()),
      );
      if (filtered.length > 0) return filtered;
    }

    return candidateList;
  }

  function resolveConceptValues(
    conceptObj: any,
    coIslr: string,
    currentTab: string,
  ) {
    let porcRet = Number(conceptObj?.porc_ret ?? 0);
    let porcImp = Number(conceptObj?.porc_imp ?? 100);
    let sustraen = Number(conceptObj?.sustraen ?? 0);

    if (porcRet === 0) {
      if (currentTab === "5") {
        porcRet = 3;
        porcImp = 100;
        sustraen = 107.5;
      } else {
        porcRet = coIslr === "072" || coIslr === "083" ? 3 : 2;
        porcImp = 100;
        sustraen = 0;
      }
    }

    return { porcRet, porcImp, sustraen };
  }

  function handleConceptChange(docNo: string, doc: any, selectedCode: string) {
    const inp = docInputs[docNo];
    if (!inp) return;
    inp.co_islr = selectedCode.trim();
    inp.manual_override_islr = false;

    const currentTab = getEffectiveClientTab();
    const allList = data.conceptosIslr || [];
    const foundInTab = allList.find(
      (c: any) =>
        String(c.co_tab || "").trim() === currentTab &&
        String(c.co_islr || "").trim() === inp.co_islr,
    );
    const found =
      foundInTab ||
      allList.find((c: any) => String(c.co_islr || "").trim() === inp.co_islr);

    const { porcRet, porcImp, sustraen } = resolveConceptValues(
      found,
      inp.co_islr,
      currentTab,
    );
    inp.porc_islr = porcRet;
    inp.porc_base_islr = porcImp;
    inp.sustraendo_islr_bs = sustraen;
    if (inp.islr_lines && inp.islr_lines[0]) {
      inp.islr_lines[0].co_islr = inp.co_islr;
      inp.islr_lines[0].porc_islr = porcRet;
      inp.islr_lines[0].porc_base_islr = porcImp;
      inp.islr_lines[0].sustraendo_islr_bs = sustraen;
    }
    recalculateDocAmounts(docNo, doc);
  }

  function ensureIslrLines(inp: any, doc: any) {
    if (!inp) return;
    const docTasa = doc.tasa > 0 ? doc.tasa : 1;
    const docTotalBaseBs = getDocBaseIslrBs(doc);

    if (!Array.isArray(inp.islr_lines) || inp.islr_lines.length === 0) {
      const baseBs =
        Number(inp.base_imponible_islr_bs) > 0
          ? Number(inp.base_imponible_islr_bs)
          : docTotalBaseBs;
      inp.islr_lines = [
        {
          id: `islr_${Date.now()}_0`,
          co_islr: inp.co_islr || "055",
          porc_islr: inp.porc_islr || 2,
          porc_base_islr: inp.porc_base_islr ?? 100,
          sustraendo_islr_bs: inp.sustraendo_islr_bs || 0,
          base_imponible_islr: Math.round((baseBs / docTasa) * 100) / 100,
          base_imponible_islr_bs: baseBs,
          reten_islr: inp.reten_islr || 0,
          reten_islr_bs: inp.reten_islr_bs || 0,
        },
      ];
    } else if (
      inp.islr_lines.length === 1 &&
      (Number(inp.islr_lines[0].base_imponible_islr_bs) || 0) === 0 &&
      docTotalBaseBs > 0
    ) {
      inp.islr_lines[0].base_imponible_islr_bs = docTotalBaseBs;
      inp.islr_lines[0].base_imponible_islr =
        Math.round((docTotalBaseBs / docTasa) * 100) / 100;
    }
  }

  function addIslrConceptLine(docNo: string, doc: any) {
    const inp = docInputs[docNo];
    if (!inp) return;
    ensureIslrLines(inp, doc);
    const docTasa = doc.tasa > 0 ? doc.tasa : 1;
    const docTotalBaseBs = getDocBaseIslrBs(doc);
    const currentlyAssignedBs = inp.islr_lines.reduce(
      (sum: number, l: any) => sum + (Number(l.base_imponible_islr_bs) || 0),
      0,
    );
    const remainingBaseBs = Math.max(
      0,
      Math.round((docTotalBaseBs - currentlyAssignedBs) * 100) / 100,
    );
    const initialLineBaseBs =
      remainingBaseBs > 0 ? remainingBaseBs : docTotalBaseBs;

    const clientConceptos = getConceptosForClient();
    const currentTab = getEffectiveClientTab();
    const usedCodes = new Set(
      inp.islr_lines.map((l: any) => String(l.co_islr).trim()),
    );
    const nextConcept =
      clientConceptos.find(
        (c: any) => !usedCodes.has(String(c.co_islr).trim()),
      ) || clientConceptos[0];
    const nextCode = nextConcept
      ? String(nextConcept.co_islr).trim()
      : currentTab === "5"
        ? "083"
        : "055";
    const { porcRet, porcImp, sustraen } = resolveConceptValues(
      nextConcept,
      nextCode,
      currentTab,
    );

    inp.islr_lines.push({
      id: `islr_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      co_islr: nextCode,
      porc_islr: porcRet,
      porc_base_islr: porcImp,
      sustraendo_islr_bs: sustraen,
      base_imponible_islr_bs: initialLineBaseBs,
      base_imponible_islr:
        Math.round((initialLineBaseBs / docTasa) * 100) / 100,
      reten_islr: 0,
      reten_islr_bs: 0,
    });

    recalculateDocAmounts(docNo, doc);
  }

  function removeIslrConceptLine(docNo: string, doc: any, index: number) {
    const inp = docInputs[docNo];
    if (!inp || !inp.islr_lines || inp.islr_lines.length <= 1) return;
    inp.islr_lines.splice(index, 1);
    recalculateDocAmounts(docNo, doc);
  }

  function assignRemainingBaseToLine(
    docNo: string,
    doc: any,
    lineIndex: number,
  ) {
    const inp = docInputs[docNo];
    if (!inp || !inp.islr_lines || !inp.islr_lines[lineIndex]) return;
    const docTotalBaseBs = getDocBaseIslrBs(doc);
    const otherLinesAssigned = inp.islr_lines.reduce(
      (sum: number, l: any, idx: number) =>
        idx === lineIndex ? sum : sum + (Number(l.base_imponible_islr_bs) || 0),
      0,
    );
    const remaining = Math.max(
      0,
      Math.round((docTotalBaseBs - otherLinesAssigned) * 100) / 100,
    );
    inp.islr_lines[lineIndex].base_imponible_islr_bs = remaining;
    inp.islr_lines[lineIndex].manual_override_islr = false;
    recalculateDocAmounts(docNo, doc);
  }

  function setLineToFullBase(docNo: string, doc: any, lineIndex: number) {
    const inp = docInputs[docNo];
    if (!inp || !inp.islr_lines || !inp.islr_lines[lineIndex]) return;
    const docTotalBaseBs = getDocBaseIslrBs(doc);
    inp.islr_lines[lineIndex].base_imponible_islr_bs = docTotalBaseBs;
    inp.islr_lines[lineIndex].manual_override_islr = false;
    recalculateDocAmounts(docNo, doc);
  }

  function handleLineConceptChange(
    docNo: string,
    doc: any,
    lineIndex: number,
    selectedCode: string,
  ) {
    const inp = docInputs[docNo];
    if (!inp) return;
    ensureIslrLines(inp, doc);
    const line = inp.islr_lines[lineIndex];
    if (!line) return;

    line.co_islr = selectedCode.trim();
    line.manual_override_islr = false;
    inp.manual_override_islr = false;

    const currentTab = getEffectiveClientTab();
    const allList = data.conceptosIslr || [];
    const foundInTab = allList.find(
      (c: any) =>
        String(c.co_tab || "").trim() === currentTab &&
        String(c.co_islr || "").trim() === line.co_islr,
    );
    const found =
      foundInTab ||
      allList.find((c: any) => String(c.co_islr || "").trim() === line.co_islr);

    const { porcRet, porcImp, sustraen } = resolveConceptValues(
      found,
      line.co_islr,
      currentTab,
    );
    line.porc_islr = porcRet;
    line.porc_base_islr = porcImp;
    line.sustraendo_islr_bs = sustraen;
    recalculateDocAmounts(docNo, doc);
  }

  function onClientTabChange() {
    const currentTab = getEffectiveClientTab();
    const clientConceptos = getConceptosForClient();
    const defaultConceptObj =
      currentTab === "5"
        ? clientConceptos.find((c: any) => c.co_islr.trim() === "083") ||
          clientConceptos.find((c: any) => c.co_islr.trim() === "002") ||
          clientConceptos[0]
        : clientConceptos.find((c: any) => c.co_islr.trim() === "055") ||
          clientConceptos.find((c: any) => c.co_islr.trim() === "072") ||
          clientConceptos[0];

    documentos.forEach((doc) => {
      const nro = doc.nro_doc.trim();
      const inp = docInputs[nro];
      if (inp && defaultConceptObj) {
        const defaultCode = defaultConceptObj.co_islr.trim();
        inp.co_islr = defaultCode;
        const { porcRet, porcImp, sustraen } = resolveConceptValues(
          defaultConceptObj,
          inp.co_islr,
          currentTab,
        );
        inp.porc_islr = porcRet;
        inp.porc_base_islr = porcImp;
        inp.sustraendo_islr_bs = sustraen;
        inp.manual_override_islr = false;

        if (Array.isArray(inp.islr_lines) && inp.islr_lines.length > 0) {
          inp.islr_lines.forEach((line: any, lIdx: number) => {
            const lineCode = String(line.co_islr || "").trim();
            const matchInTab = clientConceptos.find(
              (c: any) => String(c.co_islr || "").trim() === lineCode,
            );
            const targetConcept =
              lIdx === 0 && inp.islr_lines.length === 1 && !line.manual_override_islr
                ? defaultConceptObj
                : matchInTab || defaultConceptObj;
            const resolvedCode = targetConcept.co_islr.trim();
            const vals = resolveConceptValues(targetConcept, resolvedCode, currentTab);
            line.co_islr = resolvedCode;
            line.porc_islr = vals.porcRet;
            line.porc_base_islr = vals.porcImp;
            line.sustraendo_islr_bs = vals.sustraen;
            line.manual_override_islr = false;
          });
          inp.co_islr = inp.islr_lines[0].co_islr;
        }

        if (checkedDocs[nro]) {
          recalculateDocAmounts(nro, doc, false);
        }
      }
    });
    syncSinglePaymentInstrument();
  }

  // Prioridad de consumo de créditos para amortizar deudas:
  // 1. Notas de Crédito comerciales / devoluciones (N/CR, NCR) -> DEBEN liquidarse primero ("matar la NCR")
  // 2. Ajustes negativos directos sobre ventas (AJNA)
  // 3. Anticipos / Adelantos generales de dinero (ADEL, AJNM)
  // Dentro del mismo nivel de prioridad: FIFO por fecha más antigua (fec_emis)
  function getCreditDocPriority(tipo: string | undefined | null): number {
    const t = (tipo || "").trim().toUpperCase();
    if (t === "N/CR" || t === "NCR") return 1;
    if (t === "AJNA") return 2;
    if (t === "AJNM" || t === "ADEL") return 3;
    return 4;
  }

  function getDocTypeBadge(co_tipo_doc: string) {
    const t = (co_tipo_doc || "").trim().toUpperCase();
    if (t === "FACT") {
      return {
        label: "Factura",
        class:
          "bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20",
      };
    }
    if (t === "AJPM" || t === "AJPA") {
      return {
        label: "Reintegro",
        class:
          "bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20",
      };
    }
    if (t === "AJNM" || t === "AJNA") {
      return {
        label: "Anticipo",
        class:
          "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20",
      };
    }
    if (t === "N/CR" || t === "NCR") {
      return {
        label: "Nota de Crédito",
        class:
          "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20",
      };
    }
    if (t === "N/DB" || t === "NDEB") {
      return {
        label: "Nota de Débito",
        class:
          "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20",
      };
    }
    if (t === "GIRO") {
      return {
        label: "Giro",
        class:
          "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20",
      };
    }
    if (t === "ADEL") {
      return {
        label: "Adelanto",
        class:
          "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20",
      };
    }
    return {
      label: t,
      class: "bg-surface-soft border border-border-subtle text-text-muted",
    };
  }

  // Estado del Formulario
  let co_cli = $state("");
  let selectedClient = $state<any>(null);
  let searchQuery = $state("");
  let pendingInvoices = $state<any[]>([]);
  let searchingInvoices = $state(false);
  let loadingDocs = $state(false);
  let currentExchangeRate = $state(1);
  const todayDateStr = new Date().toISOString().split("T")[0];
  let fechaCobro = $state(todayDateStr);
  let generarDiferencial = $state(true);
  let loadingTasa = $state(false);
  let tasaFechaInfo = $state<string | null>(null);
  let tasaEsExacta = $state(true);

  // Documentos cargados del cliente
  let documentos = $state<any[]>([]);
  let checkedDocs = $state<Record<string, boolean>>({});
  let selectedDocOrder = $state<string[]>([]);

  // Datos de retenciones y abonos por documento
  let docInputs = $state<
    Record<
      string,
      {
        mont_cob: number;
        mont_cob_bs?: number;
        reten_iva: number;
        reten_iva_bs?: number;
        porc_ret_iva?: number;
        num_comprobante_iva: string;
        numero_documento_afectado_iva?: string;
        base_imponible_iva: number;
        base_imponible_iva_bs?: number;
        alicuota_iva: number;
        reten_islr: number;
        reten_islr_bs: number;
        co_islr: string;
        porc_islr: number;
        porc_base_islr?: number;
        sustraendo_islr_bs?: number;
        base_imponible_islr: number;
        base_imponible_islr_bs: number;
        islr_lines?: Array<{
          id: string;
          co_islr: string;
          porc_islr: number;
          porc_base_islr?: number;
          sustraendo_islr_bs?: number;
          base_imponible_islr: number;
          base_imponible_islr_bs: number;
          reten_islr: number;
          reten_islr_bs: number;
          manual_override_islr?: boolean;
          authorized_by?: string;
        }>;
        showIvaDetails: boolean;
        showIslrDetails: boolean;
        manual_override_iva?: boolean;
        manual_override_islr?: boolean;
        manual_override_timbre?: boolean;
        reten_timbre_bs?: number;
        authorized_iva_by?: string;
        authorized_timbre_by?: string;
        manual_override_abono?: boolean;
        yaTieneRetIva?: boolean;
        nro_comp_iva_previo?: string;
        monto_ret_iva_previo_bs?: number;
        monto_ret_iva_previo_usd?: number;
        yaTieneRetIslr?: boolean;
        nro_comp_islr_previo?: string;
        monto_ret_islr_previo_bs?: number;
        monto_ret_islr_previo_usd?: number;
        saldo_remanente_bs?: number;
        saldo_remanente_usd?: number;
        es_abono_parcial?: boolean;
      }
    >
  >({});

  let formasPago = $state<any[]>([]);

  // Reactivo: Auto-distribuir el total de instrumentos de pago y notas de crédito/ajustes negativos a las facturas/ajustes positivos seleccionados
  $effect(() => {
    // 1. Calcular la deuda neta total requerida por todos los documentos de débito seleccionados (Facturas, AJPA, AJPM, etc.)
    let totalDebtNeededBs = 0;
    let totalDebtNeededUsd = 0;

    for (const doc of documentos) {
      const nro = doc.nro_doc.trim();
      if (!checkedDocs[nro]) continue;
      if (isCreditDoc(doc.co_tipo_doc)) continue;

      const inp = docInputs[nro];
      const docTasa = doc.tasa > 0 ? doc.tasa : 1;
      const retIvaBs =
        !inp?.yaTieneRetIva && inp?.showIvaDetails
          ? Number(inp.reten_iva_bs) || 0
          : 0;
      const retIslrBs =
        !inp?.yaTieneRetIslr && inp?.showIslrDetails
          ? Number(inp.reten_islr_bs) || 0
          : 0;
      const retIvaUsd =
        !inp?.yaTieneRetIva && inp?.showIvaDetails
          ? Number(inp.reten_iva) || 0
          : 0;
      const retIslrUsd =
        !inp?.yaTieneRetIslr && inp?.showIslrDetails
          ? Number(inp.reten_islr) || 0
          : 0;

      const isFactura = doc.co_tipo_doc?.trim()?.toUpperCase() === "FACT";
      const docFecEmisStr = doc.fec_emis
        ? new Date(doc.fec_emis).toISOString().split("T")[0]
        : "";
      const isPreviousDateDoc = docFecEmisStr && docFecEmisStr < fechaCobro;
      let diffBs = 0;
      if (
        generarDiferencial &&
        isFactura &&
        isPreviousDateDoc &&
        doc.saldo > 0 &&
        currentExchangeRate > docTasa
      ) {
        const saldoUsd = doc.saldo / docTasa;
        const montoBsActual =
          Math.round(saldoUsd * currentExchangeRate * 100) / 100;
        diffBs = Math.max(
          0,
          Math.round((montoBsActual - doc.saldo) * 100) / 100,
        );
      }

      const maxAbonoBs = Math.max(
        0,
        Math.round((doc.saldo - retIvaBs - retIslrBs + diffBs) * 100) / 100,
      );
      const maxAbonoUsd = Math.max(
        0,
        Math.round((doc.saldo / docTasa - retIvaUsd - retIslrUsd) * 100) / 100,
      );

      totalDebtNeededBs += maxAbonoBs;
      totalDebtNeededUsd += maxAbonoUsd;
    }

    // 2. Prorratear los Documentos de Crédito (N/CR, AJNA, AJNM, ADEL) limitando su abono a la deuda neta a cubrir
    let remainingDebtToCoverBs = Math.round(totalDebtNeededBs * 100) / 100;
    let remainingDebtToCoverUsd = Math.round(totalDebtNeededUsd * 100) / 100;

    let totalCreditAppliedBs = 0;
    let totalCreditAppliedUsd = 0;

    // Ordenar los créditos según el orden en que el usuario los fue seleccionando
    // Quien se seleccionó primero se consume primero ("la prioridad deberia ser segun se vayan seleccionando los documentos")
    // Fallback: N/CR primero si no se tiene orden registrado
    const sortedCreditDocs = documentos
      .filter((d) => isCreditDoc(d.co_tipo_doc))
      .slice()
      .sort((a, b) => {
        const nroA = a.nro_doc.trim();
        const nroB = b.nro_doc.trim();
        const idxA = selectedDocOrder.indexOf(nroA);
        const idxB = selectedDocOrder.indexOf(nroB);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        const pA = getCreditDocPriority(a.co_tipo_doc);
        const pB = getCreditDocPriority(b.co_tipo_doc);
        if (pA !== pB) return pA - pB;
        const timeA = new Date(a.fec_emis || 0).getTime();
        const timeB = new Date(b.fec_emis || 0).getTime();
        if (timeA !== timeB) return timeA - timeB;
        return nroA.localeCompare(nroB);
      });

    for (const doc of sortedCreditDocs) {
      const nro = doc.nro_doc.trim();
      const inp = docInputs[nro];
      if (!inp) continue;

      const docTasa = doc.tasa > 0 ? doc.tasa : 1;
      const docSaldoUsd = Math.round((doc.saldo / docTasa) * 100) / 100;

      if (!checkedDocs[nro]) {
        inp.mont_cob = 0;
        inp.mont_cob_bs = 0;
        inp.saldo_remanente_bs = doc.saldo;
        inp.saldo_remanente_usd = docSaldoUsd;
        inp.es_abono_parcial = false;
        continue;
      }

      const retIvaBs =
        !inp.yaTieneRetIva && inp.showIvaDetails
          ? Number(inp.reten_iva_bs) || 0
          : 0;
      const retIvaUsd =
        !inp.yaTieneRetIva && inp.showIvaDetails
          ? Number(inp.reten_iva) || 0
          : 0;

      const netCreditBs = Math.max(
        0,
        Math.round((doc.saldo - retIvaBs) * 100) / 100,
      );
      const netCreditUsd = Math.max(
        0,
        Math.round((docSaldoUsd - retIvaUsd) * 100) / 100,
      );

      // Monto a aplicar: hasta agotar la deuda pendiente o el saldo neto disponible de este crédito (descontando su retención de IVA si aplica)
      let appliedUsd = Math.min(netCreditUsd, remainingDebtToCoverUsd);
      let appliedBs = Math.min(netCreditBs, remainingDebtToCoverBs);

      let remanenteUsd = Math.max(
        0,
        Math.round((netCreditUsd - appliedUsd) * 100) / 100,
      );
      let remanenteBs = Math.max(
        0,
        Math.round((netCreditBs - appliedBs) * 100) / 100,
      );

      // Si hay deuda a cubrir y el remanente en Bs es insignificante (<= 0.05 Bs por redondeo o centavos),
      // significa que el crédito neto se consume al 100% contra las facturas seleccionadas.
      if (
        netCreditBs > 0 &&
        remainingDebtToCoverBs > 0 &&
        (remanenteBs <= 0.05 ||
          (remanenteUsd <= 0.02 &&
            remainingDebtToCoverBs >= netCreditBs - 0.05))
      ) {
        appliedBs = netCreditBs;
        appliedUsd = netCreditUsd;
        remanenteBs = 0;
        remanenteUsd = 0;
      }

      inp.mont_cob_bs = -Math.round(appliedBs * 100) / 100;
      inp.mont_cob = -Math.round(appliedUsd * 100) / 100;
      inp.saldo_remanente_bs = remanenteBs;
      inp.saldo_remanente_usd = remanenteUsd;
      inp.es_abono_parcial =
        appliedUsd > 0.005 && remanenteUsd >= 0.01 && remanenteBs > 0.05;

      totalCreditAppliedBs += appliedBs;
      totalCreditAppliedUsd += appliedUsd;

      remainingDebtToCoverBs = Math.max(
        0,
        Math.round((remainingDebtToCoverBs - appliedBs) * 100) / 100,
      );
      remainingDebtToCoverUsd = Math.max(
        0,
        Math.round((remainingDebtToCoverUsd - appliedUsd) * 100) / 100,
      );
    }

    // 3. Fondo total disponible para amortizar las deudas (Crédito efectivamente aplicado + Instrumentos de pago)
    let remainingPaymentBs =
      Math.round((totalInstrumentosPagoBs + totalCreditAppliedBs) * 100) / 100;
    let remainingPaymentUsd =
      Math.round((totalInstrumentosPago + totalCreditAppliedUsd) * 100) / 100;

    // 4. Distribuir a los documentos de débito (Facturas, Ajustes Positivos, etc.) según orden de selección
    const sortedDebitDocs = documentos
      .filter((d) => !isCreditDoc(d.co_tipo_doc))
      .slice()
      .sort((a, b) => {
        const nroA = a.nro_doc.trim();
        const nroB = b.nro_doc.trim();
        const idxA = selectedDocOrder.indexOf(nroA);
        const idxB = selectedDocOrder.indexOf(nroB);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        const timeA = new Date(a.fec_emis || 0).getTime();
        const timeB = new Date(b.fec_emis || 0).getTime();
        if (timeA !== timeB) return timeA - timeB;
        return nroA.localeCompare(nroB);
      });

    for (const doc of sortedDebitDocs) {
      const nro = doc.nro_doc.trim();
      const inp = docInputs[nro];
      if (!inp) continue;

      if (isCreditDoc(doc.co_tipo_doc)) continue;

      if (!checkedDocs[nro]) {
        inp.mont_cob = 0;
        inp.mont_cob_bs = 0;
        continue;
      }

      const docTasa = doc.tasa > 0 ? doc.tasa : 1;
      const retIvaBs =
        !inp.yaTieneRetIva && inp.showIvaDetails
          ? Number(inp.reten_iva_bs) || 0
          : 0;
      const retIslrBs =
        !inp.yaTieneRetIslr && inp.showIslrDetails
          ? Number(inp.reten_islr_bs) || 0
          : 0;
      const retIvaUsd =
        !inp.yaTieneRetIva && inp.showIvaDetails
          ? Number(inp.reten_iva) || 0
          : 0;
      const retIslrUsd =
        !inp.yaTieneRetIslr && inp.showIslrDetails
          ? Number(inp.reten_islr) || 0
          : 0;

      const maxAbonoBs = Math.max(
        0,
        Math.round((doc.saldo - retIvaBs - retIslrBs) * 100) / 100,
      );
      const maxAbonoUsd = Math.max(
        0,
        Math.round((doc.saldo / docTasa - retIvaUsd - retIslrUsd) * 100) / 100,
      );

      let appliedBs = Math.min(remainingPaymentBs, maxAbonoBs);
      let appliedUsd = Math.min(remainingPaymentUsd, maxAbonoUsd);

      // Si los fondos restantes cubren casi la totalidad de la deuda (diferencia residual <= 0.05 Bs o <= 0.02 USD),
      // absorber esa pequeña diferencia de centavos para saldar el documento al 100%
      if (
        remainingPaymentBs > 0 &&
        Math.abs(maxAbonoBs - remainingPaymentBs) <= 0.05
      ) {
        appliedBs = maxAbonoBs;
      }
      if (
        remainingPaymentUsd > 0 &&
        Math.abs(maxAbonoUsd - remainingPaymentUsd) <= 0.02
      ) {
        appliedUsd = maxAbonoUsd;
      }

      inp.mont_cob_bs = Math.round(appliedBs * 100) / 100;
      inp.mont_cob = Math.round(appliedUsd * 100) / 100;

      remainingPaymentBs = Math.max(
        0,
        Math.round((remainingPaymentBs - appliedBs) * 100) / 100,
      );
      remainingPaymentUsd = Math.max(
        0,
        Math.round((remainingPaymentUsd - appliedUsd) * 100) / 100,
      );
    }
  });

  // Modal toggle
  let showImportModal = $state(false);

  // Retención Timbre Fiscal (1x1000, 5x1000, 1x5000 o porcentaje personalizado)
  let aplicarTimbreFiscal = $state(false);
  let timbreFiscalPorc = $state(0.1);

  const TIMBRE_FISCAL_PRESETS = [
    { label: "1x1000 (0,1%)", short: "1x1000", porc: 0.1 },
    { label: "5x1000 (0,5%)", short: "5x1000", porc: 0.5 },
    { label: "1x5000 (0,02%)", short: "1x5000", porc: 0.02 },
  ];

  let timbreFiscalFactor = $derived(
    Math.max(0, Number(timbreFiscalPorc) || 0) / 100,
  );

  let timbreFiscalShortLabel = $derived(
    TIMBRE_FISCAL_PRESETS.find(
      (p) => Math.abs(p.porc - (Number(timbreFiscalPorc) || 0)) < 0.0001,
    )?.short ??
      `${(Number(timbreFiscalPorc) || 0).toLocaleString("de-DE", { maximumFractionDigits: 4 })}%`,
  );

  let timbreFiscalPorcFormatted = $derived(
    (Number(timbreFiscalPorc) || 0).toLocaleString("de-DE", {
      maximumFractionDigits: 4,
    }),
  );

  let timbreFiscalFactorFormatted = $derived(
    timbreFiscalFactor.toLocaleString("de-DE", { maximumFractionDigits: 6 }),
  );

  function setTimbreFiscalPorc(val: number) {
    timbreFiscalPorc = Math.max(0, Number(val) || 0);
    syncSinglePaymentInstrument();
  }

  function getDocTimbreFiscal(doc: any): {
    timbreBs: number;
    timbreUsd: number;
    baseBs: number;
  } {
    if (
      !aplicarTimbreFiscal ||
      isPersonaNaturalClient(selectedClient) ||
      (!isGubernamentalClient(selectedClient) && !allowEditableRetentions) ||
      isCreditDoc(doc?.co_tipo_doc)
    ) {
      return { timbreBs: 0, timbreUsd: 0, baseBs: 0 };
    }
    const docTasa =
      doc?.tasa > 0
        ? doc.tasa
        : currentExchangeRate > 0
          ? currentExchangeRate
          : 1;
    const baseBs = Math.max(
      0,
      Number(doc?.total_neto || 0) -
        Number(doc?.monto_imp || 0) -
        Number(doc?.otros1 || 0),
    );
    const inp = docInputs[doc?.nro_doc?.trim() || ""];
    const timbreBs = inp?.manual_override_timbre
      ? Math.max(0, Math.round((Number(inp.reten_timbre_bs) || 0) * 100) / 100)
      : Math.round(baseBs * timbreFiscalFactor * 100) / 100;
    const timbreUsd = Math.round((timbreBs / docTasa) * 100) / 100;
    return { timbreBs, timbreUsd, baseBs };
  }

  let totalBaseTimbreBs = $derived(
    Math.round(
      documentos.reduce((acc, doc) => {
        const nro = doc.nro_doc.trim();
        if (!checkedDocs[nro]) return acc;
        if (isCreditDoc(doc.co_tipo_doc)) return acc;
        const baseBs = Math.max(
          0,
          Number(doc.total_neto || 0) -
            Number(doc.monto_imp || 0) -
            Number(doc.otros1 || 0),
        );
        return acc + baseBs;
      }, 0) * 100,
    ) / 100,
  );

  let totalTimbreFiscalBs = $derived(
    aplicarTimbreFiscal &&
      !isPersonaNaturalClient(selectedClient) &&
      (isGubernamentalClient(selectedClient) || allowEditableRetentions)
      ? Math.round(
          documentos.reduce((acc, doc) => {
            const nro = doc.nro_doc.trim();
            if (!checkedDocs[nro]) return acc;
            return acc + getDocTimbreFiscal(doc).timbreBs;
          }, 0) * 100,
        ) / 100
      : 0,
  );

  let totalTimbreFiscalUsd = $derived(
    aplicarTimbreFiscal &&
      !isPersonaNaturalClient(selectedClient) &&
      (isGubernamentalClient(selectedClient) || allowEditableRetentions)
      ? Math.round(
          documentos.reduce((acc, doc) => {
            const nro = doc.nro_doc.trim();
            if (!checkedDocs[nro]) return acc;
            return acc + getDocTimbreFiscal(doc).timbreUsd;
          }, 0) * 100,
        ) / 100
      : 0,
  );

  function toggleTimbreFiscal() {
    aplicarTimbreFiscal = !aplicarTimbreFiscal;
    syncSinglePaymentInstrument();
  }

  // Deuda total requerida por documentos de débito seleccionados (Facturas, N/DB, etc.)
  let totalDebitNeededBs = $derived(
    Math.round(
      documentos.reduce((acc, doc) => {
        if (!checkedDocs[doc.nro_doc.trim()]) return acc;
        if (isCreditDoc(doc.co_tipo_doc)) return acc;
        const inp = docInputs[doc.nro_doc.trim()];
        const retIvaBs =
          !inp?.yaTieneRetIva && inp?.showIvaDetails
            ? Number(inp.reten_iva_bs) || 0
            : 0;
        const retIslrBs =
          !inp?.yaTieneRetIslr && inp?.showIslrDetails
            ? Number(inp.reten_islr_bs) || 0
            : 0;
        const { timbreBs: retTimbreBs } = getDocTimbreFiscal(doc);

        const isFactura = doc.co_tipo_doc?.trim()?.toUpperCase() === "FACT";
        const docFecEmisStr = doc.fec_emis
          ? new Date(doc.fec_emis).toISOString().split("T")[0]
          : "";
        const isPreviousDateDoc = docFecEmisStr && docFecEmisStr < fechaCobro;
        const docTasa = doc.tasa > 0 ? doc.tasa : 1;
        let diffBs = 0;
        if (
          generarDiferencial &&
          isFactura &&
          isPreviousDateDoc &&
          doc.saldo > 0 &&
          currentExchangeRate > docTasa
        ) {
          const saldoUsd = doc.saldo / docTasa;
          const montoBsActual =
            Math.round(saldoUsd * currentExchangeRate * 100) / 100;
          diffBs = Math.max(
            0,
            Math.round((montoBsActual - doc.saldo) * 100) / 100,
          );
        }

        return (
          acc +
          Math.max(0, doc.saldo - retIvaBs - retIslrBs - retTimbreBs + diffBs)
        );
      }, 0) * 100,
    ) / 100,
  );

  let totalDebitNeededUsd = $derived(
    Math.round(
      documentos.reduce((acc, doc) => {
        if (!checkedDocs[doc.nro_doc.trim()]) return acc;
        if (isCreditDoc(doc.co_tipo_doc)) return acc;
        const inp = docInputs[doc.nro_doc.trim()];
        const retIvaUsd =
          !inp?.yaTieneRetIva && inp?.showIvaDetails
            ? Number(inp.reten_iva) || 0
            : 0;
        const retIslrUsd =
          !inp?.yaTieneRetIslr && inp?.showIslrDetails
            ? Number(inp.reten_islr) || 0
            : 0;
        const { timbreUsd: retTimbreUsd } = getDocTimbreFiscal(doc);
        const docTasa = doc.tasa > 0 ? doc.tasa : 1;
        return (
          acc +
          Math.max(
            0,
            doc.saldo / docTasa - retIvaUsd - retIslrUsd - retTimbreUsd,
          )
        );
      }, 0) * 100,
    ) / 100,
  );

  // Crédito total neto disponible en documentos de crédito seleccionados (N/CR, AJNA, ADEL), descontando retención de IVA sobre N/CR
  let totalCreditAvailableBs = $derived(
    Math.round(
      documentos.reduce((acc, doc) => {
        const nro = doc.nro_doc.trim();
        if (!checkedDocs[nro]) return acc;
        if (!isCreditDoc(doc.co_tipo_doc)) return acc;
        const inp = docInputs[nro];
        const retIvaBs =
          !inp?.yaTieneRetIva && inp?.showIvaDetails
            ? Number(inp.reten_iva_bs) || 0
            : 0;
        return acc + Math.max(0, (Number(doc.saldo) || 0) - retIvaBs);
      }, 0) * 100,
    ) / 100,
  );

  let totalCreditAvailableUsd = $derived(
    Math.round(
      documentos.reduce((acc, doc) => {
        const nro = doc.nro_doc.trim();
        if (!checkedDocs[nro]) return acc;
        if (!isCreditDoc(doc.co_tipo_doc)) return acc;
        const docTasa = doc.tasa > 0 ? doc.tasa : 1;
        const inp = docInputs[nro];
        const retIvaUsd =
          !inp?.yaTieneRetIva && inp?.showIvaDetails
            ? Number(inp.reten_iva) || 0
            : 0;
        return (
          acc + Math.max(0, (Number(doc.saldo) || 0) / docTasa - retIvaUsd)
        );
      }, 0) * 100,
    ) / 100,
  );

  // Crédito efectivamente aplicado: hasta agotar la deuda requerida
  let totalCreditoAplicadoBs = $derived(
    (() => {
      let val = Math.min(totalCreditAvailableBs, totalDebitNeededBs);
      if (
        totalCreditAvailableBs > 0 &&
        Math.abs(totalDebitNeededBs - totalCreditAvailableBs) <= 0.05
      ) {
        val = totalCreditAvailableBs;
      }
      return Math.round(val * 100) / 100;
    })(),
  );

  let totalCreditoAplicadoUsd = $derived(
    (() => {
      let val = Math.min(totalCreditAvailableUsd, totalDebitNeededUsd);
      if (
        totalCreditAvailableUsd > 0 &&
        Math.abs(totalDebitNeededUsd - totalCreditAvailableUsd) <= 0.02
      ) {
        val = totalCreditAvailableUsd;
      }
      return Math.round(val * 100) / 100;
    })(),
  );

  // Crédito remanente no consumido (saldo a favor remanente)
  let totalCreditoRemanenteBs = $derived(
    (() => {
      const val = Math.max(
        0,
        Math.round((totalCreditAvailableBs - totalCreditoAplicadoBs) * 100) /
          100,
      );
      return val <= 0.05 ? 0 : val;
    })(),
  );

  let totalCreditoRemanenteUsd = $derived(
    (() => {
      if (totalCreditoRemanenteBs <= 0.05) return 0;
      const val = Math.max(
        0,
        Math.round((totalCreditAvailableUsd - totalCreditoAplicadoUsd) * 100) /
          100,
      );
      return val <= 0.02 ? 0 : val;
    })(),
  );

  // Monto neto esperado a cobrar en efectivo/instrumentos (deuda neta requerida - créditos efectivamente aplicados)
  let expectedNetPayBs = $derived(
    (() => {
      const val = Math.max(
        0,
        Math.round((totalDebitNeededBs - totalCreditoAplicadoBs) * 100) / 100,
      );
      return val <= 0.05 ? 0 : val;
    })(),
  );

  let expectedNetPayUsd = $derived(
    (() => {
      const val = Math.max(
        0,
        Math.round((totalDebitNeededUsd - totalCreditoAplicadoUsd) * 100) / 100,
      );
      return val <= 0.02 ? 0 : val;
    })(),
  );

  // Totales derivativos
  let totalCobradoNetoBs = $derived(expectedNetPayBs);

  let totalCobradoNeto = $derived(expectedNetPayUsd);

  let totalRetenidoIvaBs = $derived(
    Math.round(
      Object.values(docInputs).reduce(
        (acc, curr) =>
          acc +
          (!curr.yaTieneRetIva && curr.showIvaDetails
            ? Number(curr.reten_iva_bs) || 0
            : 0),
        0,
      ) * 100,
    ) / 100,
  );

  let totalRetenidoIva = $derived(
    Math.round(
      Object.values(docInputs).reduce(
        (acc, curr) =>
          acc +
          (!curr.yaTieneRetIva && curr.showIvaDetails
            ? Number(curr.reten_iva) || 0
            : 0),
        0,
      ) * 100,
    ) / 100,
  );

  let totalRetenidoIslrBs = $derived(
    Math.round(
      Object.values(docInputs).reduce(
        (acc, curr) =>
          acc +
          (!curr.yaTieneRetIslr && curr.showIslrDetails
            ? Number(curr.reten_islr_bs) || 0
            : 0),
        0,
      ) * 100,
    ) / 100,
  );

  let totalRetenidoIslr = $derived(
    Math.round(
      Object.values(docInputs).reduce(
        (acc, curr) =>
          acc +
          (!curr.yaTieneRetIslr && curr.showIslrDetails
            ? Number(curr.reten_islr) || 0
            : 0),
        0,
      ) * 100,
    ) / 100,
  );

  let totalRetenidoIvaVista = $derived(
    Math.round(
      documentos.reduce((acc, doc) => {
        if (checkedDocs[doc.nro_doc.trim()]) {
          const docTasa = doc.tasa > 0 ? doc.tasa : 1;
          const inp = docInputs[doc.nro_doc.trim()];
          if (inp?.yaTieneRetIva) {
            return acc + (inp.monto_ret_iva_previo_usd || 0);
          } else if (inp && inp.showIvaDetails) {
            return acc + (inp.reten_iva || 0);
          }
        }
        return acc;
      }, 0) * 100,
    ) / 100,
  );

  let totalRetenidoIslrVista = $derived(
    Math.round(
      documentos.reduce((acc, doc) => {
        if (checkedDocs[doc.nro_doc.trim()]) {
          const inp = docInputs[doc.nro_doc.trim()];
          if (inp?.yaTieneRetIslr) {
            return acc + (inp.monto_ret_islr_previo_usd || 0);
          } else if (inp && inp.showIslrDetails) {
            return acc + (inp.reten_islr || 0);
          }
        }
        return acc;
      }, 0) * 100,
    ) / 100,
  );

  let totalIgtfBs = $derived(
    documentos.reduce((acc, doc) => {
      if (checkedDocs[doc.nro_doc.trim()]) {
        return acc + (doc.otros1 || 0);
      }
      return acc;
    }, 0),
  );

  let totalIgtf = $derived(
    documentos.reduce((acc, doc) => {
      if (checkedDocs[doc.nro_doc.trim()]) {
        const docTasa = doc.tasa > 0 ? doc.tasa : 1;
        return acc + (doc.otros1 || 0) / docTasa;
      }
      return acc;
    }, 0),
  );

  let totalInstrumentosPagoBs = $derived(
    formasPago.reduce((acc, fp) => {
      const isBs = getRowCurrency(fp) === "BS";
      const valBs = isBs
        ? Number(fp.mont_doc_bs) || 0
        : Math.round((Number(fp.mont_doc) || 0) * currentExchangeRate * 100) /
          100;
      return acc + valBs;
    }, 0),
  );

  let totalInstrumentosPago = $derived.by(() => {
    const rawUsd = formasPago.reduce(
      (acc, curr) => acc + (Number(curr.mont_doc) || 0),
      0,
    );
    if (
      totalCobradoNeto > 0 &&
      Math.abs(totalInstrumentosPagoBs - totalCobradoNetoBs) <= 0.05 &&
      Math.abs(rawUsd - totalCobradoNeto) <= 0.02
    ) {
      return totalCobradoNeto;
    }
    return Math.round(rawUsd * 100) / 100;
  });

  let saldoPendientePorCobrar = $derived(
    Math.max(
      0,
      Math.round((expectedNetPayUsd - totalInstrumentosPago) * 100) / 100,
    ),
  );

  let diferenciaCuadreBs = $derived(
    Math.round((totalCobradoNetoBs - totalInstrumentosPagoBs) * 100) / 100,
  );

  let diferenciaCuadre = $derived(
    Math.round(
      (diferenciaCuadreBs /
        (currentExchangeRate > 0 ? currentExchangeRate : 1)) *
        100,
    ) / 100,
  );

  // Sucursal seleccionada
  let selectedBranch = $state(data.selectedBranchId);

  const selectedBranchConfig = $derived(
    (data.branches || []).find(
      (b: any) => String(b.id) === String(selectedBranch),
    ) || null,
  );
  const allowEditableRetentions = $derived(
    Boolean(
      selectedBranchConfig?.allow_editable_retentions ??
        selectedBranchConfig?.sql_config?.profit_defaults
          ?.allow_editable_retentions ??
        false,
    ),
  );

  let retAuthModal = $state<{
    open: boolean;
    kind: "IVA" | "ISLR" | "TIMBRE";
    doc: any;
    lineIndex: number;
    initialValue: number;
    title: string;
    description: string;
    fieldLabel: string;
  }>({
    open: false,
    kind: "IVA",
    doc: null,
    lineIndex: -1,
    initialValue: 0,
    title: "",
    description: "",
    fieldLabel: "",
  });

  function openRetentionAuthModal(
    kind: "IVA" | "ISLR" | "TIMBRE",
    doc: any,
    lineIndex = -1,
  ) {
    const nro = doc?.nro_doc?.trim() || "";
    const inp = docInputs[nro];
    if (!inp) return;

    if (kind === "IVA") {
      retAuthModal = {
        open: true,
        kind: "IVA",
        doc,
        lineIndex: -1,
        initialValue: Number(inp.reten_iva_bs || 0),
        title: "Autorizar Monto Retención IVA",
        description: `Documento ${doc.co_tipo_doc?.trim() || "FACT"} ${nro}`,
        fieldLabel: "Nuevo Monto Retenido IVA (Bs.)",
      };
    } else if (kind === "ISLR") {
      const line = inp.islr_lines?.[lineIndex];
      const currentVal = line
        ? Number(line.reten_islr_bs || 0)
        : Number(inp.reten_islr_bs || 0);
      retAuthModal = {
        open: true,
        kind: "ISLR",
        doc,
        lineIndex,
        initialValue: currentVal,
        title: "Autorizar Monto Retención ISLR",
        description: `Documento ${doc.co_tipo_doc?.trim() || "FACT"} ${nro}${line?.co_islr ? ` · Concepto ${line.co_islr}` : ""}`,
        fieldLabel: "Nuevo Monto Retenido ISLR (Bs.)",
      };
    } else {
      const currentTimbre = getDocTimbreFiscal(doc).timbreBs;
      retAuthModal = {
        open: true,
        kind: "TIMBRE",
        doc,
        lineIndex: -1,
        initialValue: currentTimbre,
        title: `Autorizar Retención Timbre ${timbreFiscalShortLabel}`,
        description: `Documento ${doc.co_tipo_doc?.trim() || "FACT"} ${nro}`,
        fieldLabel: `Nuevo Monto Timbre Fiscal ${timbreFiscalShortLabel} (Bs.)`,
      };
    }
  }

  function applyAuthorizedRetention(
    newVal: number,
    authorizer: { email: string; full_name: string },
  ) {
    const doc = retAuthModal.doc;
    if (!doc) return;
    const nro = doc.nro_doc.trim();
    const inp = docInputs[nro];
    if (!inp) return;
    const authName = authorizer.full_name || authorizer.email;
    const rounded = Math.max(0, Math.round(Number(newVal || 0) * 100) / 100);

    if (retAuthModal.kind === "IVA") {
      inp.reten_iva_bs = rounded;
      inp.manual_override_iva = true;
      inp.authorized_iva_by = authName;
      recalculateDocAmounts(nro, doc, true);
    } else if (retAuthModal.kind === "ISLR") {
      ensureIslrLines(inp, doc);
      const idx = retAuthModal.lineIndex >= 0 ? retAuthModal.lineIndex : 0;
      if (inp.islr_lines?.[idx]) {
        inp.islr_lines[idx].reten_islr_bs = rounded;
        inp.islr_lines[idx].manual_override_islr = true;
        inp.islr_lines[idx].authorized_by = authName;
      }
      inp.manual_override_islr = true;
      recalculateDocAmounts(nro, doc, true);
    } else if (retAuthModal.kind === "TIMBRE") {
      aplicarTimbreFiscal = true;
      inp.reten_timbre_bs = rounded;
      inp.manual_override_timbre = true;
      inp.authorized_timbre_by = authName;
      recalculateDocAmounts(nro, doc, true);
    }
  }

  // Sincronizar sucursal inicial y cargar tasa al montar
  onMount(() => {
    selectedBranch = data.selectedBranchId;
    loadExchangeRate(fechaCobro);
  });

  // Cargar factura o cliente precargado si viene por URL
  $effect(() => {
    const importInvoiceNum = $page.url.searchParams.get("import_invoice");
    const preloadCoCli = $page.url.searchParams.get("co_cli");
    if (importInvoiceNum && selectedBranch) {
      // Evitar bucles de recarga infinitos eliminando el parámetro de la URL
      const queryParams = new URLSearchParams($page.url.searchParams);
      queryParams.delete("import_invoice");
      goto(`?${queryParams.toString()}`, {
        replaceState: true,
        keepFocus: true,
      });

      // Cargar los datos de la factura
      fetch(
        `/api/agent/payments/pending-documents?branch_id=${selectedBranch}&search=${encodeURIComponent(importInvoiceNum)}`,
      )
        .then((res) => res.json())
        .then((resJson) => {
          if (resJson.success && resJson.data && resJson.data.length > 0) {
            const invoice = resJson.data.find(
              (d: any) =>
                d.nro_doc.trim() === importInvoiceNum.trim() &&
                d.co_tipo_doc.trim() === "FACT",
            );
            if (invoice) {
              selectInvoice(invoice);
              toast.success(
                `Factura Nro. ${importInvoiceNum} precargada para cobro.`,
              );
            } else {
              toast.error(
                `No se encontró la factura Nro. ${importInvoiceNum} pendiente de cobro en esta sucursal.`,
              );
            }
          } else {
            toast.error(
              `No se pudo precargar la factura Nro. ${importInvoiceNum}.`,
            );
          }
        })
        .catch((err) => {
          console.error(err);
          toast.error("Error al conectar para precargar la factura.");
        });
    } else if (preloadCoCli && selectedBranch) {
      const queryParams = new URLSearchParams($page.url.searchParams);
      queryParams.delete("co_cli");
      goto(`?${queryParams.toString()}`, {
        replaceState: true,
        keepFocus: true,
      });

      fetch(
        `/api/agent/customers?search=${encodeURIComponent(preloadCoCli)}&branch_id=${selectedBranch}`,
      )
        .then((res) => res.json())
        .then((resJson) => {
          const list = resJson.data || [];
          const matchedClient =
            list.find(
              (c: any) => String(c.co_cli || "").trim() === preloadCoCli.trim(),
            ) || list[0];
          if (matchedClient) {
            selectInvoice({
              ...matchedClient,
              co_cli: String(matchedClient.co_cli || preloadCoCli).trim(),
              cli_des: matchedClient.cli_des || matchedClient.descripcion || "",
              nro_doc: "",
              co_tipo_doc: "",
            });
            toast.success(
              `Documentos y anticipos del cliente ${String(matchedClient.cli_des || preloadCoCli).trim()} cargados.`,
            );
          } else {
            toast.error(
              `No se encontró el cliente ${preloadCoCli} en esta sucursal.`,
            );
          }
        })
        .catch((err) => {
          console.error(err);
          toast.error("Error al cargar los datos del cliente.");
        });
    }
  });

  async function loadExchangeRate(targetDate?: string) {
    try {
      loadingTasa = true;
      const dateToUse = targetDate || fechaCobro;
      const url = dateToUse
        ? `/api/agent/tasa?branch_id=${selectedBranch}&fecha=${encodeURIComponent(dateToUse)}`
        : `/api/agent/tasa?branch_id=${selectedBranch}`;
      const res = await fetch(url);
      if (res.ok) {
        const resJson = await res.json();
        if (resJson.success && resJson.tasa) {
          currentExchangeRate = Number(resJson.tasa) || 1;
          tasaFechaInfo = resJson.fecha_str || resJson.fecha || null;
          tasaEsExacta =
            resJson.es_exacta !== undefined ? Boolean(resJson.es_exacta) : true;
          syncSinglePaymentInstrument();

          const infoDate = tasaFechaInfo
            ? String(tasaFechaInfo).split("T")[0]
            : dateToUse;
          const formatted = infoDate.split("-").reverse().join("/");
          if (tasaEsExacta) {
            toast.info(
              `Tasa cargada para el ${formatted}: Bs. ${currentExchangeRate.toFixed(2)}`,
            );
          } else {
            toast.info(
              `Tasa previa encontrada (${formatted}): Bs. ${currentExchangeRate.toFixed(2)}`,
            );
          }
        }
      }
    } catch (e) {
      console.error("Error al cargar la tasa de cambio:", e);
    } finally {
      loadingTasa = false;
    }
  }

  async function handleFechaCobroInput(newDate?: string) {
    const val = (newDate || fechaCobro || "").trim();
    if (!val) return;
    fechaCobro = val;
    // Sincronizar fecha en los instrumentos de pago
    formasPago.forEach((fp) => {
      fp.fecha_che = val;
    });
    await loadExchangeRate(val);
  }

  function toggleGenerarDiferencial() {
    generarDiferencial = !generarDiferencial;
    syncSinglePaymentInstrument();
  }

  function handleManualTasaChange(e: Event) {
    const val = Number((e.target as HTMLInputElement).value);
    if (val > 0) {
      currentExchangeRate = val;
      syncSinglePaymentInstrument();
    }
  }

  function handleBranchChange(newBranch: string) {
    selectedBranch = newBranch;
    clearClient();
    loadExchangeRate();
    const qParams = new URLSearchParams($page.url.searchParams);
    qParams.set("branch_id", selectedBranch);
    goto(`?${qParams.toString()}`);
  }

  // Búsqueda en Modal de Importación
  async function openImportModal() {
    showImportModal = true;
    searchQuery = "";
    searchingInvoices = true;
    try {
      const res = await fetch(
        `/api/agent/payments/pending-documents?branch_id=${selectedBranch}`,
      );
      if (res.ok) {
        const resJson = await res.json();
        pendingInvoices = resJson.data || [];
      }
    } catch (e) {
      console.error(e);
      toast.error("Error al conectar con la sede.");
    } finally {
      searchingInvoices = false;
    }
  }

  async function searchPendingInvoices() {
    if (!searchQuery.trim()) {
      // Si está vacío, volver a cargar iniciales
      searchingInvoices = true;
      try {
        const res = await fetch(
          `/api/agent/payments/pending-documents?branch_id=${selectedBranch}`,
        );
        if (res.ok) {
          const resJson = await res.json();
          pendingInvoices = resJson.data || [];
        }
      } catch (e) {
        console.error(e);
      } finally {
        searchingInvoices = false;
      }
      return;
    }
    searchingInvoices = true;
    try {
      const res = await fetch(
        `/api/agent/payments/pending-documents?search=${encodeURIComponent(searchQuery)}&branch_id=${selectedBranch}`,
      );
      if (res.ok) {
        const resJson = await res.json();
        pendingInvoices = resJson.data || [];
      }
    } catch (e) {
      console.error(e);
    } finally {
      searchingInvoices = false;
    }
  }

  async function selectInvoice(inv: any) {
    const initialClientRef = {
      co_cli: inv.co_cli ? inv.co_cli.trim() : "",
      rif: inv.rif ? inv.rif.trim() : "",
      tipo_per: inv.tipo_per ? String(inv.tipo_per).trim() : "",
      co_tab: inv.co_tab ? String(inv.co_tab).trim() : "",
      contrib: inv.contrib,
      contribu_e: inv.contribu_e,
      porc_esp: inv.porc_esp,
    };
    selectedClient = {
      co_cli: initialClientRef.co_cli,
      descripcion: inv.cli_des ? inv.cli_des.trim() : "",
      rif: initialClientRef.rif,
      tipo_per: initialClientRef.tipo_per,
      co_tab: initialClientRef.co_tab,
      contrib: Boolean(inv.contrib),
      contribu_e: isContribuyenteEspecialClient(initialClientRef),
      porc_esp: getEffectivePorcEsp(initialClientRef),
      co_ven: inv.co_ven ? inv.co_ven.trim() : "",
      co_mone: inv.co_mone ? inv.co_mone.trim() : "USD",
      direc1: "",
      telefonos: "",
    };
    co_cli = selectedClient.co_cli;
    showImportModal = false;
    checkedDocs = {};
    formasPago = [];

    // Fetch full client details for address/phone and authoritative fiscal status
    fetch(
      `/api/agent/customers?search=${encodeURIComponent(co_cli)}&branch_id=${selectedBranch}`,
    )
      .then((res) => res.json())
      .then((resJson) => {
        if (resJson.success && resJson.data && resJson.data.length > 0) {
          const cDetail = resJson.data.find(
            (c: any) => c.co_cli.trim() === co_cli,
          );
          if (cDetail && selectedClient && selectedClient.co_cli === co_cli) {
            const prevEligible = selectedClient.contribu_e;
            const prevPorc = selectedClient.porc_esp;
            const prevTab = getEffectiveClientTab();
            selectedClient.direc1 = cDetail.direc1 || "";
            selectedClient.telefonos = cDetail.telefonos || "";
            selectedClient.email = cDetail.email || "";
            if (cDetail.rif) selectedClient.rif = String(cDetail.rif).trim();
            selectedClient.tipo_per = String(
              cDetail.sTipo_Per ??
                cDetail.tipo_per ??
                selectedClient.tipo_per ??
                "",
            ).trim();
            selectedClient.co_tab = String(
              cDetail.co_tab || selectedClient.co_tab || "",
            ).trim();
            selectedClient.contrib = Boolean(
              cDetail.contrib ??
                cDetail.bContrib ??
                cDetail.contribuyente ??
                selectedClient.contrib,
            );
            selectedClient.contribu_e = isContribuyenteEspecialClient(cDetail);
            selectedClient.porc_esp = getEffectivePorcEsp(cDetail);

            if (
              documentos.length > 0 &&
              (prevEligible !== selectedClient.contribu_e ||
                prevPorc !== selectedClient.porc_esp)
            ) {
              for (const d of documentos) {
                const nro = d.nro_doc.trim();
                if (docInputs[nro]) {
                  docInputs[nro].porc_ret_iva =
                    getEffectivePorcEsp(selectedClient) || 75;
                  if (checkedDocs[nro]) {
                    recalculateDocAmounts(nro, d, false);
                  }
                }
              }
              syncSinglePaymentInstrument();
            }

            if (documentos.length > 0 && prevTab !== getEffectiveClientTab()) {
              onClientTabChange();
            }
          }
        }
      })
      .catch((err) => console.error("Error fetching client details:", err));

    // Cargar todos los documentos pendientes del cliente
    loadingDocs = true;
    documentos = [];
    docInputs = {};
    selectedDocOrder = [];
    try {
      const res = await fetch(
        `/api/agent/customers/${encodeURIComponent(co_cli)}/documentos?branch_id=${selectedBranch}`,
      );
      if (res.ok) {
        const resJson = await res.json();
        documentos = resJson.data || [];

        const currentTab = getEffectiveClientTab();
        const clientConceptos = getConceptosForClient();
        const defaultConceptObj =
          currentTab === "5"
            ? clientConceptos.find((c: any) => c.co_islr.trim() === "083") ||
              clientConceptos.find((c: any) => c.co_islr.trim() === "002") ||
              clientConceptos[0]
            : clientConceptos.find((c: any) => c.co_islr.trim() === "055") ||
              clientConceptos.find((c: any) => c.co_islr.trim() === "072") ||
              clientConceptos[0];

        const defaultIslrConcept = defaultConceptObj
          ? defaultConceptObj.co_islr.trim()
          : currentTab === "5"
            ? "083"
            : "055";
        const {
          porcRet: defaultPorcIslr,
          porcImp: defaultPorcBaseIslr,
          sustraen: defaultSustraendoIslr,
        } = resolveConceptValues(
          defaultConceptObj,
          defaultIslrConcept,
          currentTab,
        );

        documentos.forEach((doc) => {
          const targetNro = (inv.nro_doc || "").trim();
          const targetTipo = (inv.co_tipo_doc || "").trim();
          const isTargetDoc =
            Boolean(targetNro) &&
            doc.nro_doc.trim() === targetNro &&
            doc.co_tipo_doc.trim() === targetTipo;
          const docTasa = doc.tasa > 0 ? doc.tasa : 1;
          const totalNetoUsd = doc.total_neto / docTasa;
          const montoImpUsd = doc.monto_imp / docTasa;
          const otros1Usd = (doc.otros1 || 0) / docTasa;
          const baseImpUsd =
            Math.round((totalNetoUsd - montoImpUsd - otros1Usd) * 100) / 100;

          // Verificar si ya tiene retención de IVA o ISLR aplicada
          const yaTieneRetIva =
            Number(doc.ya_reten_iva_bs) > 0 || Boolean(doc.nro_comp_iva);
          const yaTieneRetIslr =
            Number(doc.ya_reten_islr_bs) > 0 || Boolean(doc.nro_comp_islr);
          const montoRetIvaPrevioBs = Number(doc.ya_reten_iva_bs) || 0;
          const montoRetIvaPrevioUsd =
            Math.round((montoRetIvaPrevioBs / docTasa) * 100) / 100;
          const montoRetIslrPrevioBs = Number(doc.ya_reten_islr_bs) || 0;
          const montoRetIslrPrevioUsd =
            Math.round((montoRetIslrPrevioBs / docTasa) * 100) / 100;

          checkedDocs[doc.nro_doc.trim()] = isTargetDoc;
          if (isTargetDoc) {
            selectedDocOrder.push(doc.nro_doc.trim());
          }

          const baseImpBs = doc.total_neto - doc.monto_imp - (doc.otros1 || 0);
          const defaultBaseIslrBs = getDocBaseIslrBs(doc);
          const defaultBaseIslrUsd =
            Math.round(
              (defaultBaseIslrBs / (doc.tasa > 0 ? doc.tasa : 1)) * 100,
            ) / 100;

          docInputs[doc.nro_doc.trim()] = {
            mont_cob: 0,
            mont_cob_bs: 0,
            reten_iva: 0,
            reten_iva_bs: 0,
            num_comprobante_iva: "",
            numero_documento_afectado_iva: isCreditNote(doc.co_tipo_doc)
              ? getNcrOriginDocNum(doc)
              : "0",
            base_imponible_iva: baseImpUsd,
            base_imponible_iva_bs: baseImpBs,
            alicuota_iva: Number(doc.porc_imp) > 0 ? Number(doc.porc_imp) : 16,
            porc_ret_iva: getEffectivePorcEsp(selectedClient) || 75,
            reten_islr: 0,
            reten_islr_bs: 0,
            co_islr: defaultIslrConcept,
            porc_islr: defaultPorcIslr,
            porc_base_islr: defaultPorcBaseIslr,
            sustraendo_islr_bs: defaultSustraendoIslr,
            base_imponible_islr: defaultBaseIslrUsd,
            base_imponible_islr_bs: defaultBaseIslrBs,
            islr_lines: [
              {
                id: `islr_${Date.now()}_0`,
                co_islr: defaultIslrConcept,
                porc_islr: defaultPorcIslr,
                porc_base_islr: defaultPorcBaseIslr,
                sustraendo_islr_bs: defaultSustraendoIslr,
                base_imponible_islr: defaultBaseIslrUsd,
                base_imponible_islr_bs: defaultBaseIslrBs,
                reten_islr: 0,
                reten_islr_bs: 0,
              },
            ],
            showIvaDetails: false,
            showIslrDetails: false,
            manual_override_iva: false,
            manual_override_islr: false,
            manual_override_abono: false,
            yaTieneRetIva,
            nro_comp_iva_previo: doc.nro_comp_iva
              ? doc.nro_comp_iva.trim()
              : "",
            monto_ret_iva_previo_bs: montoRetIvaPrevioBs,
            monto_ret_iva_previo_usd: montoRetIvaPrevioUsd,
            yaTieneRetIslr,
            nro_comp_islr_previo: doc.nro_comp_islr
              ? doc.nro_comp_islr.trim()
              : "",
            monto_ret_islr_previo_bs: montoRetIslrPrevioBs,
            monto_ret_islr_previo_usd: montoRetIslrPrevioUsd,
            saldo_remanente_bs: doc.saldo,
            saldo_remanente_usd: doc.saldo / docTasa,
            es_abono_parcial: false,
          };

          if (isTargetDoc) {
            recalculateDocAmounts(doc.nro_doc.trim(), doc, false);
          }
        });

        if (formasPago.length === 0 && documentos.length > 0) {
          addFormaPago();
        } else {
          syncSinglePaymentInstrument();
        }
      }
    } catch (e) {
      console.error(e);
      toast.error("Error al obtener deudas del cliente.");
    } finally {
      loadingDocs = false;
    }
  }

  function toggleDocSelection(nroDoc: string, doc: any, checked: boolean) {
    checkedDocs[nroDoc] = checked;
    if (checked) {
      if (!selectedDocOrder.includes(nroDoc)) {
        selectedDocOrder = [...selectedDocOrder, nroDoc];
      }
    } else {
      selectedDocOrder = selectedDocOrder.filter((n) => n !== nroDoc);
    }
    recalculateDocAmounts(nroDoc, doc, true);
  }

  function recalculateDocAmounts(
    nroDoc: string,
    doc: any,
    syncInstrument = true,
  ) {
    const input = docInputs[nroDoc];
    if (!input) return;

    const docTasa = doc.tasa > 0 ? doc.tasa : 1;

    if (checkedDocs[nroDoc]) {
      const canRetainIva = canApplyIvaRetentionOnDoc(doc);
      const canRetainIslr = canApplyIslrRetentionOnDoc(doc);

      if (!canRetainIva) {
        input.showIvaDetails = false;
      }
      if (!canRetainIslr) {
        input.showIslrDetails = false;
      }

      // Auto-habilitar retención IVA únicamente cuando cliente y documento califican
      if (
        canRetainIva &&
        !input.yaTieneRetIva &&
        !input.manual_override_iva &&
        !input.showIvaDetails
      ) {
        input.showIvaDetails = true;
      }

      // Retención de IVA
      if (input.yaTieneRetIva) {
        input.showIvaDetails = false;
        input.reten_iva_bs = 0;
        input.reten_iva = 0;
      } else if (input.showIvaDetails && canRetainIva) {
        const porc =
          Number(input.porc_ret_iva) ||
          getEffectivePorcEsp(selectedClient) ||
          75;
        input.porc_ret_iva = porc;
        if (input.manual_override_iva) {
          input.reten_iva_bs = Math.max(
            0,
            Math.round((Number(input.reten_iva_bs) || 0) * 100) / 100,
          );
        } else {
          input.reten_iva_bs =
            Math.round(doc.monto_imp * (porc / 100) * 100) / 100;
        }
        input.reten_iva =
          Math.round((input.reten_iva_bs / docTasa) * 100) / 100;

        input.base_imponible_iva_bs =
          Math.round(
            (doc.total_neto - doc.monto_imp - (doc.otros1 || 0)) * 100,
          ) / 100;
        input.base_imponible_iva =
          Math.round((input.base_imponible_iva_bs / docTasa) * 100) / 100;
        input.alicuota_iva =
          Number(doc.porc_imp) > 0 ? Number(doc.porc_imp) : 16;
        if (
          isCreditNote(doc.co_tipo_doc) &&
          !input.numero_documento_afectado_iva
        ) {
          input.numero_documento_afectado_iva = getNcrOriginDocNum(doc);
        }
      } else {
        input.reten_iva = 0;
        input.reten_iva_bs = 0;
        input.num_comprobante_iva = "";
      }

      // Retención de ISLR
      if (input.yaTieneRetIslr) {
        input.showIslrDetails = false;
        input.reten_islr_bs = 0;
        input.reten_islr = 0;
      } else if (input.showIslrDetails && canRetainIslr) {
        ensureIslrLines(input, doc);
        let totalRetBs = 0;
        let totalRetUsd = 0;
        let totalBaseBs = 0;

        for (const line of input.islr_lines) {
          const lineBaseBs = Number(line.base_imponible_islr_bs) || 0;
          line.base_imponible_islr_bs = lineBaseBs;
          line.base_imponible_islr =
            Math.round((lineBaseBs / docTasa) * 100) / 100;
          if (line.manual_override_islr) {
            line.reten_islr_bs = Math.max(
              0,
              Math.round((Number(line.reten_islr_bs) || 0) * 100) / 100,
            );
          } else {
            const porcBase = Number(line.porc_base_islr ?? 100) / 100;
            const baseSujeta = Math.round(lineBaseBs * porcBase * 100) / 100;
            const porcRet = (Number(line.porc_islr) || 0) / 100;
            const sustraendoBs = Number(line.sustraendo_islr_bs) || 0;
            const retBruta = Math.round(baseSujeta * porcRet * 100) / 100;
            line.reten_islr_bs = Math.max(
              0,
              Math.round((retBruta - sustraendoBs) * 100) / 100,
            );
          }
          line.reten_islr =
            Math.round((line.reten_islr_bs / docTasa) * 100) / 100;

          totalRetBs += line.reten_islr_bs;
          totalRetUsd += line.reten_islr;
          totalBaseBs += lineBaseBs;
        }

        input.reten_islr_bs = Math.round(totalRetBs * 100) / 100;
        input.reten_islr = Math.round(totalRetUsd * 100) / 100;
        input.base_imponible_islr_bs = Math.round(totalBaseBs * 100) / 100;
        input.base_imponible_islr =
          Math.round((input.base_imponible_islr_bs / docTasa) * 100) / 100;

        if (input.islr_lines[0]) {
          input.co_islr = input.islr_lines[0].co_islr;
          input.porc_islr = input.islr_lines[0].porc_islr;
          input.sustraendo_islr_bs = input.islr_lines[0].sustraendo_islr_bs;
        }
      } else {
        input.reten_islr = 0;
        input.reten_islr_bs = 0;
      }
    } else {
      input.reten_iva = 0;
      input.reten_iva_bs = 0;
      input.manual_override_iva = false;
      input.reten_islr = 0;
      input.reten_islr_bs = 0;
      input.manual_override_islr = false;
      input.manual_override_abono = false;
      input.showIvaDetails = false;
      input.showIslrDetails = false;
    }

    if (syncInstrument) {
      syncSinglePaymentInstrument();
    }
  }

  function clearClient() {
    selectedClient = null;
    co_cli = "";
    documentos = [];
    docInputs = {};
    formasPago = [];
    checkedDocs = {};
    aplicarTimbreFiscal = false;
    timbreFiscalPorc = 0.1;
  }

  // Helper para calcular el monto neto pendiente que deja el saldo del documento en 0
  function getRemainingPendingBalance(excludeIndex: number = -1) {
    let totalNeededBs = 0;
    let totalNeededUsd = 0;

    for (const doc of documentos) {
      const nro = doc.nro_doc.trim();
      if (!checkedDocs[nro]) continue;
      if (isCreditDoc(doc.co_tipo_doc)) continue;

      const inp = docInputs[nro];
      const docTasa =
        doc.tasa > 0
          ? doc.tasa
          : currentExchangeRate > 0
            ? currentExchangeRate
            : 1;
      const retIvaBs =
        !inp?.yaTieneRetIva && inp?.showIvaDetails
          ? Number(inp.reten_iva_bs) || 0
          : 0;
      const retIslrBs =
        !inp?.yaTieneRetIslr && inp?.showIslrDetails
          ? Number(inp.reten_islr_bs) || 0
          : 0;
      const retIvaUsd =
        !inp?.yaTieneRetIva && inp?.showIvaDetails
          ? Number(inp.reten_iva) || 0
          : 0;
      const retIslrUsd =
        !inp?.yaTieneRetIslr && inp?.showIslrDetails
          ? Number(inp.reten_islr) || 0
          : 0;
      const { timbreBs: retTimbreBs, timbreUsd: retTimbreUsd } =
        getDocTimbreFiscal(doc);

      // Cálculo del diferencial cambiario N/DB EXCLUSIVAMENTE para Facturas de venta (FACT) de una fecha anterior
      const isFactura = doc.co_tipo_doc?.trim()?.toUpperCase() === "FACT";
      const docFecEmisStr = doc.fec_emis
        ? new Date(doc.fec_emis).toISOString().split("T")[0]
        : "";
      const isPreviousDateDoc = docFecEmisStr && docFecEmisStr < fechaCobro;
      let diffBs = 0;
      if (
        generarDiferencial &&
        isFactura &&
        isPreviousDateDoc &&
        doc.saldo > 0 &&
        currentExchangeRate > docTasa
      ) {
        const saldoUsd = doc.saldo / docTasa;
        const montoBsActual =
          Math.round(saldoUsd * currentExchangeRate * 100) / 100;
        diffBs = Math.max(
          0,
          Math.round((montoBsActual - doc.saldo) * 100) / 100,
        );
      }

      const maxBs = Math.max(
        0,
        doc.saldo - retIvaBs - retIslrBs - retTimbreBs + diffBs,
      );
      const maxUsd = Math.max(
        0,
        doc.saldo / docTasa - retIvaUsd - retIslrUsd - retTimbreUsd,
      );

      totalNeededBs += maxBs;
      totalNeededUsd += maxUsd;
    }

    // Calcular el crédito total disponible de todas las N/CR y Ajustes Negativos seleccionados de forma directa y síncrona
    let totalCreditAvailableBs = 0;
    let totalCreditAvailableUsd = 0;

    for (const doc of documentos) {
      const nro = doc.nro_doc.trim();
      if (!checkedDocs[nro]) continue;
      if (isCreditDoc(doc.co_tipo_doc)) {
        const docTasa = doc.tasa > 0 ? doc.tasa : 1;
        const inp = docInputs[nro];
        const retIvaBs =
          !inp?.yaTieneRetIva && inp?.showIvaDetails
            ? Number(inp.reten_iva_bs) || 0
            : 0;
        const retIvaUsd =
          !inp?.yaTieneRetIva && inp?.showIvaDetails
            ? Number(inp.reten_iva) || 0
            : 0;
        const netBs = Math.max(0, doc.saldo - retIvaBs);
        const netUsd = Math.max(
          0,
          Math.round((doc.saldo / docTasa - retIvaUsd) * 100) / 100,
        );
        totalCreditAvailableBs += netBs;
        totalCreditAvailableUsd += netUsd;
      }
    }

    // El crédito efectivamente aplicable nunca puede exceder la deuda requerida (con tolerancia a centavos de redondeo)
    let creditFromNCsBs = Math.min(totalCreditAvailableBs, totalNeededBs);
    let creditFromNCsUsd = Math.min(totalCreditAvailableUsd, totalNeededUsd);

    if (
      totalCreditAvailableBs > 0 &&
      Math.abs(totalNeededBs - totalCreditAvailableBs) <= 0.05
    ) {
      creditFromNCsBs = totalNeededBs;
    }
    if (
      totalCreditAvailableUsd > 0 &&
      Math.abs(totalNeededUsd - totalCreditAvailableUsd) <= 0.02
    ) {
      creditFromNCsUsd = totalNeededUsd;
    }

    let otherInstrumentsBs = 0;
    let otherInstrumentsUsd = 0;

    formasPago.forEach((fp, i) => {
      if (i !== excludeIndex) {
        otherInstrumentsBs += Math.abs(Number(fp.mont_doc_bs) || 0);
        otherInstrumentsUsd += Math.abs(Number(fp.mont_doc) || 0);
      }
    });

    const pendingBs = Math.max(
      0,
      Math.round((totalNeededBs - creditFromNCsBs - otherInstrumentsBs) * 100) /
        100,
    );
    const pendingUsd = Math.max(
      0,
      Math.round(
        (totalNeededUsd - creditFromNCsUsd - otherInstrumentsUsd) * 100,
      ) / 100,
    );

    return { pendingBs, pendingUsd };
  }

  function applyExactPendingAmount(index: number) {
    if (!formasPago[index]) return;
    const fp = formasPago[index];
    const curr = getRowCurrency(fp);
    const rate = currentExchangeRate > 0 ? currentExchangeRate : 1;
    const { pendingBs, pendingUsd } = getRemainingPendingBalance(index);

    if (curr === "BS") {
      fp.mont_doc_bs = pendingBs;
      const calculatedUsd = Math.round((pendingBs / rate) * 100) / 100;
      if (Math.abs(calculatedUsd - pendingUsd) <= 0.02) {
        fp.mont_doc = pendingUsd;
      } else {
        fp.mont_doc = calculatedUsd;
      }
    } else {
      fp.mont_doc = pendingUsd;
      // Para USD, fijar exactamente el equivalente en Bs pendiente para garantizar saldo 0 Bs en Profit Plus
      fp.mont_doc_bs = pendingBs;
    }
  }

  function syncSinglePaymentInstrument() {
    if (formasPago.length === 0) return;
    if (formasPago.length === 1 && !formasPago[0].manual_override) {
      applyExactPendingAmount(0);
      return;
    }
    // Si hay un solo instrumento sin manual_override entre varios, sincronizar ese automáticamente
    const nonOverrideIndices = formasPago
      .map((fp, i) => (!fp.manual_override ? i : -1))
      .filter((i) => i !== -1);
    if (nonOverrideIndices.length === 1) {
      applyExactPendingAmount(nonOverrideIndices[0]);
    }
  }

  function addFormaPago() {
    const initialFp = {
      forma_pag: "EF",
      cod_caja: data.cajas[0]?.cod_caja || "",
      cod_cta: "",
      co_ban: "",
      co_tar: "",
      num_doc: "",
      mont_doc: 0,
      mont_doc_bs: 0,
      fecha_che: fechaCobro || new Date().toISOString().substring(0, 10),
      manual_override: false,
    };
    const newIndex = formasPago.length;
    formasPago = [...formasPago, initialFp];
    applyExactPendingAmount(newIndex);
  }

  function removeFormaPago(index: number) {
    formasPago = formasPago.filter((_, i) => i !== index);
    syncSinglePaymentInstrument();
  }

  function handleFormaPagChange(index: number) {
    const fp = formasPago[index];
    if (!fp) return;
    fp.manual_override = false;
    if (fp.forma_pag === "EF") {
      fp.cod_caja = data.cajas[0]?.cod_caja || "";
      fp.cod_cta = "";
      fp.co_ban = "";
      fp.co_tar = "";
      fp.num_doc = "";
    } else if (fp.forma_pag === "TJ") {
      fp.cod_caja = data.cajas[0]?.cod_caja || "";
      fp.cod_cta = "";
      fp.co_ban = "";
      fp.co_tar = data.tarjetasCredito[0]?.co_tar || "";
      fp.num_doc = "";
    } else if (
      fp.forma_pag === "TE" ||
      fp.forma_pag === "DP" ||
      fp.forma_pag === "CH"
    ) {
      fp.cod_caja = "";
      fp.cod_cta = data.cuentasBancarias[0]?.cod_cta || "";
      fp.co_ban = data.bancos[0]?.co_ban || "";
      fp.co_tar = "";
    }
    applyExactPendingAmount(index);
  }

  function handleCajaCtaChange(index: number) {
    const fp = formasPago[index];
    if (!fp) return;
    fp.manual_override = false;
    applyExactPendingAmount(index);
  }

  function handleAmountChange(index: number, val: number) {
    const fp = formasPago[index];
    if (!fp) return;
    const curr = getRowCurrency(fp);
    const rate = currentExchangeRate > 0 ? currentExchangeRate : 1;

    if (curr === "BS") {
      fp.mont_doc_bs = Number(val) || 0;
      const calculatedUsd = Math.round((fp.mont_doc_bs / rate) * 100) / 100;
      if (
        Math.abs(fp.mont_doc_bs - totalCobradoNetoBs) <= 0.05 &&
        Math.abs(calculatedUsd - expectedNetPayUsd) <= 0.02
      ) {
        fp.mont_doc = expectedNetPayUsd;
      } else {
        fp.mont_doc = calculatedUsd;
      }
    } else {
      fp.mont_doc = Number(val) || 0;
      fp.mont_doc_bs = Math.round(fp.mont_doc * rate * 100) / 100;
    }
  }

  function getRowCurrency(fp: any) {
    if (
      fp.forma_pag === "EF" ||
      fp.forma_pag === "TJ" ||
      fp.forma_pag === "CT"
    ) {
      if (fp.cod_caja) {
        const caja = data.cajas?.find(
          (c: any) => c.cod_caja?.trim() === fp.cod_caja?.trim(),
        );
        const mone = caja?.co_mone?.trim()?.toUpperCase() || "BS";
        return mone === "VES" || mone === "BS" ? "BS" : "USD";
      }
    } else if (
      fp.forma_pag === "TE" ||
      fp.forma_pag === "DP" ||
      fp.forma_pag === "CH"
    ) {
      if (fp.cod_cta) {
        const cta = data.cuentasBancarias?.find(
          (c: any) => c.cod_cta?.trim() === fp.cod_cta?.trim(),
        );
        const mone = cta?.co_mone?.trim()?.toUpperCase() || "BS";
        return mone === "VES" || mone === "BS" ? "BS" : "USD";
      }
    }
    return "BS";
  }

  let saving = $state(false);
  let saveError = $state<string | null>(null);
  let saveSuccess = $state(false);
  let generatedDocNum = $state("");

  let showDifferenceModal = $state(false);
  let selectedDifferenceAction = $state<"AJNM" | "AJPM" | "KEEP_REMAINING">(
    "KEEP_REMAINING",
  );
  let differenceSurplusUsd = $state(0);
  let differenceSurplusBs = $state(0);
  let differenceHasCreditRemanente = $state(false);
  let differenceOriginType = $state<"CREDIT_DOC" | "INSTRUMENTS" | "MIXED">(
    "CREDIT_DOC",
  );
  let differenceCreditDocNum = $state("");
  let differenceCreditDocType = $state("");
  let hasSelectedPositiveAdjustment = $state(false);
  let positiveAdjustmentDocNum = $state("");
  let pendingDifferenceConfirmation = $state(false);

  async function confirmAndSaveWithDifference() {
    showDifferenceModal = false;
    pendingDifferenceConfirmation = true;
    try {
      await saveCobro();
    } finally {
      pendingDifferenceConfirmation = false;
    }
  }

  async function saveCobro() {
    // 1. Validar y limpiar retenciones de IVA/ISLR antes de cualquier evaluación de saldos remanentes
    for (const doc of documentos) {
      const nroTrim = doc.nro_doc.trim();
      if (checkedDocs[nroTrim]) {
        const inp = docInputs[nroTrim];
        if (!inp) continue;

        if (inp.showIvaDetails && (inp.reten_iva_bs || 0) > 0) {
          if (!canApplyIvaRetentionOnDoc(doc)) {
            const reason = isPersonaNaturalClient(selectedClient)
              ? "el cliente es Persona Natural y no aplica retenciones"
              : !isContribuyenteEspecialClient(selectedClient)
                ? "el cliente no es Contribuyente Especial"
                : isCreditNote(doc.co_tipo_doc)
                  ? `la Nota de Crédito ${nroTrim} no posee documento de origen fiscal con IVA`
                  : `el documento ${nroTrim} no es fiscal o está exento de IVA`;
            toast.error(`No se puede registrar retención de IVA: ${reason}.`);
            saving = false;
            return;
          }

          if (isCreditNote(doc.co_tipo_doc)) {
            const affectedOrig = (
              inp.numero_documento_afectado_iva ||
              getNcrOriginDocNum(doc) ||
              ""
            ).trim();
            if (
              !affectedOrig ||
              affectedOrig === "0" ||
              affectedOrig === nroTrim
            ) {
              toast.error(
                `Debe indicar el número de factura fiscal de origen afectada para la Nota de Crédito ${nroTrim}.`,
              );
              saving = false;
              return;
            }
          }

          const compNum = (inp.num_comprobante_iva || "").trim();
          if (
            !compNum ||
            compNum.toUpperCase() === "S/N" ||
            compNum.toUpperCase() === "SN"
          ) {
            toast.error(
              `Debe ingresar el número de comprobante para la retención de IVA del documento ${nroTrim}.`,
            );
            saving = false;
            return;
          }
        } else if (!inp.showIvaDetails) {
          // Si está oculta, limpiar montos de retención para que no se cobren ni guarden
          if ((inp.reten_iva_bs || 0) > 0 || inp.reten_iva > 0) {
            inp.reten_iva_bs = 0;
            inp.reten_iva = 0;
            recalculateDocAmounts(nroTrim, doc);
          }
        }

        if (inp.showIslrDetails && (inp.reten_islr_bs || 0) > 0) {
          if (!canApplyIslrRetentionOnDoc(doc)) {
            toast.error(
              isPersonaNaturalClient(selectedClient)
                ? "Las Personas Naturales no aplican retención de ISLR."
                : `El documento ${nroTrim} no es fiscal elegible para retención de ISLR.`,
            );
            saving = false;
            return;
          }
        } else if (!inp.showIslrDetails) {
          if (inp.reten_islr_bs > 0 || inp.reten_islr > 0) {
            inp.reten_islr_bs = 0;
            inp.reten_islr = 0;
            recalculateDocAmounts(nroTrim, doc);
          }
        }
      }
    }

    // 0. Determinar si hay un saldo a favor / diferencia del cliente para desplegar el modal de decisión
    let anticipoRemanenteUsd = 0;
    let anticipoRemanenteBs = 0;
    let ncrRemanenteUsd = 0;
    let ncrRemanenteBs = 0;
    let lastCreditDocNum = "";
    let lastCreditDocType = "";
    let foundPosAdjustment = false;
    let foundPosAdjustmentDocNum = "";
    let hasCheckedDebitDocs = false;
    let hasActiveCreditRetention = false;

    for (const doc of documentos) {
      if (checkedDocs[doc.nro_doc.trim()]) {
        const t = doc.co_tipo_doc.trim().toUpperCase();
        if (isDebitDoc(doc.co_tipo_doc)) {
          hasCheckedDebitDocs = true;
        }
        if (t === "AJPM" || t === "AJPA") {
          foundPosAdjustment = true;
          foundPosAdjustmentDocNum = doc.nro_doc.trim();
        }

        if (isCreditDoc(doc.co_tipo_doc)) {
          const inp = docInputs[doc.nro_doc.trim()];
          if (
            !inp?.yaTieneRetIva &&
            inp?.showIvaDetails &&
            (Number(inp.reten_iva_bs) || 0) > 0
          ) {
            hasActiveCreditRetention = true;
          }
          const docTasa = doc.tasa > 0 ? doc.tasa : 1;
          const remUsd =
            inp?.saldo_remanente_usd !== undefined
              ? inp.saldo_remanente_usd
              : doc.saldo / docTasa;
          const remBs =
            inp?.saldo_remanente_bs !== undefined
              ? inp.saldo_remanente_bs
              : doc.saldo;
          // Solo se considera remanente real si en Bs supera 0.05 Bs Y en USD supera 0.02 USD
          if (remUsd > 0.02 && remBs > 0.05) {
            lastCreditDocNum = doc.nro_doc.trim();
            lastCreditDocType =
              t === "N/CR" || t === "NCR" ? "Nota de Crédito" : "Anticipo";
            if (t === "N/CR" || t === "NCR") {
              ncrRemanenteUsd += remUsd;
              ncrRemanenteBs += remBs;
            } else {
              // AJNM, AJNA, ADEL (Anticipos)
              anticipoRemanenteUsd += remUsd;
              anticipoRemanenteBs += remBs;
            }
          }
        }
      }
    }

    hasSelectedPositiveAdjustment = foundPosAdjustment;
    positiveAdjustmentDocNum = foundPosAdjustmentDocNum;

    const surplusInstrumentosUsd = Math.max(
      0,
      Math.round(
        (totalInstrumentosPago - Math.max(0, expectedNetPayUsd)) * 100,
      ) / 100,
    );
    const surplusInstrumentosBs = Math.max(
      0,
      Math.round(
        (totalInstrumentosPagoBs - Math.max(0, totalCobradoNetoBs)) * 100,
      ) / 100,
    );

    const creditRemanenteUsd =
      Math.round((anticipoRemanenteUsd + ncrRemanenteUsd) * 100) / 100;
    const creditRemanenteBs =
      Math.round((anticipoRemanenteBs + ncrRemanenteBs) * 100) / 100;

    // Si el usuario únicamente seleccionó N/CR para registrar su comprobante de retención de IVA (sin facturas de débito ni dinero recibido),
    // conservar automáticamente el saldo neto remanente en la N/CR sin pedir ajuste por diferencia
    const isStandaloneCreditRetention =
      !hasCheckedDebitDocs &&
      hasActiveCreditRetention &&
      totalInstrumentosPagoBs <= 0.05;

    // Si los instrumentos en Bs cuadran (diferencia <= 0.05 Bs) y en USD solo hay 1-2 centavos por redondeo de tasa,
    // se trata de un residuo de conversión y no de un exceso de dinero real entregado por el cliente
    const realSurplusInstrumentosUsd =
      surplusInstrumentosBs <= 0.05 && surplusInstrumentosUsd <= 0.02
        ? 0
        : surplusInstrumentosUsd;

    // Si el crédito en Bs no tiene remanente real (<= 0.05 Bs) o en USD solo hay 1-2 centavos por redondeo de tasa (<= 0.02 USD),
    // se trata de un residuo de conversión y no de un saldo a favor real disponible
    const realCreditRemanenteUsd =
      creditRemanenteBs <= 0.05 ||
      (creditRemanenteUsd <= 0.02 && creditRemanenteBs <= 0.05)
        ? 0
        : creditRemanenteUsd;

    const totalSurplusUsd =
      Math.round((realCreditRemanenteUsd + realSurplusInstrumentosUsd) * 100) /
      100;
    const totalSurplusBs =
      Math.round((creditRemanenteBs + surplusInstrumentosBs) * 100) / 100;

    const isRealSurplus =
      totalSurplusBs > 0.05 || realCreditRemanenteUsd > 0.02;

    if (
      !isStandaloneCreditRetention &&
      isRealSurplus &&
      totalSurplusUsd > 0.02 &&
      !pendingDifferenceConfirmation
    ) {
      differenceSurplusUsd = totalSurplusUsd;
      differenceSurplusBs = totalSurplusBs;
      differenceCreditDocNum = lastCreditDocNum;
      differenceCreditDocType = lastCreditDocType || "Crédito";

      if (creditRemanenteUsd > 0.009 && surplusInstrumentosUsd <= 0.009) {
        // La diferencia proviene de un documento de crédito existente (N/CR, AJNM, etc.)
        // NUNCA generar AJNM (otro documento negativo) porque sumaría negativos en vez de cancelar a $0
        differenceOriginType = "CREDIT_DOC";
        differenceHasCreditRemanente = true;
        selectedDifferenceAction = "KEEP_REMAINING";
      } else if (
        surplusInstrumentosUsd > 0.009 &&
        creditRemanenteUsd <= 0.009
      ) {
        // La diferencia proviene de instrumentos de pago recibidos en exceso (Efectivo/Banco)
        // El dinero ingresado es positivo (+), por lo que un crédito AJNM (-) sí cuadra a $0
        differenceOriginType = "INSTRUMENTS";
        differenceHasCreditRemanente = false;
        selectedDifferenceAction = "AJNM";
      } else {
        // Mixto (Crédito + Sobrante en efectivo)
        differenceOriginType = "MIXED";
        differenceHasCreditRemanente = creditRemanenteUsd > 0.009;
        selectedDifferenceAction = "KEEP_REMAINING";
      }

      showDifferenceModal = true;
      return;
    }

    saving = true;
    saveError = null;

    const tasaCobro = currentExchangeRate;
    const checkedDebitDocs = documentos
      .filter((d) => checkedDocs[d.nro_doc.trim()] && isDebitDoc(d.co_tipo_doc))
      .sort((a, b) => {
        const nroA = a.nro_doc.trim();
        const nroB = b.nro_doc.trim();
        const idxA = selectedDocOrder.indexOf(nroA);
        const idxB = selectedDocOrder.indexOf(nroB);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        const timeA = new Date(a.fec_emis || 0).getTime();
        const timeB = new Date(b.fec_emis || 0).getTime();
        if (timeA !== timeB) return timeA - timeB;
        return nroA.localeCompare(nroB);
      });
    const checkedCreditDocs = documentos
      .filter(
        (d) => checkedDocs[d.nro_doc.trim()] && isCreditDoc(d.co_tipo_doc),
      )
      .sort((a, b) => {
        const nroA = a.nro_doc.trim();
        const nroB = b.nro_doc.trim();
        const idxA = selectedDocOrder.indexOf(nroA);
        const idxB = selectedDocOrder.indexOf(nroB);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        const pA = getCreditDocPriority(a.co_tipo_doc);
        const pB = getCreditDocPriority(b.co_tipo_doc);
        if (pA !== pB) return pA - pB;
        const timeA = new Date(a.fec_emis || 0).getTime();
        const timeB = new Date(b.fec_emis || 0).getTime();
        if (timeA !== timeB) return timeA - timeB;
        return nroA.localeCompare(nroB);
      });
    const firstSelectedParent = checkedDebitDocs[0];
    const parentDocNo = firstSelectedParent
      ? firstSelectedParent.nro_doc.trim()
      : null;

    // Calcular deuda requerida neta de cada documento de débito
    let totalDebtToCoverBs = 0;
    const debitDocInfoMap = new Map();
    for (const doc of checkedDebitDocs) {
      const nro = doc.nro_doc.trim();
      const inp = docInputs[nro] || {};
      const docTasa = doc.tasa > 0 ? doc.tasa : 1;
      const retIvaBs =
        !inp.yaTieneRetIva && inp.showIvaDetails ? inp.reten_iva_bs || 0 : 0;
      const retIslrBs =
        !inp.yaTieneRetIslr && inp.showIslrDetails ? inp.reten_islr_bs || 0 : 0;
      const { timbreBs: retTimbreBs } = getDocTimbreFiscal(doc);

      const isFactura = doc.co_tipo_doc?.trim()?.toUpperCase() === "FACT";
      const docFecEmisStr = doc.fec_emis
        ? new Date(doc.fec_emis).toISOString().split("T")[0]
        : "";
      const isPreviousDateDoc = docFecEmisStr && docFecEmisStr < fechaCobro;
      let diffBs = 0;
      if (
        generarDiferencial &&
        isFactura &&
        isPreviousDateDoc &&
        doc.saldo > 0 &&
        tasaCobro > docTasa
      ) {
        const saldoUsd = doc.saldo / docTasa;
        const montoBsActual = Math.round(saldoUsd * tasaCobro * 100) / 100;
        diffBs = Math.max(
          0,
          Math.round((montoBsActual - doc.saldo) * 100) / 100,
        );
      }

      const netDebtBs = Math.max(
        0,
        Math.round(
          (doc.saldo - retIvaBs - retIslrBs - retTimbreBs + diffBs) * 100,
        ) / 100,
      );
      totalDebtToCoverBs += netDebtBs;
      debitDocInfoMap.set(nro, { retIvaBs, retIslrBs, diffBs, netDebtBs });
    }

    // Prorratear créditos seleccionados contra la deuda total requerida
    let remainingDebtForCreditsBs = totalDebtToCoverBs;
    let totalCreditAmortizedBs = 0;
    const creditRenglones = [];

    for (const doc of checkedCreditDocs) {
      const nro = doc.nro_doc.trim();
      const inp = docInputs[nro];
      const retIvaBs =
        !inp?.yaTieneRetIva && inp?.showIvaDetails
          ? Number(inp.reten_iva_bs) || 0
          : 0;
      const docSaldoBs = Number(doc.saldo) || 0;
      const netDocSaldoBs = Math.max(
        0,
        Math.round((docSaldoBs - retIvaBs) * 100) / 100,
      );
      let appliedBs = 0;

      if (
        pendingDifferenceConfirmation &&
        (selectedDifferenceAction === "AJNM" ||
          selectedDifferenceAction === "AJPM")
      ) {
        appliedBs = netDocSaldoBs;
      } else {
        appliedBs = Math.min(netDocSaldoBs, remainingDebtForCreditsBs);
        // Si hay deuda a cubrir y cubre el saldo neto casi por completo (diferencia <= 0.05 Bs), absorber el 100%
        if (
          netDocSaldoBs > 0 &&
          remainingDebtForCreditsBs > 0 &&
          remainingDebtForCreditsBs >= netDocSaldoBs - 0.05
        ) {
          appliedBs = netDocSaldoBs;
        }
      }

      remainingDebtForCreditsBs = Math.max(
        0,
        Math.round((remainingDebtForCreditsBs - appliedBs) * 100) / 100,
      );
      totalCreditAmortizedBs += appliedBs;

      if (appliedBs > 0.005 || retIvaBs > 0.005) {
        creditRenglones.push({
          co_tipo_doc: doc.co_tipo_doc,
          nro_doc: doc.nro_doc,
          mont_cob: appliedBs,
          monto_retencion_iva: retIvaBs,
          monto_retencion: 0,
          parent_doc: parentDocNo,
        });
      }
    }

    // Fondos totales disponibles para liquidar débitos = Créditos aplicados + Instrumentos de pago
    let availableFundsForDebitsBs =
      Math.round((totalCreditAmortizedBs + totalInstrumentosPagoBs) * 100) /
      100;
    const debitRenglones = [];
    let totalDocBs = 0;

    for (const doc of checkedDebitDocs) {
      const nro = doc.nro_doc.trim();
      const info = debitDocInfoMap.get(nro);
      let payBs = Math.min(availableFundsForDebitsBs, info.netDebtBs);

      // Si los fondos cubren casi toda la deuda (tolerancia 15 Bs o 0.02 * tasa), liquidar el 100%
      const maxTolerance = Math.max(15.0, tasaCobro * 0.02);
      if (
        availableFundsForDebitsBs > 0 &&
        Math.abs(info.netDebtBs - availableFundsForDebitsBs) <= maxTolerance
      ) {
        payBs = info.netDebtBs;
      }

      availableFundsForDebitsBs = Math.max(
        0,
        Math.round((availableFundsForDebitsBs - payBs) * 100) / 100,
      );
      totalDocBs += payBs;

      debitRenglones.push({
        co_tipo_doc: doc.co_tipo_doc,
        nro_doc: doc.nro_doc,
        mont_cob: payBs,
        monto_retencion_iva: info.retIvaBs,
        monto_retencion: info.retIslrBs,
        parent_doc: null,
      });
    }

    const renglones = [...debitRenglones, ...creditRenglones];

    if (renglones.length === 0) {
      toast.error(
        "Debe registrar al menos un abono o retención en los documentos.",
      );
      saving = false;
      return;
    }

    const hasActiveAjuste =
      pendingDifferenceConfirmation &&
      selectedDifferenceAction !== "KEEP_REMAINING" &&
      differenceSurplusUsd > 0.009;
    const hasAnyEffectiveApplication = renglones.some(
      (r) =>
        Math.abs(r.mont_cob) > 0.009 ||
        (r.monto_retencion_iva || 0) > 0.009 ||
        (r.monto_retencion || 0) > 0.009,
    );

    if (!hasActiveAjuste && !hasAnyEffectiveApplication) {
      toast.info(
        "No hay facturas amortizadas ni pagos que registrar. El saldo permanece disponible en el documento actual.",
      );
      saving = false;
      return;
    }

    if (totalCobradoNeto > 0 && formasPago.length === 0) {
      toast.error(
        "Debe registrar al menos un instrumento de pago (Efectivo, Transferencia, etc.) para procesar el cobro.",
      );
      saving = false;
      return;
    }

    const retenciones_iva = documentos
      .filter((doc) => {
        const inp = docInputs[doc.nro_doc.trim()];
        return (
          checkedDocs[doc.nro_doc.trim()] &&
          inp &&
          !inp.yaTieneRetIva &&
          inp.showIvaDetails &&
          (inp.reten_iva_bs || 0) > 0
        );
      })
      .map((doc) => {
        const inp = docInputs[doc.nro_doc.trim()];
        const today = new Date();
        const periodStr =
          today.getFullYear() + String(today.getMonth() + 1).padStart(2, "0");
        const isNc = isCreditNote(doc.co_tipo_doc);
        const affectedDocNum = isNc
          ? (
              inp.numero_documento_afectado_iva ||
              getNcrOriginDocNum(doc) ||
              ""
            ).trim()
          : "0";

        return {
          nro_doc_asoc: doc.nro_doc.trim(),
          tipo_documento: isNc
            ? "N/CR"
            : doc.co_tipo_doc.trim().substring(0, 4),
          rif_contribuyente: selectedClient.rif,
          periodo_impositivo: Number(periodStr),
          fecha_documento: doc.fec_emis,
          rif_comprador: "J000000000",
          numero_documento: doc.nro_doc.trim(),
          numero_control_documento: (doc.n_control || "").trim(),
          monto_documento: doc.total_neto,
          base_imponible: inp.base_imponible_iva_bs || 0,
          monto_ret_imp: inp.reten_iva_bs || 0,
          numero_documento_afectado: affectedDocNum,
          num_comprobante: inp.num_comprobante_iva
            ? inp.num_comprobante_iva.trim()
            : "",
          monto_excento: 0,
          alicuota: inp.alicuota_iva,
        };
      });

    const retenciones_islr: any[] = [];
    documentos
      .filter((doc) => {
        const inp = docInputs[doc.nro_doc.trim()];
        return (
          checkedDocs[doc.nro_doc.trim()] &&
          inp &&
          !inp.yaTieneRetIslr &&
          inp.showIslrDetails &&
          ((inp.reten_islr_bs || 0) > 0 || (inp.islr_lines?.length || 0) > 0)
        );
      })
      .forEach((doc) => {
        const inp = docInputs[doc.nro_doc.trim()];
        const lines =
          inp.islr_lines && inp.islr_lines.length > 0
            ? inp.islr_lines
            : [
                {
                  co_islr: inp.co_islr,
                  base_imponible_islr_bs: inp.base_imponible_islr_bs,
                  reten_islr_bs: inp.reten_islr_bs,
                  porc_islr: inp.porc_islr,
                  sustraendo_islr_bs: inp.sustraendo_islr_bs,
                },
              ];

        lines.forEach((l: any) => {
          if (
            (l.reten_islr_bs || 0) > 0 ||
            (l.base_imponible_islr_bs || 0) > 0
          ) {
            retenciones_islr.push({
              nro_doc_asoc: doc.nro_doc.trim(),
              co_islr: l.co_islr,
              monto: l.base_imponible_islr_bs || doc.total_neto - doc.monto_imp,
              monto_reten: l.reten_islr_bs || 0,
              monto_obj:
                l.base_imponible_islr_bs || doc.total_neto - doc.monto_imp,
              sustraendo: l.sustraendo_islr_bs || 0,
              porc_retn: l.porc_islr || 0,
            });
          }
        });
      });

    const getFpCurrency = (fp: any) => {
      if (fp.cod_caja) {
        const caja = data.cajas?.find(
          (c: any) => c.cod_caja?.trim() === fp.cod_caja?.trim(),
        );
        return caja?.co_mone?.trim()?.toUpperCase() || "BS";
      }
      if (fp.cod_cta) {
        const cta = data.cuentasBancarias?.find(
          (c: any) => c.cod_cta?.trim() === fp.cod_cta?.trim(),
        );
        return cta?.co_mone?.trim()?.toUpperCase() || "BS";
      }
      return "BS";
    };

    let totalFpBs = 0;
    const formas_pago_cleaned = formasPago.map((fp) => {
      const isBs = getRowCurrency(fp) === "BS";
      const montDocBs = isBs
        ? fp.mont_doc_bs || 0
        : fp.mont_doc_bs || Math.round(fp.mont_doc * tasaCobro * 100) / 100;
      totalFpBs += montDocBs;
      return {
        forma_pag: fp.forma_pag,
        cod_caja: fp.cod_caja || null,
        cod_cta: fp.cod_cta || null,
        co_ban: fp.co_ban || null,
        co_tar: fp.co_tar || null,
        num_doc: fp.num_doc || null,
        mont_doc: montDocBs,
        fecha_che: fp.fecha_che || null,
        _moneda: getFpCurrency(fp),
      };
    });

    // Ajustar por diferencias de redondeo pequeñas si se paga en total
    const diffBs = Math.round((totalDocBs - totalFpBs) * 100) / 100;
    const maxDiffBsTolerance = Math.max(15.0, tasaCobro * 0.02);
    if (
      Math.abs(diffBs) > 0 &&
      Math.abs(diffBs) <= maxDiffBsTolerance &&
      formas_pago_cleaned.length > 0
    ) {
      // Intentar compensar primero en el primer instrumento de Bs/VES
      let targetFp = formas_pago_cleaned.find(
        (fp) => fp._moneda === "BS" || fp._moneda === "VES",
      );
      if (!targetFp) {
        // De lo contrario, usar el primero disponible (que será USD)
        targetFp = formas_pago_cleaned[0];
      }
      targetFp.mont_doc = Math.round((targetFp.mont_doc + diffBs) * 100) / 100;
      console.log(
        `[PAYMENTS] Rounding difference of ${diffBs} Bs compensated on instrument (${targetFp._moneda})`,
      );
    }

    // Remover la propiedad temporal _moneda y omitir renglones con monto 0 cuando el cobro es exclusivo de créditos/retenciones
    formas_pago_cleaned.forEach((fp) => delete fp._moneda);
    const active_formas_pago =
      totalFpBs > 0.005
        ? formas_pago_cleaned.filter((fp) => Number(fp.mont_doc) > 0)
        : [];

    const selectedDocList = documentos.filter(
      (doc) => checkedDocs[doc.nro_doc.trim()],
    );
    const firstSelectedDoc = selectedDocList[0];
    const collectionCurrency = firstSelectedDoc
      ? firstSelectedDoc.co_mone?.trim()?.toUpperCase()
      : selectedClient.co_mone?.trim()?.toUpperCase() || "USD";
    const safeCollectionCurrency =
      collectionCurrency === "US$" ? "USD" : collectionCurrency;

    // Obtener el vendedor del primer documento seleccionado (factura), o el del cliente como fallback
    const effectiveCoVen =
      firstSelectedDoc?.co_ven &&
      firstSelectedDoc.co_ven.trim() !== "" &&
      firstSelectedDoc.co_ven.trim() !== "01"
        ? firstSelectedDoc.co_ven.trim()
        : selectedClient.co_ven && selectedClient.co_ven.trim() !== ""
          ? selectedClient.co_ven.trim()
          : "01";

    const currentBranchObj = data.branches?.find(
      (b: any) => b.id === selectedBranch,
    );
    const effectiveCtaIE =
      currentBranchObj?.default_cta_ingr_egr ||
      currentBranchObj?.sql_config?.profit_defaults?.default_cta_ingr_egr ||
      "I-001";

    const payload = {
      fecha: fechaCobro,
      generar_diferencial: generarDiferencial,
      co_cli: selectedClient.co_cli,
      co_ven: effectiveCoVen,
      co_mone: safeCollectionCurrency,
      tasa: tasaCobro,
      monto: Math.max(0, Math.round(totalFpBs * 100) / 100),
      descrip: `COBRO CLIENTE ${selectedClient.co_cli}`,
      co_cta_ingr_egr: effectiveCtaIE,
      renglones,
      formas_pago: active_formas_pago,
      retenciones_iva,
      retenciones_islr,
      timbre_fiscal:
        aplicarTimbreFiscal && totalTimbreFiscalBs > 0
          ? {
              aplicar: true,
              monto_bs: totalTimbreFiscalBs,
              monto_usd: totalTimbreFiscalUsd,
              base_imponible_bs: totalBaseTimbreBs,
              porc: timbreFiscalFactor,
              porcentaje: Number(timbreFiscalPorc) || 0,
              etiqueta: timbreFiscalShortLabel.toUpperCase(),
            }
          : null,
      ajuste_diferencia:
        pendingDifferenceConfirmation &&
        selectedDifferenceAction !== "KEEP_REMAINING" &&
        differenceSurplusUsd > 0.009
          ? {
              tipo: selectedDifferenceAction,
              monto_usd: differenceSurplusUsd,
              monto_bs: differenceSurplusBs,
            }
          : null,
    };

    try {
      const res = await fetch(
        `/api/agent/payments?branch_id=${selectedBranch}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        },
      );

      if (res.ok) {
        const resJson = await res.json();
        const docNum = resJson.data?.doc_num || resJson.results?.[0]?.doc_num;
        if (resJson.success && docNum) {
          saveSuccess = true;
          generatedDocNum = docNum;
          toast.success("¡Cobro guardado con éxito!");
        } else {
          saveError = resJson.message || "Error al procesar el cobro.";
          toast.error(saveError);
        }
      } else {
        saveError = `Error HTTP del agente: ${res.statusText}`;
        toast.error(saveError);
      }
    } catch (e: any) {
      saveError = `Error de red: ${e.message}`;
      toast.error(saveError);
    } finally {
      saving = false;
    }
  }
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";
</script>

<div
  class="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700 pb-32"
>
  <PageHeader title="Cobros" icon={Wallet}>
    {#snippet actions()}
      {#if data.branches && data.branches.length > 1}
        <Combobox
          options={data.branches.map((b: any) => ({ value: b.id, label: b.name }))}
          value={selectedBranch}
          onchange={handleBranchChange}
          compact={true}
          clearable={false}
          icon={Store}
          class="min-w-[180px]"
        />
      {/if}

      <button
        type="button"
        onclick={openImportModal}
        class="header-btn-primary"
      >
        <ShoppingBag size={16} />
        Importar Factura
      </button>

      <a
        href="/dashboard/cash/advances?branch_id={selectedBranch}"
        class="header-btn-secondary"
      >
        <Coins size={16} class="text-brand-400" />
        Anticipos
      </a>

      <a
        href="/dashboard/cash/payments/history?branch_id={selectedBranch}"
        class="header-btn-secondary"
      >
        <Clock size={16} class="text-brand-400" />
        Ver Historial
      </a>
    {/snippet}
  </PageHeader>

  <!-- EXITOSO -->
  {#if data.error}
    <ConnectionErrorCard error={data.error} />
  {:else if saveSuccess}
    <div
      class="glass p-12 rounded-[40px] border border-green-500/20 max-w-xl mx-auto flex flex-col items-center justify-center text-center space-y-6"
    >
      <div
        class="h-20 w-20 rounded-3xl bg-green-500/10 flex items-center justify-center text-green-400"
      >
        <CheckCircle size={48} />
      </div>
      <div class="space-y-2">
        <h2 class="text-3xl font-black text-text-base">¡Cobro Registrado!</h2>
        <p class="text-text-muted">
          El cobro ha sido guardado exitosamente en Profit Plus.
        </p>
      </div>
      <div class="bg-white/5 px-6 py-4 rounded-2xl border border-white/5">
        <span
          class="text-xs text-text-muted/60 uppercase font-bold tracking-wider"
          >Documento Generado</span
        >
        <div class="text-2xl font-black text-brand-500 mt-1">
          {generatedDocNum}
        </div>
      </div>
      <div class="flex gap-4 w-full">
        <a
          href="/dashboard/cash/payments/history?branch_id={selectedBranch}"
          class="flex-1 text-center bg-white/5 hover:bg-white/10 text-text-base px-6 py-3.5 rounded-2xl font-bold transition-all text-sm flex items-center justify-center"
        >
          Volver al Historial
        </a>
        <button
          onclick={() => {
            saveSuccess = false;
            clearClient();
          }}
          class="flex-1 bg-brand-600 hover:bg-brand-500 text-white px-6 py-3.5 rounded-2xl font-bold transition-all shadow-lg shadow-brand-500/20 text-sm"
        >
          Registrar Otro Cobro
        </button>
      </div>
    </div>
  {:else}
    <!-- FORMULARIO DE COBRO SPLIT LAYOUT -->
    <div class="grid grid-cols-1 xl:grid-cols-3 gap-8">
      <!-- SECCIÓN IZQUIERDA: CLIENTE Y DOCUMENTOS (2/3 de ancho) -->
      <div class="xl:col-span-2 space-y-6">
        <!-- DATOS DEL CLIENTE -->
        <div
          class="glass p-6 rounded-3xl border border-border-subtle shadow-xl space-y-4"
        >
          <h3
            class="text-sm font-black uppercase tracking-widest text-text-muted flex items-center gap-2"
          >
            <User size={16} />
            Datos del Cliente
          </h3>

          {#if !selectedClient}
            <div
              class="p-8 border border-dashed border-border-subtle rounded-2xl flex flex-col items-center justify-center text-center gap-2"
            >
              <User size={32} class="text-text-muted/30" />
              <p class="text-xs text-text-muted font-bold">
                No hay ningún cliente cargado. Haz clic en "Importar Factura"
                para iniciar.
              </p>
            </div>
          {:else}
            <div class="grid grid-cols-1 md:grid-cols-3 gap-4" in:fade>
              <div class="md:col-span-2 space-y-1">
                <span
                  class="text-[9px] font-black uppercase tracking-widest text-text-muted"
                  >Nombre / Razón Social</span
                >
                <p class="text-base font-black text-text-base">
                  {selectedClient.descripcion}
                </p>
              </div>
              <div class="space-y-1">
                <span
                  class="text-[9px] font-black uppercase tracking-widest text-text-muted"
                  >RIF / CI</span
                >
                <p class="text-base font-bold font-mono text-text-base">
                  {selectedClient.rif || "---"}
                </p>
              </div>
              <div class="md:col-span-2 space-y-1">
                <span
                  class="text-[9px] font-black uppercase tracking-widest text-text-muted"
                  >Dirección</span
                >
                <p class="text-xs text-text-muted font-bold leading-relaxed">
                  {selectedClient.direc1 || "---"}
                </p>
              </div>
              <div class="space-y-1">
                <span
                  class="text-[9px] font-black uppercase tracking-widest text-text-muted"
                  >Teléfono</span
                >
                <p class="text-xs text-text-muted font-bold font-mono">
                  {selectedClient.telefonos || "---"}
                </p>
              </div>
              <div
                class="md:col-span-3 space-y-1 pt-2 border-t border-border-subtle/30"
              >
                <span
                  class="text-[9px] font-black uppercase tracking-widest text-text-muted"
                  >Estatus Fiscal</span
                >
                <p class="text-xs font-bold text-brand-400">
                  {#if isPersonaNaturalClient(selectedClient)}
                    Persona Natural (No aplica retenciones)
                  {:else if isGubernamentalClient(selectedClient)}
                    Ente Gubernamental (Aplica Retención Timbre Fiscal) •
                    Tabulador ISLR: {getTabDescription(getEffectiveClientTab())}
                  {:else if isContribuyenteEspecialClient(selectedClient)}
                    Contribuyente Especial ({getEffectivePorcEsp(
                      selectedClient,
                    )}% Ret. IVA) • Tabulador ISLR: {getTabDescription(
                      getEffectiveClientTab(),
                    )}
                  {:else if selectedClient.contrib || selectedClient.contribuyente}
                    Contribuyente Ordinario (Sin retención de IVA) • Tabulador
                    ISLR: {getTabDescription(getEffectiveClientTab())}
                  {:else}
                    No Contribuyente • Tabulador ISLR: {getTabDescription(
                      getEffectiveClientTab(),
                    )}
                  {/if}
                </p>
              </div>
            </div>

            {#if !isPersonaNaturalClient(selectedClient) && (isGubernamentalClient(selectedClient) || allowEditableRetentions)}
              <div class="pt-4 border-t border-border-subtle/40">
                <div
                  class="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 space-y-3 animate-in fade-in duration-200"
                >
                  <div
                    class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
                  >
                    <div class="flex items-center gap-3">
                      <div
                        class="p-2.5 rounded-xl bg-indigo-500/20 text-indigo-400 shrink-0"
                      >
                        <Receipt size={20} />
                      </div>
                      <div>
                        <div class="flex items-center gap-2">
                          <span class="font-bold text-sm text-text-base"
                            >Retención Timbre Fiscal ({timbreFiscalShortLabel})</span
                          >
                          {#if isGubernamentalClient(selectedClient)}
                            <span
                              class="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40"
                            >
                              Ente Gubernamental
                            </span>
                          {/if}
                        </div>
                        <p class="text-xs text-text-muted mt-0.5">
                          Aplica el {timbreFiscalPorcFormatted}% ({timbreFiscalFactorFormatted}) sobre la base imponible y genera
                          automáticamente el ajuste (AJNM) al guardar el cobro.
                        </p>
                      </div>
                    </div>

                    <div
                      class="flex items-center gap-3 self-end sm:self-center shrink-0"
                    >
                      {#if aplicarTimbreFiscal && totalTimbreFiscalBs > 0}
                        <div class="text-right">
                          <span
                            class="text-xs font-black text-indigo-400 block font-mono"
                          >
                            -${totalTimbreFiscalUsd.toLocaleString("de-DE", {
                              minimumFractionDigits: 2,
                            })}
                          </span>
                          <span
                            class="text-[10px] text-text-muted font-bold block font-mono"
                          >
                            -Bs. {totalTimbreFiscalBs.toLocaleString("de-DE", {
                              minimumFractionDigits: 2,
                            })}
                          </span>
                        </div>
                      {/if}
                      <button
                        type="button"
                        onclick={toggleTimbreFiscal}
                        class="px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 {aplicarTimbreFiscal
                          ? 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-500/25'
                          : 'bg-surface-soft hover:bg-surface-soft/80 text-text-muted border border-border-subtle'}"
                      >
                        {#if aplicarTimbreFiscal}
                          <Check size={14} />
                          Habilitado ({timbreFiscalShortLabel})
                        {:else}
                          Habilitar Timbre
                        {/if}
                      </button>
                    </div>
                  </div>

                  {#if aplicarTimbreFiscal}
                    <div
                      class="pt-3 border-t border-indigo-500/20 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div class="flex flex-wrap items-center gap-2">
                        <span
                          class="text-[10px] font-black uppercase tracking-wider text-text-muted"
                          >Alícuota:</span
                        >
                        {#each TIMBRE_FISCAL_PRESETS as preset}
                          {@const isActive =
                            Math.abs(
                              preset.porc - (Number(timbreFiscalPorc) || 0),
                            ) < 0.0001}
                          <button
                            type="button"
                            onclick={() => setTimbreFiscalPorc(preset.porc)}
                            class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer border {isActive
                              ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                              : 'bg-surface-base/70 text-text-muted border-border-subtle hover:text-text-base hover:border-indigo-500/40'}"
                          >
                            {preset.label}
                          </button>
                        {/each}
                      </div>

                      <div class="flex items-center gap-2">
                        <label
                          for="cobro-timbre-porc"
                          class="text-[10px] font-black uppercase tracking-wider text-text-muted"
                        >
                          Porcentaje (%)
                        </label>
                        <input
                          id="cobro-timbre-porc"
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          bind:value={timbreFiscalPorc}
                          oninput={() => syncSinglePaymentInstrument()}
                          class="w-24 px-2.5 py-1 rounded-lg bg-surface-base border border-indigo-500/30 text-xs font-mono font-bold text-text-base focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                        />
                      </div>
                    </div>
                  {/if}
                </div>
              </div>
            {/if}
          {/if}
        </div>

        <!-- FACTURAS Y DEUDAS A COBRAR -->
        <div
          class="glass p-6 rounded-3xl border border-border-subtle shadow-xl space-y-4"
        >
          <h3
            class="text-sm font-black uppercase tracking-widest text-text-muted flex items-center gap-2"
          >
            <Receipt size={16} />
            Facturas y Deudas a Cobrar
          </h3>

          {#if !selectedClient}
            <div
              class="p-8 border border-dashed border-border-subtle rounded-2xl flex flex-col items-center justify-center text-center gap-3"
            >
              <Receipt size={32} class="text-text-muted/30" />
              <p class="text-xs text-text-muted font-bold">
                No hay facturas cargadas. Se mostrarán al seleccionar un
                cliente.
              </p>
            </div>
          {:else if loadingDocs}
            <div
              class="p-12 flex flex-col items-center justify-center gap-4 text-center"
            >
              <RefreshCw size={32} class="animate-spin text-brand-500" />
              <p class="text-sm font-bold text-text-muted">
                Cargando cuentas pendientes del cliente...
              </p>
            </div>
          {:else if documentos.length === 0}
            <div
              class="p-12 border border-dashed border-border-subtle rounded-2xl flex flex-col items-center justify-center gap-3 text-center text-text-muted"
            >
              <CheckCircle size={32} class="text-emerald-500" />
              <h4 class="font-bold text-lg text-text-base">
                Sin saldos pendientes
              </h4>
              <p class="text-xs">
                Este cliente se encuentra totalmente solvente en esta sucursal.
              </p>
            </div>
          {:else}
            <!-- Acordeón / Listado de Documentos con Saldo -->
            <div class="space-y-4">
              {#each documentos as doc}
                {@const input = docInputs[doc.nro_doc.trim()]}
                {@const badge = getDocTypeBadge(doc.co_tipo_doc)}
                {#if input}
                  <div
                    class="bg-surface-soft/20 rounded-2xl border border-border-subtle p-5 hover:border-white/10 transition-all space-y-4"
                  >
                    <!-- Fila Superior -->
                    <div
                      class="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div class="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={checkedDocs[doc.nro_doc.trim()]}
                          onchange={(e) =>
                            toggleDocSelection(
                              doc.nro_doc.trim(),
                              doc,
                              e.currentTarget.checked,
                            )}
                          class="w-5 h-5 rounded-lg border-border-subtle bg-surface-soft text-brand-500 focus:ring-brand-500 focus:ring-offset-0 cursor-pointer mt-1"
                        />
                        <div>
                          <div class="flex items-center gap-2">
                            {#if checkedDocs[doc.nro_doc.trim()]}
                              {@const orderIdx =
                                selectedDocOrder.indexOf(doc.nro_doc.trim()) +
                                1}
                              {#if orderIdx > 0}
                                <span
                                  class="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-brand-500/20 text-brand-600 dark:text-brand-300 border border-brand-500/40"
                                  title="Prioridad de amortización #{orderIdx}"
                                >
                                  #{orderIdx}
                                </span>
                              {/if}
                            {/if}
                            <span
                              class="{badge.class} px-2 py-0.5 rounded-md font-bold text-xs uppercase"
                              >{badge.label}</span
                            >
                            <span class="font-black text-text-base text-base"
                              >{doc.nro_doc}</span
                            >
                          </div>
                          <div
                            class="text-xs text-text-muted/85 mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5"
                          >
                            <span
                              >Control: {doc.n_control?.trim() || "N/A"}</span
                            >
                            <span>•</span>
                            <span
                              >Emisión: {new Date(
                                doc.fec_emis,
                              ).toLocaleDateString("es-VE")}</span
                            >
                            <span>•</span>
                            <span
                              class="text-brand-500 dark:text-brand-400 font-bold"
                              >Tasa Doc: {Number(doc.tasa).toFixed(2)}</span
                            >
                            {#if isCreditNote(doc.co_tipo_doc) && getNcrOriginDocNum(doc)}
                              <span>•</span>
                              <span
                                class="font-bold {isNcrOriginFiscal(doc)
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'}"
                              >
                                Origen: {(doc.tipo_doc_orig || "FACT").trim()}
                                {getNcrOriginDocNum(doc)} ({isNcrOriginFiscal(
                                  doc,
                                )
                                  ? "Fiscal"
                                  : "No Fiscal"})
                              </span>
                            {/if}
                          </div>
                        </div>
                      </div>

                      <div class="text-left sm:text-right shrink-0">
                        <span
                          class="text-xs text-text-muted font-black block uppercase tracking-wider"
                          >{isCreditDoc(doc.co_tipo_doc)
                            ? "Saldo a Favor"
                            : "Saldo Pendiente"}</span
                        >
                        <span
                          class="text-lg font-black {isCreditDoc(
                            doc.co_tipo_doc,
                          )
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-brand-500'}"
                        >
                          {#if isCreditDoc(doc.co_tipo_doc)}-{/if}$ {(
                            doc.saldo / (doc.tasa > 0 ? doc.tasa : 1)
                          ).toLocaleString("de-DE", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </span>
                        <span
                          class="block text-xs {isCreditDoc(doc.co_tipo_doc)
                            ? 'text-emerald-700 dark:text-emerald-400/90'
                            : 'text-text-muted'} font-bold mt-1"
                        >
                          Bs. {#if isCreditDoc(doc.co_tipo_doc)}-{/if}{Number(
                            doc.saldo,
                          ).toLocaleString("de-DE", {
                            minimumFractionDigits: 2,
                          })}
                        </span>
                        {#if isCreditDoc(doc.co_tipo_doc) && checkedDocs[doc.nro_doc.trim()]}
                          {#if input.es_abono_parcial}
                            <span
                              class="inline-block text-[10px] bg-amber-500/15 dark:bg-amber-500/25 text-amber-800 dark:text-amber-200 border border-amber-500/40 px-2.5 py-0.5 rounded-full font-bold mt-1.5"
                            >
                              Aplica: -${Math.abs(input.mont_cob || 0).toFixed(
                                2,
                              )} | Queda: +${(
                                input.saldo_remanente_usd || 0
                              ).toFixed(2)}
                            </span>
                          {:else if Math.abs(input.mont_cob || 0) > 0.005}
                            <span
                              class="inline-block text-[10px] bg-emerald-500/15 dark:bg-emerald-500/25 text-emerald-800 dark:text-emerald-200 border border-emerald-500/40 px-2.5 py-0.5 rounded-full font-bold mt-1.5"
                            >
                              Aplica: -${Math.abs(input.mont_cob || 0).toFixed(
                                2,
                              )} (Total)
                            </span>
                          {:else if !input.yaTieneRetIva && input.showIvaDetails && (input.reten_iva || 0) > 0}
                            <span
                              class="inline-block text-[10px] bg-emerald-500/15 dark:bg-emerald-500/25 text-emerald-800 dark:text-emerald-200 border border-emerald-500/40 px-2.5 py-0.5 rounded-full font-bold mt-1.5"
                            >
                              Ret. IVA: -${(input.reten_iva || 0).toFixed(2)} | Queda:
                              +${(input.saldo_remanente_usd || 0).toFixed(2)}
                            </span>
                          {:else}
                            <span
                              class="inline-block text-[10px] bg-blue-500/15 dark:bg-blue-500/25 text-blue-800 dark:text-blue-200 border border-blue-500/40 px-2.5 py-0.5 rounded-full font-bold mt-1.5"
                            >
                              No requerido
                            </span>
                          {/if}
                        {/if}
                      </div>
                    </div>

                    <!-- Detalle de Abonos y Retenciones -->
                    {#if checkedDocs[doc.nro_doc.trim()]}
                      {#if isCreditDoc(doc.co_tipo_doc)}
                        {@const appliedUsd = Math.abs(input.mont_cob || 0)}
                        {@const appliedBs = Math.abs(input.mont_cob_bs || 0)}
                        {@const remanenteUsd = input.saldo_remanente_usd || 0}
                        {@const remanenteBs = input.saldo_remanente_bs || 0}
                        {@const isParcial = input.es_abono_parcial}
                        {@const isNotApplied = appliedUsd <= 0.005}
                        {@const activeNcrRetIvaUsd =
                          !input.yaTieneRetIva && input.showIvaDetails
                            ? Number(input.reten_iva) || 0
                            : 0}
                        {@const activeNcrRetIvaBs =
                          !input.yaTieneRetIva && input.showIvaDetails
                            ? Number(input.reten_iva_bs) || 0
                            : 0}
                        {@const showNcrIvaSection =
                          isCreditNote(doc.co_tipo_doc) &&
                          (canApplyIvaRetentionOnDoc(doc) ||
                            Boolean(input.yaTieneRetIva))}

                        <div
                          class="border-t border-border-subtle/50 pt-3 space-y-4"
                        >
                          {#if isNotApplied}
                            {#if activeNcrRetIvaBs > 0}
                              <div
                                class="bg-emerald-500/10 dark:bg-emerald-500/10 border border-emerald-500/30 p-4 rounded-2xl text-xs space-y-2 animate-in fade-in duration-150"
                              >
                                <div class="flex items-center justify-between">
                                  <span
                                    class="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5"
                                  >
                                    <Receipt
                                      size={16}
                                      class="text-emerald-600 dark:text-emerald-400 shrink-0"
                                    />
                                    Registro de Comprobante de Retención IVA sobre
                                    N/CR
                                  </span>
                                  <span
                                    class="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-900 dark:text-emerald-200 border border-emerald-500/40"
                                  >
                                    Solo Retención
                                  </span>
                                </div>
                                <p class="text-text-muted leading-relaxed">
                                  Se rebajará el monto retenido de IVA (-$ {activeNcrRetIvaUsd.toLocaleString(
                                    "de-DE",
                                    {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    },
                                  )} / Bs. {activeNcrRetIvaBs.toLocaleString(
                                    "de-DE",
                                    { minimumFractionDigits: 2 },
                                  )}) sobre esta Nota de Crédito y el saldo neto
                                  restante (+$ {remanenteUsd.toLocaleString(
                                    "de-DE",
                                    {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    },
                                  )} / Bs. {remanenteBs.toLocaleString(
                                    "de-DE",
                                    { minimumFractionDigits: 2 },
                                  )}) quedará disponible para futuros cobros.
                                </p>
                              </div>
                            {:else}
                              <div
                                class="bg-blue-500/10 dark:bg-blue-500/15 border border-blue-500/30 p-4 rounded-2xl text-xs space-y-2 animate-in fade-in duration-150"
                              >
                                <div class="flex items-center justify-between">
                                  <span
                                    class="font-bold text-blue-800 dark:text-blue-300 flex items-center gap-1.5"
                                  >
                                    <Info
                                      size={16}
                                      class="text-blue-600 dark:text-blue-400 shrink-0"
                                    />
                                    Crédito no requerido en este cobro
                                  </span>
                                  <span
                                    class="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-900 dark:text-blue-200 border border-blue-500/40"
                                  >
                                    Sin Aplicar
                                  </span>
                                </div>
                                <p class="text-text-muted leading-relaxed">
                                  La deuda de las facturas seleccionadas ya fue
                                  saldada por completo o no se han seleccionado
                                  facturas a cobrar. El saldo total de este
                                  crédito permanecerá intacto para futuras
                                  compras.
                                </p>
                              </div>
                            {/if}
                          {:else if isParcial}
                            <div
                              class="bg-amber-500/10 dark:bg-amber-500/15 border border-amber-500/30 p-4 rounded-2xl text-xs space-y-3 animate-in fade-in duration-150"
                            >
                              <div class="flex items-center justify-between">
                                <span
                                  class="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5"
                                >
                                  <AlertCircle
                                    size={16}
                                    class="text-amber-600 dark:text-amber-400 shrink-0"
                                  />
                                  Crédito superior a la deuda (Abono Prorrateado
                                  Automático)
                                </span>
                                <span
                                  class="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-900 dark:text-amber-200 border border-amber-500/40"
                                >
                                  Abono Parcial
                                </span>
                              </div>
                              <p class="text-text-muted leading-relaxed">
                                El monto neto disponible de este crédito supera
                                la deuda restante. Se aplicará únicamente lo
                                necesario para saldar la factura y el remanente
                                quedará como saldo a favor en Profit Plus para
                                futuras compras.
                              </p>
                              <div
                                class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-amber-500/20"
                              >
                                <div
                                  class="bg-surface-base dark:bg-black/40 p-3.5 rounded-xl border border-border-subtle dark:border-white/10 shadow-xs"
                                >
                                  <span
                                    class="block text-[10px] text-text-muted uppercase font-black tracking-wider"
                                    >Monto a Aplicar en este Cobro:</span
                                  >
                                  <span
                                    class="text-base font-black text-emerald-600 dark:text-emerald-400 font-mono block mt-0.5"
                                  >
                                    -$ {appliedUsd.toLocaleString("de-DE", {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}
                                  </span>
                                  <span
                                    class="block text-xs text-text-muted font-bold mt-0.5"
                                  >
                                    -Bs. {appliedBs.toLocaleString("de-DE", {
                                      minimumFractionDigits: 2,
                                    })}
                                  </span>
                                </div>
                                <div
                                  class="bg-surface-base dark:bg-black/40 p-3.5 rounded-xl border border-amber-500/30 dark:border-white/10 shadow-xs"
                                >
                                  <span
                                    class="block text-[10px] text-amber-800 dark:text-amber-300 uppercase font-black tracking-wider"
                                    >Saldo a Favor Remanente (Queda disponible):</span
                                  >
                                  <span
                                    class="text-base font-black text-amber-700 dark:text-amber-300 font-mono block mt-0.5"
                                  >
                                    +$ {remanenteUsd.toLocaleString("de-DE", {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}
                                  </span>
                                  <span
                                    class="block text-xs text-text-muted font-bold mt-0.5"
                                  >
                                    +Bs. {remanenteBs.toLocaleString("de-DE", {
                                      minimumFractionDigits: 2,
                                    })}
                                  </span>
                                </div>
                              </div>
                            </div>
                          {:else}
                            <div
                              class="bg-emerald-500/10 dark:bg-emerald-500/5 border border-emerald-500/30 p-4 rounded-2xl text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in duration-150"
                            >
                              <div class="flex items-center gap-2.5">
                                <CheckCircle
                                  size={18}
                                  class="text-emerald-600 dark:text-emerald-400 shrink-0"
                                />
                                <div>
                                  <span
                                    class="font-bold text-emerald-800 dark:text-emerald-300 block"
                                    >Crédito aplicado en su totalidad</span
                                  >
                                  <span class="text-text-muted text-[11px]">
                                    {activeNcrRetIvaBs > 0
                                      ? "Se descuenta el crédito neto disponible de la deuda y se registra su comprobante de retención de IVA."
                                      : "Se descuenta de la deuda sin generar AJPA ni retenciones."}
                                  </span>
                                </div>
                              </div>
                              <div class="text-left sm:text-right shrink-0">
                                <span
                                  class="font-mono font-black text-emerald-600 dark:text-emerald-400 text-sm"
                                >
                                  -$ {appliedUsd.toLocaleString("de-DE", {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}
                                </span>
                                <span
                                  class="block text-[10px] text-text-muted font-bold"
                                >
                                  -Bs. {appliedBs.toLocaleString("de-DE", {
                                    minimumFractionDigits: 2,
                                  })}
                                </span>
                              </div>
                            </div>
                          {/if}

                          {#if showNcrIvaSection}
                            <div
                              class="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1"
                            >
                              <div>
                                <label
                                  class="block text-xs font-black text-text-muted uppercase mb-1.5"
                                  >Base Imponible ($)</label
                                >
                                <input
                                  type="number"
                                  step="0.01"
                                  bind:value={input.base_imponible_iva}
                                  readonly
                                  class="w-full bg-surface-soft border border-border-subtle px-3 py-2 rounded-xl text-sm text-text-base text-right font-bold cursor-not-allowed opacity-90"
                                />
                                <span
                                  class="block text-xs text-text-muted font-bold text-right mt-1.5"
                                >
                                  Bs. {(
                                    input.base_imponible_iva_bs || 0
                                  ).toLocaleString("de-DE", {
                                    minimumFractionDigits: 2,
                                  })}
                                </span>
                              </div>

                              <div>
                                <label
                                  class="block text-xs font-black text-text-muted uppercase mb-1.5"
                                  >Monto IVA ($)</label
                                >
                                <input
                                  type="number"
                                  step="0.01"
                                  value={Math.round(
                                    (doc.monto_imp /
                                      (doc.tasa > 0 ? doc.tasa : 1)) *
                                      100,
                                  ) / 100}
                                  readonly
                                  class="w-full bg-surface-soft border border-border-subtle px-3 py-2 rounded-xl text-sm text-text-base text-right font-bold cursor-not-allowed opacity-90"
                                />
                                <span
                                  class="block text-xs text-text-muted font-bold text-right mt-1.5"
                                >
                                  Bs. {Number(doc.monto_imp).toLocaleString(
                                    "de-DE",
                                    { minimumFractionDigits: 2 },
                                  )}
                                </span>
                              </div>

                              <div>
                                <div
                                  class="flex justify-between items-center mb-1.5"
                                >
                                  <label
                                    class="block text-xs font-black text-text-muted uppercase"
                                    >Reten. IVA ($)</label
                                  >
                                  {#if input.yaTieneRetIva}
                                    <span
                                      class="text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 rounded font-black tracking-wide"
                                      title={input.nro_comp_iva_previo
                                        ? `Comprobante: ${input.nro_comp_iva_previo}`
                                        : "Ya aplicada en cobro previo"}
                                    >
                                      Ya Aplicada
                                    </span>
                                  {:else}
                                    <button
                                      type="button"
                                      onclick={() => {
                                        input.showIvaDetails =
                                          !input.showIvaDetails;
                                        if (!input.showIvaDetails) {
                                          input.reten_iva_bs = 0;
                                          input.reten_iva = 0;
                                          input.manual_override_iva = true;
                                        } else {
                                          input.manual_override_iva = false;
                                        }
                                        recalculateDocAmounts(
                                          doc.nro_doc.trim(),
                                          doc,
                                        );
                                      }}
                                      class="text-xs text-brand-500 font-bold hover:underline cursor-pointer"
                                    >
                                      {input.showIvaDetails
                                        ? "Cerrar"
                                        : "Aplicar"}
                                    </button>
                                  {/if}
                                </div>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={input.yaTieneRetIva
                                    ? input.monto_ret_iva_previo_usd
                                    : input.showIvaDetails
                                      ? input.reten_iva
                                      : 0}
                                  readonly
                                  class="w-full bg-surface-soft border border-border-subtle px-3 py-2 rounded-xl text-sm font-bold {input.yaTieneRetIva
                                    ? 'text-emerald-400'
                                    : 'text-green-400'} text-right cursor-not-allowed opacity-90"
                                />
                                <span
                                  class="block text-xs {input.yaTieneRetIva
                                    ? 'text-emerald-500/80'
                                    : 'text-green-500'} font-black text-right mt-1.5"
                                >
                                  Bs. {(input.yaTieneRetIva
                                    ? input.monto_ret_iva_previo_bs || 0
                                    : input.showIvaDetails
                                      ? input.reten_iva_bs || 0
                                      : 0
                                  ).toLocaleString("de-DE", {
                                    minimumFractionDigits: 2,
                                  })}
                                  {#if input.yaTieneRetIva && input.nro_comp_iva_previo}
                                    <span
                                      class="block text-[10px] font-normal text-text-muted mt-0.5"
                                      >Comp: {input.nro_comp_iva_previo}</span
                                    >
                                  {/if}
                                </span>
                              </div>
                            </div>

                            {#if input.showIvaDetails && !input.yaTieneRetIva && canApplyIvaRetentionOnDoc(doc)}
                              <div
                                class="bg-green-500/5 border border-green-500/20 p-4 rounded-2xl space-y-3 text-xs animate-in slide-in-from-top-2 duration-150"
                              >
                                <div class="flex justify-between items-center">
                                  <span
                                    class="font-bold text-emerald-700 dark:text-green-400"
                                    >Datos Comprobante Retención IVA (N/CR)</span
                                  >
                                  <button
                                    type="button"
                                    onclick={() => {
                                      input.showIvaDetails = false;
                                      input.reten_iva_bs = 0;
                                      input.reten_iva = 0;
                                      input.manual_override_iva = true;
                                      recalculateDocAmounts(
                                        doc.nro_doc.trim(),
                                        doc,
                                      );
                                    }}
                                    class="text-text-muted hover:text-text-base cursor-pointer"
                                    ><X size={14} /></button
                                  >
                                </div>
                                <div
                                  class="grid grid-cols-1 sm:grid-cols-6 gap-3"
                                >
                                  <div>
                                    <span
                                      class="text-[9px] text-text-muted font-bold block mb-1"
                                      >NRO. COMPROBANTE</span
                                    >
                                    <input
                                      type="text"
                                      placeholder="Ej: 20261000001234"
                                      bind:value={input.num_comprobante_iva}
                                      class="w-full bg-surface-soft border border-border-subtle px-2 py-1.5 rounded-lg text-xs"
                                    />
                                  </div>
                                  <div>
                                    <span
                                      class="text-[9px] text-text-muted font-bold block mb-1"
                                      >DOC. ORIGEN AFECTADO</span
                                    >
                                    <input
                                      type="text"
                                      placeholder="Factura Origen"
                                      bind:value={
                                        input.numero_documento_afectado_iva
                                      }
                                      readonly={Boolean(
                                        getNcrOriginDocNum(doc),
                                      )}
                                      class="w-full {getNcrOriginDocNum(doc)
                                        ? 'bg-surface-soft/50 opacity-80 cursor-not-allowed'
                                        : 'bg-surface-soft'} border border-border-subtle px-2 py-1.5 rounded-lg text-xs font-mono font-bold"
                                    />
                                  </div>
                                  <div>
                                    <span
                                      class="text-[9px] text-text-muted font-bold block mb-1"
                                      >BASE IMPONIBLE (Bs.)</span
                                    >
                                    <input
                                      type="number"
                                      step="0.01"
                                      readonly
                                      bind:value={input.base_imponible_iva_bs}
                                      class="w-full bg-surface-soft/50 border border-border-subtle px-2 py-1.5 rounded-lg text-xs text-right opacity-70 cursor-not-allowed"
                                    />
                                  </div>
                                  <div>
                                    <span
                                      class="text-[9px] text-text-muted font-bold block mb-1"
                                      >ALÍCUOTA (%)</span
                                    >
                                    <input
                                      type="number"
                                      readonly
                                      bind:value={input.alicuota_iva}
                                      class="w-full bg-surface-soft/50 border border-border-subtle px-2 py-1.5 rounded-lg text-xs text-right opacity-70 cursor-not-allowed"
                                    />
                                  </div>
                                  <div>
                                    <span
                                      class="text-[9px] text-text-muted font-bold block mb-1"
                                      >PORC. RETENCIÓN (%)</span
                                    >
                                    <Combobox
                                      options={[
                                        { value: 75, label: "75% (General)" },
                                        { value: 100, label: "100% (Total)" },
                                      ]}
                                      value={String(input.porc_ret_iva)}
                                      clearable={false}
                                      searchable={false}
                                      buttonClass="h-9 rounded-xl text-xs"
                                      class="w-full"
                                      onchange={(v) => {
                                        input.porc_ret_iva = Number(v);
                                        recalculateDocAmounts(
                                          doc.nro_doc.trim(),
                                          doc,
                                        );
                                      }}
                                    />
                                  </div>
                                  <div>
                                    <span
                                      class="text-[9px] text-emerald-700 dark:text-green-400 font-bold block mb-1"
                                      >MTO RETENIDO (Bs.)</span
                                    >
                                    <input
                                      type="number"
                                      step="0.01"
                                      readonly
                                      value={input.reten_iva_bs}
                                      class="w-full bg-surface-soft/60 border border-border-subtle text-emerald-700 dark:text-green-400 font-bold px-2 py-1.5 rounded-lg text-xs text-right cursor-not-allowed opacity-90"
                                    />
                                  </div>
                                </div>
                              </div>
                            {/if}
                          {/if}
                        </div>
                      {:else}
                        {@const showDebitIvaCol =
                          canApplyIvaRetentionOnDoc(doc) ||
                          Boolean(input.yaTieneRetIva)}
                        {@const showDebitIslrCol =
                          canApplyIslrRetentionOnDoc(doc) ||
                          Boolean(input.yaTieneRetIslr)}
                        <div
                          class="border-t border-border-subtle/50 pt-4 space-y-4 transition-all duration-200"
                        >
                          <div
                            class="grid grid-cols-2 {showDebitIvaCol &&
                            showDebitIslrCol
                              ? 'md:grid-cols-4'
                              : showDebitIvaCol || showDebitIslrCol
                                ? 'md:grid-cols-3'
                                : 'md:grid-cols-2'} gap-4"
                          >
                            <div>
                              <label
                                class="block text-xs font-black text-text-muted uppercase mb-1.5"
                                >Base Imponible ($)</label
                              >
                              <input
                                type="number"
                                step="0.01"
                                bind:value={input.base_imponible_iva}
                                readonly
                                class="w-full bg-surface-soft border border-border-subtle px-3 py-2 rounded-xl text-sm text-text-base text-right font-bold cursor-not-allowed opacity-90"
                              />
                              <span
                                class="block text-xs text-text-muted font-bold text-right mt-1.5"
                              >
                                Bs. {(
                                  input.base_imponible_iva_bs || 0
                                ).toLocaleString("de-DE", {
                                  minimumFractionDigits: 2,
                                })}
                              </span>
                            </div>

                            <div>
                              <label
                                class="block text-xs font-black text-text-muted uppercase mb-1.5"
                                >Monto IVA ($)</label
                              >
                              <input
                                type="number"
                                step="0.01"
                                value={Math.round(
                                  (doc.monto_imp /
                                    (doc.tasa > 0 ? doc.tasa : 1)) *
                                    100,
                                ) / 100}
                                readonly
                                class="w-full bg-surface-soft border border-border-subtle px-3 py-2 rounded-xl text-sm text-text-base text-right font-bold cursor-not-allowed opacity-90"
                              />
                              <span
                                class="block text-xs text-text-muted font-bold text-right mt-1.5"
                              >
                                Bs. {Number(doc.monto_imp).toLocaleString(
                                  "de-DE",
                                  { minimumFractionDigits: 2 },
                                )}
                              </span>
                            </div>

                            {#if showDebitIvaCol}
                              <div>
                                <div
                                  class="flex justify-between items-center mb-1.5"
                                >
                                  <label
                                    class="block text-xs font-black text-text-muted uppercase"
                                    >Reten. IVA ($)</label
                                  >
                                  {#if input.yaTieneRetIva}
                                    <span
                                      class="text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 rounded font-black tracking-wide"
                                      title={input.nro_comp_iva_previo
                                        ? `Comprobante: ${input.nro_comp_iva_previo}`
                                        : "Ya aplicada en cobro previo"}
                                    >
                                      Ya Aplicada
                                    </span>
                                  {:else if canApplyIvaRetentionOnDoc(doc)}
                                    <button
                                      type="button"
                                      onclick={() => {
                                        input.showIvaDetails =
                                          !input.showIvaDetails;
                                        if (!input.showIvaDetails) {
                                          input.reten_iva_bs = 0;
                                          input.reten_iva = 0;
                                          input.manual_override_iva = true;
                                        } else {
                                          input.manual_override_iva = false;
                                        }
                                        recalculateDocAmounts(
                                          doc.nro_doc.trim(),
                                          doc,
                                        );
                                      }}
                                      class="text-xs text-brand-500 font-bold hover:underline cursor-pointer"
                                    >
                                      {input.showIvaDetails
                                        ? "Cerrar"
                                        : "Aplicar"}
                                    </button>
                                  {/if}
                                </div>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={input.yaTieneRetIva
                                    ? input.monto_ret_iva_previo_usd
                                    : input.showIvaDetails
                                      ? input.reten_iva
                                      : 0}
                                  readonly
                                  class="w-full bg-surface-soft border border-border-subtle px-3 py-2 rounded-xl text-sm font-bold {input.yaTieneRetIva
                                    ? 'text-emerald-400'
                                    : 'text-green-400'} text-right cursor-not-allowed opacity-90"
                                />
                                <span
                                  class="block text-xs {input.yaTieneRetIva
                                    ? 'text-emerald-500/80'
                                    : 'text-green-500'} font-black text-right mt-1.5"
                                >
                                  Bs. {(input.yaTieneRetIva
                                    ? input.monto_ret_iva_previo_bs || 0
                                    : input.showIvaDetails
                                      ? input.reten_iva_bs || 0
                                      : 0
                                  ).toLocaleString("de-DE", {
                                    minimumFractionDigits: 2,
                                  })}
                                  {#if input.yaTieneRetIva && input.nro_comp_iva_previo}
                                    <span
                                      class="block text-[10px] font-normal text-text-muted mt-0.5"
                                      >Comp: {input.nro_comp_iva_previo}</span
                                    >
                                  {/if}
                                </span>
                              </div>
                            {/if}
                            {#if showDebitIslrCol}
                              <div>
                                <div
                                  class="flex justify-between items-center mb-1.5"
                                >
                                  <label
                                    class="block text-xs font-black text-text-muted uppercase"
                                    >Reten. ISLR ($)</label
                                  >
                                  {#if input.yaTieneRetIslr}
                                    <span
                                      class="text-[10px] text-amber-400 bg-amber-500/10 border border-amber-500/30 px-1.5 py-0.5 rounded font-black tracking-wide"
                                      title={input.nro_comp_islr_previo
                                        ? `Comprobante: ${input.nro_comp_islr_previo}`
                                        : "Ya aplicada en cobro previo"}
                                    >
                                      Ya Aplicada
                                    </span>
                                  {:else if canApplyIslrRetentionOnDoc(doc)}
                                    <button
                                      type="button"
                                      onclick={() => {
                                        input.showIslrDetails =
                                          !input.showIslrDetails;
                                        if (!input.showIslrDetails) {
                                          input.reten_islr_bs = 0;
                                          input.reten_islr = 0;
                                          input.manual_override_islr = true;
                                        } else {
                                          input.manual_override_islr = false;
                                        }
                                        recalculateDocAmounts(
                                          doc.nro_doc.trim(),
                                          doc,
                                        );
                                      }}
                                      class="text-xs text-brand-500 font-bold hover:underline cursor-pointer"
                                    >
                                      {input.showIslrDetails
                                        ? "Cerrar"
                                        : "Aplicar"}
                                    </button>
                                  {/if}
                                </div>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={input.yaTieneRetIslr
                                    ? input.monto_ret_islr_previo_usd
                                    : input.showIslrDetails
                                      ? input.reten_islr
                                      : 0}
                                  readonly
                                  class="w-full bg-surface-soft border border-border-subtle px-3 py-2 rounded-xl text-sm font-bold text-amber-400 text-right cursor-not-allowed opacity-90"
                                />
                                <span
                                  class="block text-xs {input.yaTieneRetIslr
                                    ? 'text-amber-500/80'
                                    : 'text-amber-400'} font-black text-right mt-1.5"
                                >
                                  Bs. {(input.yaTieneRetIslr
                                    ? input.monto_ret_islr_previo_bs || 0
                                    : input.showIslrDetails
                                      ? input.reten_islr_bs || 0
                                      : 0
                                  ).toLocaleString("de-DE", {
                                    minimumFractionDigits: 2,
                                  })}
                                  {#if input.yaTieneRetIslr && input.nro_comp_islr_previo}
                                    <span
                                      class="block text-[10px] font-normal text-text-muted mt-0.5"
                                      >Comp: {input.nro_comp_islr_previo}</span
                                    >
                                  {/if}
                                </span>
                              </div>
                            {/if}
                          </div>

                          {#if aplicarTimbreFiscal && !isPersonaNaturalClient(selectedClient) && (isGubernamentalClient(selectedClient) || allowEditableRetentions) && !isCreditDoc(doc.co_tipo_doc)}
                            {@const docTimbre = getDocTimbreFiscal(doc)}
                            {#if docTimbre.timbreBs > 0 || allowEditableRetentions}
                              <div
                                class="flex items-center justify-between gap-2 text-xs py-2 px-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 font-bold animate-in fade-in duration-150"
                              >
                                <span class="flex items-center gap-2 min-w-0">
                                  <Receipt size={14} class="shrink-0" />
                                  <span>
                                    Retención Timbre Fiscal {timbreFiscalShortLabel} ({timbreFiscalPorcFormatted}% sobre
                                    Base Imponible Bs. {docTimbre.baseBs.toLocaleString(
                                      "de-DE",
                                      { minimumFractionDigits: 2 },
                                    )})
                                    {#if input.manual_override_timbre && input.authorized_timbre_by}
                                      <span
                                        class="block text-[10px] text-amber-400 font-semibold"
                                        >Editado (Aut: {input.authorized_timbre_by})</span
                                      >
                                    {/if}
                                  </span>
                                </span>
                                <div class="flex items-center gap-2.5 shrink-0">
                                  <span class="font-mono font-black text-right">
                                    -${docTimbre.timbreUsd.toLocaleString(
                                      "de-DE",
                                      { minimumFractionDigits: 2 },
                                    )}
                                    <span
                                      class="text-text-muted font-normal text-[10px] block sm:inline sm:ml-1"
                                      >(-Bs. {docTimbre.timbreBs.toLocaleString(
                                        "de-DE",
                                        { minimumFractionDigits: 2 },
                                      )})</span
                                    >
                                  </span>
                                  {#if allowEditableRetentions}
                                    <button
                                      type="button"
                                      onclick={() =>
                                        openRetentionAuthModal("TIMBRE", doc)}
                                      class="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer transition-colors"
                                      title="Editar monto timbre (requiere autorización)"
                                    >
                                      <KeyRound size={11} />
                                      <span>Editar</span>
                                    </button>
                                  {/if}
                                </div>
                              </div>
                            {/if}
                          {/if}

                          <!-- Detalles Retención IVA -->
                          {#if input.showIvaDetails && !input.yaTieneRetIva && canApplyIvaRetentionOnDoc(doc)}
                            <div
                              class="bg-green-500/5 border border-green-500/20 p-4 rounded-2xl space-y-3 text-xs animate-in slide-in-from-top-2 duration-150"
                            >
                              <div class="flex justify-between items-center">
                                <span
                                  class="font-bold text-emerald-700 dark:text-green-400"
                                  >Datos Comprobante Retención IVA</span
                                >
                                <button
                                  onclick={() => {
                                    input.showIvaDetails = false;
                                    input.reten_iva_bs = 0;
                                    input.reten_iva = 0;
                                    input.manual_override_iva = true;
                                    recalculateDocAmounts(
                                      doc.nro_doc.trim(),
                                      doc,
                                    );
                                  }}
                                  class="text-text-muted hover:text-text-base cursor-pointer"
                                  ><X size={14} /></button
                                >
                              </div>
                              <div
                                class="grid grid-cols-1 sm:grid-cols-5 gap-3"
                              >
                                <div>
                                  <span
                                    class="text-[9px] text-text-muted font-bold block mb-1"
                                    >NRO. COMPROBANTE</span
                                  >
                                  <input
                                    type="text"
                                    placeholder="Ej: 2026060001"
                                    bind:value={input.num_comprobante_iva}
                                    class="w-full bg-surface-soft border border-border-subtle px-2 py-1.5 rounded-lg text-xs"
                                  />
                                </div>
                                <div>
                                  <span
                                    class="text-[9px] text-text-muted font-bold block mb-1"
                                    >BASE IMPONIBLE (Bs.)</span
                                  >
                                  <input
                                    type="number"
                                    step="0.01"
                                    readonly
                                    bind:value={input.base_imponible_iva_bs}
                                    class="w-full bg-surface-soft/50 border border-border-subtle px-2 py-1.5 rounded-lg text-xs text-right opacity-70 cursor-not-allowed"
                                  />
                                </div>
                                <div>
                                  <span
                                    class="text-[9px] text-text-muted font-bold block mb-1"
                                    >ALÍCUOTA (%)</span
                                  >
                                  <input
                                    type="number"
                                    readonly
                                    bind:value={input.alicuota_iva}
                                    class="w-full bg-surface-soft/50 border border-border-subtle px-2 py-1.5 rounded-lg text-xs text-right opacity-70 cursor-not-allowed"
                                  />
                                </div>
                                <div>
                                  <span
                                    class="text-[9px] text-text-muted font-bold block mb-1"
                                    >PORC. RETENCIÓN (%)</span
                                  >
                                  <Combobox
                                    options={[
                                      { value: 75, label: "75% (General)" },
                                      { value: 100, label: "100% (Total)" },
                                    ]}
                                    value={String(input.porc_ret_iva)}
                                    clearable={false}
                                    searchable={false}
                                    buttonClass="h-9 rounded-xl text-xs"
                                    class="w-full"
                                    onchange={(v) => {
                                      input.porc_ret_iva = Number(v);
                                      input.manual_override_iva = false;
                                      recalculateDocAmounts(
                                        doc.nro_doc.trim(),
                                        doc,
                                      );
                                    }}
                                  />
                                </div>
                                <div>
                                  <div
                                    class="flex items-center justify-between gap-1 mb-1"
                                  >
                                    <span
                                      class="text-[9px] font-bold font-semibold text-emerald-700 dark:text-green-400"
                                      >MTO RETENIDO (Bs.)</span
                                    >
                                    {#if allowEditableRetentions}
                                      <button
                                        type="button"
                                        onclick={() =>
                                          openRetentionAuthModal("IVA", doc)}
                                        class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/25 border border-amber-500/30 text-[9px] font-bold transition-colors cursor-pointer"
                                        title="Autorizar edición manual del monto retenido de IVA"
                                      >
                                        <KeyRound size={10} />
                                        Editar
                                      </button>
                                    {/if}
                                  </div>
                                  <input
                                    type="number"
                                    step="0.01"
                                    readonly
                                    value={input.reten_iva_bs}
                                    class="w-full bg-surface-soft/60 border border-border-subtle text-emerald-700 dark:text-green-400 font-bold px-2 py-1.5 rounded-lg text-xs text-right cursor-not-allowed opacity-90"
                                  />
                                  {#if input.manual_override_iva && input.authorized_iva_by}
                                    <span
                                      class="block text-[9px] text-amber-600 dark:text-amber-400 font-semibold mt-0.5 truncate"
                                    >
                                      Autorizado por: {input.authorized_iva_by}
                                    </span>
                                  {/if}
                                </div>
                              </div>
                            </div>
                          {/if}

                          <!-- Detalles Retención ISLR (Soporte Multi-concepto) -->
                          {#if input.showIslrDetails && !input.yaTieneRetIslr && canApplyIslrRetentionOnDoc(doc)}
                            {@const docTotalBaseBs = getDocBaseIslrBs(doc)}
                            {@const totalLineasBaseBs = (
                              input.islr_lines || []
                            ).reduce(
                              (sum, l) =>
                                sum + (Number(l.base_imponible_islr_bs) || 0),
                              0,
                            )}
                            {@const difBaseBs =
                              Math.round(
                                (docTotalBaseBs - totalLineasBaseBs) * 100,
                              ) / 100}
                            <div
                              class="bg-amber-500/5 border border-amber-500/20 p-4 rounded-2xl space-y-3 text-xs animate-in slide-in-from-top-2 duration-150"
                            >
                              <div
                                class="flex justify-between items-center flex-wrap gap-2"
                              >
                                <div class="flex items-center gap-2 flex-wrap">
                                  <span
                                    class="font-bold text-amber-700 dark:text-amber-300"
                                    >Conceptos Retención ISLR ({getTabDescription(
                                      getEffectiveClientTab(),
                                    )})</span
                                  >
                                  <span
                                    class="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 font-bold border border-amber-500/20"
                                  >
                                    Base Total: Bs. {docTotalBaseBs.toLocaleString(
                                      "de-DE",
                                      { minimumFractionDigits: 2 },
                                    )}
                                  </span>
                                  {#if Math.abs(difBaseBs) > 0.05}
                                    <button
                                      type="button"
                                      onclick={() => {
                                        if (difBaseBs > 0) {
                                          const targetIdx = (
                                            input.islr_lines || []
                                          ).findIndex(
                                            (l) =>
                                              (Number(
                                                l.base_imponible_islr_bs,
                                              ) || 0) === 0,
                                          );
                                          assignRemainingBaseToLine(
                                            doc.nro_doc.trim(),
                                            doc,
                                            targetIdx !== -1
                                              ? targetIdx
                                              : (input.islr_lines?.length ||
                                                  1) - 1,
                                          );
                                        }
                                      }}
                                      class="text-[10px] px-2 py-0.5 rounded-full {difBaseBs >
                                      0
                                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30 hover:bg-amber-500/30 cursor-pointer'
                                        : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'} font-semibold transition-colors"
                                      title={difBaseBs > 0
                                        ? "Haz clic para asignar el remanente"
                                        : ""}
                                    >
                                      {difBaseBs > 0
                                        ? `Por asignar: Bs. ${difBaseBs.toLocaleString("de-DE", { minimumFractionDigits: 2 })} (clic para asignar)`
                                        : `Exceso base: Bs. ${Math.abs(difBaseBs).toLocaleString("de-DE", { minimumFractionDigits: 2 })}`}
                                    </button>
                                  {/if}
                                </div>
                                <button
                                  type="button"
                                  onclick={() => {
                                    input.showIslrDetails = false;
                                    input.reten_islr_bs = 0;
                                    input.reten_islr = 0;
                                    input.manual_override_islr = true;
                                    recalculateDocAmounts(
                                      doc.nro_doc.trim(),
                                      doc,
                                    );
                                  }}
                                  class="text-text-muted hover:text-text-base cursor-pointer"
                                  ><X size={14} /></button
                                >
                              </div>

                              <!-- Lista dinámica de conceptos ISLR aplicados -->
                              {#if !input.islr_lines || input.islr_lines.length === 0}
                                {@const _ = ensureIslrLines(input, doc)}
                              {/if}

                              <div class="space-y-2">
                                {#each input.islr_lines || [] as line, lineIdx (line.id || lineIdx)}
                                  <div
                                    class="p-3 rounded-xl bg-surface-soft border border-border-subtle space-y-2.5"
                                  >
                                    <div class="w-full">
                                      <span
                                        class="text-[9px] text-text-muted font-bold block mb-1"
                                        >CONCEPTO #{lineIdx + 1}</span
                                      >
                                      <Combobox
                                        options={getConceptosForClient().map((c: any) => {
                                          const cVals = resolveConceptValues(
                                            c,
                                            c.co_islr.trim(),
                                            getEffectiveClientTab(),
                                          );
                                          return {
                                            value: c.co_islr.trim(),
                                            label: `${c.co_islr.trim()} - ${c.islr_des.trim()} (${cVals.porcRet}%${cVals.sustraen > 0 ? ` - Sustr: Bs. ${Number(cVals.sustraen).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ""})`,
                                          };
                                        })}
                                        value={line.co_islr}
                                        clearable={false}
                                        buttonClass="h-9 rounded-xl text-xs"
                                        class="w-full"
                                        onchange={(selectedCode) => {
                                          handleLineConceptChange(
                                            doc.nro_doc.trim(),
                                            doc,
                                            lineIdx,
                                            selectedCode,
                                          );
                                        }}
                                      />
                                    </div>
                                    <div class="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                                    <div class="sm:col-span-5">
                                      <div
                                        class="flex justify-between items-center mb-1 flex-wrap gap-1"
                                      >
                                        <span
                                          class="text-[9px] text-text-muted font-bold block"
                                          >BASE IMPONIBLE (Bs.)</span
                                        >
                                        <div class="flex items-center gap-1.5">
                                          {#if (Number(line.base_imponible_islr_bs) || 0) === 0 && difBaseBs > 0}
                                            <button
                                              type="button"
                                              title="Asignar el remanente no cubierto a este concepto"
                                              onclick={() =>
                                                assignRemainingBaseToLine(
                                                  doc.nro_doc.trim(),
                                                  doc,
                                                  lineIdx,
                                                )}
                                              class="text-[9px] font-bold text-amber-500 hover:text-amber-400 underline cursor-pointer"
                                            >
                                              + Remanente
                                            </button>
                                          {/if}
                                          {#if Math.abs((Number(line.base_imponible_islr_bs) || 0) - docTotalBaseBs) > 0.01}
                                            <button
                                              type="button"
                                              title="Colocar la base total de la factura a este concepto"
                                              onclick={() =>
                                                setLineToFullBase(
                                                  doc.nro_doc.trim(),
                                                  doc,
                                                  lineIdx,
                                                )}
                                              class="text-[9px] font-semibold text-text-muted hover:text-amber-400 cursor-pointer"
                                            >
                                              Base total
                                            </button>
                                          {/if}
                                        </div>
                                      </div>
                                      <input
                                        type="number"
                                        step="0.01"
                                        bind:value={line.base_imponible_islr_bs}
                                        oninput={() => {
                                          line.manual_override_islr = false;
                                          input.manual_override_islr = false;
                                          recalculateDocAmounts(
                                            doc.nro_doc.trim(),
                                            doc,
                                          );
                                        }}
                                        class="w-full bg-surface-base border border-border-subtle px-2 py-1.5 rounded-lg text-xs text-right font-mono"
                                      />
                                    </div>
                                    <div class="sm:col-span-2">
                                      <span
                                        class="text-[9px] text-text-muted font-bold block mb-1"
                                        >% RET.</span
                                      >
                                      <input
                                        type="number"
                                        step="0.1"
                                        disabled
                                        value={line.porc_islr}
                                        class="w-full bg-surface-soft/50 border border-border-subtle px-1.5 py-1.5 rounded-lg text-xs text-right opacity-70 cursor-not-allowed font-mono"
                                      />
                                    </div>
                                    <div class="sm:col-span-4">
                                      <div
                                        class="flex items-center justify-between gap-1 mb-1"
                                      >
                                        <span
                                          class="text-[9px] font-bold font-semibold text-amber-700 dark:text-amber-400"
                                          >RETENIDO (Bs.)</span
                                        >
                                        {#if allowEditableRetentions}
                                          <button
                                            type="button"
                                            onclick={() =>
                                              openRetentionAuthModal(
                                                "ISLR",
                                                doc,
                                                lineIdx,
                                              )}
                                            class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/25 border border-amber-500/30 text-[9px] font-bold transition-colors cursor-pointer"
                                            title="Autorizar edición manual del monto retenido de ISLR"
                                          >
                                            <KeyRound size={10} />
                                            Editar
                                          </button>
                                        {/if}
                                      </div>
                                      <input
                                        type="number"
                                        step="0.01"
                                        readonly
                                        value={line.reten_islr_bs}
                                        class="w-full bg-surface-soft/60 border border-border-subtle px-2 py-1.5 rounded-lg text-xs text-right text-amber-700 dark:text-amber-400 font-bold cursor-not-allowed opacity-90 font-mono"
                                      />
                                      {#if line.manual_override_islr && line.authorized_by}
                                        <span
                                          class="block text-[9px] text-amber-600 dark:text-amber-400 font-semibold mt-0.5 truncate"
                                        >
                                          Autorizado por: {line.authorized_by}
                                        </span>
                                      {/if}
                                    </div>
                                    <div
                                      class="sm:col-span-1 flex justify-center pt-2 sm:pt-0"
                                    >
                                      {#if (input.islr_lines?.length || 0) > 1}
                                        <button
                                          type="button"
                                          title="Eliminar este concepto"
                                          onclick={() =>
                                            removeIslrConceptLine(
                                              doc.nro_doc.trim(),
                                              doc,
                                              lineIdx,
                                            )}
                                          class="p-1.5 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer"
                                        >
                                          <Trash2 size={14} />
                                        </button>
                                      {/if}
                                    </div>
                                    </div>
                                  </div>
                                {/each}
                              </div>

                              <div
                                class="flex items-center justify-between pt-1 flex-wrap gap-2"
                              >
                                <button
                                  type="button"
                                  onclick={() =>
                                    addIslrConceptLine(doc.nro_doc.trim(), doc)}
                                  class="inline-flex items-center gap-1.5 text-xs font-bold text-amber-400 hover:text-amber-300 transition-colors px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/20 cursor-pointer"
                                >
                                  <Plus size={13} />
                                  Agregar otro concepto ISLR
                                </button>

                                <div class="text-right">
                                  <span class="text-[11px] text-text-muted"
                                    >Total Retención ISLR:</span
                                  >
                                  <strong
                                    class="text-xs font-mono font-bold text-amber-400 ml-1.5"
                                  >
                                    Bs. {Number(
                                      input.reten_islr_bs || 0,
                                    ).toLocaleString("de-DE", {
                                      minimumFractionDigits: 2,
                                    })}
                                  </strong>
                                </div>
                              </div>

                              {#if (input.sustraendo_islr_bs || 0) > 0}
                                <div
                                  class="text-[10px] text-amber-400/90 flex items-center gap-1 font-medium bg-amber-500/10 px-2.5 py-1 rounded-lg border border-amber-500/20 w-max"
                                >
                                  <span
                                    >Sustraendo legal aplicado: <strong
                                      >Bs. {Number(
                                        input.sustraendo_islr_bs,
                                      ).toLocaleString("de-DE", {
                                        minimumFractionDigits: 2,
                                      })}</strong
                                    ></span
                                  >
                                </div>
                              {/if}
                            </div>
                          {/if}

                          <!-- Alerta IGTF -->
                          {#if doc.otros1 > 0}
                            <div
                              class="flex items-center justify-between bg-brand-500/5 border border-brand-500/10 p-3.5 rounded-2xl text-xs animate-in slide-in-from-top-2 duration-150 mb-3"
                            >
                              <span
                                class="font-bold text-brand-400 flex items-center gap-1.5"
                              >
                                <Landmark size={14} />
                                Impuesto IGTF (3%) Incluido:
                              </span>
                              <div class="text-right">
                                <span
                                  class="font-mono font-black text-brand-400"
                                >
                                  $ {Number(
                                    doc.otros1 / (doc.tasa > 0 ? doc.tasa : 1),
                                  ).toLocaleString("de-DE", {
                                    minimumFractionDigits: 2,
                                  })}
                                </span>
                                <span
                                  class="block text-xs text-text-muted font-bold mt-1"
                                >
                                  Bs. {Number(doc.otros1).toLocaleString(
                                    "de-DE",
                                    { minimumFractionDigits: 2 },
                                  )}
                                </span>
                              </div>
                            </div>
                          {/if}

                          <!-- Alerta Diferencial Cambiario (AJPA) exclusivamente para facturas de venta (FACT) de días anteriores -->
                          {#if doc.co_tipo_doc.trim().toUpperCase() === "FACT"}
                            {@const docFecEmisStr = doc.fec_emis
                              ? new Date(doc.fec_emis)
                                  .toISOString()
                                  .split("T")[0]
                              : ""}
                            {@const isPreviousDateDoc =
                              docFecEmisStr && docFecEmisStr < fechaCobro}
                            {@const docTasa = doc.tasa > 0 ? doc.tasa : 1}
                            {@const diffBs =
                              generarDiferencial &&
                              isPreviousDateDoc &&
                              doc.saldo > 0 &&
                              currentExchangeRate > docTasa
                                ? Math.max(
                                    0,
                                    Math.round(
                                      ((doc.saldo / docTasa) *
                                        currentExchangeRate -
                                        doc.saldo) *
                                        100,
                                    ) / 100,
                                  )
                                : 0}
                            {#if isPreviousDateDoc && diffBs > 0}
                              <div
                                class="flex items-center justify-between bg-blue-500/10 border border-blue-500/20 p-3.5 rounded-2xl text-xs animate-in slide-in-from-top-2 duration-150 mb-3"
                              >
                                <span
                                  class="font-bold text-blue-400 flex items-center gap-1.5"
                                >
                                  <RefreshCw size={14} />
                                  Diferencial Cambiario (AJPA a generar):
                                </span>
                                <div class="flex items-center gap-3">
                                  <div class="text-right">
                                    <span
                                      class="font-mono font-black text-blue-400"
                                    >
                                      {diffBs >= 0 ? "+" : "-"}Bs. {Math.abs(
                                        diffBs,
                                      ).toLocaleString("de-DE", {
                                        minimumFractionDigits: 2,
                                      })}
                                    </span>
                                    <span
                                      class="block text-xs text-text-muted font-bold mt-0.5"
                                    >
                                      {diffBs >= 0 ? "+" : "-"} $ {Math.abs(
                                        Number(diffBs / currentExchangeRate),
                                      ).toLocaleString("de-DE", {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onclick={toggleGenerarDiferencial}
                                    class="text-[10px] font-black uppercase tracking-wider text-text-muted hover:text-red-400 px-2.5 py-1.5 rounded-xl border border-border-subtle bg-surface-soft hover:bg-red-500/10 transition-all cursor-pointer"
                                    title="Deshabilitar generación de AJPA por diferencial cambiario"
                                  >
                                    Omitir AJPA
                                  </button>
                                </div>
                              </div>
                            {:else if isPreviousDateDoc && !generarDiferencial && doc.saldo > 0 && currentExchangeRate > docTasa}
                              <div
                                class="flex items-center justify-between bg-surface-soft/60 border border-border-subtle p-3 rounded-2xl text-xs mb-3 text-text-muted animate-in fade-in duration-150"
                              >
                                <span
                                  class="flex items-center gap-1.5 font-bold"
                                >
                                  <Info
                                    size={14}
                                    class="text-amber-400 shrink-0"
                                  />
                                  <span
                                    >Diferencial cambiario desactivado (Se salda
                                    a tasa original sin AJPA)</span
                                  >
                                </span>
                                <button
                                  type="button"
                                  onclick={toggleGenerarDiferencial}
                                  class="text-[10px] font-black uppercase tracking-wider text-blue-400 hover:text-blue-300 px-2.5 py-1.5 rounded-xl border border-blue-500/30 bg-blue-500/10 transition-all cursor-pointer"
                                >
                                  Activar AJPA
                                </button>
                              </div>
                            {/if}
                          {/if}

                          <!-- Neto Cobrado Calculado (Solo Lectura) -->
                          {#if !isCreditDoc(doc.co_tipo_doc) && input.mont_cob > 0}
                            <div
                              class="flex flex-col sm:flex-row sm:items-center justify-between border-t border-border-subtle/40 pt-3 gap-3"
                            >
                              <span class="text-xs text-text-muted font-bold"
                                >Monto Abonado por este documento:</span
                              >
                              <div class="flex items-center gap-3">
                                <span
                                  class="text-sm font-bold text-brand-400 font-mono"
                                >
                                  $ {input.mont_cob.toLocaleString("de-DE", {
                                    minimumFractionDigits: 2,
                                  })}
                                </span>
                                <div class="text-right shrink-0 min-w-[120px]">
                                  <span
                                    class="block text-xs text-text-muted font-bold"
                                  >
                                    Bs. {(
                                      input.mont_cob_bs || 0
                                    ).toLocaleString("de-DE", {
                                      minimumFractionDigits: 2,
                                    })}
                                  </span>
                                </div>
                              </div>
                            </div>
                          {/if}
                        </div>
                      {/if}
                    {/if}
                  </div>
                {/if}
              {/each}
            </div>
          {/if}
        </div>
      </div>

      <!-- SECCIÓN DERECHA: RESUMEN DE TOTALES Y FORMAS DE PAGO (1/3 de ancho) -->
      <div class="xl:col-span-1 space-y-6">
        <!-- CONTROL DE TASA Y DIFERENCIAL CAMBIARIO -->
        <div
          class="glass p-6 rounded-[32px] border border-border-subtle space-y-4 bg-surface-base shadow-xl"
        >
          <div class="flex items-center justify-between">
            <div>
              <span
                class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted block"
              >
                Tasa Cambiaria del Cobro
              </span>
              <div class="flex items-center gap-2 mt-1.5">
                <input
                  type="number"
                  step="any"
                  bind:value={currentExchangeRate}
                  oninput={handleManualTasaChange}
                  class="w-28 h-9 px-2 bg-surface-soft border border-border-subtle rounded-xl text-sm font-mono font-black text-brand-400 text-center outline-none focus:border-brand-500 transition-all"
                />
                <span class="text-xs font-bold text-text-muted">Bs/$</span>
                <button
                  type="button"
                  onclick={() => loadExchangeRate(fechaCobro)}
                  title="Cargar tasa histórica para la fecha de cobro seleccionada"
                  class="p-1.5 hover:bg-white/5 rounded-xl text-text-muted hover:text-brand-400 transition-all cursor-pointer {loadingTasa
                    ? 'animate-spin text-brand-400'
                    : ''}"
                >
                  <RefreshCw size={14} />
                </button>
              </div>
            </div>

            <div class="text-right">
              <label
                for="fecha-cobro-card"
                class="text-[9px] font-black uppercase tracking-wider text-text-muted block cursor-pointer"
              >
                Fecha del Cobro
              </label>
              <div class="flex items-center justify-end gap-1.5 mt-1">
                <input
                  id="fecha-cobro-card"
                  type="date"
                  bind:value={fechaCobro}
                  max={todayDateStr}
                  oninput={(e) => handleFechaCobroInput(e.currentTarget.value)}
                  onchange={(e) => handleFechaCobroInput(e.currentTarget.value)}
                  onclick={(e) => (e.currentTarget as any)?.showPicker?.()}
                  class="h-9 px-2.5 bg-surface-soft border border-border-subtle rounded-xl text-xs font-mono font-bold text-text-base cursor-pointer outline-none focus:border-brand-500 transition-all text-center"
                />
              </div>
              {#if tasaFechaInfo && !tasaEsExacta}
                <span class="text-[9px] font-bold text-amber-400 block mt-0.5">
                  Tasa previa ({String(tasaFechaInfo)
                    .split("T")[0]
                    .split("-")
                    .reverse()
                    .join("/")})
                </span>
              {:else if tasaFechaInfo && tasaEsExacta}
                <span
                  class="text-[9px] font-bold text-emerald-400 block mt-0.5"
                >
                  Tasa del día ({String(tasaFechaInfo)
                    .split("T")[0]
                    .split("-")
                    .reverse()
                    .join("/")})
                </span>
              {/if}
            </div>
          </div>

          <!-- Switch Habilitar/Deshabilitar Diferencial Cambiario AJPA -->
          <div
            class="p-3.5 rounded-2xl border transition-all {generarDiferencial
              ? 'bg-blue-500/10 border-blue-500/30'
              : 'bg-surface-soft/60 border-border-subtle'}"
          >
            <div class="flex items-center justify-between gap-3">
              <div class="space-y-0.5">
                <div class="flex items-center gap-2">
                  <span class="text-xs font-bold text-text-base"
                    >Diferencial (AJPA)</span
                  >
                  <span
                    class="text-[9px] font-black uppercase px-2 py-0.5 rounded-full {generarDiferencial
                      ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                      : 'bg-surface-strong text-text-muted border border-border-subtle'}"
                  >
                    {generarDiferencial ? "Habilitado" : "Omitir AJPA"}
                  </span>
                </div>
                <p class="text-[10px] text-text-muted leading-tight">
                  {generarDiferencial
                    ? "Genera Ajuste Positivo (AJPA) si la tasa actual supera la de la factura."
                    : "Desactivado: no genera AJPA y salda las facturas a su tasa original."}
                </p>
              </div>
              <button
                type="button"
                onclick={toggleGenerarDiferencial}
                class="px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer shrink-0 {generarDiferencial
                  ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-md shadow-blue-500/20'
                  : 'bg-surface-strong hover:bg-surface-strong/80 text-text-muted border border-border-subtle'}"
              >
                {generarDiferencial ? "Activo" : "Desactivado"}
              </button>
            </div>
          </div>
        </div>

        <!-- RESUMEN DE TOTALES -->
        <div
          class="glass p-8 rounded-[32px] border border-border-subtle space-y-6 bg-brand-500/[0.03] backdrop-blur-3xl relative overflow-hidden flex flex-col shadow-xl"
        >
          <div
            class="absolute -top-12 -right-12 w-48 h-48 bg-brand-500/10 rounded-full blur-[80px]"
          ></div>

          <div
            class="flex items-center justify-between border-b border-border-subtle pb-4 relative z-10"
          >
            <h4
              class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted flex items-center gap-2"
            >
              <Receipt size={16} />
              Resumen de Cobro
            </h4>
          </div>

          <div class="space-y-4 relative z-10 text-sm">
            <div
              class="flex justify-between items-center text-base font-bold text-text-muted"
            >
              <span>Abonado Neto</span>
              <span class="font-mono text-text-base"
                >$ {totalCobradoNeto.toLocaleString("de-DE", {
                  minimumFractionDigits: 2,
                })}</span
              >
            </div>
            {#if totalCreditoAplicadoUsd > 0}
              <div
                class="flex justify-between items-center text-sm font-bold text-emerald-600 dark:text-emerald-400"
              >
                <span>Créditos Aplicados (N/CR)</span>
                <span class="font-mono"
                  >-$ {totalCreditoAplicadoUsd.toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                  })}</span
                >
              </div>
            {/if}
            {#if totalCreditoRemanenteUsd > 0}
              <div
                class="flex justify-between items-center text-xs font-bold bg-amber-500/15 dark:bg-amber-500/10 border border-amber-500/30 px-3.5 py-2.5 rounded-xl"
              >
                <span class="text-amber-900 dark:text-amber-200"
                  >Crédito Remanente (Queda disponible):</span
                >
                <span
                  class="font-mono font-black text-amber-700 dark:text-amber-300 text-sm"
                  >+${totalCreditoRemanenteUsd.toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                  })}</span
                >
              </div>
            {/if}
            {#if totalRetenidoIvaVista > 0}
              <div
                class="flex justify-between items-center text-base font-bold text-text-muted"
              >
                <span>Retenciones IVA</span>
                <span class="font-mono text-emerald-600 dark:text-green-400"
                  >$ {totalRetenidoIvaVista.toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                  })}</span
                >
              </div>
            {/if}
            {#if totalRetenidoIslrVista > 0}
              <div
                class="flex justify-between items-center text-base font-bold text-text-muted"
              >
                <span>Retenciones ISLR</span>
                <span class="font-mono text-amber-700 dark:text-amber-300"
                  >$ {totalRetenidoIslrVista.toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                  })}</span
                >
              </div>
            {/if}
            {#if totalTimbreFiscalUsd > 0}
              <div
                class="flex justify-between items-center text-base font-bold text-indigo-400"
                transition:slide
              >
                <span class="flex items-center gap-1.5">
                  <Receipt size={16} />
                  <span>Retención Timbre ({timbreFiscalShortLabel})</span>
                </span>
                <span class="font-mono"
                  >-$ {totalTimbreFiscalUsd.toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                  })}</span
                >
              </div>
            {/if}
            {#if totalIgtf > 0}
              <div
                class="flex justify-between items-center text-base font-bold text-brand-500 dark:text-brand-400"
                transition:slide
              >
                <span>Impuesto IGTF (3%)</span>
                <span class="font-mono"
                  >$ {totalIgtf.toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                  })}</span
                >
              </div>
            {/if}
            <div
              class="flex justify-between items-center text-base font-bold text-text-muted border-t border-border-subtle/50 pt-4"
            >
              <span>Instrumentos Recibidos</span>
              <span class="font-mono text-text-base"
                >$ {totalInstrumentosPago.toLocaleString("de-DE", {
                  minimumFractionDigits: 2,
                })}</span
              >
            </div>
            <div
              class="flex justify-between items-center text-base font-bold text-text-muted border-t border-border-subtle/50 pt-4"
            >
              <span>Diferencia de Cuadre</span>
              {#if diferenciaCuadre === 0}
                <span
                  class="text-xs font-black text-green-500 bg-green-500/10 border border-green-500/20 px-3 py-1 rounded-full flex items-center gap-1.5 font-mono"
                >
                  <CheckCircle size={14} />
                  Cuadrado
                </span>
              {:else}
                <span class="font-mono text-red-400 font-black">
                  $ {diferenciaCuadre.toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                  })}
                </span>
              {/if}
            </div>
          </div>

          <div
            class="pt-6 border-t border-border-subtle flex flex-col gap-2 relative z-10"
          >
            <div class="flex justify-between items-end">
              <div>
                <span
                  class="text-[10px] font-black uppercase tracking-[0.2em] text-brand-400/60 block mb-2"
                  >Saldo pendiente por cobrar</span
                >
                <div
                  class="text-5xl font-black text-text-base drop-shadow-[0_4px_12px_rgba(var(--brand-rgb),0.3)] tracking-tight leading-none text-brand-400"
                >
                  $ {saldoPendientePorCobrar.toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- INSTRUMENTOS DE PAGO -->
        <div
          class="glass p-8 rounded-[32px] border border-border-subtle space-y-6 bg-brand-500/[0.03] backdrop-blur-3xl relative overflow-hidden flex flex-col shadow-xl"
        >
          <div
            class="absolute -top-12 -right-12 w-48 h-48 bg-brand-500/10 rounded-full blur-[80px]"
          ></div>

          <div
            class="flex items-center justify-between border-b border-border-subtle pb-4 relative z-10"
          >
            <h4
              class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted flex items-center gap-2"
            >
              <CreditCard size={16} />
              Instrumentos Recibidos
            </h4>
            {#if selectedClient}
              <button
                onclick={addFormaPago}
                class="flex items-center gap-1 bg-brand-600/10 hover:bg-brand-600/25 border border-brand-600/30 text-brand-400 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                <Plus size={12} />
                Agregar
              </button>
            {/if}
          </div>

          {#if !selectedClient}
            <div
              class="p-8 border border-dashed border-border-subtle rounded-2xl flex flex-col items-center justify-center text-center gap-3 text-text-muted relative z-10 bg-surface-soft/20"
            >
              <CreditCard size={24} class="opacity-30" />
              <p class="text-xs">
                Carga un cliente para configurar las formas de pago.
              </p>
            </div>
          {:else if formasPago.length === 0}
            <div
              class="p-8 border border-dashed border-border-subtle rounded-2xl flex flex-col items-center justify-center text-center gap-3 text-text-muted relative z-10 bg-surface-soft/20"
            >
              <CreditCard size={24} class="opacity-30" />
              <p class="text-xs">
                Agrega efectivo, transferencia o tarjetas para liquidar la
                diferencia de cuadre.
              </p>
              <button
                onclick={addFormaPago}
                class="bg-brand-600 hover:bg-brand-500 text-white px-4 py-2 rounded-xl text-xs font-black transition-all text-xs shadow-md cursor-pointer"
              >
                Agregar Instrumento
              </button>
            </div>
          {:else}
            <div class="space-y-4 relative z-10">
              {#each formasPago as fp, index}
                <div
                  class="bg-surface-soft/30 p-5 rounded-2xl border border-border-subtle space-y-3 relative"
                >
                  <button
                    onclick={() => removeFormaPago(index)}
                    class="absolute top-4 right-4 text-text-muted hover:text-red-400 p-1.5 rounded-lg hover:bg-white/5 transition-all cursor-pointer"
                    title="Eliminar"
                  >
                    <Trash2 size={14} />
                  </button>

                  <div class="space-y-3 text-xs">
                    <!-- Tipo Instrumento -->
                    <div>
                      <span
                        class="text-[9px] text-text-muted font-bold block mb-1 uppercase"
                        >Forma de Pago</span
                      >
                      <Combobox
                        options={[
                          { value: "EF", label: "Efectivo" },
                          { value: "TJ", label: "Tarjeta de Débito/Crédito" },
                          { value: "TE", label: "Transferencia Bancaria" },
                          { value: "DP", label: "Depósito Bancario" },
                          { value: "CH", label: "Cheque" },
                        ]}
                        bind:value={fp.forma_pag}
                        clearable={false}
                        searchable={false}
                        class="w-full"
                        onchange={() => handleFormaPagChange(index)}
                      />
                    </div>

                    <!-- Caja (Para EF o TJ) -->
                    {#if fp.forma_pag === "EF" || fp.forma_pag === "TJ"}
                      <div>
                        <span
                          class="text-[9px] text-text-muted font-bold block mb-1 uppercase"
                          >Caja Destino</span
                        >
                        <Combobox
                          options={data.cajas.map((c: any) => ({
                            value: c.cod_caja,
                            label: `${c.descrip} (${c.co_mone})`,
                          }))}
                          bind:value={fp.cod_caja}
                          clearable={false}
                          class="w-full"
                          onchange={() => handleCajaCtaChange(index)}
                        />
                      </div>
                    {/if}

                    <!-- Banco Emisor y Cuenta Destino (TE, DP, CH) -->
                    {#if fp.forma_pag === "TE" || fp.forma_pag === "DP" || fp.forma_pag === "CH"}
                      <div class="space-y-3">
                        <div>
                          <span
                            class="text-[9px] text-text-muted font-bold block mb-1 uppercase"
                            >Banco Emisor</span
                          >
                          <Combobox
                            options={data.bancos.map((b: any) => ({
                              value: b.co_ban,
                              label: `${String(b.co_ban || "").trim()} - ${String(b.ban_des || "").trim()}`,
                            }))}
                            bind:value={fp.co_ban}
                            clearable={false}
                            class="w-full"
                          />
                        </div>
                        <div>
                          <span
                            class="text-[9px] text-text-muted font-bold block mb-1 uppercase"
                            >Cuenta Destino</span
                          >
                          <Combobox
                            options={data.cuentasBancarias.map((cb: any) => ({
                              value: cb.cod_cta,
                              label: `${cb.cod_cta.trim()} - ${cb.descrip} (${cb.co_mone})`,
                            }))}
                            bind:value={fp.cod_cta}
                            clearable={false}
                            class="w-full"
                            onchange={() => handleCajaCtaChange(index)}
                          />
                        </div>
                      </div>
                    {/if}

                    <!-- Tarjeta -->
                    {#if fp.forma_pag === "TJ"}
                      <div>
                        <span
                          class="text-[9px] text-text-muted font-bold block mb-1 uppercase"
                          >Tipo Tarjeta</span
                        >
                        <Combobox
                          options={data.tarjetasCredito.map((t: any) => ({
                            value: t.co_tar,
                            label: t.tar_des,
                          }))}
                          bind:value={fp.co_tar}
                          clearable={false}
                          class="w-full"
                        />
                      </div>
                    {/if}

                    <!-- Datos Referencia / Fecha -->
                    {#if fp.forma_pag !== "EF"}
                      <div class="grid grid-cols-2 gap-2">
                        <div>
                          <span
                            class="text-[9px] text-text-muted font-bold block mb-1 uppercase"
                            >Nro. Referencia</span
                          >
                          <input
                            type="text"
                            placeholder="Ej: 098765"
                            bind:value={fp.num_doc}
                            class="w-full h-12 px-4 bg-surface-soft border border-border-subtle rounded-xl focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 outline-none transition-all font-bold text-xs text-text-base"
                          />
                        </div>
                        <div>
                          <span
                            class="text-[9px] text-text-muted font-bold block mb-1 uppercase"
                            >Fecha Cheque/Transf</span
                          >
                          <input
                            type="date"
                            bind:value={fp.fecha_che}
                            class="w-full h-12 px-4 bg-surface-soft border border-border-subtle rounded-xl focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 outline-none transition-all font-bold text-xs text-text-base"
                          />
                        </div>
                      </div>
                    {/if}

                    <!-- Monto -->
                    <div>
                      <div class="flex justify-between items-center mb-1">
                        <span
                          class="text-[9px] text-text-muted font-bold block uppercase"
                          >Monto {getRowCurrency(fp) === "BS"
                            ? "en Bolívares (Bs.)"
                            : "en Dólares ($)"}</span
                        >
                        <div class="flex items-center gap-2">
                          <button
                            type="button"
                            onclick={() => {
                              fp.manual_override = false;
                              applyExactPendingAmount(index);
                            }}
                            class="text-[9px] text-brand-400 hover:text-brand-300 font-bold underline cursor-pointer"
                            title="Ajustar automáticamente para saldar el documento en 0"
                          >
                            Saldar pendiente
                          </button>
                          <span class="text-[10px] text-brand-400 font-bold">
                            {getRowCurrency(fp) === "BS"
                              ? `Equiv: $ ${fp.mont_doc || 0}`
                              : `Equiv: Bs. ${fp.mont_doc_bs || 0}`}
                          </span>
                        </div>
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={getRowCurrency(fp) === "BS"
                          ? Math.round((fp.mont_doc_bs || 0) * 100) / 100
                          : Math.round((fp.mont_doc || 0) * 100) / 100}
                        oninput={(e) => {
                          fp.manual_override = true;
                          handleAmountChange(
                            index,
                            Number(e.currentTarget.value),
                          );
                        }}
                        class="w-full h-12 px-4 bg-surface-soft border border-border-subtle rounded-xl focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 outline-none transition-all font-black text-sm text-text-base text-right font-mono"
                      />
                    </div>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </div>

        <!-- BOTONES DE ACCIÓN: GUARDAR COBRO Y DESCARTAR TODO -->
        {#if selectedClient}
          <div class="pt-6 space-y-4 relative z-10">
            <button
              disabled={(expectedNetPayUsd > 0 &&
                (formasPago.length === 0 || totalInstrumentosPago <= 0)) ||
                saving ||
                !documentos.some((doc) => checkedDocs[doc.nro_doc.trim()])}
              onclick={saveCobro}
              class="w-full h-20 bg-brand-600 hover:bg-brand-500 text-white rounded-[24px] font-black text-xl uppercase tracking-[0.2em] shadow-[0_20px_40px_-10px_rgba(var(--brand-rgb),0.3)] active:scale-[0.97] transition-all flex items-center justify-center gap-4 disabled:opacity-50 disabled:grayscale group cursor-pointer border-none"
            >
              {#if saving}
                <RefreshCw size={28} class="animate-spin text-brand-400/40" />
                <span class="animate-pulse">Procesando Cobro...</span>
              {:else}
                <div
                  class="bg-surface-strong/50 p-2.5 rounded-xl group-hover:scale-110 transition-transform"
                >
                  <Check size={28} />
                </div>
                <span>Guardar Cobro</span>
              {/if}
            </button>

            <!-- BOTÓN DESCARTAR TODO -->
            <button
              type="button"
              onclick={clearClient}
              disabled={saving}
              class="w-full h-14 rounded-2xl text-text-muted hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/20 transition-all text-xs font-black uppercase tracking-widest border border-border-subtle cursor-pointer disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center active:scale-[0.98]"
            >
              Descartar Todo
            </button>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>

<!-- MODAL IMPORTAR FACTURA PENDIENTE -->
{#if showImportModal}
  <div
    class="fixed inset-0 bg-black/80 backdrop-blur-md z-[100] flex items-center justify-center p-4 md:p-6"
    transition:fade={{ duration: 150 }}
  >
    <div
      class="w-full max-w-2xl bg-surface-base border border-border-subtle rounded-[32px] shadow-2xl overflow-hidden flex flex-col max-h-[85vh] relative z-10 animate-in zoom-in-95 duration-200"
    >
      <!-- Modal Header -->
      <div
        class="p-8 border-b border-border-subtle flex justify-between items-center bg-surface-soft/50"
      >
        <div>
          <h2 class="text-2xl font-black tracking-tight">
            Importar Factura / Deuda
          </h2>
          <p class="text-text-muted text-sm">
            Buscar facturas con saldo pendiente del cliente
          </p>
        </div>
        <button
          type="button"
          onclick={() => {
            showImportModal = false;
          }}
          class="p-2 hover:bg-surface-strong rounded-full transition-colors cursor-pointer"
        >
          <X size={24} />
        </button>
      </div>

      <!-- Contenido Modal -->
      <div class="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar">
        <!-- Buscador -->
        <SearchBar
          bind:value={searchQuery}
          isSearching={searchingInvoices}
          oninput={searchPendingInvoices}
          onsubmit={searchPendingInvoices}
          placeholder="Buscar por nro. factura, cédula/RIF o nombre de cliente..."
        />

        <!-- Resultados -->
        <div class="space-y-3">
          {#if pendingInvoices.length > 0}
            <div
              class="space-y-3 max-h-[50vh] overflow-y-auto pr-1 custom-scrollbar"
            >
              {#each pendingInvoices as inv}
                {@const isCredit = isCreditDoc(inv.co_tipo_doc)}
                {@const rawUsd = inv.saldo / (inv.tasa > 0 ? inv.tasa : 1)}
                {@const formattedUsd =
                  (isCredit ? "-" : "") +
                  rawUsd.toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                {@const formattedBs =
                  (isCredit ? "-" : "") +
                  Number(inv.saldo).toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}

                <ImportItemCard
                  docType={getDocTypeBadge(inv.co_tipo_doc).label}
                  docNum={inv.nro_doc}
                  clientName={inv.cli_des?.trim()}
                  clientRif={inv.rif ? `${inv.rif.trim()} ` : null}
                  dateEmis={new Date(inv.fec_emis).toLocaleDateString("es-VE")}
                  amountUsd={formattedUsd}
                  amountBs={formattedBs}
                  branchName={inv.sede_nombre}
                  cashierName={inv.cashier_name}
                  statusLabel={isContribuyenteEspecialClient(inv)
                    ? "Esp."
                    : null}
                  statusClass={isContribuyenteEspecialClient(inv)
                    ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                    : null}
                  onclick={() => selectInvoice(inv)}
                />
              {/each}
            </div>
          {:else if searchQuery.trim() !== "" && !searchingInvoices}
            <div
              class="p-8 text-center text-sm text-text-muted bg-white/[0.01] rounded-2xl border border-dashed border-white/5"
            >
              No se encontraron facturas o deudas pendientes que coincidan con
              la búsqueda.
            </div>
          {:else if !searchingInvoices}
            <div
              class="p-8 text-center text-sm text-text-muted bg-white/[0.01] rounded-2xl border border-dashed border-white/5"
            >
              Introduce un término de búsqueda para localizar facturas con
              saldos pendientes.
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}

<!-- MODAL DE DECISIÓN DE SALDO A FAVOR / DIFERENCIA (AJNM vs AJPM) -->
{#if showDifferenceModal}
  <div
    class="fixed inset-0 bg-black/80 backdrop-blur-md z-[100] flex items-center justify-center p-4 md:p-6"
    transition:fade={{ duration: 150 }}
  >
    <div
      class="bg-surface-raised border border-border-subtle rounded-[28px] w-full max-w-xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-200"
    >
      <!-- Cabecera del Modal -->
      <div
        class="p-6 border-b border-border-subtle flex items-center justify-between bg-surface-soft/40"
      >
        <div class="flex items-center gap-3">
          <div
            class="p-3 bg-brand-500/10 text-brand-500 dark:text-brand-400 rounded-2xl border border-brand-500/20"
          >
            <Wallet size={24} />
          </div>
          <div>
            <h3 class="text-xl font-black text-text-base tracking-tight">
              Saldo a Favor Detectado
            </h3>
            <p class="text-xs text-text-muted mt-0.5">
              {#if differenceOriginType === "CREDIT_DOC"}
                El cobro incluye un saldo a favor en {differenceCreditDocType} ({differenceCreditDocNum}):
              {:else if differenceOriginType === "INSTRUMENTS"}
                El cliente entregó dinero en exceso en los instrumentos de pago:
              {:else}
                El cobro presenta una diferencia a favor del cliente:
              {/if}
            </p>
          </div>
        </div>
        <button
          onclick={() => (showDifferenceModal = false)}
          class="p-2 text-text-muted hover:text-text-base rounded-xl hover:bg-surface-soft transition-colors cursor-pointer"
        >
          <X size={20} />
        </button>
      </div>

      <!-- Cuerpo del Modal -->
      <div class="p-6 space-y-6 overflow-y-auto">
        <!-- Banner del Monto a Favor -->
        <div
          class="bg-emerald-500/10 dark:bg-emerald-500/15 border border-emerald-500/30 p-5 rounded-2xl flex items-center justify-between"
        >
          <div>
            <span
              class="text-[11px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400 block"
            >
              Diferencia a Favor del Cliente
            </span>
            <span class="text-xs text-text-muted/80 mt-0.5 block">
              Tasa aplicada: Bs. {currentExchangeRate.toLocaleString("de-DE", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          </div>
          <div class="text-right">
            <span
              class="text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono block"
            >
              +${differenceSurplusUsd.toLocaleString("de-DE", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
            <span
              class="text-xs font-bold text-emerald-700 dark:text-emerald-400/90 font-mono mt-0.5 block"
            >
              +Bs. {differenceSurplusBs.toLocaleString("de-DE", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          </div>
        </div>

        <!-- Opciones de Resolución -->
        <div class="space-y-3">
          <label
            class="text-xs font-black uppercase tracking-wider text-text-muted block ml-1"
          >
            ¿Qué deseas hacer con esta diferencia?
          </label>

          {#if differenceOriginType === "CREDIT_DOC"}
            <!-- ORIGEN: DOCUMENTO DE CRÉDITO EXISTENTE (N/CR, AJNM, ADEL) -->
            <!-- Al ser ya un crédito (-), NUNCA se debe generar un AJNM (-) porque sumaría negativos (-86 + -86 = -172) -->
            <!-- Opción 1: Conservar saldo en documento original (Recomendado) -->
            <button
              type="button"
              onclick={() => (selectedDifferenceAction = "KEEP_REMAINING")}
              class="w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3.5 {selectedDifferenceAction ===
              'KEEP_REMAINING'
                ? 'bg-emerald-500/10 border-emerald-500 ring-2 ring-emerald-500/20'
                : 'bg-surface-soft/40 border-border-subtle hover:bg-surface-soft hover:border-white/20'}"
            >
              <div
                class="p-2.5 rounded-xl {selectedDifferenceAction ===
                'KEEP_REMAINING'
                  ? 'bg-emerald-500 text-white'
                  : 'bg-surface-soft text-text-muted'} shrink-0 mt-0.5"
              >
                <CheckCircle size={20} />
              </div>
              <div class="flex-1">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-bold text-sm text-text-base"
                    >Conservar Saldo en {differenceCreditDocType} ({differenceCreditDocNum ||
                      "actual"})</span
                  >
                  <span
                    class="text-[9px] font-black uppercase px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30"
                  >
                    Recomendado • Sin nuevo doc
                  </span>
                </div>
                <p class="text-xs text-text-muted mt-1 leading-relaxed">
                  No crea documentos adicionales ni duplica comprobantes. El
                  remanente de +${differenceSurplusUsd.toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })} permanece dentro de la
                  <strong
                    >{differenceCreditDocType} {differenceCreditDocNum}</strong
                  > en Profit Plus para amortizar futuras compras o cobros.
                </p>
              </div>
            </button>

            <!-- Opción 2: Reintegro / Vuelto (AJPM) - Oculto si ya se seleccionó un AJPM o AJPA -->
            {#if !hasSelectedPositiveAdjustment}
              <button
                type="button"
                onclick={() => (selectedDifferenceAction = "AJPM")}
                class="w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3.5 {selectedDifferenceAction ===
                'AJPM'
                  ? 'bg-blue-500/10 border-blue-500 ring-2 ring-blue-500/20'
                  : 'bg-surface-soft/40 border-border-subtle hover:bg-surface-soft hover:border-white/20'}"
              >
                <div
                  class="p-2.5 rounded-xl {selectedDifferenceAction === 'AJPM'
                    ? 'bg-blue-500 text-white'
                    : 'bg-surface-soft text-text-muted'} shrink-0 mt-0.5"
                >
                  <Wallet size={20} />
                </div>
                <div class="flex-1">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-bold text-sm text-text-base"
                      >Generar Reintegro o Vuelto (AJPM)</span
                    >
                    <span
                      class="text-[9px] font-black uppercase px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-500/30"
                    >
                      Serie V014
                    </span>
                  </div>
                  <p class="text-xs text-text-muted mt-1 leading-relaxed">
                    Genera un Ajuste Positivo (<strong>AJPM</strong>) para
                    cruzar y saldar el crédito a $0,00, registrando la
                    devolución del dinero en efectivo o transferencia bancaria
                    al cliente.
                  </p>
                </div>
              </button>
            {/if}

            <!-- Explicación contable del por qué no se permite AJNM ni AJPM de AJPM -->
            <div
              class="p-3.5 bg-brand-500/10 border border-brand-500/20 rounded-2xl text-xs text-text-base flex items-start gap-2.5 mt-2"
            >
              <Info size={16} class="text-brand-500 shrink-0 mt-0.5" />
              <span class="text-text-muted leading-relaxed">
                <strong class="text-text-base"
                  >Validación Contable y de Cuadre:</strong
                >
                {#if hasSelectedPositiveAdjustment}
                  El cobro ya incluye un Ajuste Positivo ({positiveAdjustmentDocNum ||
                    "AJPM / AJPA"}). En Profit Plus no se puede generar un AJPM
                  de otro AJPM/AJPA ni un AJNM de un crédito; el remanente
                  permanece intacto en su documento original.
                {:else}
                  Al provenir de un documento de crédito ({differenceCreditDocType}),
                  no se puede generar otro documento negativo (AJNM) porque en
                  el cobro ambos montos se sumarían en lugar de restarse a
                  $0,00. El saldo se mantiene en el documento existente o se
                  cruza con un Reintegro positivo (AJPM).
                {/if}
              </span>
            </div>
          {:else if differenceOriginType === "INSTRUMENTS"}
            <!-- ORIGEN: INSTRUMENTOS DE PAGO (EFECTIVO O BANCO EN EXCESO) -->
            <!-- El dinero ingresado es positivo (+), por lo que un crédito AJNM (-) sí cuadra el cobro a 0 -->
            <!-- Opción 1: Anticipo (AJNM) -->
            <button
              type="button"
              onclick={() => (selectedDifferenceAction = "AJNM")}
              class="w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3.5 {selectedDifferenceAction ===
              'AJNM'
                ? 'bg-emerald-500/10 border-emerald-500 ring-2 ring-emerald-500/20'
                : 'bg-surface-soft/40 border-border-subtle hover:bg-surface-soft hover:border-white/20'}"
            >
              <div
                class="p-2.5 rounded-xl {selectedDifferenceAction === 'AJNM'
                  ? 'bg-emerald-500 text-white'
                  : 'bg-surface-soft text-text-muted'} shrink-0 mt-0.5"
              >
                <Receipt size={20} />
              </div>
              <div class="flex-1">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-bold text-sm text-text-base"
                    >Generar Anticipo (AJNM)</span
                  >
                  <span
                    class="text-[9px] font-black uppercase px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30"
                  >
                    Serie V012 • Recomendado
                  </span>
                </div>
                <p class="text-xs text-text-muted mt-1 leading-relaxed">
                  El cliente entregó dinero de más en efectivo o banco. Crea un
                  documento de crédito <strong>AJNM</strong> a su favor con saldo
                  disponible para futuras compras, cuadrando el cobro a $0,00.
                </p>
              </div>
            </button>

            <!-- Opción 2: Reintegro / Vuelto (AJPM) - Oculto si ya hay un AJPM/AJPA seleccionado -->
            {#if !hasSelectedPositiveAdjustment}
              <button
                type="button"
                onclick={() => (selectedDifferenceAction = "AJPM")}
                class="w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3.5 {selectedDifferenceAction ===
                'AJPM'
                  ? 'bg-blue-500/10 border-blue-500 ring-2 ring-blue-500/20'
                  : 'bg-surface-soft/40 border-border-subtle hover:bg-surface-soft hover:border-white/20'}"
              >
                <div
                  class="p-2.5 rounded-xl {selectedDifferenceAction === 'AJPM'
                    ? 'bg-blue-500 text-white'
                    : 'bg-surface-soft text-text-muted'} shrink-0 mt-0.5"
                >
                  <Wallet size={20} />
                </div>
                <div class="flex-1">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-bold text-sm text-text-base"
                      >Generar Reintegro o Vuelto (AJPM)</span
                    >
                    <span
                      class="text-[9px] font-black uppercase px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-500/30"
                    >
                      Serie V014
                    </span>
                  </div>
                  <p class="text-xs text-text-muted mt-1 leading-relaxed">
                    Registra un <strong>AJPM</strong> por la salida del dinero entregado
                    como vuelto o devolución de efectivo al cliente.
                  </p>
                </div>
              </button>
            {/if}
          {:else}
            <!-- CASO MIXTO -->
            <!-- Opción 1: Conservar saldo en documento de crédito -->
            <button
              type="button"
              onclick={() => (selectedDifferenceAction = "KEEP_REMAINING")}
              class="w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3.5 {selectedDifferenceAction ===
              'KEEP_REMAINING'
                ? 'bg-emerald-500/10 border-emerald-500 ring-2 ring-emerald-500/20'
                : 'bg-surface-soft/40 border-border-subtle hover:bg-surface-soft hover:border-white/20'}"
            >
              <div
                class="p-2.5 rounded-xl {selectedDifferenceAction ===
                'KEEP_REMAINING'
                  ? 'bg-emerald-500 text-white'
                  : 'bg-surface-soft text-text-muted'} shrink-0 mt-0.5"
              >
                <CheckCircle size={20} />
              </div>
              <div class="flex-1">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-bold text-sm text-text-base"
                    >Conservar Saldo en Documento de Crédito</span
                  >
                  <span
                    class="text-[9px] font-black uppercase px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30"
                  >
                    Recomendado • Sin nuevo doc
                  </span>
                </div>
                <p class="text-xs text-text-muted mt-1 leading-relaxed">
                  Mantiene el remanente en el documento de crédito original sin
                  duplicar documentos.
                </p>
              </div>
            </button>

            <!-- Opción 2: Reintegro / Vuelto (AJPM) - Oculto si ya hay un AJPM/AJPA seleccionado -->
            {#if !hasSelectedPositiveAdjustment}
              <button
                type="button"
                onclick={() => (selectedDifferenceAction = "AJPM")}
                class="w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3.5 {selectedDifferenceAction ===
                'AJPM'
                  ? 'bg-blue-500/10 border-blue-500 ring-2 ring-blue-500/20'
                  : 'bg-surface-soft/40 border-border-subtle hover:bg-surface-soft hover:border-white/20'}"
              >
                <div
                  class="p-2.5 rounded-xl {selectedDifferenceAction === 'AJPM'
                    ? 'bg-blue-500 text-white'
                    : 'bg-surface-soft text-text-muted'} shrink-0 mt-0.5"
                >
                  <Wallet size={20} />
                </div>
                <div class="flex-1">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-bold text-sm text-text-base"
                      >Generar Reintegro o Vuelto (AJPM)</span
                    >
                    <span
                      class="text-[9px] font-black uppercase px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-500/30"
                    >
                      Serie V014
                    </span>
                  </div>
                  <p class="text-xs text-text-muted mt-1 leading-relaxed">
                    Registra un <strong>AJPM</strong> por la entrega del dinero al
                    cliente.
                  </p>
                </div>
              </button>
            {/if}
          {/if}
        </div>
      </div>

      <!-- Pie del Modal -->
      <div
        class="p-6 border-t border-border-subtle bg-surface-soft/30 flex items-center justify-end gap-3"
      >
        <button
          type="button"
          onclick={() => (showDifferenceModal = false)}
          disabled={saving}
          class="px-5 py-3 rounded-xl border border-border-subtle text-text-muted hover:text-text-base hover:bg-surface-soft text-xs font-bold uppercase tracking-wider transition-all cursor-pointer"
        >
          Cancelar / Corregir
        </button>
        <button
          type="button"
          onclick={confirmAndSaveWithDifference}
          disabled={saving}
          class="px-6 py-3 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-black uppercase tracking-widest shadow-lg shadow-brand-500/20 hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer flex items-center gap-2"
        >
          {#if saving}
            <RefreshCw size={16} class="animate-spin text-white/50" />
            <span>Procesando...</span>
          {:else}
            <Check size={16} />
            <span>Confirmar y Procesar Cobro</span>
          {/if}
        </button>
      </div>
    </div>
  </div>
{/if}

<AuthorizeEditModal
  bind:open={retAuthModal.open}
  module="cash_payments"
  branchId={selectedBranch}
  title={retAuthModal.title}
  description={retAuthModal.description}
  fieldLabel={retAuthModal.fieldLabel}
  currencySymbol="Bs."
  initialValue={retAuthModal.initialValue}
  recordId={retAuthModal.doc?.nro_doc?.trim() || ""}
  currentUserEmail={($page.data as any)?.profile?.email || ""}
  onAuthorized={applyAuthorizedRetention}
/>
