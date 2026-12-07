<script lang="ts">
  import { enhance, deserialize } from "$app/forms";
  import { goto, invalidateAll } from "$app/navigation";
  import { fade } from "svelte/transition";
  import { toast } from "svelte-sonner";
  import dayjs from "dayjs";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";
  import {
    ArrowRightLeft,
    Plus,
    Search,
    Store,
    Eye,
    Pen,
    Ban,
    Trash2,
    Lock,
    RotateCcw,
    CheckCircle,
    Clock,
    XCircle,
    ChevronLeft,
    ChevronRight,
    Box,
    FileText,
    Loader2,
    Printer,
    X,
  } from "lucide-svelte";

  let { data } = $props();

  let selectedBranch = $state(data.selectedBranchId || "");
  let selectedEstado = $state(data.filters?.estado || "ALL");
  let searchInput = $state(data.filters?.search || "");

  let detailModalOpen = $state(false);
  let detailLoading = $state(false);
  let selectedDetail = $state<any>(null);

  let confirmModalOpen = $state(false);
  let transferToConfirm = $state<any>(null);
  let confirmDetailLoading = $state(false);
  let confirmItems = $state<
    Array<{
      reng_num: number;
      co_art: string;
      art_des: string;
      co_uni: string;
      des_uni: string;
      total_art: number;
      cost_unit: number;
      checked: boolean;
      confirm_qty: number;
    }>
  >([]);
  let confirmUnselectedAction = $state<"keep_pending" | "return_origin">("keep_pending");
  let confirmAlmDest = $state("");
  let confirmPassword = $state("");
  let isConfirming = $state(false);

  let reverseModalOpen = $state(false);
  let transferToReverse = $state<any>(null);
  let reversePassword = $state("");
  let isReversing = $state(false);

  let voidModalOpen = $state(false);
  let transferToVoid = $state<any>(null);
  let isVoiding = $state(false);

  let deleteModalOpen = $state(false);
  let transferToDelete = $state<any>(null);
  let deletePassword = $state("");
  let isDeleting = $state(false);

  $effect(() => {
    selectedBranch = data.selectedBranchId || "";
    selectedEstado = data.filters?.estado || "ALL";
    searchInput = data.filters?.search || "";
  });

  function applyFilters(nextPage = 1) {
    const params = new URLSearchParams();
    if (selectedBranch) params.set("branch_id", selectedBranch);
    if (selectedEstado && selectedEstado !== "ALL") params.set("estado", selectedEstado);
    if (searchInput.trim()) params.set("search", searchInput.trim());
    if (nextPage > 1) params.set("page", String(nextPage));
    goto(`/dashboard/warehouse/warehouse-transfers?${params.toString()}`);
  }

  function handleSearchSubmit(e: Event) {
    e.preventDefault();
    applyFilters(1);
  }

  function selectTab(estado: string) {
    selectedEstado = estado;
    applyFilters(1);
  }

  function getStatusBadge(item: any) {
    if (item?.anulado) {
      return {
        label: "Anulado",
        bg: "bg-red-500/10 border-red-500/30 text-red-400",
        icon: XCircle,
      };
    }
    if (item?.confirma) {
      return {
        label: "Confirmado",
        bg: "bg-emerald-500/10 border-emerald-500/30 text-emerald-400",
        icon: CheckCircle,
      };
    }
    return {
      label: "En Tránsito",
      bg: "bg-amber-500/10 border-amber-500/30 text-amber-400",
      icon: Clock,
    };
  }

  function canEditRow(item: any): boolean {
    if (item?.anulado || item?.confirma) return false;
    if (!data.canUpdate) return false;
    if (data.canSeeOthers) return true;
    const myCode = String(data.userProfitCode || "").trim().toUpperCase();
    return Boolean(myCode && String(item?.co_us_in || "").trim().toUpperCase() === myCode);
  }

  function canAuthorizeRow(item: any): boolean {
    return Boolean(!item?.anulado && !item?.confirma && data.canAuthorize);
  }

  function canReverseRow(item: any): boolean {
    return Boolean(!item?.anulado && item?.confirma && data.canAuthorize);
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
      fd.set("tras_num", item.tras_num);

      const response = await fetch("?/getDetail", {
        method: "POST",
        body: fd,
      });
      const result: any = deserialize(await response.text());
      if (result.type === "success" && result.data?.detail) {
        selectedDetail = result.data.detail;
      } else {
        toast.error(result.data?.message || "No se pudo cargar el detalle del traslado.");
        detailModalOpen = false;
      }
    } catch (err: any) {
      toast.error(err?.message || "Error consultando detalle del traslado.");
      detailModalOpen = false;
    } finally {
      detailLoading = false;
    }
  }

  function openPrintReport(trasNum: string) {
    if (!trasNum) return;
    window.open(
      `/dashboard/warehouse/warehouse-transfers/${encodeURIComponent(trasNum)}/print?branch_id=${encodeURIComponent(selectedBranch)}`,
      "_blank",
    );
  }

  let selectedConfirmItems = $derived(
    confirmItems.filter((it) => it.checked && Number(it.confirm_qty || 0) > 0),
  );
  let allConfirmChecked = $derived(
    confirmItems.length > 0 && confirmItems.every((it) => it.checked),
  );
  let hasConfirmRemainder = $derived(
    confirmItems.some(
      (it) =>
        !it.checked ||
        Number(it.confirm_qty || 0) + 0.00001 < Number(it.total_art || 0),
    ),
  );

  function mapConfirmRenglones(renglones: any[]) {
    return (Array.isArray(renglones) ? renglones : []).map((r: any, idx: number) => {
      const qty = Math.abs(Number(r?.total_art || 0));
      return {
        reng_num: Number(r?.reng_num || idx + 1),
        co_art: String(r?.co_art || "").trim(),
        art_des: String(r?.art_des || r?.co_art || "").trim(),
        co_uni: String(r?.co_uni || "UND").trim(),
        des_uni: String(r?.des_uni || r?.co_uni || "UND").trim(),
        total_art: qty,
        cost_unit: Number(r?.cost_unit || 0),
        checked: true,
        confirm_qty: qty,
      };
    });
  }

  function toggleAllConfirmItems(checked: boolean) {
    confirmItems = confirmItems.map((it) => ({
      ...it,
      checked,
      confirm_qty: checked
        ? Number(it.confirm_qty || 0) > 0
          ? Math.min(Number(it.confirm_qty), it.total_art)
          : it.total_art
        : it.confirm_qty,
    }));
  }

  function updateConfirmItemQty(rengNum: number) {
    confirmItems = confirmItems.map((it) => {
      if (it.reng_num !== rengNum) return it;
      const parsed = Number(it.confirm_qty);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        return { ...it, checked: false, confirm_qty: it.total_art };
      }
      return {
        ...it,
        confirm_qty: Math.min(parsed, it.total_art),
      };
    });
  }

  async function promptConfirm(item: any) {
    transferToConfirm = item;
    const origCode = String(item?.alm_orig || "").trim().toUpperCase();
    const existingDest = String(item?.alm_dest || "").trim();
    const firstValid = (data.warehouses || []).find(
      (w: any) => String(w.co_alma || "").trim().toUpperCase() !== origCode,
    );
    confirmAlmDest = existingDest && existingDest.toUpperCase() !== origCode
      ? existingDest
      : (firstValid?.co_alma || "");
    confirmPassword = "";
    confirmUnselectedAction = "keep_pending";
    confirmItems = [];
    confirmModalOpen = true;

    if (Array.isArray(item?.renglones) && item.renglones.length > 0) {
      confirmItems = mapConfirmRenglones(item.renglones);
      confirmDetailLoading = false;
      return;
    }

    confirmDetailLoading = true;
    try {
      const fd = new FormData();
      fd.set("branch_id", selectedBranch);
      fd.set("tras_num", item.tras_num);

      const response = await fetch("?/getDetail", {
        method: "POST",
        body: fd,
      });
      const result: any = deserialize(await response.text());
      if (result.type === "success" && result.data?.detail) {
        transferToConfirm = result.data.detail;
        confirmItems = mapConfirmRenglones(result.data.detail.renglones);
      } else {
        toast.error(result.data?.message || "No se pudo cargar el detalle del traslado.");
        confirmModalOpen = false;
      }
    } catch (err: any) {
      toast.error(err?.message || "Error consultando los artículos del traslado.");
      confirmModalOpen = false;
    } finally {
      confirmDetailLoading = false;
    }
  }

  function promptReverse(item: any) {
    transferToReverse = item;
    reversePassword = "";
    reverseModalOpen = true;
  }

  function promptVoid(item: any) {
    transferToVoid = item;
    voidModalOpen = true;
  }

  function promptDelete(item: any) {
    transferToDelete = item;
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
        <ArrowRightLeft size={36} class="text-brand-500" />
        {data.title}
      </h1>
      <p class="text-text-muted mt-2 text-base">
        Movimientos internos entre almacenes de una misma sede (Ej. Tienda ↔ Exhibición) con autorización.
      </p>
    </div>

    {#if data.canCreate}
      <div class="flex flex-wrap items-center gap-4">
        <a
          href="/dashboard/warehouse/warehouse-transfers/new?branch_id={encodeURIComponent(selectedBranch)}"
          class="flex items-center justify-center gap-3 bg-brand-600 hover:bg-brand-500 text-white h-14 px-8 rounded-2xl font-black shadow-xl shadow-brand-500/20 transition-all active:scale-95 shrink-0 w-full md:w-auto cursor-pointer"
        >
          <Plus size={20} />
          Nuevo Traslado
        </a>
      </div>
    {/if}
  </div>

  <!-- MÉTRICAS -->
  <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
    <div class="glass p-6 rounded-3xl border border-white/5 shadow-xl relative overflow-hidden">
      <div class="flex items-center justify-between">
        <div>
          <span class="text-xs font-bold uppercase tracking-widest text-text-muted">En Tránsito / Pendientes</span>
          <div class="text-3xl font-black text-amber-400 mt-2">
            {data.metrics?.pendientes || 0}
          </div>
        </div>
        <div class="h-12 w-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
          <Clock size={24} />
        </div>
      </div>
    </div>

    <div class="glass p-6 rounded-3xl border border-white/5 shadow-xl relative overflow-hidden">
      <div class="flex items-center justify-between">
        <div>
          <span class="text-xs font-bold uppercase tracking-widest text-text-muted">Confirmados</span>
          <div class="text-3xl font-black text-emerald-400 mt-2">
            {data.metrics?.confirmados || 0}
          </div>
        </div>
        <div class="h-12 w-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
          <CheckCircle size={24} />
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
        class="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 {selectedEstado === 'ALL'
          ? 'bg-brand-500 text-white shadow-lg'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong/60'}"
      >
        <FileText size={15} />
        Todos
      </button>
      <button
        type="button"
        onclick={() => selectTab("PENDING")}
        class="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 {selectedEstado === 'PENDING'
          ? 'bg-amber-600 text-white shadow-lg'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong/60'}"
      >
        <Clock size={15} />
        Pendientes
      </button>
      <button
        type="button"
        onclick={() => selectTab("CONFIRMED")}
        class="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 {selectedEstado === 'CONFIRMED'
          ? 'bg-emerald-600 text-white shadow-lg'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong/60'}"
      >
        <CheckCircle size={15} />
        Confirmados
      </button>
      <button
        type="button"
        onclick={() => selectTab("VOIDED")}
        class="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 {selectedEstado === 'VOIDED'
          ? 'bg-red-600 text-white shadow-lg'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong/60'}"
      >
        <XCircle size={15} />
        Anulados
      </button>
    </div>

    <!-- Sede & Búsqueda -->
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

      <form onsubmit={handleSearchSubmit} class="relative w-full sm:w-72">
        <input
          type="text"
          bind:value={searchInput}
          placeholder="Buscar Nro., motivo, almacén o artículo..."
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

  <!-- TABLA DE TRASLADOS -->
  {#if data.error}
    <ConnectionErrorCard error={data.error} onRetry={() => invalidateAll()} />
  {:else if data.transfers && data.transfers.length > 0}
    <div class="glass rounded-[32px] border border-white/5 overflow-hidden shadow-2xl">
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="border-b border-border-subtle bg-surface-soft/50 text-text-muted text-xs font-bold uppercase tracking-wider">
              <th class="px-4 py-5">Nro. Traslado</th>
              <th class="px-4 py-5">Fecha</th>
              <th class="px-4 py-5">Ruta (Origen → Destino)</th>
              <th class="px-4 py-5">Motivo</th>
              <th class="px-4 py-5 text-center">Estado</th>
              {#if data.canSeeOthers}
                <th class="px-4 py-5 text-center">Usuario</th>
              {/if}
              <th class="px-4 py-5 text-right">Acción</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border-subtle/40 text-sm font-semibold">
            {#each data.transfers as item}
              {@const badge = getStatusBadge(item)}
              <tr class="hover:bg-surface-soft/40 transition-colors {item.anulado ? 'opacity-60' : ''}">
                <td class="px-4 py-4 font-mono font-black text-xs whitespace-nowrap {item.anulado ? 'line-through text-red-400' : 'text-brand-500'}">
                  {item.tras_num}
                </td>
                <td class="px-4 py-4 text-text-muted text-xs font-mono whitespace-nowrap">
                  {dayjs(item.fe_us_in || item.fecha).format("DD/MM/YYYY hh:mm A")}
                </td>
                <td class="px-4 py-4 whitespace-nowrap">
                  <div class="flex items-center gap-1.5 text-xs font-black text-text-base">
                    <span class="px-2 py-0.5 rounded-lg bg-surface-soft border border-border-subtle text-text-muted">
                      {item.des_orig || item.alm_orig}
                    </span>
                    <span class="text-brand-500">→</span>
                    {#if item.alm_dest}
                      <span class="px-2 py-0.5 rounded-lg bg-brand-500/10 border border-brand-500/20 text-brand-500">
                        {item.des_dest || item.alm_dest}
                      </span>
                    {:else}
                      <span class="px-2 py-0.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-500">
                        {item.des_tmp || "TEMPORAL"} ({item.alm_tmp || "999"})
                      </span>
                    {/if}
                  </div>
                </td>
                <td class="px-4 py-4 text-text-base max-w-[210px] truncate" title={item.motivo_glo}>
                  {item.motivo_glo || "---"}
                </td>
                <td class="px-4 py-4 text-center whitespace-nowrap">
                  <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider border {badge.bg}">
                    <badge.icon size={12} />
                    {badge.label}
                  </span>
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

                    <button
                      type="button"
                      onclick={() => openPrintReport(item.tras_num)}
                      class="p-2 rounded-xl bg-surface-soft hover:bg-brand-500/10 text-text-muted hover:text-brand-500 border border-border-subtle transition-all cursor-pointer"
                      title="Imprimir / PDF Reporte"
                    >
                      <Printer size={18} />
                    </button>

                    {#if canAuthorizeRow(item)}
                      <button
                        type="button"
                        onclick={() => promptConfirm(item)}
                        class="p-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-500 border border-emerald-500/30 transition-all cursor-pointer flex items-center justify-center"
                        title="Autorizar y Confirmar Recepción"
                      >
                        <CheckCircle size={18} />
                      </button>
                    {:else if canReverseRow(item)}
                      <button
                        type="button"
                        onclick={() => promptReverse(item)}
                        class="p-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 border border-amber-500/30 transition-all cursor-pointer flex items-center justify-center"
                        title="Reversar Confirmación a Tránsito"
                      >
                        <RotateCcw size={18} />
                      </button>
                    {/if}

                    {#if canEditRow(item)}
                      <a
                        href="/dashboard/warehouse/warehouse-transfers/new?tras_num={encodeURIComponent(item.tras_num)}&branch_id={encodeURIComponent(selectedBranch)}"
                        class="p-2 rounded-xl bg-surface-soft hover:bg-amber-500/10 text-text-muted hover:text-amber-500 border border-border-subtle transition-all cursor-pointer flex items-center justify-center"
                        title="Editar Traslado"
                      >
                        <Pen size={18} />
                      </a>
                    {/if}

                    {#if canVoidRow(item)}
                      <button
                        type="button"
                        onclick={() => promptVoid(item)}
                        class="p-2 rounded-xl bg-surface-soft hover:bg-red-500/10 text-text-muted hover:text-red-400 border border-border-subtle transition-all cursor-pointer flex items-center justify-center"
                        title="Anular Traslado"
                      >
                        <Ban size={18} />
                      </button>
                    {/if}

                    {#if canDeleteRow(item)}
                      <button
                        type="button"
                        onclick={() => promptDelete(item)}
                        class="p-2 rounded-xl bg-surface-soft hover:bg-red-500/15 text-text-muted hover:text-red-500 border border-border-subtle transition-all cursor-pointer flex items-center justify-center"
                        title="Eliminar Traslado Permanentemente"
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
            <span class="text-text-base font-bold">{totalPages}</span> (Total: {totalItems} traslados)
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
        <ArrowRightLeft size={44} />
      </div>
      <h2 class="text-2xl font-bold text-text-muted">Sin traslados registrados</h2>
      <p class="text-text-muted/60 max-w-sm">
        No se encontraron traslados entre almacenes con los filtros aplicados.
      </p>
    </div>
  {/if}
</div>

<!-- MODAL DETALLE DE TRASLADO -->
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
            <p class="text-sm font-bold text-text-muted">Cargando detalle del traslado...</p>
          </div>
        {:else if selectedDetail}
          {@const badge = getStatusBadge(selectedDetail)}
          <div class="text-center space-y-3">
            <div class="h-16 w-16 rounded-3xl bg-brand-500/20 text-brand-500 border border-brand-500/30 flex items-center justify-center mx-auto">
              <ArrowRightLeft size={30} />
            </div>
            <div class="space-y-1">
              <h2 class="text-2xl font-black tracking-tight text-text-base">
                Traslado {selectedDetail.tras_num}
              </h2>
              <p class="text-text-muted text-xs">{selectedDetail.motivo_glo || "---"}</p>
            </div>
          </div>

          <div class="p-4 rounded-2xl bg-surface-soft border border-border-subtle text-xs space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-2.5">
              <div class="flex flex-wrap items-center gap-2 font-black text-xs">
                <span class="px-2.5 py-1 rounded-lg bg-surface-base border border-border-subtle">{selectedDetail.des_orig} ({selectedDetail.alm_orig})</span>
                <span class="text-text-muted">→ {selectedDetail.des_tmp || "TEMPORAL"} ({selectedDetail.alm_tmp || "999"})</span>
                {#if selectedDetail.alm_dest}
                  <span class="text-text-muted">→</span>
                  <span class="px-2.5 py-1 rounded-lg bg-brand-500/10 border border-brand-500/20 text-brand-500">{selectedDetail.des_dest} ({selectedDetail.alm_dest})</span>
                {/if}
              </div>
              <span class="px-2.5 py-1 rounded-lg border text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 {badge.bg}">
                <badge.icon size={12} />
                {badge.label}
              </span>
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
              <div>
                <span class="text-[10px] text-text-muted font-black uppercase block">Emisión</span>
                <strong class="font-mono">{dayjs(selectedDetail.fe_us_in || selectedDetail.fecha).format("DD/MM/YYYY hh:mm A")}</strong>
              </div>
              <div>
                <span class="text-[10px] text-text-muted font-black uppercase block">Autorización</span>
                <strong class="font-mono">
                  {selectedDetail.confirma && selectedDetail.fec_conf
                    ? dayjs(selectedDetail.fec_conf).format("DD/MM/YYYY hh:mm A")
                    : "Pendiente"}
                </strong>
              </div>
              <div>
                <span class="text-[10px] text-text-muted font-black uppercase block">Moneda / Tasa</span>
                <strong class="font-mono">{selectedDetail.co_mone} ({formatNumber(selectedDetail.tasa)})</strong>
              </div>
              <div>
                <span class="text-[10px] text-text-muted font-black uppercase block">Usuario</span>
                <strong class="font-mono">{selectedDetail.co_us_in || "---"}</strong>
              </div>
            </div>
          </div>

          <div class="border border-border-subtle rounded-2xl overflow-hidden max-h-64 overflow-y-auto bg-surface-base/50">
            <table class="w-full text-left text-xs">
              <thead>
                <tr class="bg-surface-soft border-b border-border-subtle text-text-muted font-bold text-[10px] uppercase tracking-wider">
                  <th class="p-3">Código</th>
                  <th class="p-3">Artículo</th>
                  <th class="p-3 text-right">Cantidad</th>
                  <th class="p-3 text-right">Costo Unit.</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border-subtle/50 font-semibold text-[11px]">
                {#each selectedDetail.renglones || [] as r}
                  <tr class="hover:bg-surface-soft/40">
                    <td class="p-3 font-mono text-brand-500 font-bold whitespace-nowrap">{r.co_art}</td>
                    <td class="p-3 text-text-base">{r.art_des}</td>
                    <td class="p-3 text-right font-mono font-black whitespace-nowrap">
                      {formatNumber(r.total_art)} <span class="text-[10px] uppercase text-text-muted">{r.des_uni || r.co_uni}</span>
                    </td>
                    <td class="p-3 text-right font-mono whitespace-nowrap">
                      {formatNumber(r.cost_unit)}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onclick={() => openPrintReport(selectedDetail.tras_num)}
              class="h-12 px-5 rounded-2xl bg-surface-soft hover:bg-brand-500/10 text-text-base hover:text-brand-500 border border-border-subtle font-black text-xs uppercase flex items-center gap-2 cursor-pointer transition-all"
            >
              <Printer size={16} />
              Imprimir / PDF
            </button>

            {#if canAuthorizeRow(selectedDetail)}
              <button
                type="button"
                onclick={() => {
                  const target = selectedDetail;
                  detailModalOpen = false;
                  promptConfirm(target);
                }}
                class="h-12 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase flex items-center gap-2 cursor-pointer shadow-lg shadow-emerald-600/20"
              >
                <CheckCircle size={16} />
                Autorizar y Confirmar
              </button>
            {:else if canReverseRow(selectedDetail)}
              <button
                type="button"
                onclick={() => {
                  const target = selectedDetail;
                  detailModalOpen = false;
                  promptReverse(target);
                }}
                class="h-12 px-6 rounded-2xl bg-amber-600 hover:bg-amber-500 text-white font-black text-xs uppercase flex items-center gap-2 cursor-pointer shadow-lg shadow-amber-600/20"
              >
                <RotateCcw size={16} />
                Reversar Confirmación
              </button>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}

<!-- MODAL AUTORIZACIÓN / CONFIRMACIÓN -->
{#if confirmModalOpen && transferToConfirm}
  <div class="fixed inset-0 z-[100] flex items-center justify-center p-4" style="z-index: 100;" transition:fade={{ duration: 150 }}>
    <div
      class="fixed inset-0 bg-black/70 backdrop-blur-sm"
      onclick={() => !isConfirming && (confirmModalOpen = false)}
      role="button"
      tabindex="-1"
      onkeydown={(e) => e.key === "Escape" && !isConfirming && (confirmModalOpen = false)}
    ></div>

    <div class="bg-surface-raised w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[32px] border border-emerald-500/30 shadow-2xl relative z-10 p-6 md:p-8 space-y-5 text-text-base">
      <div class="text-center space-y-2">
        <div class="h-14 w-14 rounded-2xl bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 flex items-center justify-center mx-auto">
          <CheckCircle size={28} />
        </div>
        <h3 class="text-xl font-black">Autorizar Traslado {transferToConfirm.tras_num}</h3>
        <p class="text-xs text-text-muted leading-relaxed">
          Seleccione los artículos y cantidades a ingresar desde <strong class="text-text-base">{transferToConfirm.des_tmp || "TEMPORAL"} ({transferToConfirm.alm_tmp || "999"})</strong> hacia el almacén destino:
        </p>
      </div>

      <form
        method="POST"
        action="?/confirmTransfer"
        use:enhance={() => {
          isConfirming = true;
          return async ({ result }) => {
            isConfirming = false;
            if (result.type === "success") {
              toast.success((result.data as any)?.message || "Traslado autorizado.");
              confirmModalOpen = false;
              transferToConfirm = null;
              confirmItems = [];
              confirmPassword = "";
              await invalidateAll();
            } else if (result.type === "failure") {
              toast.error((result.data as any)?.message || "Error al autorizar el traslado.");
            } else {
              toast.error("Error al autorizar el traslado.");
            }
          };
        }}
        class="space-y-4"
      >
        <input type="hidden" name="branch_id" value={selectedBranch} />
        <input type="hidden" name="tras_num" value={transferToConfirm.tras_num} />
        <input
          type="hidden"
          name="selected_items"
          value={JSON.stringify(
            selectedConfirmItems.map((it) => ({
              reng_num: it.reng_num,
              co_art: it.co_art,
              confirm_qty: Math.min(Number(it.confirm_qty || 0), it.total_art),
            })),
          )}
        />
        <input type="hidden" name="unselected_action" value={confirmUnselectedAction} />

        <div class="space-y-1.5 text-left">
          <label for="confirm-alm-dest" class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1">
            Almacén Destino (Recepción) *
          </label>
          <select
            id="confirm-alm-dest"
            name="alm_dest"
            bind:value={confirmAlmDest}
            required
            class="w-full h-12 bg-surface-base border border-border-bold rounded-2xl px-4 text-sm font-bold text-text-base focus:outline-none focus:ring-2 focus:ring-emerald-500/50 cursor-pointer"
          >
            {#each (data.warehouses || []).filter((w: any) => String(w.co_alma || "").trim().toUpperCase() !== String(transferToConfirm.alm_orig || "").trim().toUpperCase()) as alma}
              <option value={alma.co_alma} class="bg-surface-raised text-text-base">
                {alma.des_alma || alma.co_alma} ({alma.co_alma})
              </option>
            {/each}
          </select>
        </div>

        <!-- SELECCIÓN DE ARTÍCULOS -->
        <div class="space-y-2 text-left">
          <div class="flex items-center justify-between px-1">
            <span class="text-[10px] font-black uppercase tracking-widest text-text-muted">
              Artículos a Confirmar ({selectedConfirmItems.length} de {confirmItems.length})
            </span>
            {#if confirmItems.length > 0 && !confirmDetailLoading}
              <label class="inline-flex items-center gap-2 text-[11px] font-bold text-text-base cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allConfirmChecked}
                  onchange={(e) => toggleAllConfirmItems((e.currentTarget as HTMLInputElement).checked)}
                  class="h-4 w-4 rounded accent-emerald-500 cursor-pointer"
                />
                Seleccionar todos
              </label>
            {/if}
          </div>

          {#if confirmDetailLoading}
            <div class="py-8 border border-border-subtle rounded-2xl bg-surface-base/50 text-center space-y-2">
              <Loader2 size={24} class="animate-spin text-emerald-500 mx-auto" />
              <p class="text-xs font-bold text-text-muted">Cargando artículos del traslado...</p>
            </div>
          {:else if confirmItems.length === 0}
            <div class="py-6 border border-border-subtle rounded-2xl bg-surface-base/50 text-center text-xs font-bold text-text-muted">
              No se encontraron artículos en este traslado.
            </div>
          {:else}
            <div class="border border-border-subtle rounded-2xl overflow-hidden max-h-56 overflow-y-auto bg-surface-base/50">
              <table class="w-full text-left text-xs">
                <thead>
                  <tr class="bg-surface-soft border-b border-border-subtle text-text-muted font-bold text-[10px] uppercase tracking-wider">
                    <th class="p-2.5 w-9 text-center">Sel.</th>
                    <th class="p-2.5">Código</th>
                    <th class="p-2.5">Artículo</th>
                    <th class="p-2.5 text-right">Enviado</th>
                    <th class="p-2.5 text-right w-28">Confirmar</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border-subtle/50 font-semibold text-[11px]">
                  {#each confirmItems as row}
                    <tr class="hover:bg-surface-soft/40 {!row.checked ? 'opacity-50' : ''}">
                      <td class="p-2.5 text-center">
                        <input
                          type="checkbox"
                          bind:checked={row.checked}
                          class="h-4 w-4 rounded accent-emerald-500 cursor-pointer"
                        />
                      </td>
                      <td class="p-2.5 font-mono text-brand-500 font-bold whitespace-nowrap">{row.co_art}</td>
                      <td class="p-2.5 text-text-base">{row.art_des}</td>
                      <td class="p-2.5 text-right font-mono whitespace-nowrap text-text-muted">
                        {formatNumber(row.total_art)} <span class="text-[10px] uppercase">{row.des_uni || row.co_uni}</span>
                      </td>
                      <td class="p-2.5 text-right">
                        <input
                          type="number"
                          min="0.0001"
                          max={row.total_art}
                          step="any"
                          disabled={!row.checked}
                          bind:value={row.confirm_qty}
                          onchange={() => updateConfirmItemQty(row.reng_num)}
                          class="w-24 h-8 px-2 rounded-lg bg-surface-base border border-border-bold text-right font-mono font-bold text-xs text-text-base focus:outline-none focus:border-emerald-500 disabled:opacity-40"
                        />
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>

        {#if hasConfirmRemainder && selectedConfirmItems.length > 0}
          <div class="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2 text-left">
            <span class="text-[10px] font-black uppercase tracking-widest text-amber-400 block">
              Acción para el remanente no seleccionado
            </span>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <label
                class="flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all {confirmUnselectedAction === 'keep_pending'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-text-base'
                  : 'bg-surface-base/60 border-border-subtle text-text-muted'}"
              >
                <input
                  type="radio"
                  name="unselected_action_choice"
                  value="keep_pending"
                  bind:group={confirmUnselectedAction}
                  class="mt-0.5 accent-emerald-500 cursor-pointer"
                />
                <div>
                  <span class="font-black block text-[11px]">Dejar remanente en tránsito</span>
                  <span class="text-[10px] opacity-80">Crea un nuevo traslado pendiente con lo restante.</span>
                </div>
              </label>

              <label
                class="flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all {confirmUnselectedAction === 'return_origin'
                  ? 'bg-amber-500/15 border-amber-500/40 text-text-base'
                  : 'bg-surface-base/60 border-border-subtle text-text-muted'}"
              >
                <input
                  type="radio"
                  name="unselected_action_choice"
                  value="return_origin"
                  bind:group={confirmUnselectedAction}
                  class="mt-0.5 accent-amber-500 cursor-pointer"
                />
                <div>
                  <span class="font-black block text-[11px]">Devolver al almacén origen</span>
                  <span class="text-[10px] opacity-80">Retorna lo restante a {transferToConfirm.des_orig || transferToConfirm.alm_orig}.</span>
                </div>
              </label>
            </div>
          </div>
        {/if}

        <div class="space-y-1.5 text-left">
          <label for="confirm-tras-pass" class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1">
            Contraseña de Confirmación *
          </label>
          <div class="relative">
            <Lock size={18} class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40" />
            <input
              id="confirm-tras-pass"
              type="password"
              name="password"
              bind:value={confirmPassword}
              required
              placeholder="Introduzca su contraseña"
              class="w-full h-12 bg-surface-base border border-border-bold rounded-2xl pl-12 pr-4 focus:border-emerald-500 outline-none transition-all text-sm text-text-base"
            />
          </div>
        </div>

        <div class="flex gap-3 pt-2">
          <button
            type="button"
            disabled={isConfirming}
            onclick={() => (confirmModalOpen = false)}
            class="flex-1 h-12 rounded-2xl bg-surface-soft hover:bg-surface-strong text-text-muted font-bold text-xs uppercase cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isConfirming || confirmDetailLoading || !confirmAlmDest || !confirmPassword || selectedConfirmItems.length === 0}
            class="flex-1 h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {#if isConfirming}
              <Loader2 size={16} class="animate-spin" />
              Autorizando...
            {:else}
              Autorizar ({selectedConfirmItems.length})
            {/if}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<!-- MODAL REVERSAR CONFIRMACIÓN -->
{#if reverseModalOpen && transferToReverse}
  <div class="fixed inset-0 z-[100] flex items-center justify-center p-4" style="z-index: 100;" transition:fade={{ duration: 150 }}>
    <div
      class="fixed inset-0 bg-black/70 backdrop-blur-sm"
      onclick={() => !isReversing && (reverseModalOpen = false)}
      role="button"
      tabindex="-1"
      onkeydown={(e) => e.key === "Escape" && !isReversing && (reverseModalOpen = false)}
    ></div>

    <div class="bg-surface-raised w-full max-w-md rounded-[32px] border border-amber-500/30 shadow-2xl relative z-10 p-6 md:p-8 space-y-6 text-text-base">
      <div class="text-center space-y-2">
        <div class="h-14 w-14 rounded-2xl bg-amber-500/15 text-amber-500 border border-amber-500/30 flex items-center justify-center mx-auto">
          <RotateCcw size={28} />
        </div>
        <h3 class="text-xl font-black">Reversar Traslado {transferToReverse.tras_num}</h3>
        <p class="text-xs text-text-muted leading-relaxed">
          Se devolverá el stock desde <strong class="text-text-base">{transferToReverse.des_dest || transferToReverse.alm_dest}</strong> hacia <strong class="text-text-base">{transferToReverse.des_tmp || "TEMPORAL"} ({transferToReverse.alm_tmp || "999"})</strong> y el documento volverá a estado <strong class="text-amber-500">En Tránsito</strong>.
        </p>
      </div>

      <form
        method="POST"
        action="?/reverseTransfer"
        use:enhance={() => {
          isReversing = true;
          return async ({ result }) => {
            isReversing = false;
            if (result.type === "success") {
              toast.success((result.data as any)?.message || "Confirmación reversada.");
              reverseModalOpen = false;
              transferToReverse = null;
              reversePassword = "";
              await invalidateAll();
            } else if (result.type === "failure") {
              toast.error((result.data as any)?.message || "Error al reversar el traslado.");
            } else {
              toast.error("Error al reversar el traslado.");
            }
          };
        }}
        class="space-y-4"
      >
        <input type="hidden" name="branch_id" value={selectedBranch} />
        <input type="hidden" name="tras_num" value={transferToReverse.tras_num} />

        <div class="space-y-1.5 text-left">
          <label for="reverse-tras-pass" class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1">
            Contraseña de Confirmación *
          </label>
          <div class="relative">
            <Lock size={18} class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40" />
            <input
              id="reverse-tras-pass"
              type="password"
              name="password"
              bind:value={reversePassword}
              required
              placeholder="Introduzca su contraseña"
              class="w-full h-12 bg-surface-base border border-border-bold rounded-2xl pl-12 pr-4 focus:border-amber-500 outline-none transition-all text-sm text-text-base"
            />
          </div>
        </div>

        <div class="flex gap-3 pt-2">
          <button
            type="button"
            disabled={isReversing}
            onclick={() => (reverseModalOpen = false)}
            class="flex-1 h-12 rounded-2xl bg-surface-soft hover:bg-surface-strong text-text-muted font-bold text-xs uppercase cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isReversing || !reversePassword}
            class="flex-1 h-12 rounded-2xl bg-amber-600 hover:bg-amber-500 text-white font-black text-xs uppercase flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {#if isReversing}
              <Loader2 size={16} class="animate-spin" />
              Reversando...
            {:else}
              Confirmar Reverso
            {/if}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<!-- MODAL ANULACIÓN -->
{#if voidModalOpen && transferToVoid}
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
        <h3 class="text-xl font-black">Anular Traslado {transferToVoid.tras_num}</h3>
        <p class="text-xs text-text-muted">
          Esta acción marcará el traslado como anulado en Profit Plus y devolverá el stock al almacén origen ({transferToVoid.des_orig || transferToVoid.alm_orig}).
        </p>
      </div>

      <form
        method="POST"
        action="?/voidTransfer"
        use:enhance={() => {
          isVoiding = true;
          return async ({ result }) => {
            isVoiding = false;
            if (result.type === "success") {
              toast.success((result.data as any)?.message || "Traslado anulado.");
              voidModalOpen = false;
              transferToVoid = null;
              await invalidateAll();
            } else if (result.type === "failure") {
              toast.error((result.data as any)?.message || "Error al anular el traslado.");
            } else {
              toast.error("Error al anular el traslado.");
            }
          };
        }}
        class="flex gap-3"
      >
        <input type="hidden" name="branch_id" value={selectedBranch} />
        <input type="hidden" name="tras_num" value={transferToVoid.tras_num} />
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
{#if deleteModalOpen && transferToDelete}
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
        <h3 class="text-xl font-black">Eliminar Traslado {transferToDelete.tras_num}</h3>
        <p class="text-xs text-text-muted leading-relaxed">
          ¿Estás seguro de eliminar permanentemente este traslado? Se eliminará el registro de Profit Plus{transferToDelete.anulado ? "" : " y se revertirá el stock hacia el almacén origen"}.
        </p>
      </div>

      <form
        method="POST"
        action="?/deleteTransfer"
        use:enhance={() => {
          isDeleting = true;
          return async ({ result }) => {
            isDeleting = false;
            if (result.type === "success") {
              toast.success((result.data as any)?.message || "Traslado eliminado permanentemente.");
              deleteModalOpen = false;
              transferToDelete = null;
              deletePassword = "";
              await invalidateAll();
            } else if (result.type === "failure") {
              toast.error((result.data as any)?.message || "Error al eliminar el traslado.");
            } else {
              toast.error("Error al eliminar el traslado.");
            }
          };
        }}
        class="space-y-4"
      >
        <input type="hidden" name="branch_id" value={selectedBranch} />
        <input type="hidden" name="tras_num" value={transferToDelete.tras_num} />

        <div class="space-y-2 text-left">
          <label
            for="delete-tras-pass"
            class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1"
          >
            Contraseña de Confirmación
          </label>
          <div class="relative">
            <Lock size={18} class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40" />
            <input
              id="delete-tras-pass"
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
