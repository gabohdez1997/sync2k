<!-- src/routes/dashboard/cash/advances/+page.svelte -->
<script lang="ts">
  import { onMount } from "svelte";
  import { fade, slide } from "svelte/transition";
  import { goto } from "$app/navigation";
  import {
    Coins,
    Wallet,
    Search,
    Plus,
    X,
    Trash2,
    RefreshCw,
    Landmark,
    CreditCard,
    CheckCircle,
    Check,
    User,
    Receipt,
    Store,
    Clock,
    Banknote,
    ArrowRight,
  } from "lucide-svelte";
  import { toast } from "svelte-sonner";
  import { notifyError } from "$lib/utils/errorHandler";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import SearchBar from "$lib/components/ui/SearchBar.svelte";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";

  let { data } = $props();

  function getLocalTodayStr(): string {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  const todayDateStr = getLocalTodayStr();

  function isBsCurrency(mone: string | undefined | null): boolean {
    const m = (mone || "").trim().toUpperCase();
    return m === "BS" || m === "BSS" || m === "BS." || m === "VES" || m === "VEF";
  }

  function round2(n: number): number {
    return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
  }

  const isBankForma = (fp: string | undefined | null) =>
    ["TE", "TP", "DP", "CH"].includes((fp || "").trim().toUpperCase());

  // Estado general
  let selectedBranch = $state(data.selectedBranchId || "");
  let selectedClient = $state<any>(null);
  let co_cli = $state("");

  // Fecha y Tasa BCV
  let fechaAnticipo = $state(getLocalTodayStr());
  let currentExchangeRate = $state<number>(
    Number(data.activeRate) > 0 ? Number(data.activeRate) : 1,
  );
  let loadingTasa = $state(false);
  let tasaFechaInfo = $state<string | null>(null);
  let tasaEsExacta = $state(true);

  // Datos del Anticipo
  let selectedCtaIngreso = $state(data.defaultCtaIngreso || "");
  let observa = $state("");

  // Instrumentos de Pago (mismo modelo que Cobros)
  interface FormaPagoItem {
    forma_pag: string;
    cod_caja: string;
    cod_cta: string;
    co_ban: string;
    co_tar: string;
    num_doc: string;
    mont_doc: number;
    mont_doc_bs: number;
    fecha_che: string;
  }

  let formasPago = $state<FormaPagoItem[]>([]);

  // Modal Buscar Cliente
  let showClientModal = $state(false);
  let clientSearch = $state("");
  let clientResults = $state<any[]>([]);
  let searchingClients = $state(false);
  let clientSearchTimer: ReturnType<typeof setTimeout> | null = null;

  // Guardado y Éxito
  let saving = $state(false);
  let saveSuccess = $state(false);
  let generatedResult = $state<{
    cobNum: string;
    ajnmNum: string;
    movBan: string | null;
    movCaja: string | null;
    totalUsd: number;
    totalBs: number;
    clientName: string;
    clientCode: string;
  } | null>(null);

  $effect(() => {
    const nextBranch = data.selectedBranchId || "";
    if (nextBranch && nextBranch !== selectedBranch) {
      selectedBranch = nextBranch;
      clearClient();
      selectedCtaIngreso = data.defaultCtaIngreso || "";
      currentExchangeRate = Number(data.activeRate) > 0 ? Number(data.activeRate) : 1;
    }
  });

  onMount(() => {
    if (!data.error && Number(data.activeRate || 0) <= 1) {
      loadExchangeRate(fechaAnticipo);
    } else if (!data.error) {
      loadExchangeRate(fechaAnticipo);
    }
  });

  function handleBranchChange(branchId: string) {
    if (!branchId) return;
    goto(`/dashboard/cash/advances?branch_id=${encodeURIComponent(branchId)}`);
  }

  async function loadExchangeRate(targetDate?: string) {
    if (!selectedBranch) return;
    try {
      loadingTasa = true;
      const dateToUse = targetDate || fechaAnticipo;
      const res = await fetch(
        `/api/agent/tasa?branch_id=${encodeURIComponent(selectedBranch)}&fecha=${encodeURIComponent(dateToUse)}`,
      );
      if (res.ok) {
        const resJson = await res.json();
        const t = Number(resJson.tasa || resJson.data?.tasa || 0);
        if (resJson.success !== false && t > 0) {
          currentExchangeRate = t;
          tasaFechaInfo = resJson.fecha_tasa || dateToUse;
          tasaEsExacta = resJson.es_exacta ?? true;
          reconvertFormasPago();
        }
      }
    } catch {
      // Silencioso en actualización de tasa
    } finally {
      loadingTasa = false;
    }
  }

  function handleFechaAnticipoInput(newDate: string) {
    if (!newDate) return;
    if (newDate > todayDateStr) {
      fechaAnticipo = todayDateStr;
      toast.warning("No se permiten fechas futuras.");
      return;
    }
    fechaAnticipo = newDate;
    loadExchangeRate(newDate);
  }

  function getRowCurrency(fp: FormaPagoItem): "BS" | "USD" {
    if (fp.forma_pag === "EF" || fp.forma_pag === "TJ") {
      const cajaObj = (data.cajas || []).find(
        (c: any) => String(c.cod_caja || "").trim() === String(fp.cod_caja || "").trim(),
      );
      return isBsCurrency(cajaObj?.co_mone) ? "BS" : "USD";
    }
    if (isBankForma(fp.forma_pag)) {
      const ctaObj = (data.cuentasBancarias || []).find(
        (cb: any) => String(cb.cod_cta || "").trim() === String(fp.cod_cta || "").trim(),
      );
      return isBsCurrency(ctaObj?.co_mone) ? "BS" : "USD";
    }
    return "USD";
  }

  function reconvertFormasPago() {
    const rate = currentExchangeRate > 0 ? currentExchangeRate : 1;
    formasPago.forEach((fp) => {
      if (getRowCurrency(fp) === "BS") {
        fp.mont_doc = round2((Number(fp.mont_doc_bs) || 0) / rate);
      } else {
        fp.mont_doc_bs = round2((Number(fp.mont_doc) || 0) * rate);
      }
    });
  }

  function handleManualTasaChange() {
    if (currentExchangeRate > 0) {
      reconvertFormasPago();
    }
  }

  function addFormaPago() {
    const firstCta = data.cuentasBancarias?.[0]?.cod_cta || "";
    const firstCaja = data.cajas?.[0]?.cod_caja || "";
    const firstBan = data.bancos?.[0]?.co_ban || "";
    const firstTar = data.tarjetasCredito?.[0]?.co_tar || "";
    formasPago.push({
      forma_pag: firstCta ? "TE" : "EF",
      cod_caja: firstCaja,
      cod_cta: firstCta,
      co_ban: firstBan,
      co_tar: firstTar,
      num_doc: "",
      mont_doc: 0,
      mont_doc_bs: 0,
      fecha_che: fechaAnticipo,
    });
  }

  function removeFormaPago(index: number) {
    formasPago.splice(index, 1);
  }

  function handleFormaPagChange(index: number) {
    const fp = formasPago[index];
    if (fp.forma_pag === "EF") {
      fp.cod_caja = data.cajas?.[0]?.cod_caja || "";
      fp.cod_cta = "";
      fp.co_ban = "";
      fp.co_tar = "";
      fp.num_doc = "";
    } else if (fp.forma_pag === "TJ") {
      fp.cod_caja = data.cajas?.[0]?.cod_caja || "";
      fp.cod_cta = "";
      fp.co_ban = "";
      fp.co_tar = data.tarjetasCredito?.[0]?.co_tar || "";
      fp.num_doc = "";
    } else if (isBankForma(fp.forma_pag)) {
      fp.cod_caja = "";
      fp.cod_cta = data.cuentasBancarias?.[0]?.cod_cta || "";
      fp.co_ban = data.bancos?.[0]?.co_ban || "";
      fp.co_tar = "";
    }
    handleCajaCtaChange(index);
  }

  function handleCajaCtaChange(index: number) {
    const fp = formasPago[index];
    const rate = currentExchangeRate > 0 ? currentExchangeRate : 1;
    if (getRowCurrency(fp) === "BS") {
      fp.mont_doc_bs = round2(fp.mont_doc_bs || Number(fp.mont_doc || 0) * rate);
      fp.mont_doc = round2(fp.mont_doc_bs / rate);
    } else {
      fp.mont_doc = round2(fp.mont_doc || Number(fp.mont_doc_bs || 0) / rate);
      fp.mont_doc_bs = round2(fp.mont_doc * rate);
    }
  }

  function handleAmountChange(index: number, newVal: number) {
    const fp = formasPago[index];
    const rate = currentExchangeRate > 0 ? currentExchangeRate : 1;
    const safeVal = Math.max(0, Number(newVal) || 0);
    if (getRowCurrency(fp) === "BS") {
      fp.mont_doc_bs = safeVal;
      fp.mont_doc = round2(safeVal / rate);
    } else {
      fp.mont_doc = safeVal;
      fp.mont_doc_bs = round2(safeVal * rate);
    }
  }

  let totalInstrumentosPago = $derived(
    round2(formasPago.reduce((acc, curr) => acc + (Number(curr.mont_doc) || 0), 0)),
  );

  let totalInstrumentosPagoBs = $derived(
    round2(
      formasPago.reduce((acc, fp) => {
        const isBs = getRowCurrency(fp) === "BS";
        return (
          acc +
          (isBs
            ? Number(fp.mont_doc_bs) || 0
            : round2((Number(fp.mont_doc) || 0) * (currentExchangeRate || 1)))
        );
      }, 0),
    ),
  );

  let hasBankIncome = $derived(
    formasPago.some(
      (fp) => isBankForma(fp.forma_pag) && (Number(fp.mont_doc_bs) || 0) > 0,
    ),
  );

  let hasCashIncome = $derived(
    formasPago.some(
      (fp) => !isBankForma(fp.forma_pag) && (Number(fp.mont_doc_bs) || 0) > 0,
    ),
  );

  // Modal Búsqueda de Cliente
  function openClientModal() {
    showClientModal = true;
    searchClients();
  }

  async function searchClients() {
    if (!selectedBranch) return;
    searchingClients = true;
    try {
      const q = new URLSearchParams({
        branch_id: selectedBranch,
        limit: "20",
      });
      if (clientSearch.trim()) q.set("search", clientSearch.trim());
      const res = await fetch(`/api/agent/customers?${q.toString()}`);
      const resJson = await res.json().catch(() => ({}));
      if (res.ok && resJson.success !== false) {
        clientResults = resJson.data || [];
      } else {
        notifyError(resJson, { fallback: "No se pudieron consultar los clientes." });
      }
    } catch (e) {
      notifyError(e, { fallback: "Error de red al buscar clientes." });
    } finally {
      searchingClients = false;
    }
  }

  function handleClientSearchInput() {
    if (clientSearchTimer) clearTimeout(clientSearchTimer);
    clientSearchTimer = setTimeout(() => {
      searchClients();
    }, 300);
  }

  function selectClient(c: any) {
    selectedClient = {
      co_cli: String(c.co_cli || "").trim(),
      descripcion: String(c.cli_des || c.descripcion || "").trim(),
      rif: String(c.rif || "").trim(),
      co_ven: String(c.co_ven || "").trim(),
      direc1: String(c.direc1 || "").trim(),
      telefonos: String(c.telefonos || "").trim(),
    };
    co_cli = selectedClient.co_cli;
    showClientModal = false;
    if (formasPago.length === 0) {
      addFormaPago();
    }
  }

  function clearClient() {
    selectedClient = null;
    co_cli = "";
    observa = "";
    formasPago = [];
  }

  async function saveAnticipo() {
    if (!selectedClient) {
      toast.error("Debes seleccionar un cliente.");
      return;
    }
    if (!(currentExchangeRate > 0)) {
      toast.error("La tasa cambiaria debe ser mayor a 0.");
      return;
    }

    const activeRows = formasPago.filter((fp) => {
      const montBs =
        getRowCurrency(fp) === "BS"
          ? Number(fp.mont_doc_bs) || 0
          : round2((Number(fp.mont_doc) || 0) * currentExchangeRate);
      return montBs > 0.01;
    });

    if (activeRows.length === 0 || totalInstrumentosPagoBs <= 0.01) {
      toast.error("Debes agregar al menos un instrumento de pago con monto mayor a 0.");
      return;
    }

    for (let i = 0; i < activeRows.length; i++) {
      const fp = activeRows[i];
      if (fp.forma_pag !== "EF" && !String(fp.num_doc || "").trim()) {
        toast.error(
          `Instrumento #${i + 1}: debes indicar el número de referencia / documento.`,
        );
        return;
      }
      if (isBankForma(fp.forma_pag) && !fp.cod_cta) {
        toast.error(`Instrumento #${i + 1}: selecciona una cuenta bancaria destino.`);
        return;
      }
      if ((fp.forma_pag === "EF" || fp.forma_pag === "TJ") && !fp.cod_caja) {
        toast.error(`Instrumento #${i + 1}: selecciona una caja destino.`);
        return;
      }
    }

    const formas_pago = activeRows.map((fp) => {
      const isBank = isBankForma(fp.forma_pag);
      const montDocBs =
        getRowCurrency(fp) === "BS"
          ? round2(Number(fp.mont_doc_bs) || 0)
          : round2((Number(fp.mont_doc) || 0) * currentExchangeRate);
      return {
        forma_pag: fp.forma_pag,
        cod_caja: !isBank ? fp.cod_caja || null : null,
        cod_cta: isBank ? fp.cod_cta || null : null,
        co_ban: isBank ? fp.co_ban || null : null,
        co_tar: fp.forma_pag === "TJ" ? fp.co_tar || null : null,
        num_doc: String(fp.num_doc || "").trim() || null,
        mont_doc: montDocBs,
        fecha_che: fp.fecha_che || fechaAnticipo,
      };
    });

    const conceptText = (
      observa || `ANTICIPO DE CLIENTE ${selectedClient.co_cli}`
    )
      .trim()
      .toUpperCase();

    const currentBranchObj = (data.branches || []).find(
      (b: any) => b.id === selectedBranch,
    );
    const effectiveCtaIE =
      selectedCtaIngreso ||
      (currentBranchObj as any)?.default_cta_ingr_egr ||
      currentBranchObj?.sql_config?.profit_defaults?.default_cta_ingr_egr ||
      "I-001";

    const payload = {
      is_advance: true,
      fecha: fechaAnticipo,
      co_cli: selectedClient.co_cli,
      co_ven: selectedClient.co_ven || undefined,
      co_mone: "USD",
      tasa: currentExchangeRate,
      monto: totalInstrumentosPagoBs,
      descrip: conceptText.substring(0, 60),
      observa_anticipo: conceptText.substring(0, 120),
      co_cta_ingr_egr: effectiveCtaIE,
      renglones: [],
      formas_pago,
    };

    saving = true;
    try {
      const res = await fetch(
        `/api/agent/payments?branch_id=${encodeURIComponent(selectedBranch)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const resJson = await res.json().catch(() => ({}));

      if (!res.ok || resJson.success === false) {
        notifyError(resJson, { fallback: "Error al registrar el anticipo." });
        return;
      }

      const firstResult = Array.isArray(resJson.results)
        ? resJson.results[0]
        : null;
      const cobNum =
        resJson.doc_num ||
        resJson.data?.doc_num ||
        firstResult?.doc_num ||
        "---";
      const advDoc =
        resJson.advance_doc ||
        resJson.data?.advance_doc ||
        firstResult?.advance_doc ||
        null;
      const movBan =
        resJson.mov_ban ||
        resJson.data?.mov_ban ||
        firstResult?.mov_ban ||
        null;
      const movCaja =
        resJson.mov_caja ||
        resJson.data?.mov_caja ||
        firstResult?.mov_caja ||
        null;

      generatedResult = {
        cobNum,
        ajnmNum: advDoc?.nro_doc || "---",
        movBan,
        movCaja,
        totalUsd: totalInstrumentosPago,
        totalBs: totalInstrumentosPagoBs,
        clientName: selectedClient.descripcion,
        clientCode: selectedClient.co_cli,
      };
      saveSuccess = true;
      toast.success(
        `Anticipo AJNM ${generatedResult.ajnmNum} registrado con éxito.`,
      );
    } catch (e) {
      notifyError(e, { fallback: "Error de red al guardar anticipo." });
    } finally {
      saving = false;
    }
  }
</script>

<div
  class="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700 pb-32"
>
  <PageHeader title="Anticipos" icon={Coins}>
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
        onclick={openClientModal}
        class="header-btn-primary"
      >
        <Search size={16} />
        Buscar Cliente
      </button>

      <a
        href="/dashboard/cash/payments?branch_id={selectedBranch}"
        class="header-btn-secondary"
      >
        <Wallet size={16} class="text-brand-400" />
        Ir a Cobros
      </a>

      <a
        href="/dashboard/cash/advances/history?branch_id={selectedBranch}"
        class="header-btn-secondary"
      >
        <Clock size={16} class="text-brand-400" />
        Ver Historial
      </a>
    {/snippet}
  </PageHeader>

  {#if data.error}
    <ConnectionErrorCard error={data.error} />
  {:else if saveSuccess && generatedResult}
    <!-- EXITOSO (Mismo patrón de Cobros) -->
    <div
      class="glass p-12 rounded-[40px] border border-green-500/20 max-w-xl mx-auto flex flex-col items-center justify-center text-center space-y-6"
    >
      <div
        class="h-20 w-20 rounded-3xl bg-green-500/10 flex items-center justify-center text-green-400"
      >
        <CheckCircle size={48} />
      </div>
      <div class="space-y-2">
        <h2 class="text-3xl font-black text-text-base">¡Anticipo Registrado!</h2>
        <p class="text-text-muted text-sm">
          El anticipo de <strong class="text-text-base">{generatedResult.clientName}</strong> fue guardado en Profit Plus y está disponible en Cobros.
        </p>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full text-left">
        <div class="bg-emerald-500/10 px-6 py-4 rounded-2xl border border-emerald-500/20">
          <span class="text-xs text-emerald-500 uppercase font-bold tracking-wider">
            Documento AJNM
          </span>
          <div class="text-2xl font-black text-emerald-500 mt-1 font-mono">
            {generatedResult.ajnmNum}
          </div>
        </div>
        <div class="bg-surface-soft px-6 py-4 rounded-2xl border border-border-subtle">
          <span class="text-xs text-text-muted/60 uppercase font-bold tracking-wider">
            Cobro Generado
          </span>
          <div class="text-2xl font-black text-brand-500 mt-1 font-mono">
            {generatedResult.cobNum}
          </div>
        </div>
        {#if generatedResult.movBan}
          <div class="sm:col-span-2 bg-cyan-500/10 px-6 py-3 rounded-2xl border border-cyan-500/20 flex items-center justify-between">
            <span class="text-xs text-cyan-600 dark:text-cyan-400 uppercase font-bold tracking-wider flex items-center gap-2">
              <Landmark size={15} /> Movimiento Ingreso en Banco (COB)
            </span>
            <span class="text-base font-black text-cyan-600 dark:text-cyan-300 font-mono">
              {generatedResult.movBan}
            </span>
          </div>
        {/if}
        {#if generatedResult.movCaja}
          <div class="sm:col-span-2 bg-blue-500/10 px-6 py-3 rounded-2xl border border-blue-500/20 flex items-center justify-between">
            <span class="text-xs text-blue-600 dark:text-blue-400 uppercase font-bold tracking-wider flex items-center gap-2">
              <Banknote size={15} /> Movimiento Ingreso en Caja (COB)
            </span>
            <span class="text-base font-black text-blue-600 dark:text-blue-300 font-mono">
              {generatedResult.movCaja}
            </span>
          </div>
        {/if}
      </div>

      <div class="flex flex-col sm:flex-row gap-3 w-full">
        <a
          href="/dashboard/cash/advances/history?branch_id={selectedBranch}"
          class="flex-1 text-center bg-surface-soft hover:bg-surface-strong text-text-base px-5 py-3.5 rounded-2xl font-bold transition-all text-sm flex items-center justify-center border border-border-subtle"
        >
          Ver Historial
        </a>
        <a
          href="/dashboard/cash/payments?branch_id={selectedBranch}&co_cli={encodeURIComponent(generatedResult.clientCode)}"
          class="flex-1 text-center bg-emerald-600 hover:bg-emerald-500 text-white px-5 py-3.5 rounded-2xl font-bold transition-all text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20"
        >
          Aplicar en Cobros
          <ArrowRight size={15} />
        </a>
        <button
          type="button"
          onclick={() => {
            saveSuccess = false;
            generatedResult = null;
            clearClient();
          }}
          class="flex-1 bg-brand-600 hover:bg-brand-500 text-white px-5 py-3.5 rounded-2xl font-bold transition-all shadow-lg shadow-brand-500/20 text-sm cursor-pointer"
        >
          Nuevo Anticipo
        </button>
      </div>
    </div>
  {:else}
    <!-- FORMULARIO SPLIT LAYOUT (Copia fiel de Cobros) -->
    <div class="grid grid-cols-1 xl:grid-cols-3 gap-8">
      <!-- SECCIÓN IZQUIERDA (2/3 de ancho) -->
      <div class="xl:col-span-2 space-y-6">
        <!-- DATOS DEL CLIENTE -->
        <div
          class="glass p-6 rounded-3xl border border-border-subtle shadow-xl space-y-4"
        >
          <div class="flex items-center justify-between gap-3">
            <h3
              class="text-sm font-black uppercase tracking-widest text-text-muted flex items-center gap-2"
            >
              <User size={16} />
              Datos del Cliente
            </h3>
            {#if selectedClient}
              <button
                type="button"
                onclick={openClientModal}
                class="text-xs font-bold text-brand-500 hover:text-brand-400 cursor-pointer"
              >
                Cambiar cliente
              </button>
            {/if}
          </div>

          {#if !selectedClient}
            <div
              class="p-8 border border-dashed border-border-subtle rounded-2xl flex flex-col items-center justify-center text-center gap-2"
            >
              <User size={32} class="text-text-muted/30" />
              <p class="text-xs text-text-muted font-bold">
                No hay ningún cliente cargado. Haz clic en "Buscar Cliente" para iniciar.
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
                  >Código Profit Plus</span
                >
                <p class="text-xs font-bold font-mono text-brand-400">
                  {selectedClient.co_cli}
                </p>
              </div>
            </div>
          {/if}
        </div>

        <!-- CONFIGURACIÓN DEL ANTICIPO -->
        <div
          class="glass p-6 rounded-3xl border border-border-subtle shadow-xl space-y-5"
        >
          <h3
            class="text-sm font-black uppercase tracking-widest text-text-muted flex items-center gap-2"
          >
            <Receipt size={16} />
            Detalles del Anticipo (AJNM)
          </h3>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <span
                class="text-[9px] text-text-muted font-bold block mb-1.5 uppercase tracking-wider"
                >Cuenta de Ingreso / Egreso (Mov. Banco o Caja)</span
              >
              <Combobox
                options={(data.cuentasIngrEgr || []).map((c: any) => ({
                  value: String(c.co_cta_ingr_egr || "").trim(),
                  label: `${String(c.co_cta_ingr_egr || "").trim()} - ${String(c.descrip || "").trim()}`,
                }))}
                bind:value={selectedCtaIngreso}
                placeholder="Seleccionar cuenta..."
                clearable={false}
                class="w-full"
              />
            </div>

            <div>
              <span
                class="text-[9px] text-text-muted font-bold block mb-1.5 uppercase tracking-wider"
                >Concepto / Observación del Anticipo</span
              >
              <input
                type="text"
                maxlength="120"
                bind:value={observa}
                placeholder="Ej: ANTICIPO PARA FUTURO PEDIDO / COMPRA..."
                class="w-full h-12 px-4 bg-surface-soft border border-border-subtle rounded-xl focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 outline-none transition-all font-bold text-xs text-text-base"
              />
            </div>
          </div>

          <div
            class="p-4 rounded-2xl bg-surface-soft/50 border border-border-subtle space-y-2.5 text-xs"
          >
            <div class="font-bold text-text-base">
              Impacto automático en Profit Plus al guardar:
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-text-muted">
              <div class="flex items-start gap-2">
                <CheckCircle size={14} class="text-emerald-500 shrink-0 mt-0.5" />
                <span>
                  Documento <strong class="text-text-base">AJNM</strong> disponible para cruzar en <strong class="text-text-base">Cobros</strong>.
                </span>
              </div>
              <div class="flex items-start gap-2">
                <Landmark size={14} class="text-cyan-500 shrink-0 mt-0.5" />
                <span>
                  <strong class="text-text-base">Ingreso en Banco</strong> (TE, DP, CH) con actualización de saldo.
                </span>
              </div>
              <div class="flex items-start gap-2">
                <Banknote size={14} class="text-blue-500 shrink-0 mt-0.5" />
                <span>
                  <strong class="text-text-base">Ingreso en Caja</strong> cuando uses Efectivo o Tarjeta.
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- SECCIÓN DERECHA: TASA, RESUMEN E INSTRUMENTOS (1/3 de ancho) -->
      <div class="xl:col-span-1 space-y-6">
        <!-- CONTROL DE TASA Y FECHA -->
        <div
          class="glass p-6 rounded-[32px] border border-border-subtle space-y-4 bg-surface-base shadow-xl"
        >
          <div class="flex items-center justify-between">
            <div>
              <span
                class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted block"
              >
                Tasa Cambiaria del Anticipo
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
                  onclick={() => loadExchangeRate(fechaAnticipo)}
                  title="Cargar tasa histórica para la fecha seleccionada"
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
                for="fecha-anticipo-card"
                class="text-[9px] font-black uppercase tracking-wider text-text-muted block cursor-pointer"
              >
                Fecha del Anticipo
              </label>
              <div class="flex items-center justify-end gap-1.5 mt-1">
                <input
                  id="fecha-anticipo-card"
                  type="date"
                  bind:value={fechaAnticipo}
                  max={todayDateStr}
                  oninput={(e) => handleFechaAnticipoInput(e.currentTarget.value)}
                  onchange={(e) => handleFechaAnticipoInput(e.currentTarget.value)}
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
                <span class="text-[9px] font-bold text-emerald-400 block mt-0.5">
                  Tasa del día ({String(tasaFechaInfo)
                    .split("T")[0]
                    .split("-")
                    .reverse()
                    .join("/")})
                </span>
              {/if}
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
              Resumen de Anticipo
            </h4>
            <span
              class="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-500/15 text-emerald-500 border border-emerald-500/30"
            >
              AJNM
            </span>
          </div>

          <div class="space-y-4 relative z-10 text-sm">
            <div
              class="flex justify-between items-center text-base font-bold text-text-muted"
            >
              <span>Total en Bolívares</span>
              <span class="font-mono text-text-base">
                Bs. {totalInstrumentosPagoBs.toLocaleString("de-DE", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            </div>

            {#if hasBankIncome}
              <div
                class="flex justify-between items-center text-xs font-bold text-cyan-600 dark:text-cyan-400"
                transition:slide
              >
                <span class="flex items-center gap-1.5">
                  <Landmark size={14} />
                  Movimiento en Banco
                </span>
                <span
                  class="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-[10px] font-black uppercase"
                >
                  Ingreso (COB)
                </span>
              </div>
            {/if}

            {#if hasCashIncome}
              <div
                class="flex justify-between items-center text-xs font-bold text-blue-600 dark:text-blue-400"
                transition:slide
              >
                <span class="flex items-center gap-1.5">
                  <Banknote size={14} />
                  Movimiento en Caja
                </span>
                <span
                  class="px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-500/30 text-[10px] font-black uppercase"
                >
                  Ingreso (COB)
                </span>
              </div>
            {/if}
          </div>

          <div
            class="pt-6 border-t border-border-subtle flex flex-col gap-2 relative z-10"
          >
            <div class="flex justify-between items-end">
              <div>
                <span
                  class="text-[10px] font-black uppercase tracking-[0.2em] text-brand-400/60 block mb-2"
                  >Total Anticipo a Favor (USD)</span
                >
                <div
                  class="text-5xl font-black drop-shadow-[0_4px_12px_rgba(var(--brand-rgb),0.3)] tracking-tight leading-none text-brand-400"
                >
                  $ {totalInstrumentosPago.toLocaleString("de-DE", {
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
                type="button"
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
                Agrega transferencia, depósito, cheque, efectivo o tarjeta para registrar el anticipo.
              </p>
              <button
                type="button"
                onclick={addFormaPago}
                class="bg-brand-600 hover:bg-brand-500 text-white px-4 py-2 rounded-xl text-xs font-black transition-all shadow-md cursor-pointer"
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
                    type="button"
                    onclick={() => removeFormaPago(index)}
                    class="absolute top-4 right-4 text-text-muted hover:text-red-400 p-1.5 rounded-lg hover:bg-white/5 transition-all cursor-pointer"
                    title="Eliminar"
                  >
                    <Trash2 size={14} />
                  </button>

                  <div class="space-y-3 text-xs pr-6">
                    <div class="flex items-center gap-2">
                      <span
                        class="text-[10px] font-black uppercase px-2 py-0.5 rounded-md {isBankForma(fp.forma_pag)
                          ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400'
                          : 'bg-blue-500/15 text-blue-600 dark:text-blue-400'}"
                      >
                        {isBankForma(fp.forma_pag)
                          ? "Ingreso en Banco (COB)"
                          : "Ingreso en Caja (COB)"}
                      </span>
                    </div>

                    <!-- Tipo Instrumento -->
                    <div>
                      <span
                        class="text-[9px] text-text-muted font-bold block mb-1 uppercase"
                        >Forma de Pago</span
                      >
                      <Combobox
                        options={[
                          { value: "TE", label: "Transferencia Bancaria" },
                          { value: "DP", label: "Depósito Bancario" },
                          { value: "CH", label: "Cheque" },
                          { value: "EF", label: "Efectivo" },
                          { value: "TJ", label: "Tarjeta de Débito/Crédito" },
                        ]}
                        bind:value={fp.forma_pag}
                        clearable={false}
                        searchable={false}
                        class="w-full"
                        onchange={() => handleFormaPagChange(index)}
                      />
                    </div>

                    <!-- Caja (EF o TJ) -->
                    {#if fp.forma_pag === "EF" || fp.forma_pag === "TJ"}
                      <div>
                        <span
                          class="text-[9px] text-text-muted font-bold block mb-1 uppercase"
                          >Caja Destino</span
                        >
                        <Combobox
                          options={(data.cajas || []).map((c: any) => ({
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
                    {#if isBankForma(fp.forma_pag)}
                      <div class="space-y-3">
                        <div>
                          <span
                            class="text-[9px] text-text-muted font-bold block mb-1 uppercase"
                            >Banco Emisor</span
                          >
                          <Combobox
                            options={(data.bancos || []).map((b: any) => ({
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
                            options={(data.cuentasBancarias || []).map((cb: any) => ({
                              value: cb.cod_cta,
                              label: `${String(cb.cod_cta || "").trim()} - ${cb.descrip} (${cb.co_mone})`,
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
                          options={(data.tarjetasCredito || []).map((t: any) => ({
                            value: t.co_tar,
                            label: t.tar_des,
                          }))}
                          bind:value={fp.co_tar}
                          clearable={false}
                          class="w-full"
                        />
                      </div>
                    {/if}

                    <!-- Referencia / Fecha -->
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
                        <span class="text-[10px] text-brand-400 font-bold">
                          {getRowCurrency(fp) === "BS"
                            ? `Equiv: $ ${(fp.mont_doc || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            : `Equiv: Bs. ${(fp.mont_doc_bs || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                        </span>
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={getRowCurrency(fp) === "BS"
                          ? round2(fp.mont_doc_bs || 0)
                          : round2(fp.mont_doc || 0)}
                        oninput={(e) =>
                          handleAmountChange(
                            index,
                            Number(e.currentTarget.value),
                          )}
                        class="w-full h-12 px-4 bg-surface-soft border border-border-subtle rounded-xl focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 outline-none transition-all font-black text-sm text-text-base text-right font-mono"
                      />
                    </div>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </div>

        <!-- BOTONES DE ACCIÓN (Copia fiel de Cobros) -->
        {#if selectedClient}
          <div class="pt-6 space-y-4 relative z-10">
            <button
              type="button"
              disabled={formasPago.length === 0 ||
                totalInstrumentosPagoBs <= 0.01 ||
                saving}
              onclick={saveAnticipo}
              class="w-full h-20 bg-brand-600 hover:bg-brand-500 text-white rounded-[24px] font-black text-xl uppercase tracking-[0.2em] shadow-[0_20px_40px_-10px_rgba(var(--brand-rgb),0.3)] active:scale-[0.97] transition-all flex items-center justify-center gap-4 disabled:opacity-50 disabled:grayscale group cursor-pointer border-none"
            >
              {#if saving}
                <RefreshCw size={28} class="animate-spin text-brand-400/40" />
                <span class="animate-pulse">Procesando Anticipo...</span>
              {:else}
                <div
                  class="bg-surface-strong/50 p-2.5 rounded-xl group-hover:scale-110 transition-transform"
                >
                  <Check size={28} />
                </div>
                <span>Guardar Anticipo</span>
              {/if}
            </button>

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

<!-- MODAL BUSCAR CLIENTE (Mismo estándar de Importar Factura en Cobros) -->
{#if showClientModal}
  <div
    class="fixed inset-0 bg-black/80 backdrop-blur-md z-[100] flex items-center justify-center p-4 md:p-6"
    transition:fade={{ duration: 150 }}
    role="dialog"
    aria-modal="true"
    aria-label="Buscar Cliente"
  >
    <div
      class="w-full max-w-2xl bg-surface-base border border-border-subtle rounded-[32px] shadow-2xl overflow-hidden flex flex-col max-h-[85vh] relative z-10 animate-in zoom-in-95 duration-200"
    >
      <div
        class="p-8 border-b border-border-subtle flex justify-between items-center bg-surface-soft/50"
      >
        <div>
          <h2 class="text-2xl font-black tracking-tight text-text-base">
            Seleccionar Cliente
          </h2>
          <p class="text-text-muted text-sm">
            Buscar cliente para registrar anticipo (AJNM)
          </p>
        </div>
        <button
          type="button"
          onclick={() => (showClientModal = false)}
          class="p-2 hover:bg-surface-strong rounded-full transition-colors cursor-pointer"
          aria-label="Cerrar modal"
        >
          <X size={24} />
        </button>
      </div>

      <div class="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar">
        <SearchBar
          bind:value={clientSearch}
          isSearching={searchingClients}
          oninput={handleClientSearchInput}
          onsubmit={searchClients}
          onclear={() => {
            clientSearch = "";
            searchClients();
          }}
          placeholder="Buscar por código, cédula/RIF o nombre de cliente..."
        />

        <div class="space-y-3">
          {#if clientResults.length > 0}
            <div
              class="space-y-3 max-h-[50vh] overflow-y-auto pr-1 custom-scrollbar"
            >
              {#each clientResults as c}
                <button
                  type="button"
                  onclick={() => selectClient(c)}
                  class="w-full text-left p-4 rounded-2xl bg-surface-soft/50 hover:bg-brand-500/10 border border-border-subtle hover:border-brand-500/40 transition-all flex items-center justify-between gap-4 cursor-pointer group"
                >
                  <div class="min-w-0">
                    <div class="font-bold text-text-base truncate group-hover:text-brand-500 transition-colors">
                      {c.cli_des || c.descripcion}
                    </div>
                    <div class="text-xs text-text-muted font-mono mt-0.5">
                      {c.co_cli}{c.rif ? ` • ${c.rif}` : ""}
                    </div>
                  </div>
                  <ArrowRight
                    size={16}
                    class="text-text-muted group-hover:text-brand-500 shrink-0 transition-colors"
                  />
                </button>
              {/each}
            </div>
          {:else if clientSearch.trim() !== "" && !searchingClients}
            <div
              class="p-8 text-center text-sm text-text-muted bg-white/[0.01] rounded-2xl border border-dashed border-border-subtle"
            >
              No se encontraron clientes que coincidan con la búsqueda.
            </div>
          {:else if !searchingClients}
            <div
              class="p-8 text-center text-sm text-text-muted bg-white/[0.01] rounded-2xl border border-dashed border-border-subtle"
            >
              Introduce un término de búsqueda para localizar un cliente.
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}
