<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { fade } from "svelte/transition";
  import { toast } from "svelte-sonner";
  import {
    Package,
    Search,
    Store,
    Box,
    AlertCircle,
    Plus,
    ListFilter,
    MapPin,
    Calendar,
    DollarSign,
    TrendingUp,
    Percent,
    Eye,
    Pen,
    Trash2,
    CheckSquare,
    Square,
    Printer,
    X,
    ChevronLeft,
    ChevronRight,
    Lock,
    Loader2,
  } from "lucide-svelte";
  import { enhance } from "$app/forms";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import BarcodeScanner from "$lib/components/ui/BarcodeScanner.svelte";
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  const canCreate = $derived(data.crud?.create ?? true);
  const canEdit = $derived(data.crud?.update ?? true);
  const canDelete = $derived(data.crud?.delete ?? true);

  let selectedBranch = $state($page.url.searchParams.get("branch_id") || "");
  let searchTerm = $state($page.url.searchParams.get("search") || "");
  let selectedLinea = $state($page.url.searchParams.get("linea") || "");
  let selectedCategoria = $state($page.url.searchParams.get("categoria") || "");
  let costFilter = $state($page.url.searchParams.get("cost_type") || "all");
  let stockFilter = $state($page.url.searchParams.get("in_stock") || "all");
  let pendingFilter = $state(
    $page.url.searchParams.get("solo_pendientes") || "all",
  );

  let isSearching = $state(false);

  // ── QUICK CLASSIFICATION CONTROLS (Tipo V/S/C & IVA 16%/0%) ───────────────
  const EXEMPT_TAX_CODES = ["4", "5", "6", "7"];
  const TIPO_LABELS: Record<string, string> = {
    V: "Venta",
    S: "Servicio (Stock ∞)",
    C: "Consumo",
  };

  let classificationOverrides = $state<
    Record<string, { tipo?: string; tipo_imp?: string }>
  >({});
  let savingClassification = $state<Record<string, boolean>>({});

  function getArticleTipo(article: any): "V" | "S" | "C" {
    const raw = String(
      classificationOverrides[article.co_art]?.tipo ?? article.tipo ?? "V",
    )
      .trim()
      .toUpperCase();
    return raw === "S" || raw === "C" ? raw : "V";
  }

  function getArticleTipoImp(article: any): string {
    return (
      String(
        classificationOverrides[article.co_art]?.tipo_imp ??
          article.tipo_imp ??
          "1",
      ).trim() || "1"
    );
  }

  function isArticleExempt(article: any): boolean {
    return EXEMPT_TAX_CODES.includes(getArticleTipoImp(article));
  }

  async function updateArticleClassification(
    article: any,
    patch: { tipo?: "V" | "S" | "C"; tipo_imp?: "1" | "4" },
  ) {
    const coArt = article.co_art;
    if (!coArt || savingClassification[coArt]) return;

    const prevOverride = classificationOverrides[coArt]
      ? { ...classificationOverrides[coArt] }
      : undefined;

    classificationOverrides[coArt] = {
      ...(prevOverride || {}),
      ...patch,
    };
    savingClassification[coArt] = true;

    try {
      const res = await fetch(
        `/api/agent/articles/${encodeURIComponent(coArt)}/classification`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        },
      );
      const body = await res.json();
      if (!res.ok || !body.success) {
        throw new Error(body.message || "Error al actualizar clasificación");
      }

      const changes: string[] = [];
      if (patch.tipo) changes.push(TIPO_LABELS[patch.tipo] || patch.tipo);
      if (patch.tipo_imp)
        changes.push(patch.tipo_imp === "4" ? "Exento 0%" : "IVA 16%");
      toast.success(`Artículo ${coArt} actualizado: ${changes.join(" · ")}`);
    } catch (err: any) {
      if (prevOverride) {
        classificationOverrides[coArt] = prevOverride;
      } else {
        const next = { ...classificationOverrides };
        delete next[coArt];
        classificationOverrides = next;
      }
      toast.error(err.message || "No se pudo actualizar la clasificación");
    } finally {
      savingClassification[coArt] = false;
    }
  }

  // ── DELETE MODAL ───────────────────────────────────────────────────────────
  let showDeleteModal = $state(false);
  let articleToDelete = $state<any>(null);
  let deletePassword = $state("");
  let isDeleting = $state(false);

  function openDeleteModal(article: any) {
    articleToDelete = article;
    deletePassword = "";
    showDeleteModal = true;
  }

  // ── ARTICLE SELECTION ──────────────────────────────────────────────────────
  let selectedCodes = $state(new Set<string>());

  const visibleArticles = $derived(
    (data.articles || []).filter(
      (a: any, i: number, arr: any[]) =>
        arr.findIndex(
          (b: any) => b.co_art === a.co_art && b._branch_id === a._branch_id,
        ) === i,
    ),
  );

  const allVisibleSelected = $derived(
    visibleArticles.length > 0 &&
      visibleArticles.every((a: any) => selectedCodes.has(a.co_art)),
  );

  function toggleArticle(code: string) {
    const next = new Set(selectedCodes);
    if (next.has(code)) next.delete(code);
    else next.add(code);
    selectedCodes = next;
  }

  function toggleAll() {
    const next = new Set(selectedCodes);
    if (allVisibleSelected) {
      visibleArticles.forEach((a: any) => next.delete(a.co_art));
    } else {
      visibleArticles.forEach((a: any) => next.add(a.co_art));
    }
    selectedCodes = next;
  }

  function openReport() {
    // Validar límite si no hay selección manual
    if (selectedCodes.size === 0 && (data.pagination?.total || 0) > 10000) {
      toast.warning(`El reporte tiene un límite de 10,000 artículos y tu consulta actual tiene ${data.pagination.total.toLocaleString()}. Aplica filtros o selecciona artículos específicos.`);
      return;
    }

    const url = new URL(
      "/dashboard/purchases/articles/report",
      window.location.origin,
    );
    // Siempre enviar branch_id para que el reporte sepa qué sucursal consultar
    if (selectedBranch) {
      url.searchParams.set("branch_id", selectedBranch);
    }
    if (searchTerm) url.searchParams.set("search", searchTerm);
    if (selectedLinea) url.searchParams.set("linea", selectedLinea);
    if (selectedCategoria) url.searchParams.set("categoria", selectedCategoria);
    if (costFilter !== "all") url.searchParams.set("cost_type", costFilter);
    if (stockFilter !== "all") url.searchParams.set("in_stock", stockFilter);
    if (pendingFilter !== "all")
      url.searchParams.set("solo_pendientes", pendingFilter);
    if (selectedCodes.size > 0) {
      url.searchParams.set("ids", Array.from(selectedCodes).join(","));
    }
    window.open(url.toString(), "_blank");
  }

  function handleSearch() {
    isSearching = true;
    const url = new URL($page.url);

    if (selectedBranch) url.searchParams.set("branch_id", selectedBranch);
    else url.searchParams.delete("branch_id");

    if (searchTerm) url.searchParams.set("search", searchTerm);
    else url.searchParams.delete("search");

    if (selectedLinea) url.searchParams.set("linea", selectedLinea);
    else url.searchParams.delete("linea");

    if (selectedCategoria) url.searchParams.set("categoria", selectedCategoria);
    else url.searchParams.delete("categoria");

    url.searchParams.set("cost_type", costFilter);
    url.searchParams.set("in_stock", stockFilter);
    url.searchParams.set("solo_pendientes", pendingFilter);

    url.searchParams.set("page", "1");
    goto(url.toString(), { keepFocus: true, noScroll: true }).finally(
      () => (isSearching = false),
    );
  }

  function updateFilter(key: string, value: string) {
    if (key === "cost_type") costFilter = value;
    if (key === "in_stock") stockFilter = value;
    if (key === "solo_pendientes") pendingFilter = value;
    handleSearch();
  }
</script>

<div class="flex flex-col gap-8 pb-20" in:fade>
  <div class="flex flex-col md:flex-row md:items-center justify-between gap-6">
    <div class="flex flex-col gap-2">
      <h1 class="text-4xl font-black tracking-tight flex items-center gap-3">
        <Package size={40} class="text-brand-500" />
        Artículos
        {#if data.pagination?.total > 0}
          <span
            class="text-sm font-black bg-brand-500/10 text-brand-500 px-3 py-1 rounded-full border border-brand-500/20"
          >
            {data.pagination.total}
          </span>
        {/if}
      </h1>
      <p class="text-text-muted text-lg">
        Consulta y gestiona el catálogo de productos de Profit Plus.
      </p>
    </div>

    <div class="flex items-center gap-3 shrink-0">
      <!-- Botón Secundario Imprimir Reporte (Izquierda) -->
      <button
        onclick={openReport}
        class="flex items-center justify-center gap-2.5 px-6 h-14 rounded-2xl bg-surface-strong hover:bg-surface-base text-text-base border border-border-subtle hover:border-brand-500/40 transition-all font-bold active:scale-95 shadow-sm shrink-0 cursor-pointer w-full sm:w-auto {selectedCodes.size > 0
          ? 'border-brand-500/50 text-brand-300'
          : ''}"
        title={selectedCodes.size > 0
          ? `Imprimir ${selectedCodes.size} artículo(s) seleccionado(s)`
          : "Imprimir todos los artículos del filtro"}
      >
        <Printer
          size={18}
          class="text-brand-400"
        />
        <span>Imprimir Reporte</span>
        {#if selectedCodes.size > 0}
          <span
            class="bg-brand-500/20 text-brand-300 text-xs font-black px-2 py-0.5 rounded-full border border-brand-500/30"
            >{selectedCodes.size}</span
          >
        {/if}
      </button>

      <!-- Botón Principal Crear Artículo (Derecha) -->
      {#if canCreate}
        <button
          onclick={() => goto("/dashboard/purchases/articles/editor")}
          class="flex items-center justify-center gap-2.5 px-8 h-14 rounded-2xl bg-brand-600 hover:bg-brand-500 text-white font-black shadow-xl shadow-brand-500/20 transition-all active:scale-95 cursor-pointer shrink-0 w-full sm:w-auto"
        >
          <Plus size={20} />
          <span>Crear Artículo</span>
        </button>
      {/if}
    </div>
  </div>

  {#if data.form && data.form.deleteError}
    <div
      class="bg-red-500/10 border border-red-500/20 p-6 rounded-3xl flex items-center gap-4 text-red-400"
    >
      <AlertCircle size={32} />
      <div class="flex flex-col">
        <span class="font-black uppercase tracking-widest text-[10px]"
          >Error de Sistema</span
        >
        <p class="font-bold">{data.form.deleteError}</p>
      </div>
    </div>
  {/if}

  {#if data.form && data.form.success}
    <div
      class="bg-emerald-500/10 border border-emerald-500/20 p-6 rounded-3xl flex items-center gap-4 text-emerald-400"
    >
      <div class="flex flex-col">
        <span class="font-black uppercase tracking-widest text-[10px]"
          >Éxito</span
        >
        <p class="font-bold">{data.form.message}</p>
      </div>
    </div>
  {/if}

  <!-- FILTROS ESTILO UBICACIONES -->
  <div
    class="glass p-6 rounded-[2.5rem] border border-white/5 shadow-2xl flex flex-col gap-6 relative z-10 w-full"
  >
    <div
      class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-center"
    >
      <Combobox
        options={(data.branches || []).map((b: any) => ({
          value: b.id,
          label: b.name,
        }))}
        bind:value={selectedBranch}
        placeholder="Sucursal..."
        allLabel="Todas las Sucursales"
        icon={Store}
        class="w-full h-14"
        onchange={handleSearch}
      />

      <div class="w-full flex items-center gap-2">
        <form
          class="relative group h-14 flex-1"
          onsubmit={(e) => {
            e.preventDefault();
            handleSearch();
          }}
        >
          <input
            type="text"
            bind:value={searchTerm}
            placeholder="Buscar código o descripción..."
            class="w-full h-full bg-surface-base pl-6 pr-14 rounded-2xl border border-white/5 focus:border-brand-500/30 outline-none transition-all font-bold text-sm placeholder:font-normal placeholder:text-text-secondary/30"
          />
          <button
            type="submit"
            class="absolute right-1 top-1 bottom-1 w-12 flex items-center justify-center bg-surface-soft hover:bg-surface-strong text-brand-400 rounded-xl transition-all border border-border-subtle active:scale-95"
          >
            {#if isSearching}
              <span class="animate-pulse">...</span>
            {:else}
              <Search size={18} />
            {/if}
          </button>
        </form>
        <BarcodeScanner
          onScan={(code) => {
            searchTerm = code;
            handleSearch();
          }}
        />
      </div>

      <Combobox
        options={(data.catalogs?.lineas || []).map((l: any) => ({
          value: l.co_lin,
          label: l.lin_des,
        }))}
        bind:value={selectedLinea}
        placeholder="Línea..."
        allLabel="Todas las Líneas"
        icon={ListFilter}
        class="w-full h-14"
        onchange={handleSearch}
      />

      <Combobox
        options={(data.catalogs?.categorias || []).map((c: any) => ({
          value: c.co_cat,
          label: c.cat_des,
        }))}
        bind:value={selectedCategoria}
        placeholder="Categoría..."
        allLabel="Todas las Categorías"
        icon={ListFilter}
        class="w-full h-14"
        onchange={handleSearch}
      />
    </div>

    <!-- SELECTORES DE ESTADO (FILA 2) -->
    <div class="flex flex-wrap items-center gap-4 border-t border-white/5 pt-6">
      <!-- Stock -->
      <div
        class="flex items-center bg-white/5 border border-white/5 p-1 rounded-xl h-11"
      >
        <button
          onclick={() => updateFilter("in_stock", "true")}
          class="px-4 h-full rounded-lg text-[10px] font-black uppercase tracking-widest transition-all {stockFilter ===
          'true'
            ? 'bg-brand-500 text-white shadow-lg'
            : 'text-text-muted hover:text-white'}">Con Stock</button
        >
        <button
          onclick={() => updateFilter("in_stock", "false")}
          class="px-4 h-full rounded-lg text-[10px] font-black uppercase tracking-widest transition-all {stockFilter ===
          'false'
            ? 'bg-brand-500 text-white shadow-lg'
            : 'text-text-muted hover:text-white'}">Sin Stock</button
        >
        <button
          onclick={() => updateFilter("in_stock", "all")}
          class="px-4 h-full rounded-lg text-[10px] font-black uppercase tracking-widest transition-all {stockFilter ===
          'all'
            ? 'bg-brand-500 text-white shadow-lg'
            : 'text-text-muted hover:text-white'}">Todos</button
        >
      </div>

      <!-- Por Llegar -->
      <div
        class="flex items-center bg-white/5 border border-white/5 p-1 rounded-xl h-11"
      >
        <button
          onclick={() => updateFilter("solo_pendientes", "true")}
          class="px-4 h-full rounded-lg text-[10px] font-black uppercase tracking-widest transition-all {pendingFilter ===
          'true'
            ? 'bg-brand-500 text-white shadow-lg'
            : 'text-text-muted hover:text-white'}">Por Llegar</button
        >
        <button
          onclick={() => updateFilter("solo_pendientes", "all")}
          class="px-4 h-full rounded-lg text-[10px] font-black uppercase tracking-widest transition-all {pendingFilter ===
          'all'
            ? 'bg-brand-500 text-white shadow-lg'
            : 'text-text-muted hover:text-white'}">Todos</button
        >
      </div>

      <!-- Tipo Costo -->
      <div
        class="flex items-center bg-white/5 border border-white/5 p-1 rounded-xl h-11"
      >
        <button
          onclick={() => updateFilter("cost_type", "real")}
          class="px-4 h-full rounded-lg text-[10px] font-black uppercase tracking-widest transition-all {costFilter ===
          'real'
            ? 'bg-brand-500 text-white shadow-lg'
            : 'text-text-muted hover:text-white'}">Costo Real</button
        >
        <button
          onclick={() => updateFilter("cost_type", "calculated")}
          class="px-4 h-full rounded-lg text-[10px] font-black uppercase tracking-widest transition-all {costFilter ===
          'calculated'
            ? 'bg-brand-500 text-white shadow-lg'
            : 'text-text-muted hover:text-white'}">Calculado</button
        >
        <button
          onclick={() => updateFilter("cost_type", "none")}
          class="px-4 h-full rounded-lg text-[10px] font-black uppercase tracking-widest transition-all {costFilter ===
          'none'
            ? 'bg-brand-500 text-white shadow-lg'
            : 'text-text-muted hover:text-white'}">Sin Costo</button
        >
        <button
          onclick={() => updateFilter("cost_type", "all")}
          class="px-4 h-full rounded-lg text-[10px] font-black uppercase tracking-widest transition-all {costFilter ===
          'all'
            ? 'bg-brand-500 text-white shadow-lg'
            : 'text-text-muted hover:text-white'}">Todos</button
        >
      </div>
    </div>
  </div>

  {#if data.error}
    <ConnectionErrorCard error={data.error} />
  {:else}
  <!-- BARRA DE SELECCIÓN (Estilo Ubicaciones) -->
  <div class="flex items-center justify-between gap-4 mb-2">
    <div class="flex items-center gap-3">
      <button
        onclick={toggleAll}
        class="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all border
          {allVisibleSelected
          ? 'bg-brand-500/20 border-brand-500/40 text-brand-300 hover:bg-brand-500/30'
          : 'bg-surface-raised border-white/5 text-text-muted hover:bg-white/5 hover:text-text-base'}"
      >
        {#if allVisibleSelected}
          <CheckSquare size={16} />
          Deseleccionar todo
        {:else}
          <Square size={16} />
          Seleccionar todo
        {/if}
      </button>
      {#if selectedCodes.size > 0}
        <span class="text-sm text-brand-400 font-bold"
          >{selectedCodes.size} artículo(s) seleccionado(s)</span
        >
        <button
          onclick={() => (selectedCodes = new Set())}
          class="text-xs text-text-muted hover:text-red-400 transition-colors flex items-center gap-1"
        >
          <X size={12} /> Limpiar
        </button>
      {/if}
    </div>
    {#if selectedCodes.size === 0}
      <span class="text-xs text-text-muted italic">
        Sin selección → imprime todos los del filtro (Hasta 10000)
      </span>
    {/if}
  </div>

  <!-- GRID DE TARJETAS (ESTILO UBICACIONES) -->
  <div
    class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6"
  >
    {#each data.articles as article (article.co_art + "-" + (article._branch_id || "default"))}
      {@const isSelected = selectedCodes.has(article.co_art)}
      {@const artTipo = getArticleTipo(article)}
      {@const artExempt = isArticleExempt(article)}
      {@const isSavingClass = Boolean(savingClassification[article.co_art])}
      <label
        for="select-{article.co_art}-{article._branch_id || 'default'}"
        class="glass p-6 rounded-3xl border transition-all hover:shadow-2xl flex flex-col gap-4 cursor-pointer select-none
          {isSelected
          ? 'border-brand-500/60 shadow-brand-500/10 bg-brand-500/5'
          : 'border-white/5 hover:border-brand-500/30 hover:shadow-brand-500/5'}"
      >
        <input
          id="select-{article.co_art}-{article._branch_id || 'default'}"
          type="checkbox"
          class="sr-only"
          checked={isSelected}
          onchange={() => toggleArticle(article.co_art)}
        />
        <div class="flex justify-between items-start">
          <div
            class="h-12 w-12 rounded-2xl flex items-center justify-center transition-all
              {isSelected
              ? 'bg-brand-500 text-white'
              : 'bg-brand-500/10 text-brand-500'}"
          >
            {#if isSelected}
              <CheckSquare size={22} />
            {:else}
              <Package size={24} />
            {/if}
          </div>
          <div class="flex flex-col items-end gap-1">
            <span
              class="px-2 py-1 rounded-md bg-surface-base border border-border-subtle text-xs font-mono text-text-muted"
              >{article.co_art}</span
            >
            {#if article._branch_name}
              <span
                class="px-2 py-0.5 rounded-md bg-brand-500/10 border border-brand-500/20 text-[9px] font-black text-brand-400 uppercase tracking-wider flex items-center gap-1"
              >
                <Store size={10} />
                {article._branch_name}
              </span>
            {/if}
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <h3
            class="text-lg font-black leading-tight text-text-base line-clamp-none"
          >
            {article.descripcion}
          </h3>
          <div
            class="flex items-center gap-2 text-[10px] text-text-muted font-bold uppercase tracking-widest"
          >
            <Box size={12} />
            {article.linea} | {article.categoria}
          </div>
          <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
            {#if artTipo === "S"}
              <span
                class="px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-500/30 text-[9px] font-black text-violet-300 uppercase tracking-wider"
              >
                SERVICIO · Stock ∞
              </span>
            {:else if artTipo === "C"}
              <span
                class="px-2 py-0.5 rounded-md bg-slate-500/15 border border-slate-400/30 text-[9px] font-black text-slate-300 uppercase tracking-wider"
              >
                CONSUMO
              </span>
            {:else}
              <span
                class="px-2 py-0.5 rounded-md bg-brand-500/15 border border-brand-500/30 text-[9px] font-black text-brand-400 uppercase tracking-wider"
              >
                VENTA
              </span>
            {/if}
            {#if artExempt}
              <span
                class="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-[9px] font-black text-amber-400 uppercase tracking-wider"
              >
                EXENTO 0%
              </span>
            {:else}
              <span
                class="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[9px] font-black text-emerald-400 uppercase tracking-wider"
              >
                IVA 16%
              </span>
            {/if}
          </div>
        </div>

        {#if canEdit}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div
            class="p-3 rounded-2xl bg-surface-base/40 border border-white/10 space-y-2.5 cursor-default"
            onclick={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            <div class="flex items-center justify-between">
              <span
                class="text-[9px] uppercase font-black tracking-widest text-text-muted"
                >Clasificación Rápida</span
              >
              {#if isSavingClass}
                <Loader2 size={12} class="animate-spin text-brand-400" />
              {/if}
            </div>

            <!-- Tipo: V / S / C -->
            <div class="grid grid-cols-3 gap-1">
              {#each [
                { code: "V", label: "Venta (V)", activeClass: "bg-brand-600 text-white border-brand-500" },
                { code: "S", label: "Serv. (S)", activeClass: "bg-violet-600 text-white border-violet-500" },
                { code: "C", label: "Cons. (C)", activeClass: "bg-slate-600 text-white border-slate-500" },
              ] as opt}
                <button
                  type="button"
                  disabled={isSavingClass}
                  onclick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (artTipo !== opt.code) {
                      updateArticleClassification(article, {
                        tipo: opt.code as "V" | "S" | "C",
                      });
                    }
                  }}
                  class="h-8 px-2 rounded-lg text-[10px] font-black uppercase tracking-wide border transition-all cursor-pointer disabled:opacity-60 {artTipo ===
                  opt.code
                    ? opt.activeClass
                    : 'bg-surface-base/60 text-text-muted border-white/10 hover:text-text-base hover:border-white/20'}"
                >
                  {opt.label}
                </button>
              {/each}
            </div>

            <!-- IVA: 16% / 0% -->
            <div class="grid grid-cols-2 gap-1">
              <button
                type="button"
                disabled={isSavingClass}
                onclick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (artExempt) {
                    updateArticleClassification(article, { tipo_imp: "1" });
                  }
                }}
                class="h-8 px-2 rounded-lg text-[10px] font-black uppercase tracking-wide border transition-all cursor-pointer disabled:opacity-60 {!artExempt
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-surface-base/60 text-text-muted border-white/10 hover:text-text-base hover:border-white/20'}"
              >
                Gravado 16%
              </button>
              <button
                type="button"
                disabled={isSavingClass}
                onclick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!artExempt) {
                    updateArticleClassification(article, { tipo_imp: "4" });
                  }
                }}
                class="h-8 px-2 rounded-lg text-[10px] font-black uppercase tracking-wide border transition-all cursor-pointer disabled:opacity-60 {artExempt
                  ? 'bg-amber-600 text-white border-amber-500'
                  : 'bg-surface-base/60 text-text-muted border-white/10 hover:text-text-base hover:border-white/20'}"
              >
                Exento 0%
              </button>
            </div>
          </div>
        {/if}

        <!-- COSTOS Y PRECIOS -->
        <div class="grid grid-cols-2 gap-2 mt-2">
          <div
            class="bg-surface-base/50 p-2.5 rounded-2xl border border-white/5 flex flex-col gap-0.5"
          >
            <span
              class="text-[9px] uppercase font-black tracking-widest text-text-muted"
              >Precio 1</span
            >
            <span class="text-sm font-bold text-brand-400"
              >${Number(article.prec1 || 0).toLocaleString()}</span
            >
          </div>
          <div
            class="bg-surface-base/50 p-2.5 rounded-2xl border border-white/5 flex flex-col gap-0.5"
          >
            <span
              class="text-[9px] uppercase font-black tracking-widest text-text-muted"
              >Margen 1</span
            >
            <span class="text-sm font-bold text-brand-400"
              >{Number(article.margen1 || 0)}%</span
            >
          </div>
          <div
            class="bg-surface-base/50 p-2.5 rounded-2xl border border-white/5 flex flex-col gap-0.5"
          >
            <span
              class="text-[9px] uppercase font-black tracking-widest text-text-muted"
              >Precio 2</span
            >
            <span class="text-sm font-bold text-brand-400"
              >${Number(article.prec2 || 0).toLocaleString()}</span
            >
          </div>
          <div
            class="bg-surface-base/50 p-2.5 rounded-2xl border border-white/5 flex flex-col gap-0.5"
          >
            <span
              class="text-[9px] uppercase font-black tracking-widest text-text-muted"
              >Margen 2</span
            >
            <span class="text-sm font-bold text-brand-400"
              >{Number(article.margen2 || 0)}%</span
            >
          </div>
        </div>

        <div
          class="bg-brand-500/5 p-4 rounded-3xl border border-brand-500/10 flex flex-col gap-2"
        >
          <div class="flex justify-between items-center">
            <span
              class="text-[10px] uppercase font-black tracking-widest text-brand-400"
              >Costo Final</span
            >
            {#if article.ultimo_costo_om > 0}
              <span
                class="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-400"
                >REAL</span
              >
            {:else if article.costo_estimado > 0}
              <span
                class="text-[10px] font-black px-2 py-0.5 rounded-md bg-brand-500/20 text-brand-400"
                >CALCULADO</span
              >
            {:else}
              <span
                class="text-[10px] font-black px-2 py-0.5 rounded-md bg-red-500/20 text-red-400 text-center"
                >SIN COSTO</span
              >
            {/if}
          </div>
          <div class="flex items-baseline gap-2">
            <span class="text-2xl font-black text-text-base"
              >${Number(
                article.ultimo_costo_om || article.costo_estimado || 0,
              ).toFixed(2)}</span
            >
            {#if article.fecha_ultima_compra}
              <span
                class="text-[9px] text-text-muted font-bold flex items-center gap-1 uppercase"
                ><Calendar size={10} />
                {new Date(
                  article.fecha_ultima_compra,
                ).toLocaleDateString()}</span
              >
            {/if}
          </div>
        </div>

        <!-- EXISTENCIA CONSOLIDADA POR SUCURSAL -->
        <div class="flex flex-col gap-2 pt-4 border-t border-white/5">
          <div class="flex items-center justify-between">
            <span
              class="text-[10px] uppercase font-black tracking-widest text-text-muted"
              >Existencia por Sucursal</span
            >
            {#if artTipo === "S"}
              <span
                class="text-[10px] font-black text-emerald-400 bg-emerald-500/15 border border-emerald-500/25 px-2 py-0.5 rounded-md"
                >Stock ∞</span
              >
            {/if}
          </div>
          {#if artTipo === "S"}
            <div
              class="py-2 px-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-center justify-between"
            >
              <span class="text-[11px] font-black text-emerald-300 uppercase tracking-tight"
                >Servicio (Sin límite de stock)</span
              >
              <span class="text-sm font-black text-emerald-400">∞</span>
            </div>
          {/if}
          {#if article.existencia_consolidada?.length > 0}
            <div class="flex flex-col gap-1.5">
              {#each article.existencia_consolidada as sede}
                <div
                  class="flex justify-between items-center py-2 px-3 bg-surface-base/30 rounded-xl border border-white/5 transition-all hover:bg-brand-500/5 hover:border-brand-500/20"
                >
                  <div class="flex items-center gap-2">
                    <Store size={12} class="text-brand-500" />
                    <span
                      class="text-[11px] font-bold text-text-base uppercase tracking-tight"
                      >{sede.nombre}</span
                    >
                  </div>
                  <span
                    class="text-sm font-black {sede.stock > 0
                      ? 'text-brand-400'
                      : 'text-text-muted'}">{sede.stock}</span
                  >
                </div>
              {/each}
            </div>
          {:else}
            <div
              class="py-2 text-center text-[10px] text-text-muted italic bg-surface-base/20 rounded-xl"
            >
              Sin existencias registradas
            </div>
          {/if}
        </div>

        {#if article.cantidad_por_llegar > 0}
          <div
            class="mt-auto bg-amber-500/10 border border-amber-500/20 p-3 rounded-2xl flex items-center justify-between"
          >
            <span
              class="text-[10px] font-black text-amber-500 uppercase tracking-widest"
              >Por Llegar</span
            >
            <span class="text-sm font-black text-amber-500"
              >{article.cantidad_por_llegar}</span
            >
          </div>
        {/if}

        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="mt-2 flex items-center gap-2"
          onclick={(e) => e.stopPropagation()}
        >
          {#if canEdit}
            <button
              onclick={(e) => {
                e.preventDefault();
                goto(
                  `/dashboard/purchases/articles/editor?id=${article.co_art}&branch_id=${article._branch_id}`,
                );
              }}
              class="flex-1 h-11 bg-brand-500/10 hover:bg-brand-500/20 text-brand-500 font-bold rounded-xl border border-brand-500/10 hover:border-brand-500/30 transition-all flex items-center justify-center gap-2 text-sm"
            >
              <Pen size={16} /> Editar
            </button>
          {/if}
          {#if canDelete}
            <button
              type="button"
              onclick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openDeleteModal(article);
              }}
              class="h-11 px-4 bg-white/5 hover:bg-red-500/20 text-red-400 font-bold rounded-xl border border-white/5 hover:border-red-500/30 transition-all flex items-center justify-center gap-2 text-sm"
              title="Eliminar artículo"
            >
              <Trash2 size={16} />
            </button>
          {/if}
        </div>
      </label>
    {:else}
      <div
        class="col-span-full py-20 flex flex-col items-center justify-center text-center gap-4 opacity-50"
      >
        <Package size={64} />
        <h3 class="text-xl font-bold">No se encontraron artículos</h3>
      </div>
    {/each}
  </div>

  <!-- PAGINACIÓN -->
  {#if data.pagination?.totalPages > 1}
    <div class="flex justify-center items-center gap-4 mt-8">
      <button
        disabled={data.pagination.page === 1}
        onclick={() => {
          const u = new URL($page.url);
          u.searchParams.set("page", (data.pagination.page - 1).toString());
          goto(u.toString());
        }}
        class="h-12 w-12 rounded-xl bg-surface-base border border-white/5 flex items-center justify-center hover:bg-white/5 disabled:opacity-30 transition-all"
      >
        <ChevronLeft size={20} />
      </button>
      <div
        class="h-12 px-6 rounded-xl bg-brand-500/10 border border-brand-500/20 flex items-center font-black text-brand-500"
      >
        Página {data.pagination.page} de {data.pagination.totalPages}
      </div>
      <button
        disabled={data.pagination.page === data.pagination.totalPages}
        onclick={() => {
          const u = new URL($page.url);
          u.searchParams.set("page", (data.pagination.page + 1).toString());
          goto(u.toString());
        }}
        class="h-12 w-12 rounded-xl bg-surface-base border border-white/5 flex items-center justify-center hover:bg-white/5 disabled:opacity-30 transition-all"
      >
        <ChevronRight size={20} />
      </button>
    </div>
  {/if}
  {/if}
</div>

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
      transition:fade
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
            ¿Estás seguro de que deseas eliminar el artículo
            <span class="text-text-base font-bold">{articleToDelete?.co_art}</span
            >? Esta acción es irreversible en Profit Plus.
          </p>
          {#if articleToDelete}
            <div
              class="text-left p-4 rounded-2xl bg-surface-soft border border-border-subtle space-y-2 mt-4"
            >
              <p class="text-xs text-text-muted"><span class="font-bold text-text-base">Descripción:</span> {articleToDelete.descripcion}</p>
              <p class="text-xs text-text-muted"><span class="font-bold text-text-base">Categoría:</span> {articleToDelete.linea} / {articleToDelete.categoria}</p>
              <p class="text-xs text-text-muted">
                  <span class="font-bold text-text-base">Costo:</span>
                  ${Number(articleToDelete.ultimo_costo_om || articleToDelete.costo_estimado || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
              <p class="text-xs text-text-muted flex items-center gap-2">
                  <span class="font-bold text-text-base">Stock Total:</span>
                  <span class="px-2 py-0.5 rounded-full border text-[10px] font-black tracking-widest bg-brand-500/10 text-brand-400 border-brand-500/20">
                      {articleToDelete.existencia_consolidada?.reduce((acc: number, s: any) => acc + s.stock, 0) || 0}
                  </span>
              </p>
            </div>
          {/if}
        </div>

        <form
          method="POST"
          action="?/deleteArticle"
          use:enhance={() => {
            isDeleting = true;
            return async ({ result, update }) => {
              await update();
              isDeleting = false;

              if (result.type === "success") {
                showDeleteModal = false;
                toast.success(
                  (result as any).data?.message ||
                    "Artículo eliminado con éxito",
                );
                handleSearch(); // Recargar datos
              } else if (result.type === "failure") {
                toast.error(
                  (result as any).data?.deleteError ||
                    "Error al eliminar el artículo",
                );
              } else {
                toast.error("Error inesperado al eliminar el artículo");
              }
            };
          }}
          class="space-y-4 pt-4"
        >
          <input
            type="hidden"
            name="co_art"
            value={articleToDelete?.co_art}
          />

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
                class="w-full h-14 bg-surface-base border border-border-bold rounded-2xl pl-12 pr-5 focus:border-red-500 outline-none transition-all text-text-base font-medium"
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
              class="flex-1 h-14 rounded-2xl font-bold bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-500/20 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {#if isDeleting}
                <Loader2 size={18} class="animate-spin" />
              {:else}
                <Trash2 size={18} />
                Eliminar
              {/if}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
{/if}
