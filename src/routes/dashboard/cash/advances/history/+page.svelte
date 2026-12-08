<!-- src/routes/dashboard/cash/advances/history/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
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
    Ban,
    Trash2,
    Lock,
    Check,
    Loader2,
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
    return Boolean(
      adv?.nro_orig &&
        ["COBRO", "COB"].includes(
          String(adv.doc_orig || "")
            .trim()
            .toUpperCase(),
        ),
    );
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
