<script lang="ts">
  import { enhance, deserialize } from "$app/forms";
  import { goto, invalidateAll } from "$app/navigation";
  import { fade } from "svelte/transition";
  import { toast } from "svelte-sonner";
  import dayjs from "dayjs";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";
  import {
    SlidersHorizontal,
    Plus,
    Search,
    Store,
    Eye,
    Pen,
    Ban,
    Trash2,
    Lock,
    ChevronLeft,
    ChevronRight,
    ArrowDownCircle,
    ArrowUpCircle,
    ArrowRightLeft,
    Box,
    FileText,
    Loader2,
    X,
  } from "lucide-svelte";

  let { data } = $props();

  let selectedBranch = $state(data.selectedBranchId || "");
  let selectedTipo = $state(data.filters?.tipo || "ALL");
  let selectedEstatus = $state(data.filters?.estatus || "all");
  let searchInput = $state(data.filters?.search || "");

  let detailModalOpen = $state(false);
  let detailLoading = $state(false);
  let selectedDetail = $state<any>(null);

  let voidModalOpen = $state(false);
  let adjustmentToVoid = $state<any>(null);
  let isVoiding = $state(false);

  let deleteModalOpen = $state(false);
  let adjustmentToDelete = $state<any>(null);
  let deletePassword = $state("");
  let isDeleting = $state(false);

  $effect(() => {
    selectedBranch = data.selectedBranchId || "";
    selectedTipo = data.filters?.tipo || "ALL";
    selectedEstatus = data.filters?.estatus || "all";
    searchInput = data.filters?.search || "";
  });

  function applyFilters(nextPage = 1) {
    const params = new URLSearchParams();
    if (selectedBranch) params.set("branch_id", selectedBranch);
    if (selectedTipo && selectedTipo !== "ALL") params.set("tipo", selectedTipo);
    if (selectedEstatus && selectedEstatus !== "all") params.set("estatus", selectedEstatus);
    if (searchInput.trim()) params.set("search", searchInput.trim());
    if (nextPage > 1) params.set("page", String(nextPage));
    goto(`/dashboard/warehouse/adjustments?${params.toString()}`);
  }

  function handleSearchSubmit(e: Event) {
    e.preventDefault();
    applyFilters(1);
  }

  function selectTab(tipo: string) {
    selectedTipo = tipo;
    applyFilters(1);
  }

  function getTipoBadge(item: any) {
    const t = String(item?.tipo_resumen || "ENT").toUpperCase();
    if (t === "MIX") {
      return {
        label: "Mixto",
        bg: "bg-amber-500/10 border-amber-500/30 text-amber-400",
        icon: ArrowRightLeft,
      };
    }
    if (t === "SAL") {
      return {
        label: "Salida",
        bg: "bg-red-500/10 border-red-500/30 text-red-400",
        icon: ArrowUpCircle,
      };
    }
    return {
      label: "Entrada",
      bg: "bg-emerald-500/10 border-emerald-500/30 text-emerald-400",
      icon: ArrowDownCircle,
    };
  }

  function canEditRow(item: any): boolean {
    if (item?.anulado) return false;
    if (!data.canUpdate) return false;
    if (data.canSeeOthers) return true;
    const myCode = String(data.userProfitCode || "").trim().toUpperCase();
    return Boolean(myCode && String(item?.co_us_in || "").trim().toUpperCase() === myCode);
  }

  function canVoidRow(item: any): boolean {
    if (item?.anulado) return false;
    if (!data.canVoid) return false;
    if (data.canSeeOthers) return true;
    const myCode = String(data.userProfitCode || "").trim().toUpperCase();
    return Boolean(myCode && String(item?.co_us_in || "").trim().toUpperCase() === myCode);
  }

  function canDeleteRow(item: any): boolean {
    if (!data.canDelete) return false;
    if (data.canSeeOthers) return true;
    const myCode = String(data.userProfitCode || "").trim().toUpperCase();
    return Boolean(myCode && String(item?.co_us_in || "").trim().toUpperCase() === myCode);
  }

  async function openDetail(item: any) {
    detailLoading = true;
    detailModalOpen = true;
    selectedDetail = null;

    try {
      const fd = new FormData();
      fd.set("branch_id", selectedBranch);
      fd.set("ajue_num", item.ajue_num);

      const response = await fetch("?/getDetail", {
        method: "POST",
        body: fd,
      });
      const result: any = deserialize(await response.text());
      if (result.type === "success" && result.data?.detail) {
        selectedDetail = result.data.detail;
      } else {
        toast.error(result.data?.message || "No se pudo cargar el detalle del ajuste.");
        detailModalOpen = false;
      }
    } catch (err: any) {
      toast.error(err?.message || "Error consultando detalle del ajuste.");
      detailModalOpen = false;
    } finally {
      detailLoading = false;
    }
  }

  function promptVoid(item: any) {
    adjustmentToVoid = item;
    voidModalOpen = true;
  }

  function promptDelete(item: any) {
    adjustmentToDelete = item;
    deletePassword = "";
    deleteModalOpen = true;
  }

  function formatNumber(val: any, decimals = 2) {
    return Number(val || 0).toLocaleString("de-DE", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  let currentPage = $derived(data.pagination?.page || 1);
  let totalPages = $derived(data.pagination?.totalPages || 0);
  let totalItems = $derived(data.pagination?.total || 0);
</script>

<svelte:head>
  <title>{data.title} — GalpeApp</title>
</svelte:head>

<div class="space-y-8" in:fade={{ duration: 150 }}>
  <!-- CABECERA -->
  <div class="flex flex-col md:flex-row md:items-center justify-between gap-6">
    <div>
      <h1 class="text-3xl font-black tracking-tight flex items-center gap-3 text-text-base">
        <SlidersHorizontal size={36} class="text-brand-500" />
        {data.title}
      </h1>
      <p class="text-text-muted mt-2 text-base">
        Registro y control de ajustes de entrada y salida de inventario en Profit Plus.
      </p>
    </div>

    {#if data.canCreate}
      <div class="flex flex-wrap items-center gap-4">
        <a
          href="/dashboard/warehouse/adjustments/new?branch_id={encodeURIComponent(selectedBranch)}"
          class="flex items-center justify-center gap-3 bg-brand-600 hover:bg-brand-500 text-white h-14 px-8 rounded-2xl font-black shadow-xl shadow-brand-500/20 transition-all active:scale-95 shrink-0 w-full md:w-auto cursor-pointer"
        >
          <Plus size={20} />
          Nuevo Ajuste
        </a>
      </div>
    {/if}
  </div>

  <!-- MÉTRICAS -->
  <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
    <div class="glass p-6 rounded-3xl border border-white/5 shadow-xl relative overflow-hidden">
      <div class="flex items-center justify-between">
        <div>
          <span class="text-xs font-bold uppercase tracking-widest text-text-muted">Entradas Activas</span>
          <div class="text-3xl font-black text-emerald-400 mt-2">
            {data.metrics?.entradas || 0}
          </div>
        </div>
        <div class="h-12 w-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
          <ArrowDownCircle size={24} />
        </div>
      </div>
    </div>

    <div class="glass p-6 rounded-3xl border border-white/5 shadow-xl relative overflow-hidden">
      <div class="flex items-center justify-between">
        <div>
          <span class="text-xs font-bold uppercase tracking-widest text-text-muted">Salidas / Mixtos Activos</span>
          <div class="text-3xl font-black text-amber-400 mt-2">
            {data.metrics?.salidas_mixtos || 0}
          </div>
        </div>
        <div class="h-12 w-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
          <ArrowUpCircle size={24} />
        </div>
      </div>
    </div>

    <div class="glass p-6 rounded-3xl border border-white/5 shadow-xl relative overflow-hidden">
      <div class="flex items-center justify-between">
        <div>
          <span class="text-xs font-bold uppercase tracking-widest text-text-muted">Total Registrados</span>
          <div class="text-3xl font-black text-brand-400 mt-2">
            {data.metrics?.total || 0}
          </div>
        </div>
        <div class="h-12 w-12 rounded-2xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-400">
          <Box size={24} />
        </div>
      </div>
    </div>
  </div>

  <!-- FILTROS Y CONTROLES -->
  <div class="glass p-6 rounded-3xl border border-white/5 shadow-2xl flex flex-col xl:flex-row gap-4 items-stretch xl:items-center justify-between relative z-20">
    <!-- Tabs Navegación -->
    <div class="flex flex-wrap items-center bg-surface-soft/60 border border-border-subtle p-1.5 rounded-2xl">
      <button
        type="button"
        onclick={() => selectTab("ALL")}
        class="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 {selectedTipo === 'ALL'
          ? 'bg-brand-500 text-white shadow-lg'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong/60'}"
      >
        <FileText size={15} />
        Todos
      </button>
      <button
        type="button"
        onclick={() => selectTab("ENT")}
        class="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 {selectedTipo === 'ENT'
          ? 'bg-emerald-600 text-white shadow-lg'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong/60'}"
      >
        <ArrowDownCircle size={15} />
        Entradas
      </button>
      <button
        type="button"
        onclick={() => selectTab("SAL")}
        class="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 {selectedTipo === 'SAL'
          ? 'bg-red-600 text-white shadow-lg'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong/60'}"
      >
        <ArrowUpCircle size={15} />
        Salidas
      </button>
      <button
        type="button"
        onclick={() => selectTab("MIX")}
        class="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 {selectedTipo === 'MIX'
          ? 'bg-amber-600 text-white shadow-lg'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong/60'}"
      >
        <ArrowRightLeft size={15} />
        Mixtos
      </button>
    </div>

    <!-- Sede, Estado & Búsqueda -->
    <div class="flex flex-col sm:flex-row items-center gap-3">
      {#if data.branches && data.branches.length > 1}
        <div class="w-full sm:w-52 relative z-30">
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

      <select
        bind:value={selectedEstatus}
        onchange={() => applyFilters(1)}
        class="w-full sm:w-40 h-12 bg-surface-soft/60 border border-border-subtle rounded-2xl px-4 text-xs font-bold text-text-base focus:outline-none focus:ring-2 focus:ring-brand-500/50 cursor-pointer"
      >
        <option value="all" class="bg-surface-raised text-text-base">Todos (Estado)</option>
        <option value="active" class="bg-surface-raised text-text-base">Solo Activos</option>
        <option value="voided" class="bg-surface-raised text-text-base">Solo Anulados</option>
      </select>

      <form onsubmit={handleSearchSubmit} class="relative w-full sm:w-72">
        <input
          type="text"
          bind:value={searchInput}
          placeholder="Buscar Nro., motivo o artículo..."
          class="w-full h-12 bg-surface-soft/60 border border-border-subtle rounded-2xl pl-10 pr-12 text-xs font-bold text-text-base placeholder:text-text-muted/40 focus:outline-none focus:ring-2 focus:ring-brand-500/50"
        />
        <Search size={16} class="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted opacity-50" />
        <button
          type="submit"
          class="absolute right-1.5 top-1.5 bottom-1.5 px-3 rounded-xl bg-surface-soft hover:bg-surface-strong text-brand-400 text-[11px] font-black cursor-pointer"
        >
          Ir
        </button>
      </form>
    </div>
  </div>

  <!-- TABLA DE AJUSTES -->
  {#if data.error}
    <ConnectionErrorCard error={data.error} onRetry={() => invalidateAll()} />
  {:else if data.adjustments && data.adjustments.length > 0}
    <div class="glass rounded-[32px] border border-white/5 overflow-hidden shadow-2xl">
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="border-b border-border-subtle bg-surface-soft/50 text-text-muted text-xs font-bold uppercase tracking-wider">
              <th class="px-4 py-5">Nro. Ajuste</th>
              <th class="px-4 py-5">Fecha</th>
              <th class="px-4 py-5">Tipo</th>
              <th class="px-4 py-5">Motivo / Descripción</th>
              <th class="px-4 py-5">Almacenes</th>
              {#if data.canSeeOthers}
                <th class="px-4 py-5 text-center">Usuario</th>
              {/if}
              <th class="px-4 py-5 text-right">Acción</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border-subtle/40 text-sm font-semibold">
            {#each data.adjustments as item}
              {@const badge = getTipoBadge(item)}
              <tr class="hover:bg-surface-soft/40 transition-colors {item.anulado ? 'opacity-60' : ''}">
                <td class="px-4 py-4 font-mono font-black text-xs whitespace-nowrap {item.anulado ? 'line-through text-red-400' : 'text-brand-500'}">
                  {item.ajue_num}
                </td>
                <td class="px-4 py-4 text-text-muted text-xs font-mono whitespace-nowrap">
                  {dayjs(item.fe_us_in || item.fecha).format("DD/MM/YYYY hh:mm A")}
                </td>
                <td class="px-4 py-4 whitespace-nowrap">
                  <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider border {badge.bg}">
                    <badge.icon size={12} />
                    {badge.label}
                  </span>
                </td>
                <td class="px-4 py-4 text-text-base max-w-[240px] truncate" title={item.motivo}>
                  {item.motivo || "---"}
                </td>
                <td class="px-4 py-4 font-mono text-xs text-text-muted whitespace-nowrap">
                  {item.almacenes || "---"}
                </td>
                {#if data.canSeeOthers}
                  <td class="px-4 py-4 text-center whitespace-nowrap">
                    <div class="relative group/tooltip inline-block">
                      <span
                        class="px-3 py-1 rounded-full bg-blue-500/10 text-blue-500 border border-blue-500/20 text-xs font-bold uppercase tracking-wider cursor-help"
                      >
                        {item.co_us_in || "---"}
                      </span>
                      <div
                        class="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover/tooltip:block bg-surface-raised border border-border-subtle px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider text-text-base whitespace-nowrap shadow-2xl z-30 pointer-events-none transition-all"
                      >
                        {String(item.user_name || item.co_us_in || "---").toUpperCase()}
                        <div
                          class="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-border-subtle"
                        ></div>
                      </div>
                    </div>
                  </td>
                {/if}
                <td class="px-4 py-4 text-right whitespace-nowrap">
                  <div class="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onclick={() => openDetail(item)}
                      class="p-2 rounded-xl bg-surface-soft hover:bg-surface-strong text-text-muted hover:text-text-base border border-border-subtle transition-all cursor-pointer"
                      title="Ver Detalle"
                    >
                      <Eye size={18} />
                    </button>

                    {#if canEditRow(item)}
                      <a
                        href="/dashboard/warehouse/adjustments/new?ajue_num={encodeURIComponent(item.ajue_num)}&branch_id={encodeURIComponent(selectedBranch)}"
                        class="p-2 rounded-xl bg-surface-soft hover:bg-amber-500/10 text-text-muted hover:text-amber-500 border border-border-subtle transition-all cursor-pointer flex items-center justify-center"
                        title="Editar Ajuste"
                      >
                        <Pen size={18} />
                      </a>
                    {/if}

                    {#if canVoidRow(item)}
                      <button
                        type="button"
                        onclick={() => promptVoid(item)}
                        class="p-2 rounded-xl bg-surface-soft hover:bg-red-500/10 text-text-muted hover:text-red-400 border border-border-subtle transition-all cursor-pointer flex items-center justify-center"
                        title="Anular Ajuste"
                      >
                        <Ban size={18} />
                      </button>
                    {/if}

                    {#if canDeleteRow(item)}
                      <button
                        type="button"
                        onclick={() => promptDelete(item)}
                        class="p-2 rounded-xl bg-surface-soft hover:bg-red-500/15 text-text-muted hover:text-red-500 border border-border-subtle transition-all cursor-pointer flex items-center justify-center"
                        title="Eliminar Ajuste Permanentemente"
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
      {#if totalPages > 1}
        <div class="px-8 py-5 bg-surface-soft/40 border-t border-border-subtle flex items-center justify-between">
          <p class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted">
            Página <span class="text-text-base font-bold">{currentPage}</span> de
            <span class="text-text-base font-bold">{totalPages}</span> (Total: {totalItems} ajustes)
          </p>

          <div class="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onclick={() => applyFilters(currentPage - 1)}
              class="h-10 w-10 flex items-center justify-center rounded-xl bg-surface-soft hover:bg-surface-strong disabled:opacity-30 transition-all border border-border-subtle text-text-muted cursor-pointer"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onclick={() => applyFilters(currentPage + 1)}
              class="h-10 w-10 flex items-center justify-center rounded-xl bg-surface-soft hover:bg-surface-strong disabled:opacity-30 transition-all border border-border-subtle text-text-muted cursor-pointer"
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </div>
      {/if}
    </div>
  {:else}
    <div class="glass p-12 rounded-[40px] border border-white/5 flex flex-col items-center justify-center text-center space-y-4 min-h-[320px]">
      <div class="h-20 w-20 rounded-3xl bg-white/5 flex items-center justify-center text-text-muted/20">
        <SlidersHorizontal size={44} />
      </div>
      <h2 class="text-2xl font-bold text-text-muted">Sin ajustes registrados</h2>
      <p class="text-text-muted/60 max-w-sm">
        No se encontraron ajustes de inventario con los filtros aplicados.
      </p>
    </div>
  {/if}
</div>

<!-- MODAL DETALLE DE AJUSTE -->
{#if detailModalOpen}
  <div class="fixed inset-0 z-[100] flex items-center justify-center p-4 overflow-y-auto" style="z-index: 100;" transition:fade={{ duration: 150 }}>
    <div
      class="fixed inset-0 bg-black/60 backdrop-blur-sm"
      onclick={() => (detailModalOpen = false)}
      onkeydown={(e) => e.key === "Escape" && (detailModalOpen = false)}
      role="button"
      tabindex="-1"
    ></div>

    <div class="bg-surface-raised w-full max-w-3xl rounded-[40px] border border-border-bold shadow-2xl relative z-10 overflow-hidden my-auto text-text-base">
      <div class="p-6 md:p-8 space-y-6">
        <button
          type="button"
          onclick={() => (detailModalOpen = false)}
          class="absolute right-6 top-6 p-2 rounded-xl bg-surface-soft hover:bg-surface-strong text-text-muted cursor-pointer"
        >
          <X size={18} />
        </button>

        {#if detailLoading}
          <div class="py-16 text-center space-y-3">
            <Loader2 size={36} class="animate-spin text-brand-500 mx-auto" />
            <p class="text-sm font-bold text-text-muted">Cargando detalle de ajuste...</p>
          </div>
        {:else if selectedDetail}
          {@const badge = getTipoBadge(selectedDetail)}
          <div class="text-center space-y-3">
            <div class="h-16 w-16 rounded-3xl bg-brand-500/20 text-brand-500 border border-brand-500/30 flex items-center justify-center mx-auto">
              <SlidersHorizontal size={30} />
            </div>
            <div class="space-y-1">
              <h2 class="text-2xl font-black tracking-tight text-text-base">
                Detalle de Ajuste {selectedDetail.ajue_num}
              </h2>
              <p class="text-text-muted text-xs">{selectedDetail.motivo || "---"}</p>
            </div>
          </div>

          <div class="p-4 rounded-2xl bg-surface-soft border border-border-subtle text-xs space-y-3">
            <div class="flex items-center justify-between border-b border-border-subtle pb-2.5">
              <div>
                <span class="text-[10px] font-black uppercase tracking-wider text-text-muted block">Documento Profit</span>
                <span class="font-black text-brand-500 text-sm font-mono">{selectedDetail.ajue_num}</span>
              </div>
              <div class="flex items-center gap-2">
                <span class="px-2.5 py-1 rounded-lg border text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 {badge.bg}">
                  <badge.icon size={12} />
                  {badge.label}
                </span>
                {#if selectedDetail.anulado}
                  <span class="px-2.5 py-1 rounded-lg border text-[10px] font-black uppercase bg-red-500/10 border-red-500/30 text-red-400">
                    Anulado
                  </span>
                {/if}
              </div>
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
              <div>
                <span class="text-[10px] text-text-muted font-black uppercase block">Fecha</span>
                <strong class="font-mono">{dayjs(selectedDetail.fe_us_in || selectedDetail.fecha).format("DD/MM/YYYY hh:mm A")}</strong>
              </div>
              <div>
                <span class="text-[10px] text-text-muted font-black uppercase block">Moneda / Tasa</span>
                <strong class="font-mono">{selectedDetail.co_mone} ({formatNumber(selectedDetail.tasa)})</strong>
              </div>
              <div>
                <span class="text-[10px] text-text-muted font-black uppercase block">Usuario</span>
                <strong class="font-mono">{selectedDetail.co_us_in || "---"}</strong>
              </div>
              <div>
                <span class="text-[10px] text-text-muted font-black uppercase block">Sucursal Profit</span>
                <strong class="font-mono">{selectedDetail.co_sucu_in || "01"}</strong>
              </div>
            </div>
          </div>

          <div class="border border-border-subtle rounded-2xl overflow-hidden max-h-64 overflow-y-auto bg-surface-base/50">
            <table class="w-full text-left text-xs">
              <thead>
                <tr class="bg-surface-soft border-b border-border-subtle text-text-muted font-bold text-[10px] uppercase tracking-wider">
                  <th class="p-3">Código</th>
                  <th class="p-3">Artículo</th>
                  <th class="p-3 text-center">Tipo</th>
                  <th class="p-3">Almacén</th>
                  <th class="p-3 text-right">Cantidad</th>
                  <th class="p-3 text-right">Costo Unit.</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border-subtle/50 font-semibold text-[11px]">
                {#each selectedDetail.renglones || [] as r}
                  {@const isSal = String(r.tipo_trans || (r.co_tipo === "02" ? "1" : "0")) === "1"}
                  <tr class="hover:bg-surface-soft/40">
                    <td class="p-3 font-mono text-brand-500 font-bold whitespace-nowrap">{r.co_art}</td>
                    <td class="p-3 text-text-base">{r.art_des}</td>
                    <td class="p-3 text-center whitespace-nowrap">
                      <span class="px-2 py-0.5 rounded-lg text-[10px] font-black uppercase border {isSal ? 'bg-red-500/10 text-red-400 border-red-500/30' : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'}">
                        {r.des_tipo || (isSal ? "Salida" : "Entrada")}
                      </span>
                    </td>
                    <td class="p-3 text-text-muted whitespace-nowrap">{r.des_alma || r.co_alma} ({r.co_alma})</td>
                    <td class="p-3 text-right font-mono font-black whitespace-nowrap {isSal ? 'text-red-400' : 'text-emerald-400'}">
                      {isSal ? "-" : "+"}{formatNumber(r.total_art)} <span class="text-[10px] uppercase text-text-muted">{r.des_uni || r.co_uni}</span>
                    </td>
                    <td class="p-3 text-right font-mono whitespace-nowrap">
                      {formatNumber(r.cost_unit)}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}

<!-- MODAL ANULACIÓN -->
{#if voidModalOpen && adjustmentToVoid}
  <div class="fixed inset-0 z-[100] flex items-center justify-center p-4" style="z-index: 100;" transition:fade={{ duration: 150 }}>
    <div
      class="fixed inset-0 bg-black/70 backdrop-blur-sm"
      onclick={() => !isVoiding && (voidModalOpen = false)}
      role="button"
      tabindex="-1"
      onkeydown={(e) => e.key === "Escape" && !isVoiding && (voidModalOpen = false)}
    ></div>

    <div class="bg-surface-raised w-full max-w-md rounded-[32px] border border-red-500/30 shadow-2xl relative z-10 p-6 md:p-8 space-y-6 text-text-base">
      <div class="text-center space-y-2">
        <div class="h-14 w-14 rounded-2xl bg-red-500/15 text-red-400 border border-red-500/30 flex items-center justify-center mx-auto">
          <Ban size={28} />
        </div>
        <h3 class="text-xl font-black">Anular Ajuste {adjustmentToVoid.ajue_num}</h3>
        <p class="text-xs text-text-muted">
          Esta acción marcará el ajuste como anulado en Profit Plus y revertirá el stock en los almacenes afectados.
        </p>
      </div>

      <form
        method="POST"
        action="?/voidAdjustment"
        use:enhance={() => {
          isVoiding = true;
          return async ({ result }) => {
            isVoiding = false;
            if (result.type === "success") {
              toast.success((result.data as any)?.message || "Ajuste anulado.");
              voidModalOpen = false;
              adjustmentToVoid = null;
              await invalidateAll();
            } else if (result.type === "failure") {
              toast.error((result.data as any)?.message || "Error al anular el ajuste.");
            } else {
              toast.error("Error al anular el ajuste.");
            }
          };
        }}
        class="flex gap-3"
      >
        <input type="hidden" name="branch_id" value={selectedBranch} />
        <input type="hidden" name="ajue_num" value={adjustmentToVoid.ajue_num} />
        <button
          type="button"
          disabled={isVoiding}
          onclick={() => (voidModalOpen = false)}
          class="flex-1 h-12 rounded-2xl bg-surface-soft hover:bg-surface-strong text-text-muted font-bold text-xs uppercase cursor-pointer"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={isVoiding}
          class="flex-1 h-12 rounded-2xl bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          {#if isVoiding}
            <Loader2 size={16} class="animate-spin" />
            Anulando...
          {:else}
            Confirmar Anulación
          {/if}
        </button>
      </form>
    </div>
  </div>
{/if}

<!-- MODAL ELIMINACIÓN PERMANENTE -->
{#if deleteModalOpen && adjustmentToDelete}
  <div class="fixed inset-0 z-[100] flex items-center justify-center p-4" style="z-index: 100;" transition:fade={{ duration: 150 }}>
    <div
      class="fixed inset-0 bg-black/70 backdrop-blur-sm"
      onclick={() => !isDeleting && (deleteModalOpen = false)}
      role="button"
      tabindex="-1"
      onkeydown={(e) => e.key === "Escape" && !isDeleting && (deleteModalOpen = false)}
    ></div>

    <div class="bg-surface-raised w-full max-w-md rounded-[32px] border border-red-500/30 shadow-2xl relative z-10 p-6 md:p-8 space-y-6 text-text-base">
      <div class="text-center space-y-2">
        <div class="h-16 w-16 rounded-3xl bg-red-500/15 text-red-500 border border-red-500/30 flex items-center justify-center mx-auto shadow-lg shadow-red-500/10">
          <Trash2 size={32} />
        </div>
        <h3 class="text-xl font-black">Eliminar Ajuste {adjustmentToDelete.ajue_num}</h3>
        <p class="text-xs text-text-muted leading-relaxed">
          ¿Estás seguro de eliminar permanentemente este ajuste de inventario? Se eliminará el documento de Profit Plus{adjustmentToDelete.anulado ? "" : " y se revertirá el stock en los almacenes afectados"}.
        </p>
      </div>

      <form
        method="POST"
        action="?/deleteAdjustment"
        use:enhance={() => {
          isDeleting = true;
          return async ({ result }) => {
            isDeleting = false;
            if (result.type === "success") {
              toast.success((result.data as any)?.message || "Ajuste eliminado permanentemente.");
              deleteModalOpen = false;
              adjustmentToDelete = null;
              deletePassword = "";
              await invalidateAll();
            } else if (result.type === "failure") {
              toast.error((result.data as any)?.message || "Error al eliminar el ajuste.");
            } else {
              toast.error("Error al eliminar el ajuste.");
            }
          };
        }}
        class="space-y-4"
      >
        <input type="hidden" name="branch_id" value={selectedBranch} />
        <input type="hidden" name="ajue_num" value={adjustmentToDelete.ajue_num} />

        <div class="space-y-2 text-left">
          <label
            for="delete-adjustment-pass"
            class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1"
          >
            Contraseña de Confirmación
          </label>
          <div class="relative">
            <Lock size={18} class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40" />
            <input
              id="delete-adjustment-pass"
              type="password"
              name="password"
              bind:value={deletePassword}
              required
              placeholder="Introduzca su contraseña"
              class="w-full h-12 bg-surface-base border border-border-bold rounded-2xl pl-12 pr-4 focus:border-red-500 outline-none transition-all text-sm text-text-base"
            />
          </div>
        </div>

        <div class="flex gap-3 pt-2">
          <button
            type="button"
            disabled={isDeleting}
            onclick={() => (deleteModalOpen = false)}
            class="flex-1 h-12 rounded-2xl bg-surface-soft hover:bg-surface-strong text-text-muted font-bold text-xs uppercase cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isDeleting || !deletePassword}
            class="flex-1 h-12 rounded-2xl bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {#if isDeleting}
              <Loader2 size={16} class="animate-spin" />
              Eliminando...
            {:else}
              <Trash2 size={16} />
              Eliminar
            {/if}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}
