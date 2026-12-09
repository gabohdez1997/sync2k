<!-- src/routes/dashboard/cash/advances/history/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto, invalidateAll } from "$app/navigation";
  import { enhance } from "$app/forms";
  import { toast } from "svelte-sonner";
  import {
    Coins,
    Wallet,
    Plus,
    ChevronLeft,
    ChevronRight,
    Store,
    Landmark,
    Banknote,
    Eye,
    Pen,
    Ban,
    Trash2,
    Lock,
    Check,
    Loader2,
    X,
    CreditCard,
  } from "lucide-svelte";
  import SearchBar from "$lib/components/ui/SearchBar.svelte";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";

  let { data } = $props();

  let selectedBranch = $state(data.selectedBranchId);
  let searchInput = $state(data.filters?.search || "");
  let selectedEstado = $state(data.filters?.estado || "disponibles");
  let filterFecD = $state(data.filters?.fec_d || "");
  let filterFecH = $state(data.filters?.fec_h || "");

  let showVoidModal = $state(false);
  let advanceToVoid = $state<any>(null);
  let voidPassword = $state("");
  let isVoiding = $state(false);

  let showDeleteModal = $state(false);
  let advanceToDelete = $state<any>(null);
  let deletePassword = $state("");
  let isDeleting = $state(false);

  // Estado Modal Editar Anticipo
  let showEditModal = $state(false);
  let isLoadingEdit = $state(false);
  let isSavingEdit = $state(false);
  let editError = $state("");
  let editTarget = $state<any>(null);
  let editCobNum = $state("");
  let editNroAjnm = $state("");
  let editCoCli = $state("");
  let editCliDes = $state("");
  let editCoVen = $state("");
  let editFecha = $state("");
  let editTasa = $state(1);
  let editDescrip = $state("");
  let editFormasPago = $state<any[]>([]);

  // Catálogos cacheados por sucursal para edición
  let catalogsBranchId = $state("");
  let editCajas = $state<any[]>([]);
  let editCuentas = $state<any[]>([]);
  let editBancos = $state<any[]>([]);
  let editTarjetas = $state<any[]>([]);

  const FORMA_PAGO_OPTIONS = [
    { value: "TE", label: "Transferencia Bancaria" },
    { value: "DP", label: "Depósito Bancario" },
    { value: "EF", label: "Efectivo (Caja)" },
    { value: "TJ", label: "Tarjeta Débito / Crédito" },
    { value: "CH", label: "Cheque" },
  ];

  function isEditableAdvance(adv: any): boolean {
    if (!data.canEdit || !adv || adv.anulado || !hasCobroOrigin(adv)) return false;
    if (adv.is_direct_advance === false) return false;
    const total = Number(adv.total_neto || 0);
    const saldo = Number(adv.saldo || 0);
    return total > 0 && Math.abs(saldo - total) <= 0.01;
  }

  function isBankMethod(fp: string): boolean {
    return ["TE", "DP", "CH", "TP"].includes((fp || "").trim().toUpperCase());
  }

  function getEditRowCurrency(row: any): "BS" | "USD" {
    if (isBankMethod(row?.forma_pag)) {
      const cta = editCuentas.find(
        (c: any) => String(c.cod_cta || "").trim() === String(row.cod_cta || "").trim(),
      );
      if (cta) {
        const m = String(cta.co_mone || "").trim().toUpperCase();
        return m === "BS" || m === "VES" ? "BS" : "USD";
      }
      return "USD";
    }
    const caja = editCajas.find(
      (c: any) => String(c.cod_caja || "").trim() === String(row.cod_caja || "").trim(),
    );
    if (caja) {
      const m = String(caja.co_mone || "").trim().toUpperCase();
      return m === "BS" || m === "VES" ? "BS" : "USD";
    }
    return "USD";
  }

  let editTotalBs = $derived(
    editFormasPago.reduce((acc, fp) => {
      const isBs = getEditRowCurrency(fp) === "BS";
      const valBs = isBs
        ? Number(fp.mont_doc_bs || 0)
        : Number(fp.mont_doc || 0) * (Number(editTasa) || 1);
      return acc + (Number.isFinite(valBs) ? valBs : 0);
    }, 0),
  );

  let editTotalUsd = $derived(
    Number(editTasa) > 0 ? editTotalBs / Number(editTasa) : 0,
  );

  async function ensureEditCatalogs(branchId: string) {
    if (catalogsBranchId === branchId && (editCuentas.length > 0 || editCajas.length > 0)) {
      return;
    }
    const loadCat = async (name: string) => {
      try {
        const res = await fetch(`/api/agent/catalogos/${name}?branch_id=${encodeURIComponent(branchId)}`);
        const j = await res.json().catch(() => ({}));
        return res.ok && j.success !== false ? j.data || [] : [];
      } catch {
        return [];
      }
    };
    const [cajas, cuentas, bancos, tarjetas] = await Promise.all([
      loadCat("cajas"),
      loadCat("cuentas_bancarias"),
      loadCat("bancos"),
      loadCat("tarjetas_credito"),
    ]);
    editCajas = cajas;
    editCuentas = cuentas;
    editBancos = bancos;
    editTarjetas = tarjetas;
    catalogsBranchId = branchId;
  }

  async function openEditModal(adv: any) {
    if (!isEditableAdvance(adv)) return;
    editTarget = adv;
    editCobNum = String(adv.nro_orig || "").trim();
    editNroAjnm = String(adv.nro_doc || "").trim();
    editCoCli = String(adv.co_cli || "").trim();
    editCliDes = String(adv.cli_des || adv.co_cli || "").trim();
    editError = "";
    showEditModal = true;
    isLoadingEdit = true;

    try {
      await ensureEditCatalogs(selectedBranch);
      const res = await fetch(
        `/api/agent/payments/${encodeURIComponent(editCobNum)}?branch_id=${encodeURIComponent(selectedBranch)}`,
      );
      const resJson = await res.json().catch(() => ({}));
      if (!res.ok || !resJson.success || !resJson.data) {
        throw new Error(resJson.error || resJson.message || "No se pudo cargar el detalle del anticipo.");
      }

      const cob = Array.isArray(resJson.data) ? resJson.data[0] : resJson.data;
      editCoCli = String(cob.co_cli || adv.co_cli || "").trim();
      editCoVen = String(cob.co_ven || "").trim();
      editTasa = Number(cob.tasa || adv.tasa || 1) || 1;
      editFecha = cob.fecha
        ? new Date(cob.fecha).toISOString().split("T")[0]
        : new Date().toISOString().split("T")[0];
      editDescrip = String(cob.descrip || adv.observa || "").trim();

      const rawFps = Array.isArray(cob.formas_pago) ? cob.formas_pago : [];
      editFormasPago = rawFps.length > 0
        ? rawFps.map((tp: any) => {
            const rawMethod = String(tp.forma_pag || "TE").trim().toUpperCase();
            const forma_pag = rawMethod === "TP" ? "TE" : rawMethod;
            const montDocBs = Number(tp.mont_doc || 0);
            const montDocUsd = editTasa > 0 ? Number((montDocBs / editTasa).toFixed(2)) : montDocBs;
            return {
              forma_pag,
              cod_cta: String(tp.cod_cta || "").trim(),
              cod_caja: String(tp.cod_caja || "").trim(),
              co_ban: String(tp.co_ban || "").trim(),
              co_tar: String(tp.co_tar || "").trim(),
              num_doc: String(tp.num_doc || "").trim(),
              fecha_che: tp.fecha_che
                ? new Date(tp.fecha_che).toISOString().split("T")[0]
                : editFecha,
              mont_doc: montDocUsd,
              mont_doc_bs: Number(montDocBs.toFixed(2)),
            };
          })
        : [
            {
              forma_pag: "TE",
              cod_cta: editCuentas[0]?.cod_cta?.trim() || "",
              cod_caja: "",
              co_ban: editCuentas[0]?.co_ban?.trim() || "",
              co_tar: "",
              num_doc: "",
              fecha_che: editFecha,
              mont_doc: Number(adv.total_usd || 0),
              mont_doc_bs: Number(adv.total_neto || 0),
            },
          ];
    } catch (e: any) {
      editError = e?.message || "Error al cargar el anticipo para edición.";
      toast.error(editError);
    } finally {
      isLoadingEdit = false;
    }
  }

  function addEditFormaPago() {
    editFormasPago = [
      ...editFormasPago,
      {
        forma_pag: "TE",
        cod_cta: editCuentas[0]?.cod_cta?.trim() || "",
        cod_caja: "",
        co_ban: editCuentas[0]?.co_ban?.trim() || "",
        co_tar: "",
        num_doc: "",
        fecha_che: editFecha || new Date().toISOString().split("T")[0],
        mont_doc: 0,
        mont_doc_bs: 0,
      },
    ];
  }

  function removeEditFormaPago(idx: number) {
    if (editFormasPago.length <= 1) return;
    editFormasPago = editFormasPago.filter((_, i) => i !== idx);
  }

  function handleEditFormaChange(idx: number) {
    const row = editFormasPago[idx];
    if (!row) return;
    if (isBankMethod(row.forma_pag)) {
      row.cod_caja = "";
      row.co_tar = "";
      if (!row.cod_cta && editCuentas.length > 0) {
        row.cod_cta = String(editCuentas[0].cod_cta || "").trim();
        row.co_ban = String(editCuentas[0].co_ban || "").trim();
      }
    } else {
      row.cod_cta = "";
      if (!row.cod_caja && editCajas.length > 0) {
        row.cod_caja = String(editCajas[0].cod_caja || "").trim();
      }
      if (row.forma_pag !== "TJ") {
        row.co_tar = "";
        row.co_ban = "";
      }
    }
    editFormasPago = [...editFormasPago];
  }

  function handleEditCuentaChange(idx: number) {
    const row = editFormasPago[idx];
    if (!row) return;
    const cta = editCuentas.find(
      (c: any) => String(c.cod_cta || "").trim() === String(row.cod_cta || "").trim(),
    );
    if (cta?.co_ban) {
      row.co_ban = String(cta.co_ban).trim();
    }
    editFormasPago = [...editFormasPago];
  }

  async function saveEditAdvance() {
    if (!editCobNum) return;
    const tasaNum = Number(editTasa || 0);
    if (tasaNum <= 0) {
      toast.error("La tasa debe ser mayor a 0.");
      return;
    }

    const formas_pago_cleaned: any[] = [];
    for (let i = 0; i < editFormasPago.length; i++) {
      const fp = editFormasPago[i];
      const isBs = getEditRowCurrency(fp) === "BS";
      const montDocBs = isBs
        ? Math.round(Number(fp.mont_doc_bs || 0) * 100) / 100
        : Math.round(Number(fp.mont_doc || 0) * tasaNum * 100) / 100;

      if (montDocBs <= 0) {
        toast.error(`El instrumento #${i + 1} debe tener un monto mayor a 0.`);
        return;
      }
      if (isBankMethod(fp.forma_pag)) {
        if (!fp.cod_cta) {
          toast.error(`Seleccione una cuenta bancaria destino en el instrumento #${i + 1}.`);
          return;
        }
        if (!String(fp.num_doc || "").trim()) {
          toast.error(`Ingrese el número de referencia en el instrumento #${i + 1}.`);
          return;
        }
      } else {
        if (!fp.cod_caja) {
          toast.error(`Seleccione una caja en el instrumento #${i + 1}.`);
          return;
        }
      }

      formas_pago_cleaned.push({
        forma_pag: fp.forma_pag,
        cod_caja: isBankMethod(fp.forma_pag) ? null : (fp.cod_caja || null),
        cod_cta: isBankMethod(fp.forma_pag) ? (fp.cod_cta || null) : null,
        co_ban: fp.co_ban || null,
        co_tar: fp.forma_pag === "TJ" ? (fp.co_tar || null) : null,
        num_doc: fp.num_doc ? String(fp.num_doc).trim() : null,
        mont_doc: montDocBs,
        fecha_che: fp.fecha_che || editFecha || null,
      });
    }

    if (formas_pago_cleaned.length === 0) {
      toast.error("Debe agregar al menos un instrumento de pago.");
      return;
    }

    isSavingEdit = true;
    try {
      const res = await fetch(
        `/api/agent/payments/${encodeURIComponent(editCobNum)}?branch_id=${encodeURIComponent(selectedBranch)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            is_advance: true,
            nro_ajnm: editNroAjnm,
            co_cli: editCoCli,
            co_ven: editCoVen || undefined,
            co_mone: "USD",
            fecha: editFecha,
            tasa: tasaNum,
            descrip: editDescrip,
            renglones: [],
            formas_pago: formas_pago_cleaned,
          }),
        },
      );
      const resJson = await res.json().catch(() => ({}));
      if (res.ok && resJson.success) {
        toast.success(`Anticipo ${editNroAjnm} (Cobro ${editCobNum}) actualizado correctamente.`);
        showEditModal = false;
        await invalidateAll();
      } else {
        toast.error(resJson.error || resJson.message || "Error al actualizar el anticipo.");
      }
    } catch (e: any) {
      toast.error(`Error de red: ${e?.message || "No se pudo conectar"}`);
    } finally {
      isSavingEdit = false;
    }
  }

  function openVoidModal(adv: any) {
    advanceToVoid = adv;
    voidPassword = "";
    showVoidModal = true;
  }

  function openDeleteModal(adv: any) {
    advanceToDelete = adv;
    deletePassword = "";
    showDeleteModal = true;
  }

  function hasCobroOrigin(adv: any): boolean {
    const nroOrig = String(adv?.nro_orig || "").trim();
    if (!nroOrig) return false;
    const docOrig = String(adv?.doc_orig || "").trim().toUpperCase();
    return docOrig === "" || ["COBRO", "COB", "COBR"].includes(docOrig);
  }

  $effect(() => {
    selectedBranch = data.selectedBranchId;
    searchInput =
      data.filters?.search || $page.url.searchParams.get("search") || "";
    selectedEstado =
      data.filters?.estado ||
      $page.url.searchParams.get("estado") ||
      "disponibles";
    filterFecD =
      data.filters?.fec_d || $page.url.searchParams.get("fec_d") || "";
    filterFecH =
      data.filters?.fec_h || $page.url.searchParams.get("fec_h") || "";
  });

  function applyFilters(pageNumber = 1) {
    const qParams = new URLSearchParams();
    qParams.set("branch_id", selectedBranch);
    qParams.set("page", String(pageNumber));
    qParams.set("estado", selectedEstado);
    if (searchInput) qParams.set("search", searchInput);
    if (filterFecD) qParams.set("fec_d", filterFecD);
    if (filterFecH) qParams.set("fec_h", filterFecH);

    goto(`?${qParams.toString()}`);
  }

  function clearFilters() {
    searchInput = "";
    selectedEstado = "disponibles";
    filterFecD = "";
    filterFecH = "";
    applyFilters(1);
  }
</script>

<div
  class="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700 pb-20"
>
  <PageHeader title="Historial de Anticipos" icon={Coins}>
    {#snippet actions()}
      <a
        href="/dashboard/cash/payments?branch_id={selectedBranch}"
        class="header-btn-secondary"
      >
        <Wallet size={16} class="text-brand-400" />
        Ir a Cobros
      </a>

      {#if data.canCreate}
        <a
          href="/dashboard/cash/advances?branch_id={selectedBranch}"
          class="header-btn-primary"
        >
          <Plus size={16} />
          Nuevo Anticipo
        </a>
      {/if}
    {/snippet}
  </PageHeader>

  <!-- FILTROS (Mismo estándar de Historial de Cobros) -->
  <div
    class="glass p-4 rounded-3xl border border-border-subtle shadow-2xl space-y-4 mb-6 w-full relative z-20"
  >
    <div class="grid grid-cols-1 md:grid-cols-4 gap-4 items-center">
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

      <div
        class="w-full {!(data.branches && data.branches.length > 1) ? 'md:col-span-2' : ''}"
      >
        <SearchBar
          bind:value={searchInput}
          isSearching={false}
          onsubmit={() => applyFilters(1)}
          onclear={() => {
            searchInput = "";
            applyFilters(1);
          }}
          placeholder="Buscar por cliente, RIF, AJNM o cobro..."
          className="w-full h-12"
        />
      </div>

      <div class="w-full">
        <input
          type="date"
          bind:value={filterFecD}
          onchange={() => applyFilters(1)}
          placeholder="Desde"
          class="w-full h-12 px-4 bg-surface-soft border border-border-subtle rounded-2xl text-xs font-bold text-text-base focus:border-brand-500 outline-none transition-all"
          title="Fecha Anticipo Desde"
        />
      </div>

      <div class="w-full">
        <input
          type="date"
          bind:value={filterFecH}
          onchange={() => applyFilters(1)}
          placeholder="Hasta"
          class="w-full h-12 px-4 bg-surface-soft border border-border-subtle rounded-2xl text-xs font-bold text-text-base focus:border-brand-500 outline-none transition-all"
          title="Fecha Anticipo Hasta"
        />
      </div>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="filter-tabs overflow-x-auto">
        {#each [
          { id: "disponibles", label: "Disponibles" },
          { id: "aplicados", label: "Aplicados" },
          { id: "anulados", label: "Anulados" },
          { id: "todos", label: "Todos" },
        ] as st}
          <button
            type="button"
            onclick={() => {
              selectedEstado = st.id;
              applyFilters(1);
            }}
            class="filter-tab {selectedEstado === st.id
              ? 'filter-tab-active'
              : 'filter-tab-inactive'}"
          >
            {st.label}
          </button>
        {/each}
      </div>

      {#if searchInput || filterFecD || filterFecH || selectedEstado !== "disponibles"}
        <button
          type="button"
          onclick={clearFilters}
          class="text-xs font-bold text-brand-500 hover:underline cursor-pointer"
        >
          Limpiar filtros
        </button>
      {/if}
    </div>
  </div>

  <!-- TABLA DE ANTICIPOS (Mismo estándar de Historial de Cobros) -->
  {#if data.error}
    <ConnectionErrorCard error={data.error} onRetry={() => applyFilters(1)} />
  {:else if data.advances && data.advances.length > 0}
    <div class="glass rounded-[32px] border border-white/5 overflow-hidden">
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr
              class="border-b border-white/5 bg-white/[0.02] text-text-muted text-xs font-bold uppercase tracking-wider"
            >
              <th class="px-6 py-5">Fecha</th>
              <th class="px-6 py-5">Nro. AJNM</th>
              <th class="px-6 py-5">Cobro / Banco / Caja</th>
              <th class="px-6 py-5">Cliente</th>
              <th class="px-6 py-5 text-right">Monto Original</th>
              <th class="px-6 py-5 text-right">Saldo Disponible</th>
              {#if data.canSeeOthers}
                <th class="px-6 py-5 text-center">Cajero</th>
              {/if}
              <th class="px-6 py-5">Estado</th>
              <th class="px-6 py-5 text-center">Acciones</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-white/5 text-sm text-text-base">
            {#each data.advances as a}
              {@const disponible = !a.anulado && Number(a.saldo || 0) > 0.01}
              {@const dtRef = a.fe_us_in || a.fec_emis}
              {@const fromCobro = hasCobroOrigin(a)}
              <tr class="hover:bg-white/[0.02] transition-colors group">
                <td class="px-6 py-5 whitespace-nowrap">
                  <div class="font-bold text-text-base">
                    {new Date(dtRef).toLocaleDateString("es-VE")}
                  </div>
                  <div class="text-xs text-text-muted/60 mt-0.5">
                    {new Date(dtRef).toLocaleTimeString("es-VE", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </div>
                </td>
                <td class="px-6 py-5">
                  <span
                    class="px-2.5 py-1 rounded-lg bg-surface-soft border border-border-subtle text-xs font-black text-brand-500 group-hover:bg-brand-500 group-hover:border-brand-500 group-hover:text-white transition-all inline-block"
                  >
                    {a.nro_doc}
                  </span>
                </td>
                <td class="px-6 py-5">
                  <div class="flex flex-col gap-1.5 items-start">
                    {#if a.nro_orig}
                      <span
                        class="px-2.5 py-1 rounded-lg bg-surface-soft border border-border-subtle text-xs font-black text-text-base inline-block font-mono"
                      >
                        {a.doc_orig || "COB"} {a.nro_orig}
                      </span>
                    {/if}
                    {#if a.mov_num_b}
                      <span
                        class="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 inline-flex items-center gap-1"
                      >
                        <Landmark size={10} />
                        Banco {a.mov_num_b}{a.cod_cta ? ` (${a.cod_cta})` : ""}
                      </span>
                    {/if}
                    {#if a.mov_num_c}
                      <span
                        class="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-600 dark:text-blue-400 inline-flex items-center gap-1"
                      >
                        <Banknote size={10} />
                        Caja {a.mov_num_c}{a.cod_caja ? ` (${a.cod_caja})` : ""}
                      </span>
                    {/if}
                  </div>
                </td>
                <td class="px-6 py-5 max-w-xs">
                  <div class="font-bold truncate">{a.cli_des || a.co_cli}</div>
                  <div class="text-xs text-text-muted/60 mt-0.5">
                    {a.co_cli}{a.rif ? ` • ${a.rif}` : ""}
                  </div>
                </td>
                <td class="px-6 py-5 text-right font-bold">
                  <div class="text-base text-text-base">
                    <span class="text-text-muted text-xs font-medium mr-1">USD</span>
                    {Number(a.total_usd || 0).toLocaleString("de-DE", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                  <div class="text-xs text-text-muted/60 mt-0.5">
                    <span>Bs. </span>
                    {Number(a.total_neto || 0).toLocaleString("de-DE", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                </td>
                <td class="px-6 py-5 text-right font-bold">
                  <div
                    class="text-base {disponible ? 'text-emerald-500' : 'text-text-muted'}"
                  >
                    <span class="text-text-muted text-xs font-medium mr-1">USD</span>
                    {Number(a.saldo_usd || 0).toLocaleString("de-DE", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                  <div class="text-xs text-text-muted/60 mt-0.5">
                    <span>Bs. </span>
                    {Number(a.saldo || 0).toLocaleString("de-DE", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                </td>
                {#if data.canSeeOthers}
                  <td class="px-6 py-5 text-center">
                    <div class="relative group/tooltip inline-block">
                      <span
                        class="px-3 py-1 rounded-full bg-blue-500/10 text-blue-500 border border-blue-500/20 text-xs font-bold uppercase tracking-wider cursor-help"
                      >
                        {a.co_us_in || "---"}
                      </span>
                      <div
                        class="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/tooltip:block bg-surface-raised border border-border-subtle px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider text-text-base whitespace-nowrap shadow-2xl z-30 pointer-events-none transition-all"
                      >
                        {String(a.cashier_name || a.co_us_in || "---").toUpperCase()}
                        <div
                          class="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-border-subtle"
                        ></div>
                      </div>
                    </div>
                  </td>
                {/if}
                <td class="px-6 py-5">
                  {#if a.anulado}
                    <span
                      class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-red-500/10 text-red-400 border border-red-500/20"
                    >
                      Anulado
                    </span>
                  {:else if disponible}
                    <span
                      class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-green-500/10 text-green-400 border border-green-500/20"
                    >
                      Disponible
                    </span>
                  {:else}
                    <span
                      class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-surface-soft text-text-muted border border-border-subtle"
                    >
                      Aplicado
                    </span>
                  {/if}
                </td>
                <td class="px-6 py-5">
                  <div class="flex items-center justify-center gap-2">
                    {#if disponible}
                      <a
                        href="/dashboard/cash/payments?branch_id={selectedBranch}&co_cli={encodeURIComponent(a.co_cli)}"
                        class="p-2 text-text-muted hover:text-emerald-500 hover:bg-emerald-500/10 rounded-xl transition-all"
                        title="Aplicar anticipo en Cobros"
                      >
                        <Wallet size={18} />
                      </a>
                    {/if}
                    {#if fromCobro}
                      <a
                        href="/dashboard/cash/payments/history?branch_id={selectedBranch}&search={encodeURIComponent(a.nro_orig)}"
                        class="p-2 text-text-muted hover:text-brand-500 hover:bg-brand-500/10 rounded-xl transition-all"
                        title="Ver cobro origen"
                      >
                        <Eye size={18} />
                      </a>
                      {#if isEditableAdvance(a)}
                        <button
                          type="button"
                          onclick={() => openEditModal(a)}
                          class="p-2 text-text-muted hover:text-blue-500 hover:bg-blue-500/10 rounded-xl transition-all cursor-pointer"
                          title="Editar Anticipo"
                        >
                          <Pen size={18} />
                        </button>
                      {/if}
                      {#if data.canVoid && !a.anulado}
                        <button
                          type="button"
                          onclick={() => openVoidModal(a)}
                          class="p-2 text-text-muted hover:text-amber-500 hover:bg-amber-500/10 rounded-xl transition-all cursor-pointer"
                          title="Anular Anticipo"
                        >
                          <Ban size={18} />
                        </button>
                      {/if}
                      {#if data.canDelete}
                        <button
                          type="button"
                          onclick={() => openDeleteModal(a)}
                          class="p-2 text-text-muted hover:text-red-500 hover:bg-red-500/10 rounded-xl transition-all cursor-pointer"
                          title="Eliminar Anticipo Permanentemente"
                        >
                          <Trash2 size={18} />
                        </button>
                      {/if}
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
          <p
            class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted"
          >
            Página <span class="text-text-base">{data.pagination.page}</span> de
            <span class="text-text-base">{data.pagination.totalPages}</span> (Total: {data.pagination.total})
          </p>

          <div class="flex items-center gap-2">
            <button
              disabled={data.pagination.page === 1}
              onclick={() => applyFilters(data.pagination.page - 1)}
              class="h-10 w-10 flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-all border border-white/5 text-text-muted cursor-pointer"
              aria-label="Página anterior"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              disabled={data.pagination.page === data.pagination.totalPages}
              onclick={() => applyFilters(data.pagination.page + 1)}
              class="h-10 w-10 flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-all border border-white/5 text-text-muted cursor-pointer"
              aria-label="Página siguiente"
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </div>
      {/if}
    </div>
  {:else if !data.error}
    <div
      class="glass p-12 rounded-[40px] border border-white/5 flex flex-col items-center justify-center text-center space-y-4 min-h-[400px]"
    >
      <div
        class="h-20 w-20 rounded-3xl bg-white/5 flex items-center justify-center text-text-muted/20"
      >
        <Coins size={48} />
      </div>
      <h2 class="text-2xl font-bold text-text-muted">Sin anticipos registrados</h2>
      <p class="text-text-muted/60 max-w-sm">
        No se encontraron anticipos AJNM con los filtros aplicados. Intenta modificarlos o registra uno nuevo.
      </p>
      <button
        type="button"
        onclick={clearFilters}
        class="mt-2 text-brand-500 hover:underline text-sm font-bold cursor-pointer"
      >
        Limpiar filtros
      </button>
    </div>
  {/if}
</div>

<!-- MODAL DE CONFIRMACIÓN DE ANULACIÓN -->
{#if showVoidModal && advanceToVoid}
  <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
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
          <h2 class="text-2xl font-black tracking-tight text-text-base">
            Confirmar Anulación
          </h2>
          <p class="text-text-muted text-sm px-2">
            ¿Estás seguro de que deseas anular el anticipo
            <span class="text-text-base font-bold font-mono">{advanceToVoid.nro_doc}</span>
            (Cobro <span class="text-text-base font-bold font-mono">{advanceToVoid.nro_orig}</span>)?
            Esta acción anulará el documento AJNM y su movimiento en Banco/Caja en Profit Plus.
          </p>
        </div>

        <div
          class="bg-surface-soft p-4 rounded-2xl border border-border-subtle text-left space-y-1 text-xs text-text-muted"
        >
          <p>
            <span class="font-bold text-text-base">Cliente:</span>
            {advanceToVoid.cli_des || advanceToVoid.co_cli}
          </p>
          <p>
            <span class="font-bold text-text-base">Fecha:</span>
            {new Date(advanceToVoid.fe_us_in || advanceToVoid.fec_emis).toLocaleDateString("es-VE")}
          </p>
          <p>
            <span class="font-bold text-text-base">Monto:</span>
            USD {Number(advanceToVoid.total_usd || 0).toLocaleString("de-DE", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
            (Bs. {Number(advanceToVoid.total_neto || 0).toLocaleString("de-DE", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })})
          </p>
        </div>

        <form
          method="POST"
          action="?/voidAdvance"
          class="space-y-4 pt-2"
          use:enhance={() => {
            isVoiding = true;
            return async ({ result, update }) => {
              isVoiding = false;
              if (result.type === "success") {
                showVoidModal = false;
                toast.success((result as any).data?.message || "Anticipo anulado exitosamente");
                await update();
              } else if (result.type === "failure") {
                toast.error((result.data as any)?.message || "Error al anular el anticipo");
              } else if (result.type === "error") {
                toast.error((result.error as any)?.message || "Error inesperado al anular el anticipo");
              }
            };
          }}
        >
          <input type="hidden" name="cob_num" value={advanceToVoid.nro_orig} />
          <input type="hidden" name="nro_ajnm" value={advanceToVoid.nro_doc} />
          <input type="hidden" name="branch_id" value={data.selectedBranchId} />

          <div class="space-y-2 text-left">
            <label
              for="void-adv-pass"
              class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1"
            >
              Contraseña de Confirmación
            </label>
            <div class="relative">
              <Lock
                size={18}
                class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40"
              />
              <input
                type="password"
                id="void-adv-pass"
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
{#if showDeleteModal && advanceToDelete}
  <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
    <div
      class="absolute inset-0 bg-black/60 backdrop-blur-sm"
      onclick={() => !isDeleting && (showDeleteModal = false)}
      onkeydown={(e) => e.key === "Escape" && !isDeleting && (showDeleteModal = false)}
      role="button"
      tabindex="-1"
    ></div>

    <div
      class="bg-surface-raised w-full max-w-md rounded-[40px] border border-red-500/20 shadow-2xl relative z-10 overflow-hidden text-text-base"
    >
      <div class="p-8 text-center space-y-6">
        <div
          class="h-20 w-20 rounded-3xl bg-red-500/20 text-red-500 flex items-center justify-center mx-auto shadow-lg shadow-red-500/10"
        >
          <Trash2 size={40} />
        </div>

        <div class="space-y-2">
          <h2 class="text-2xl font-black tracking-tight text-text-base">
            Confirmar Eliminación
          </h2>
          <p class="text-text-muted text-sm px-4">
            ¿Estás seguro de que deseas eliminar permanentemente el anticipo
            <span class="text-text-base font-bold font-mono">{advanceToDelete.nro_doc}</span>
            (Cobro <span class="text-text-base font-bold font-mono">{advanceToDelete.nro_orig}</span>)?
            Esta acción eliminará el AJNM, el cobro y los movimientos bancarios/caja en Profit Plus.
          </p>
        </div>

        <div
          class="bg-surface-soft/60 rounded-2xl p-4 text-xs text-left space-y-1.5 border border-border-subtle"
        >
          <p>
            <span class="font-bold text-text-base">Cliente:</span>
            {advanceToDelete.cli_des || advanceToDelete.co_cli}
          </p>
          <p>
            <span class="font-bold text-text-base">Fecha:</span>
            {new Date(advanceToDelete.fe_us_in || advanceToDelete.fec_emis).toLocaleDateString("es-VE")}
          </p>
          <p>
            <span class="font-bold text-text-base">Monto:</span>
            USD {Number(advanceToDelete.total_usd || 0).toLocaleString("de-DE", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
            (Bs. {Number(advanceToDelete.total_neto || 0).toLocaleString("de-DE", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })})
          </p>
        </div>

        <form
          method="POST"
          action="?/deleteAdvance"
          class="space-y-4 pt-2"
          use:enhance={() => {
            isDeleting = true;
            return async ({ result, update }) => {
              isDeleting = false;
              if (result.type === "success") {
                showDeleteModal = false;
                toast.success((result as any).data?.message || "Anticipo eliminado exitosamente");
                await update();
              } else if (result.type === "failure") {
                toast.error((result.data as any)?.message || "Error al eliminar el anticipo");
              } else if (result.type === "error") {
                toast.error((result.error as any)?.message || "Error inesperado al eliminar el anticipo");
              }
            };
          }}
        >
          <input type="hidden" name="cob_num" value={advanceToDelete.nro_orig} />
          <input type="hidden" name="nro_ajnm" value={advanceToDelete.nro_doc} />
          <input type="hidden" name="branch_id" value={data.selectedBranchId} />

          <div class="space-y-2 text-left">
            <label
              for="delete-adv-pass"
              class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1"
            >
              Contraseña de Confirmación
            </label>
            <div class="relative">
              <Lock
                size={18}
                class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40"
              />
              <input
                type="password"
                id="delete-adv-pass"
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
                Eliminar Anticipo
              {/if}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
{/if}

<!-- MODAL EDITAR ANTICIPO -->
{#if showEditModal && editTarget}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-200"
  >
    <div
      class="bg-surface-raised border border-border-subtle rounded-[32px] w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
    >
      <!-- Header -->
      <div class="px-7 py-5 border-b border-border-subtle flex items-center justify-between gap-4">
        <div class="flex items-center gap-3.5 min-w-0">
          <div class="w-11 h-11 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-500 flex items-center justify-center shrink-0">
            <Pen size={20} />
          </div>
          <div class="min-w-0">
            <h3 class="text-lg font-black text-text-base truncate">
              Editar Anticipo <span class="text-brand-500 font-mono">{editNroAjnm}</span>
            </h3>
            <p class="text-xs text-text-muted truncate">
              Cobro {editCobNum} • {editCliDes}
            </p>
          </div>
        </div>
        <button
          type="button"
          onclick={() => (showEditModal = false)}
          disabled={isSavingEdit}
          class="p-2 rounded-xl text-text-muted hover:text-text-base hover:bg-surface-soft transition-all cursor-pointer"
          aria-label="Cerrar modal"
        >
          <X size={20} />
        </button>
      </div>

      <!-- Body -->
      <div class="p-7 overflow-y-auto space-y-6 flex-1">
        {#if isLoadingEdit}
          <div class="py-16 flex flex-col items-center justify-center gap-3 text-text-muted">
            <Loader2 size={32} class="animate-spin text-brand-500" />
            <p class="text-xs font-bold uppercase tracking-widest">Cargando detalle del anticipo...</p>
          </div>
        {:else if editError}
          <div class="p-5 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-500 text-sm font-medium">
            {editError}
          </div>
        {:else}
          <!-- Datos Generales -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                for="edit-adv-fecha"
                class="text-[10px] font-black uppercase tracking-widest text-text-muted block mb-1.5 ml-1"
              >
                Fecha del Anticipo
              </label>
              <input
                id="edit-adv-fecha"
                type="date"
                bind:value={editFecha}
                class="w-full h-11 px-4 bg-surface-soft border border-border-subtle rounded-2xl text-xs font-bold text-text-base focus:border-brand-500 outline-none transition-all"
              />
            </div>

            <div>
              <label
                for="edit-adv-tasa"
                class="text-[10px] font-black uppercase tracking-widest text-text-muted block mb-1.5 ml-1"
              >
                Tasa de Cambio (Bs / USD)
              </label>
              <input
                id="edit-adv-tasa"
                type="number"
                step="0.0001"
                min="0.0001"
                bind:value={editTasa}
                class="w-full h-11 px-4 bg-surface-soft border border-border-subtle rounded-2xl text-xs font-bold text-text-base focus:border-brand-500 outline-none transition-all text-right font-mono"
              />
            </div>
          </div>

          <div>
            <label
              for="edit-adv-descrip"
              class="text-[10px] font-black uppercase tracking-widest text-text-muted block mb-1.5 ml-1"
            >
              Concepto / Observación
            </label>
            <input
              id="edit-adv-descrip"
              type="text"
              maxlength="60"
              bind:value={editDescrip}
              placeholder="Ej. ANTICIPO CLIENTE..."
              class="w-full h-11 px-4 bg-surface-soft border border-border-subtle rounded-2xl text-xs font-bold text-text-base focus:border-brand-500 outline-none transition-all"
            />
          </div>

          <!-- Instrumentos de Pago -->
          <div class="space-y-4">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 text-text-base font-black text-sm">
                <CreditCard size={16} class="text-brand-500" />
                Instrumentos de Pago Recibidos
              </div>
              <button
                type="button"
                onclick={addEditFormaPago}
                class="px-3.5 py-2 rounded-xl bg-brand-500/10 hover:bg-brand-500/20 text-brand-500 border border-brand-500/20 text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5"
              >
                <Plus size={14} />
                Agregar Instrumento
              </button>
            </div>

            {#each editFormasPago as fp, idx}
              {@const isBank = isBankMethod(fp.forma_pag)}
              {@const rowCurrency = getEditRowCurrency(fp)}
              <div class="p-4 rounded-2xl bg-surface-soft/60 border border-border-subtle space-y-3.5">
                <div class="flex items-end gap-2">
                  <div class="flex-1">
                    <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">
                      Forma de Pago
                    </span>
                    <Combobox
                      options={FORMA_PAGO_OPTIONS}
                      bind:value={fp.forma_pag}
                      placeholder="Forma de pago..."
                      class="w-full h-10"
                      onchange={() => handleEditFormaChange(idx)}
                    />
                  </div>
                  {#if editFormasPago.length > 1}
                    <button
                      type="button"
                      onclick={() => removeEditFormaPago(idx)}
                      class="h-10 w-10 flex items-center justify-center rounded-xl text-text-muted hover:text-red-500 hover:bg-red-500/10 transition-all cursor-pointer"
                      title="Eliminar instrumento"
                    >
                      <Trash2 size={16} />
                    </button>
                  {/if}
                </div>

                {#if isBank}
                  <div class="space-y-3">
                    <div>
                      <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">
                        Banco Emisor
                      </span>
                      <Combobox
                        options={editBancos.map((b: any) => ({
                          value: String(b.co_ban || "").trim(),
                          label: `${String(b.co_ban || "").trim()} - ${String(b.ban_des || b.co_ban || "").trim()}`,
                        }))}
                        bind:value={fp.co_ban}
                        placeholder="Seleccionar banco..."
                        class="w-full h-10"
                      />
                    </div>
                    <div>
                      <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">
                        Cuenta Destino
                      </span>
                      <Combobox
                        options={editCuentas.map((cb: any) => ({
                          value: String(cb.cod_cta || "").trim(),
                          label: `${String(cb.cod_cta || "").trim()} - ${String(cb.descrip || "").trim()} (${String(cb.co_mone || "").trim()})`,
                        }))}
                        bind:value={fp.cod_cta}
                        placeholder="Seleccionar cuenta..."
                        class="w-full h-10"
                        onchange={() => handleEditCuentaChange(idx)}
                      />
                    </div>
                  </div>

                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">
                        Nro. Referencia
                      </span>
                      <input
                        type="text"
                        bind:value={fp.num_doc}
                        placeholder="Ej. 00123456"
                        class="w-full h-10 px-3.5 bg-surface-base border border-border-subtle rounded-xl text-xs font-bold text-text-base focus:border-brand-500 outline-none"
                      />
                    </div>
                    <div>
                      <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">
                        Fecha Cheque/Transf
                      </span>
                      <input
                        type="date"
                        bind:value={fp.fecha_che}
                        class="w-full h-10 px-3.5 bg-surface-base border border-border-subtle rounded-xl text-xs font-bold text-text-base focus:border-brand-500 outline-none"
                      />
                    </div>
                  </div>
                {:else}
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">
                        Caja Destino
                      </span>
                      <Combobox
                        options={editCajas.map((c: any) => ({
                          value: String(c.cod_caja || "").trim(),
                          label: `${String(c.cod_caja || "").trim()} - ${String(c.descrip || "").trim()} (${String(c.co_mone || "").trim()})`,
                        }))}
                        bind:value={fp.cod_caja}
                        placeholder="Seleccionar caja..."
                        class="w-full h-10"
                      />
                    </div>
                    {#if fp.forma_pag === "TJ"}
                      <div>
                        <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">
                          Tarjeta / Punto
                        </span>
                        <Combobox
                          options={editTarjetas.map((t: any) => ({
                            value: String(t.co_tar || "").trim(),
                            label: String(t.tar_des || t.co_tar || "").trim(),
                          }))}
                          bind:value={fp.co_tar}
                          placeholder="Seleccionar tarjeta..."
                          class="w-full h-10"
                        />
                      </div>
                    {:else}
                      <div>
                        <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">
                          Nro. Documento (Opcional)
                        </span>
                        <input
                          type="text"
                          bind:value={fp.num_doc}
                          placeholder="Referencia opcional"
                          class="w-full h-10 px-3.5 bg-surface-base border border-border-subtle rounded-xl text-xs font-bold text-text-base focus:border-brand-500 outline-none"
                        />
                      </div>
                    {/if}
                  </div>
                {/if}

                <div>
                  <span class="text-[9px] text-text-muted font-bold block mb-1 uppercase">
                    Monto Instrumento ({rowCurrency === "BS" ? "Bs." : "USD"})
                  </span>
                  {#if rowCurrency === "BS"}
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      bind:value={fp.mont_doc_bs}
                      oninput={() => {
                        const rate = Number(editTasa || 1);
                        fp.mont_doc = rate > 0 ? Number((Number(fp.mont_doc_bs || 0) / rate).toFixed(2)) : 0;
                      }}
                      class="w-full h-10 px-3.5 bg-surface-base border border-border-subtle rounded-xl text-sm font-black text-text-base text-right font-mono focus:border-brand-500 outline-none"
                    />
                    <div class="text-[11px] text-text-muted text-right mt-1 font-mono">
                      Equivalente USD: $ {(Number(editTasa) > 0 ? Number(fp.mont_doc_bs || 0) / Number(editTasa) : 0).toLocaleString("de-DE", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                  {:else}
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      bind:value={fp.mont_doc}
                      oninput={() => {
                        const rate = Number(editTasa || 1);
                        fp.mont_doc_bs = Number((Number(fp.mont_doc || 0) * rate).toFixed(2));
                      }}
                      class="w-full h-10 px-3.5 bg-surface-base border border-border-subtle rounded-xl text-sm font-black text-text-base text-right font-mono focus:border-brand-500 outline-none"
                    />
                    <div class="text-[11px] text-text-muted text-right mt-1 font-mono">
                      Equivalente Bs.: {(Number(fp.mont_doc || 0) * (Number(editTasa) || 1)).toLocaleString("de-DE", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                  {/if}
                </div>
              </div>
            {/each}
          </div>

          <!-- Resumen -->
          <div class="p-4 rounded-2xl bg-surface-soft border border-border-subtle flex flex-wrap items-center justify-between gap-4">
            <div>
              <div class="text-[10px] font-black uppercase tracking-widest text-text-muted">
                Total Anticipo (USD)
              </div>
              <div class="text-xl font-black text-emerald-500 font-mono">
                $ {editTotalUsd.toLocaleString("de-DE", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
            </div>
            <div class="text-right">
              <div class="text-[10px] font-black uppercase tracking-widest text-text-muted">
                Equivalente en Bolívares
              </div>
              <div class="text-base font-black text-text-base font-mono">
                Bs. {editTotalBs.toLocaleString("de-DE", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
            </div>
          </div>
        {/if}
      </div>

      <!-- Footer -->
      <div class="px-7 py-5 border-t border-border-subtle flex items-center justify-between gap-3 bg-surface-raised">
        <button
          type="button"
          onclick={() => (showEditModal = false)}
          disabled={isSavingEdit}
          class="px-5 h-11 rounded-2xl font-bold text-sm text-text-muted hover:text-text-base hover:bg-surface-soft transition-all cursor-pointer disabled:opacity-50"
        >
          Cancelar
        </button>
        <button
          type="button"
          onclick={saveEditAdvance}
          disabled={isLoadingEdit || isSavingEdit || Boolean(editError) || editTotalBs <= 0}
          class="px-6 h-11 rounded-2xl font-bold text-sm bg-brand-500 hover:bg-brand-600 text-white shadow-lg shadow-brand-500/20 transition-all active:scale-95 disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer"
        >
          {#if isSavingEdit}
            <Loader2 size={16} class="animate-spin" />
            Guardando...
          {:else}
            <Check size={16} />
            Guardar Cambios
          {/if}
        </button>
      </div>
    </div>
  </div>
{/if}
