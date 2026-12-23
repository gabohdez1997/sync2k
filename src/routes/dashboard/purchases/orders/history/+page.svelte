<script lang="ts">
  import { fade, slide } from 'svelte/transition';
  import { 
    Hash, DollarSign, Pen, Trash2, 
    ChevronLeft, ChevronRight,
    Plus, Clock, MoreVertical, Store,
    Printer, Trash, AlertCircle, FileText, Lock, Loader2, Check,
    Ban, Building, ShoppingCart, User, Filter, ShieldCheck
  } from 'lucide-svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/stores';
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import SearchBar from '$lib/components/ui/SearchBar.svelte';
  import Combobox from '$lib/components/ui/Combobox.svelte';
  import ConnectionErrorCard from '$lib/components/ui/ConnectionErrorCard.svelte';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import dayjs from 'dayjs';
  import 'dayjs/locale/es';

  let { data } = $props();

  dayjs.locale('es');

  let isSearching = $state(false);
  let showDeleteModal = $state(false);
  let orderToDelete = $state<any>(null);
  let deletePassword = $state('');
  let isDeleting = $state(false);

  let showVoidModal = $state(false);
  let orderToVoid = $state<any>(null);
  let voidPassword = $state('');
  let isVoiding = $state(false);

  let showVoidAllModal = $state(false);
  let voidAllPassword = $state('');
  let isVoidingAll = $state(false);

  let showAuthorizeModal = $state(false);
  let orderToAuthorize = $state<any>(null);
  let authorizePassword = $state('');
  let isAuthorizing = $state(false);

  let selectedBranchName = $derived(
    data.branches?.find((b: any) => b.id === data.selectedBranchId)?.name || 'Sucursal actual'
  );

  // Filtros
  let filterDoc = $state('');
  let filterSearch = $state('');
  let filterSede = $state('');
  let filterFecD = $state(data.filters?.fec_d || data.filters?.desde || '');
  let filterFecH = $state(data.filters?.fec_h || data.filters?.hasta || '');
  let filterStatus = $state(data.filters?.status || '');
  let pdfMode = $state<'all' | 'received' | 'pending'>('all');

  const statusFilterOptions = [
    { value: '0', label: 'Sin procesar' },
    { value: '1', label: 'Parcial procesada' },
    { value: '2', label: 'Procesada' },
    { value: '3', label: 'Anulada' }
  ];

  const pdfModeOptions = [
    { value: 'all', label: 'PDF: Orden completa' },
    { value: 'received', label: 'PDF: Solo recepcionados' },
    { value: 'pending', label: 'PDF: Solo pendientes' }
  ];

  $effect(() => {
    filterDoc = data.filters?.doc_num || '';
    filterSearch = data.filters?.search || '';
    filterSede = data.selectedBranchId || '';
    filterFecD = data.filters?.fec_d || data.filters?.desde || '';
    filterFecH = data.filters?.fec_h || data.filters?.hasta || '';
    filterStatus = data.filters?.status || '';
  });

  function applyFilters() {
    const params = new URLSearchParams($page.url.searchParams);
    if (filterDoc) params.set('doc_num', filterDoc); else params.delete('doc_num');
    if (filterSearch) params.set('search', filterSearch); else params.delete('search');
    if (filterSede) params.set('branch_id', filterSede);
    if (filterFecD) params.set('fec_d', filterFecD); else params.delete('fec_d');
    if (filterFecH) params.set('fec_h', filterFecH); else params.delete('fec_h');
    if (filterStatus) params.set('status', filterStatus); else params.delete('status');
    params.set('page', '1');
    goto(`?${params.toString()}`);
  }

  function clearFilters() {
    filterSearch = '';
    filterDoc = '';
    filterFecD = '';
    filterFecH = '';
    filterStatus = '';
    applyFilters();
  }

  function changePage(p: number) {
    const params = new URLSearchParams($page.url.searchParams);
    params.set('page', p.toString());
    goto(`?${params.toString()}`);
  }

  const statuses: Record<string, { label: string; class: string }> = {
    '0': { label: 'Sin procesar', class: 'bg-amber-500/10 text-amber-400 border-amber-500/20' },
    '1': { label: 'Parcial procesada', class: 'bg-blue-500/10 text-blue-500 border-blue-500/20' },
    '2': { label: 'Procesada', class: 'bg-green-500/10 text-green-500 border-green-500/20' },
    'anulada': { label: 'Anulada', class: 'bg-red-500/10 text-red-500 border-red-500/20' },
    'default': { label: 'Desconocido', class: 'bg-gray-500/10 text-gray-500 border-gray-500/20' }
  };

  function getStatus(order: any) {
    if (order.anulado) return statuses['anulada'];
    const st = String(order?.status ?? '').trim();
    return statuses[st] || statuses['default'];
  }

  function canDeleteOrder(order: any) {
    const st = String(order?.status ?? '').trim();
    return !order?.anulado && st === '0';
  }

  function isPendingAuth(order: any) {
    return String(order?.auth_status || 'AUTORIZADA').trim().toUpperCase() === 'PENDIENTE';
  }

  function canEditOrder(order: any) {
    const st = String(order?.status ?? '').trim();
    const creator = String(order?.co_us_in || '').trim().toUpperCase();
    const currentUser = String(data.currentProfitUser || '').trim().toUpperCase();
    return !order?.anulado && st === '0' && Boolean(currentUser) && creator === currentUser;
  }

  function canAuthorizeOrder(order: any) {
    const st = String(order?.status ?? '').trim();
    return Boolean(data.canAuthorize) && !order?.anulado && st !== '2' && isPendingAuth(order);
  }

  function openAuthorizeModal(order: any) {
    orderToAuthorize = order;
    authorizePassword = '';
    showAuthorizeModal = true;
  }

  function openDeleteModal(order: any) {
    orderToDelete = order;
    deletePassword = '';
    showDeleteModal = true;
  }

  function openVoidModal(order: any) {
    orderToVoid = order;
    voidPassword = '';
    showVoidModal = true;
  }
</script>

<svelte:head>
  <title>Historial de Órdenes de Compra | Profit Cloud</title>
</svelte:head>

<div class="space-y-6" in:fade>
  <!-- TOP HEADER -->
  <PageHeader
    title="Historial de Órdenes de Compra"
    icon={Clock}
    badge={data.pagination?.total}
  >
    {#snippet actions()}
      {#if data.canVoid}
        <button
          onclick={() => {
            voidAllPassword = '';
            showVoidAllModal = true;
          }}
          class="header-btn-danger"
        >
          <Ban size={16} />
          Anular Todos
        </button>
      {/if}

      {#if data.canCreate}
        <button
          onclick={() => {
            goto('/dashboard/purchases/orders');
          }}
          class="header-btn-primary"
        >
          <Plus size={16} />
          Nueva Orden de Compra
        </button>
      {/if}
    {/snippet}
  </PageHeader>

  <!-- SEARCH & FILTERS ROW -->
  <div class="glass p-4 rounded-3xl border border-white/5 shadow-2xl grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-4 items-center relative z-20 mb-8 w-full">
    {#if data.branches && data.branches.length > 1}
      <div class="w-full">
        <Combobox
          options={data.branches.map((b: any) => ({ value: b.id, label: b.name }))}
          bind:value={filterSede}
          placeholder="Sucursal..."
          allLabel="Todas las Sucursales"
          icon={Store}
          class="w-full h-12"
          onchange={() => applyFilters()}
        />
      </div>
    {/if}

    <div class="w-full {!(data.branches && data.branches.length > 1) ? 'xl:col-span-2' : ''}">
      <SearchBar 
        bind:value={filterSearch} 
        isSearching={isSearching} 
        onsubmit={applyFilters} 
        placeholder="Buscar por documento, proveedor o RIF..."
        className="w-full h-12"
      />
    </div>

    <!-- Date From -->
    <div class="w-full">
      <input
        type="date"
        bind:value={filterFecD}
        onchange={() => applyFilters()}
        placeholder="Desde"
        class="w-full h-12 px-4 bg-surface-soft border border-border-subtle rounded-2xl text-xs font-bold text-text-base focus:border-brand-500 outline-none transition-all"
        title="Fecha Emisión Desde"
      />
    </div>

    <!-- Date To -->
    <div class="w-full">
      <input
        type="date"
        bind:value={filterFecH}
        onchange={() => applyFilters()}
        placeholder="Hasta"
        class="w-full h-12 px-4 bg-surface-soft border border-border-subtle rounded-2xl text-xs font-bold text-text-base focus:border-brand-500 outline-none transition-all"
        title="Fecha Emisión Hasta"
      />
    </div>

    <!-- Status -->
    <div class="w-full">
      <Combobox
        options={statusFilterOptions}
        bind:value={filterStatus}
        placeholder="Estatus..."
        allLabel="Todos los estatus"
        icon={Filter}
        class="w-full h-12"
        onchange={() => applyFilters()}
      />
    </div>

    <!-- PDF Preview Mode -->
    <div class="w-full">
      <Combobox
        options={pdfModeOptions}
        bind:value={pdfMode}
        placeholder="Modo PDF..."
        icon={Printer}
        clearable={false}
        searchable={false}
        class="w-full h-12"
      />
    </div>
  </div>

  <!-- MAIN LIST -->
  {#if data.error}
    <ConnectionErrorCard error={data.error} />
  {:else}
  <div class="bg-surface-raised/50 backdrop-blur-md rounded-[32px] border border-border-subtle shadow-2xl overflow-hidden min-h-[400px]">
    <div class="overflow-x-auto">
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="bg-surface-soft/50 border-b border-border-subtle">
            <th class="px-6 py-5 text-xs font-black uppercase tracking-[0.1em] text-text-muted">Fechas</th>
            <th class="px-6 py-5 text-xs font-black uppercase tracking-[0.1em] text-text-muted">Documento</th>
            <th class="px-6 py-5 text-xs font-black uppercase tracking-[0.1em] text-text-muted">Proveedor</th>
            <th class="px-6 py-5 text-xs font-black uppercase tracking-[0.1em] text-text-muted text-right">Monto</th>
            <th class="px-6 py-5 text-xs font-black uppercase tracking-[0.1em] text-text-muted text-center">Estatus</th>
            <th class="px-6 py-5 text-xs font-black uppercase tracking-[0.1em] text-text-muted text-center">Acciones</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border-subtle/30">
          {#if !data.orders || data.orders.length === 0}
            <tr>
              <td colspan="6" class="px-6 py-32 text-center text-text-muted">
                <ShoppingCart size={48} class="mx-auto mb-4 opacity-20 text-text-muted" />
                <p class="text-xl font-bold">No se encontraron órdenes de compra</p>
                <p class="text-sm mt-1">Intenta con otros filtros o selecciona otra sede.</p>
                {#if filterSearch || filterFecD || filterFecH || filterStatus}
                  <button
                    onclick={clearFilters}
                    class="mt-4 px-4 py-2 bg-brand-500/10 hover:bg-brand-500/20 text-brand-500 text-xs font-black rounded-xl transition-all cursor-pointer"
                  >
                    Limpiar filtros
                  </button>
                {/if}
              </td>
            </tr>
          {:else}
            {#each data.orders as order}
              {@const statusObj = getStatus(order)}
              {@const docRate = Number(order.tasa) > 0 ? Number(order.tasa) : 1}
              {@const totalBs = Number(order.total_neto) || 0}
              {@const totalUSD = totalBs / docRate}
              <tr class="hover:bg-brand-500/5 transition-colors group">
                <td class="px-6 py-5">
                  <div class="flex flex-col space-y-2">
                    <div class="flex items-center gap-2" title="Fecha de Creación">
                      <span class="text-[9px] font-black uppercase tracking-wider text-brand-400 bg-brand-500/10 px-1.5 py-0.5 rounded leading-none shrink-0 w-14 text-center">Creación</span>
                      <div class="flex flex-col">
                        <span class="text-xs font-bold text-text-base leading-tight">{dayjs(order.fec_reg || order.fec_emis).format('DD/MM/YYYY')}</span>
                        <span class="text-[10px] text-text-muted/70 leading-none">{dayjs(order.fec_reg || order.fec_emis).format('hh:mm A')}</span>
                      </div>
                    </div>
                    {#if order.fec_us_mo}
                      <div class="flex items-center gap-2" title="Fecha de Última Modificación">
                        <span class="text-[9px] font-black uppercase tracking-wider text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded leading-none shrink-0 w-14 text-center">Edición</span>
                        <div class="flex flex-col">
                          <span class="text-xs font-bold text-text-base leading-tight">{dayjs(order.fec_us_mo).format('DD/MM/YYYY')}</span>
                          <span class="text-[10px] text-text-muted/70 leading-none">{dayjs(order.fec_us_mo).format('hh:mm A')}</span>
                        </div>
                      </div>
                    {:else}
                      <div class="flex items-center gap-2 opacity-40">
                        <span class="text-[9px] font-black uppercase tracking-wider text-text-muted bg-white/5 px-1.5 py-0.5 rounded leading-none shrink-0 w-14 text-center">Edición</span>
                        <span class="text-[10px] font-bold text-text-muted font-mono leading-none">Sin modificar</span>
                      </div>
                    {/if}
                  </div>
                </td>

                <td class="px-6 py-5">
                  <div class="flex items-center gap-2">
                    <span class="px-2 py-1 rounded-md bg-surface-soft border border-border-subtle text-xs font-black text-brand-500 group-hover:bg-brand-500 group-hover:border-brand-500 group-hover:text-white transition-all whitespace-nowrap font-mono">
                      {order.doc_num}
                    </span>
                  </div>
                  {#if order.n_control}
                    <div class="text-[10px] text-text-muted font-mono mt-1">
                      Ref: {order.n_control}
                    </div>
                  {/if}
                </td>

                <td class="px-6 py-5">
                  <div class="flex flex-col max-w-[220px]">
                    <span class="text-sm font-bold text-text-base truncate">{order.prov_des || order.co_prov || 'SIN PROVEEDOR'}</span>
                    <span class="text-[10px] text-text-muted font-black tracking-widest font-mono">{order.rif || order.co_prov}</span>
                  </div>
                </td>

                <td class="px-6 py-5 text-right font-bold whitespace-nowrap">
                  <div class="text-base text-text-base">
                    <span class="text-text-muted text-xs font-medium mr-1">USD</span>
                    {totalUSD.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div class="text-xs text-text-muted/60 mt-0.5">
                    <span>Bs. </span>
                    {totalBs.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    <span class="text-[10px] text-text-muted/40 ml-1">(Tasa: {docRate.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})</span>
                  </div>
                </td>

                <td class="px-6 py-5 text-center">
                  <div class="flex flex-col items-center gap-1.5">
                    <span class="px-3 py-1 rounded-full border text-[10px] font-black uppercase tracking-widest whitespace-nowrap {statusObj.class}">
                      {statusObj.label}
                    </span>
                    {#if !order.anulado}
                      {#if isPendingAuth(order)}
                        <span class="px-2.5 py-0.5 rounded-full border text-[9px] font-black uppercase tracking-wider whitespace-nowrap bg-orange-500/15 text-orange-500 border-orange-500/30">
                          Pend. Autoriz.
                        </span>
                      {:else if order.auth_by}
                        <span
                          class="px-2.5 py-0.5 rounded-full border text-[9px] font-black uppercase tracking-wider whitespace-nowrap bg-emerald-500/10 text-emerald-500 border-emerald-500/25"
                          title={`Autorizada por ${order.auth_by}${order.auth_at ? ` el ${order.auth_at}` : ''}`}
                        >
                          Autorizada
                        </span>
                      {/if}
                    {/if}
                  </div>
                </td>

                <td class="px-6 py-5 text-center whitespace-nowrap">
                  <div class="flex items-center justify-center gap-2">
                    <a
                      href={`/dashboard/purchases/orders/${encodeURIComponent(order.doc_num)}/print?branch_id=${order.sede_id || order._branch_id || filterSede || data.selectedBranchId}&mode=${pdfMode}`}
                      target="_blank"
                      class="p-2 text-text-muted hover:text-brand-500 hover:bg-brand-500/10 rounded-xl transition-all cursor-pointer flex items-center justify-center"
                      title={pdfMode === 'received'
                        ? 'Imprimir / Ver PDF (Solo artículos recepcionados)'
                        : pdfMode === 'pending'
                          ? 'Imprimir / Ver PDF (Solo artículos pendientes)'
                          : 'Imprimir / Ver PDF (Orden completa)'}
                    >
                      <Printer size={18} />
                    </a>

                    {#if canAuthorizeOrder(order)}
                      <button
                        type="button"
                        onclick={() => openAuthorizeModal(order)}
                        class="p-2 text-emerald-500 hover:text-white hover:bg-emerald-600 bg-emerald-500/10 border border-emerald-500/25 rounded-xl transition-all cursor-pointer flex items-center justify-center"
                        title="Autorizar Orden de Compra"
                      >
                        <ShieldCheck size={18} />
                      </button>
                    {/if}

                    {#if data.canUpdate && canEditOrder(order)}
                      <a
                        href={`/dashboard/purchases/orders?doc_num=${encodeURIComponent(order.doc_num)}&branch_id=${order.sede_id || order._branch_id || filterSede || data.selectedBranchId}`}
                        class="p-2 text-text-muted hover:text-brand-500 hover:bg-brand-500/10 rounded-xl transition-all cursor-pointer flex items-center justify-center"
                        title="Editar Orden"
                      >
                        <Pen size={18} />
                      </a>
                    {/if}

                    {#if data.canVoid && !order.anulado && String(order.status).trim() === '0'}
                      <button
                        type="button"
                        onclick={() => openVoidModal(order)}
                        class="p-2 text-text-muted hover:text-amber-500 hover:bg-amber-500/10 rounded-xl transition-all cursor-pointer flex items-center justify-center"
                        title="Anular Orden"
                      >
                        <Ban size={18} />
                      </button>
                    {/if}

                    {#if data.canDelete && canDeleteOrder(order)}
                      <button
                        type="button"
                        onclick={() => openDeleteModal(order)}
                        class="p-2 text-text-muted hover:text-red-500 hover:bg-red-500/10 rounded-xl transition-all cursor-pointer flex items-center justify-center"
                        title="Eliminar Orden"
                      >
                        <Trash2 size={18} />
                      </button>
                    {/if}
                  </div>
                </td>
              </tr>
            {/each}
          {/if}
        </tbody>
      </table>
    </div>

    <!-- PAGINACIÓN -->
    {#if data.pagination && data.pagination.pages > 1}
      <div class="p-4 border-t border-border-subtle flex items-center justify-between">
        <div class="text-xs text-text-muted font-medium">
          Página {data.pagination.currentPage} de {data.pagination.pages} ({data.pagination.total} órdenes en total)
        </div>
        <div class="flex items-center gap-2">
          <button
            disabled={data.pagination.currentPage <= 1}
            onclick={() => changePage(data.pagination.currentPage - 1)}
            class="p-2 rounded-xl bg-surface-soft border border-border-subtle text-text-base disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            disabled={data.pagination.currentPage >= data.pagination.pages}
            onclick={() => changePage(data.pagination.currentPage + 1)}
            class="p-2 rounded-xl bg-surface-soft border border-border-subtle text-text-base disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    {/if}
  </div>
  {/if}
</div>

<!-- Modal Eliminar -->
{#if showDeleteModal}
  <div class="fixed inset-0 z-[60] flex items-center justify-center p-4">
    <div
      class="absolute inset-0 bg-black/60 backdrop-blur-sm"
      onclick={() => !isDeleting && (showDeleteModal = false)}
      onkeydown={(e) =>
        e.key === "Escape" && !isDeleting && (showDeleteModal = false)}
      role="button"
      tabindex="-1"
    ></div>

    <div
      class="bg-surface-raised w-full max-w-md rounded-[40px] border border-border-bold shadow-2xl relative z-10 overflow-hidden text-text-base"
      transition:slide
    >
      <div class="p-8 text-center space-y-6">
        <div
          class="h-20 w-20 rounded-3xl bg-red-500/20 text-red-500 flex items-center justify-center mx-auto shadow-lg shadow-red-500/10"
        >
          <Trash2 size={40} />
        </div>

        <div class="space-y-2">
          <h2 class="text-2xl font-black tracking-tight text-text-base">Confirmar Eliminación</h2>
          <p class="text-text-muted text-sm px-4">
            ¿Estás seguro de que deseas eliminar la orden de compra
            <span class="text-text-base font-bold">{orderToDelete?.doc_num}</span>?
            Esta acción es irreversible en Profit Plus.
          </p>
          {#if orderToDelete}
            {@const oStatus = getStatus(orderToDelete)}
            <div class="text-left p-4 rounded-2xl bg-surface-soft border border-border-subtle space-y-2">
              <p class="text-xs text-text-muted"><span class="font-bold text-text-base">Proveedor:</span> {orderToDelete.prov_des || orderToDelete.co_prov}</p>
              <p class="text-xs text-text-muted"><span class="font-bold text-text-base">Fecha:</span> {dayjs(orderToDelete.fec_emis).format('DD/MM/YYYY HH:mm')}</p>
              <p class="text-xs text-text-muted">
                <span class="font-bold text-text-base">Monto:</span>
                {orderToDelete.co_mone === 'BS'
                  ? `Bs ${Number(orderToDelete.total_neto || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : `$ ${(Number(orderToDelete.total_neto || 0) / (Number(orderToDelete.tasa) > 0 ? Number(orderToDelete.tasa) : 1)).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                }
              </p>
              <p class="text-xs text-text-muted flex items-center gap-2">
                <span class="font-bold text-text-base">Estatus:</span>
                <span class="px-2 py-0.5 rounded-full border text-[10px] font-black uppercase tracking-widest {oStatus.class}">
                  {oStatus.label}
                </span>
              </p>
              {#if !canDeleteOrder(orderToDelete)}
                <p class="text-xs text-red-500 font-bold">
                  Solo se pueden eliminar órdenes de compra en estado "Sin procesar".
                </p>
              {/if}
            </div>
          {/if}
        </div>

        <form
          method="POST"
          action="?/deleteOrder"
          use:enhance={() => {
            isDeleting = true;
            return async ({ result, update }) => {
              await update();
              isDeleting = false;

              if (result.type === 'success') {
                showDeleteModal = false;
                toast.success((result as any).data?.message || 'Orden de compra eliminada con éxito');
              } else if (result.type === 'failure' && (result as any).data?.message) {
                toast.error((result as any).data.message);
              } else {
                toast.error('Error al eliminar la orden de compra');
              }
            };
          }}
          class="space-y-4 pt-4"
        >
          <input type="hidden" name="doc_num" value={orderToDelete?.doc_num} />
          <input type="hidden" name="branch_id" value={orderToDelete?.sede_id || orderToDelete?._branch_id || data.selectedBranchId} />

          <div class="space-y-2 text-left">
            <label
              class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1"
              for="del-pass">Contraseña de Confirmación</label
            >
            <div class="relative">
              <Lock
                size={18}
                class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40"
              />
              <input
                id="del-pass"
                type="password"
                name="password"
                bind:value={deletePassword}
                required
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
              disabled={isDeleting || !deletePassword || !canDeleteOrder(orderToDelete)}
              class="flex-1 h-14 rounded-2xl font-bold bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-500/20 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {#if isDeleting}
                <Loader2 size={18} class="animate-spin" />
              {:else}
                <Check size={18} />
                Eliminar
              {/if}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
{/if}

<!-- Modal Anular -->
{#if showVoidModal}
  <div class="fixed inset-0 z-[60] flex items-center justify-center p-4">
    <div
      class="absolute inset-0 bg-black/60 backdrop-blur-sm"
      onclick={() => !isVoiding && (showVoidModal = false)}
      onkeydown={(e) =>
        e.key === "Escape" && !isVoiding && (showVoidModal = false)}
      role="button"
      tabindex="-1"
    ></div>

    <div
      class="bg-surface-raised w-full max-w-md rounded-[40px] border border-border-bold shadow-2xl relative z-10 overflow-hidden text-text-base"
      transition:slide
    >
      <div class="p-8 text-center space-y-6">
        <div
          class="h-20 w-20 rounded-3xl bg-amber-500/20 text-amber-500 flex items-center justify-center mx-auto shadow-lg shadow-amber-500/10"
        >
          <Ban size={40} />
        </div>

        <div class="space-y-2">
          <h2 class="text-2xl font-black tracking-tight text-text-base">Confirmar Anulación</h2>
          <p class="text-text-muted text-sm px-4">
            ¿Estás seguro de que deseas anular la orden de compra
            <span class="text-text-base font-bold">{orderToVoid?.doc_num}</span>?
            Esta acción no eliminará físicamente el documento, pero lo marcará como anulado y liberará sus renglones.
          </p>
          {#if orderToVoid}
            {@const qStatus = getStatus(orderToVoid)}
            <div class="text-left p-4 rounded-2xl bg-surface-soft border border-border-subtle space-y-2">
              <p class="text-xs text-text-muted"><span class="font-bold text-text-base">Proveedor:</span> {orderToVoid.prov_des || orderToVoid.co_prov}</p>
              <p class="text-xs text-text-muted"><span class="font-bold text-text-base">Fecha:</span> {dayjs(orderToVoid.fec_emis).format('DD/MM/YYYY HH:mm')}</p>
              <p class="text-xs text-text-muted">
                <span class="font-bold text-text-base">Monto:</span>
                {orderToVoid.co_mone === 'BS'
                  ? `Bs ${Number(orderToVoid.total_neto || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : `$ ${(Number(orderToVoid.total_neto || 0) / (Number(orderToVoid.tasa) > 0 ? Number(orderToVoid.tasa) : 1)).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                }
              </p>
              <p class="text-xs text-text-muted flex items-center gap-2">
                <span class="font-bold text-text-base">Estatus:</span>
                <span class="px-2 py-0.5 rounded-full border text-[10px] font-black uppercase tracking-widest {qStatus.class}">
                  {qStatus.label}
                </span>
              </p>
              {#if orderToVoid.anulado || String(orderToVoid.status).trim() !== '0'}
                <p class="text-xs text-red-500 font-bold">
                  Solo se pueden anular órdenes de compra en estado "Sin procesar".
                </p>
              {/if}
            </div>
          {/if}
        </div>

        <form
          method="POST"
          action="?/anularOrder"
          use:enhance={() => {
            isVoiding = true;
            return async ({ result, update }) => {
              await update();
              isVoiding = false;

              if (result.type === 'success') {
                showVoidModal = false;
                toast.success((result as any).data?.message || 'Orden de compra anulada con éxito');
              } else if (result.type === 'failure' && (result as any).data?.message) {
                toast.error((result as any).data.message);
              } else {
                toast.error('Error al anular la orden de compra');
              }
            };
          }}
          class="space-y-4 pt-4"
        >
          <input type="hidden" name="doc_num" value={orderToVoid?.doc_num} />
          <input type="hidden" name="branch_id" value={orderToVoid?.sede_id || orderToVoid?._branch_id || data.selectedBranchId} />

          <div class="space-y-2 text-left">
            <label
              class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1"
              for="void-pass">Contraseña de Confirmación</label
            >
            <div class="relative">
              <Lock
                size={18}
                class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40"
              />
              <input
                id="void-pass"
                type="password"
                name="password"
                bind:value={voidPassword}
                required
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
              disabled={isVoiding || !voidPassword || (orderToVoid?.anulado || String(orderToVoid?.status).trim() !== '0')}
              class="flex-1 h-14 rounded-2xl font-bold bg-amber-500 hover:bg-amber-600 text-white shadow-lg shadow-amber-500/20 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {#if isVoiding}
                <Loader2 size={18} class="animate-spin" />
              {:else}
                <Check size={18} />
                Anular
              {/if}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
{/if}

<!-- Modal Anular Todos -->
{#if showVoidAllModal}
  <div class="fixed inset-0 z-[60] flex items-center justify-center p-4">
    <div
      class="absolute inset-0 bg-black/60 backdrop-blur-sm"
      onclick={() => !isVoidingAll && (showVoidAllModal = false)}
      onkeydown={(e) =>
        e.key === "Escape" && !isVoidingAll && (showVoidAllModal = false)}
      role="button"
      tabindex="-1"
    ></div>

    <div
      class="bg-surface-raised w-full max-w-md rounded-[40px] border border-amber-500/25 shadow-2xl shadow-amber-500/10 relative z-10 overflow-hidden text-text-base"
      transition:slide
    >
      <div class="p-8 text-center space-y-6">
        <div
          class="h-20 w-20 rounded-3xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto shadow-lg shadow-amber-500/10"
        >
          <Ban size={40} />
        </div>

        <div class="space-y-2">
          <h2 class="text-2xl font-black tracking-tight text-amber-600 dark:text-amber-400">Anulación Masiva</h2>
          <p class="text-text-muted text-sm px-4">
            ¿Estás absolutamente seguro de que deseas <span class="text-amber-600 dark:text-amber-400 font-bold">anular o procesar TODAS</span> las órdenes de compra elegibles en todas las páginas que coincidan con los filtros activos?
          </p>
          <p class="text-text-muted text-xs px-4">
            Las órdenes <span class="font-bold text-text-base">Sin procesar</span> serán <span class="font-bold text-text-base">anuladas</span> y las <span class="font-bold text-text-base">Parcialmente procesadas</span> se marcarán como <span class="font-bold text-text-base">procesadas</span> liberando sus cantidades pendientes.
          </p>
          <div class="text-left p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 space-y-2 text-xs">
            <p class="text-text-muted leading-relaxed">
              <span class="font-bold text-amber-700 dark:text-amber-400">Sucursal:</span>
              {selectedBranchName}
            </p>
            <p class="text-text-muted leading-relaxed">
              <span class="font-bold text-amber-700 dark:text-amber-400">Rango de fechas:</span>
              {filterFecD || filterFecH
                ? `${filterFecD ? dayjs(filterFecD).format('DD/MM/YYYY') : 'Inicio'} — ${filterFecH ? dayjs(filterFecH).format('DD/MM/YYYY') : 'Hoy'}`
                : 'Todas las fechas'}
            </p>
            {#if filterSearch || filterDoc}
              <p class="text-text-muted leading-relaxed">
                <span class="font-bold text-amber-700 dark:text-amber-400">Filtro aplicado:</span>
                {[filterSearch, filterDoc].filter(Boolean).join(' · ')}
              </p>
            {/if}
            {#if filterStatus}
              <p class="text-text-muted leading-relaxed">
                <span class="font-bold text-amber-700 dark:text-amber-400">Estatus:</span>
                {statusFilterOptions.find((o) => o.value === filterStatus)?.label || filterStatus}
              </p>
            {/if}
            <p class="text-text-muted leading-relaxed">
              <span class="font-bold text-amber-700 dark:text-amber-400">Ámbito de Seguridad:</span>
              {#if data.canSeeOthers}
                Se procesarán las órdenes coincidentes de todos los usuarios en la sucursal y filtros seleccionados.
              {:else}
                Solo se procesarán las órdenes creadas por su usuario en la sucursal y filtros seleccionados.
              {/if}
            </p>
            <p class="text-red-600 dark:text-red-400 font-bold">
              Esta acción es masiva y no se puede deshacer. Se requerirá autenticación con su contraseña.
            </p>
          </div>
        </div>

        <form
          method="POST"
          action="?/voidAllOrders"
          use:enhance={() => {
            isVoidingAll = true;
            return async ({ result, update }) => {
              await update();
              isVoidingAll = false;

              if (result.type === 'success') {
                showVoidAllModal = false;
                toast.success((result as any).data?.message || 'Proceso de anulación masiva completado.');
              } else if (result.type === 'failure' && (result as any).data?.message) {
                toast.error((result as any).data.message);
              } else {
                toast.error('Error durante la anulación masiva');
              }
            };
          }}
          class="space-y-4 pt-4"
        >
          <input type="hidden" name="branch_id" value={data.selectedBranchId} />
          <input type="hidden" name="doc_num" value={filterDoc} />
          <input type="hidden" name="search" value={filterSearch} />
          <input type="hidden" name="fec_d" value={filterFecD} />
          <input type="hidden" name="fec_h" value={filterFecH} />
          <input type="hidden" name="co_prov" value={data.filters?.co_prov || ''} />
          <input type="hidden" name="status" value={filterStatus} />

          <div class="space-y-2 text-left">
            <label
              class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1"
              for="void-all-pass">Contraseña de Confirmación</label
            >
            <div class="relative">
              <Lock
                size={18}
                class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40"
              />
              <input
                id="void-all-pass"
                type="password"
                name="password"
                bind:value={voidAllPassword}
                required
                placeholder="Introduzca su contraseña"
                class="w-full h-14 bg-surface-base border border-border-bold rounded-2xl pl-12 pr-5 focus:border-amber-500 outline-none transition-all text-text-base"
              />
            </div>
          </div>

          <div class="flex gap-3 pt-4">
            <button
              type="button"
              onclick={() => (showVoidAllModal = false)}
              disabled={isVoidingAll}
              class="flex-1 h-14 rounded-2xl font-bold bg-surface-soft hover:bg-surface-strong transition-all text-text-muted hover:text-text-base border border-border-subtle cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isVoidingAll || !voidAllPassword}
              class="flex-1 h-14 rounded-2xl font-bold bg-amber-600 hover:bg-amber-500 text-white shadow-lg shadow-amber-500/20 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {#if isVoidingAll}
                <Loader2 size={18} class="animate-spin" />
              {:else}
                <Check size={18} />
                Confirmar Anulación
              {/if}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
{/if}

<!-- Modal Autorizar Orden -->
{#if showAuthorizeModal}
  <div class="fixed inset-0 z-[60] flex items-center justify-center p-4">
    <div
      class="absolute inset-0 bg-black/60 backdrop-blur-sm"
      onclick={() => !isAuthorizing && (showAuthorizeModal = false)}
      onkeydown={(e) =>
        e.key === "Escape" && !isAuthorizing && (showAuthorizeModal = false)}
      role="button"
      tabindex="-1"
    ></div>

    <div
      class="bg-surface-raised w-full max-w-md rounded-[40px] border border-border-bold shadow-2xl relative z-10 overflow-hidden text-text-base"
      transition:slide
    >
      <div class="p-8 text-center space-y-6">
        <div
          class="h-20 w-20 rounded-3xl bg-emerald-500/20 text-emerald-500 flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/10"
        >
          <ShieldCheck size={40} />
        </div>

        <div class="space-y-2">
          <h2 class="text-2xl font-black tracking-tight text-text-base">Autorizar Orden de Compra</h2>
          <p class="text-text-muted text-sm px-4">
            Al autorizar la orden
            <span class="text-text-base font-bold font-mono">{orderToAuthorize?.doc_num}</span>,
            quedará habilitada para su visualización y recepción en almacén.
          </p>
          {#if orderToAuthorize}
            <div class="text-left p-4 rounded-2xl bg-surface-soft border border-border-subtle space-y-2">
              <p class="text-xs text-text-muted"><span class="font-bold text-text-base">Proveedor:</span> {orderToAuthorize.prov_des || orderToAuthorize.co_prov}</p>
              <p class="text-xs text-text-muted"><span class="font-bold text-text-base">Creada por:</span> {orderToAuthorize.co_us_in || '---'}</p>
              <p class="text-xs text-text-muted"><span class="font-bold text-text-base">Fecha:</span> {dayjs(orderToAuthorize.fec_emis).format('DD/MM/YYYY HH:mm')}</p>
              <p class="text-xs text-text-muted">
                <span class="font-bold text-text-base">Monto:</span>
                {orderToAuthorize.co_mone === 'BS'
                  ? `Bs ${Number(orderToAuthorize.total_neto || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : `$ ${(Number(orderToAuthorize.total_neto || 0) / (Number(orderToAuthorize.tasa) > 0 ? Number(orderToAuthorize.tasa) : 1)).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                }
              </p>
            </div>
          {/if}
        </div>

        <form
          method="POST"
          action="?/authorizeOrder"
          use:enhance={() => {
            isAuthorizing = true;
            return async ({ result, update }) => {
              await update();
              isAuthorizing = false;

              if (result.type === 'success') {
                showAuthorizeModal = false;
                toast.success((result as any).data?.message || 'Orden de compra autorizada con éxito');
              } else if (result.type === 'failure' && (result as any).data?.message) {
                toast.error((result as any).data.message);
              } else {
                toast.error('Error al autorizar la orden de compra');
              }
            };
          }}
          class="space-y-4 pt-4"
        >
          <input type="hidden" name="doc_num" value={orderToAuthorize?.doc_num} />
          <input type="hidden" name="branch_id" value={orderToAuthorize?.sede_id || orderToAuthorize?._branch_id || data.selectedBranchId} />

          <div class="space-y-2 text-left">
            <label
              class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1"
              for="auth-pass">Contraseña del Autorizador</label
            >
            <div class="relative">
              <Lock
                size={18}
                class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40"
              />
              <input
                id="auth-pass"
                type="password"
                name="password"
                bind:value={authorizePassword}
                required
                placeholder="Introduzca su contraseña"
                class="w-full h-14 bg-surface-base border border-border-bold rounded-2xl pl-12 pr-5 focus:border-emerald-500 outline-none transition-all text-text-base"
              />
            </div>
          </div>

          <div class="flex gap-3 pt-4">
            <button
              type="button"
              onclick={() => (showAuthorizeModal = false)}
              disabled={isAuthorizing}
              class="flex-1 h-14 rounded-2xl font-bold bg-surface-soft hover:bg-surface-strong transition-all text-text-muted hover:text-text-base border border-border-subtle cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isAuthorizing || !authorizePassword || !canAuthorizeOrder(orderToAuthorize)}
              class="flex-1 h-14 rounded-2xl font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-500/20 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {#if isAuthorizing}
                <Loader2 size={18} class="animate-spin" />
              {:else}
                <ShieldCheck size={18} />
                Autorizar
              {/if}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
{/if}
