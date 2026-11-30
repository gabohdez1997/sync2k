<script lang="ts">
  import { enhance } from "$app/forms";
  import { goto } from "$app/navigation";
  import { fade, slide } from "svelte/transition";
  import { toast } from "svelte-sonner";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import BarcodeScanner from "$lib/components/ui/BarcodeScanner.svelte";
  import ImageViewer from "$lib/components/ui/ImageViewer.svelte";
  import { PUBLIC_SUPABASE_URL } from "$env/static/public";
  import {
    SlidersHorizontal,
    Plus,
    Minus,
    Search,
    Trash2,
    Store,
    Box,
    Check,
    AlertCircle,
    ChevronRight,
    ChevronDown,
    Package,
    Clock,
    Loader2,
    X,
    ArrowDownCircle,
    ArrowUpCircle,
  } from "lucide-svelte";

  let { data, form } = $props();

  let activeTab = $state(0);

  let selectedBranchId = $state(data.selectedBranchId || data.branches?.[0]?.id || "");
  let defaultWarehouse = $state(
    data.editingAdjustment?.renglones?.[0]?.co_alma ||
      data.warehouses?.[0]?.co_alma ||
      "01",
  );
  let defaultCoTipo = $state(
    data.editingAdjustment?.renglones?.[0]?.co_tipo ||
      data.tiposAjuste?.[0]?.co_tipo ||
      "01",
  );
  let coMone = $state(
    String(data.editingAdjustment?.co_mone || "USD").toUpperCase().includes("US")
      ? "USD"
      : String(data.editingAdjustment?.co_mone || "USD").toUpperCase() === "BS"
        ? "BS"
        : "USD",
  );
  let motivo = $state(data.editingAdjustment?.motivo || "");

  let searchTerm = $state("");
  let selectedLinea = $state("");
  let selectedCategoria = $state("");
  let loadingArticles = $state(false);
  let viewerOpen = $state(false);
  let viewerUrl = $state("");
  let localArticles = $state<any[]>([]);
  let localPagination = $state({ total: 0, page: 1, limit: 24, totalPages: 0 });

  let selectedWarehouses = $state<Record<string, string>>({});
  let selectedLineTipo = $state<Record<string, string>>({});
  let qtyPerArticle = $state<Record<string, number>>({});

  const initialItems = (data.editingAdjustment?.renglones || []).map((r: any) => ({
    co_art: String(r.co_art || "").trim(),
    art_des: String(r.art_des || r.co_art || "").trim(),
    tipo_art: String(r.tipo_art || "V").trim().toUpperCase(),
    co_tipo: String(r.co_tipo || "01").trim(),
    co_alma: String(r.co_alma || "01").trim(),
    co_uni: String(r.co_uni || "UND").trim(),
    des_uni: String(r.des_uni || r.co_uni || "UND").trim(),
    total_art: Number(r.total_art || 1),
    cost_unit: Number(r.cost_unit || 0),
    disponibilidad: [] as any[],
  }));

  let selectedItems = $state<any[]>(initialItems);
  let isSubmitting = $state(false);
  let cartSearchTerm = $state("");

  const filteredCategorias = $derived(
    !selectedLinea
      ? data.context?.categorias || []
      : (data.context?.categorias || []).filter((c: any) =>
          c.co_cat?.startsWith(parseInt(selectedLinea, 10).toString()),
        ),
  );

  const branchName = $derived(
    data.branches?.find((b: any) => b.id === selectedBranchId)?.name || "Sede",
  );

  const currentBranchConfig = $derived(
    data.branches?.find((b: any) => b.id === selectedBranchId) || data.branches?.[0],
  );

  const tiposMap = $derived.by(() => {
    const map = new Map<string, any>();
    for (const t of data.tiposAjuste || []) {
      map.set(String(t.co_tipo).trim(), t);
    }
    return map;
  });

  function isTipoSalida(coTipo: string): boolean {
    const t = tiposMap.get(String(coTipo || "").trim());
    if (t) return String(t.tipo_trans) === "1";
    return String(coTipo || "").trim() === "02";
  }

  function isServiceItem(item: any): boolean {
    return String(item?.tipo_art || item?.tipo || "V").trim().toUpperCase() === "S";
  }

  function getOriginalAdjustmentDelta(coArt: string, coAlma: string): number {
    if (!data.editingAdjustment || !Array.isArray(data.editingAdjustment.renglones)) return 0;
    const normArt = String(coArt || "").trim().toUpperCase();
    const normAlma = String(coAlma || "").trim().toUpperCase();
    let originalDelta = 0;
    for (const r of data.editingAdjustment.renglones) {
      if (
        String(r.co_art || "").trim().toUpperCase() === normArt &&
        String(r.co_alma || "").trim().toUpperCase() === normAlma
      ) {
        const qty = Math.abs(Number(r.total_art || 0));
        const wasSal = String(r.tipo_trans || (String(r.co_tipo).trim() === "02" ? "1" : "0")) === "1";
        // En PUT, Profit revierte lo viejo (+si era salida, -si era entrada) antes de validar
        originalDelta += wasSal ? qty : -qty;
      }
    }
    return originalDelta;
  }

  function getEffectiveStockForSalida(rawStock: number, coArt: string, coAlma: string): number {
    return Math.max(0, Number(rawStock || 0) + getOriginalAdjustmentDelta(coArt, coAlma));
  }

  function isDecimalAllowed(article: any): boolean {
    if (!article) return false;
    const configStr = String(currentBranchConfig?.allow_decimals_units || "MTS, MTS2, KG");
    const allowedTokens = configStr
      .replace(/[\[\]"']/g, "")
      .split(",")
      .map((s: string) => s.trim().toUpperCase())
      .filter(Boolean);
    const co_uni = String(article?.co_uni || "").trim().toUpperCase();
    const unidad = String(article?.unidad || article?.des_uni || "").trim().toUpperCase();
    return allowedTokens.some((t) => t === co_uni || t === unidad);
  }

  function getStep(article: any): number {
    return isDecimalAllowed(article) ? 0.5 : 1;
  }

  function roundQty(val: number, item: any): number {
    const step = getStep(item);
    if (isNaN(val) || val <= 0) return step;
    return Math.max(step, Math.round(val / step) * step);
  }

  function getWarehouseName(coAlma: string): string {
    const w = (data.warehouses || []).find(
      (a: any) => String(a.co_alma || "").trim() === String(coAlma || "").trim(),
    );
    return String(w?.des_alma || w?.nombre || coAlma || "01").trim();
  }

  function getAllowedDisponibilidad(article: any): any[] {
    const allowedMap = new Map<string, string>();
    for (const w of data.warehouses || []) {
      const code = String(w.co_alma || "").trim();
      if (code) allowedMap.set(code.toUpperCase(), String(w.des_alma || w.nombre || code).trim());
    }

    const rawDispo = Array.isArray(article?.disponibilidad) ? article.disponibilidad : [];
    const seen = new Set<string>();
    const list: any[] = [];

    for (const d of rawDispo) {
      const code = String(d.co_alma || "").trim();
      const upper = code.toUpperCase();
      if (!code || (allowedMap.size > 0 && !allowedMap.has(upper))) continue;
      seen.add(upper);
      list.push({
        co_alma: code,
        des_alma: allowedMap.get(upper) || String(d.des_alma || code).trim(),
        stock: Number(d.stock || 0),
      });
    }

    for (const [upper, label] of allowedMap.entries()) {
      if (!seen.has(upper)) {
        const origCode =
          (data.warehouses || []).find(
            (w: any) => String(w.co_alma || "").trim().toUpperCase() === upper,
          )?.co_alma || upper;
        list.push({ co_alma: String(origCode).trim(), des_alma: label, stock: 0 });
      }
    }

    return list;
  }

  async function rehydrateEditingStock() {
    if (!selectedBranchId || selectedItems.length === 0) return;
    for (let i = 0; i < selectedItems.length; i++) {
      const it = selectedItems[i];
      if (Array.isArray(it.disponibilidad) && it.disponibilidad.length > 0) continue;
      try {
        const res = await fetch(
          `/api/agent/articles?co_art=${encodeURIComponent(it.co_art)}&branch_id=${encodeURIComponent(selectedBranchId)}&in_stock=all`,
        );
        const d = await res.json();
        const fresh = d?.data?.find((a: any) => String(a.co_art || "").trim() === it.co_art) || d?.data?.[0];
        if (fresh) {
          selectedItems[i] = {
            ...selectedItems[i],
            disponibilidad: getAllowedDisponibilidad(fresh),
            tipo_art: String(fresh.tipo || selectedItems[i].tipo_art || "V").trim().toUpperCase(),
          };
        }
      } catch {}
    }
  }

  $effect(() => {
    if (data.editingAdjustment && selectedItems.length > 0) {
      rehydrateEditingStock();
    }
  });

  async function fetchArticles() {
    if (!selectedBranchId) return;
    loadingArticles = true;
    try {
      const params = new URLSearchParams();
      params.set("branch_id", selectedBranchId);
      params.set("limit", "24");
      params.set("page", String(localPagination.page || 1));
      params.set("sort", "default");
      params.set("in_stock", "all");

      if (searchTerm?.trim()) params.set("search", searchTerm.trim());
      if (selectedLinea) params.set("linea", selectedLinea);
      if (selectedCategoria) params.set("categoria", selectedCategoria);

      const res = await fetch(`/api/agent/articles?${params.toString()}`);
      const d = await res.json();
      if (d.success) {
        localArticles = d.data || [];
        localPagination = d.pagination || localPagination;
      } else {
        localArticles = [];
      }
    } catch {
      localArticles = [];
    } finally {
      loadingArticles = false;
    }
  }

  const displayArticles = $derived.by(() => {
    if (!localArticles || localArticles.length === 0) return [];
    return localArticles.filter(
      (a: any, i: number, ar: any[]) =>
        ar.findIndex((b) => (b.co_art || b.codigo) === (a.co_art || a.codigo)) === i,
    );
  });

  $effect(() => {
    for (const art of displayArticles) {
      const code = String(art.co_art || art.codigo || "").trim();
      if (!code) continue;
      if (!selectedWarehouses[code]) {
        selectedWarehouses[code] = defaultWarehouse || data.warehouses?.[0]?.co_alma || "01";
      }
      if (!selectedLineTipo[code]) {
        selectedLineTipo[code] = defaultCoTipo;
      }
      if (qtyPerArticle[code] === undefined) {
        qtyPerArticle[code] = getStep(art);
      }
    }
  });

  function handleSearch(e?: Event) {
    if (e) e.preventDefault();
    localPagination.page = 1;
    fetchArticles();
  }

  function handleBranchSwitch(newBranchId: string) {
    if (!newBranchId || data.editingAdjustment) return;
    goto(`/dashboard/warehouse/adjustments/new?branch_id=${encodeURIComponent(newBranchId)}`);
  }

  function goToStep(step: number) {
    if (step === 1 && !selectedBranchId) {
      toast.error("Selecciona una sucursal.");
      return;
    }
    if (step === 2 && selectedItems.length === 0) {
      toast.error("Agrega al menos un artículo para continuar.");
      return;
    }
    activeTab = step;
    if (step === 1 && localArticles.length === 0) {
      fetchArticles();
    }
    if (step === 2) {
      rehydrateEditingStock();
    }
  }

  function getLineRawStock(itemOrDispo: any[], coAlma: string): number {
    const target = String(coAlma || "").trim().toUpperCase();
    const row = (itemOrDispo || []).find(
      (d: any) => String(d.co_alma || "").trim().toUpperCase() === target,
    );
    return Number(row?.stock || 0);
  }

  function getProjectedSalidaNeed(coArt: string, coAlma: string): number {
    const normArt = String(coArt || "").trim().toUpperCase();
    const normAlma = String(coAlma || "").trim().toUpperCase();
    let delta = 0;
    for (const it of selectedItems) {
      if (
        String(it.co_art || "").trim().toUpperCase() === normArt &&
        String(it.co_alma || "").trim().toUpperCase() === normAlma
      ) {
        const qty = Math.abs(Number(it.total_art || 0));
        delta += isTipoSalida(it.co_tipo) ? -qty : qty;
      }
    }
    return delta < 0 ? Math.abs(delta) : 0;
  }

  function getAvailableForLine(item: any): number {
    if (isServiceItem(item)) return Infinity;
    const raw = getLineRawStock(item.disponibilidad || [], item.co_alma);
    return getEffectiveStockForSalida(raw, item.co_art, item.co_alma);
  }

  const invalidStockItems = $derived.by(() => {
    const invalid: number[] = [];
    selectedItems.forEach((item, idx) => {
      if (Number(item.total_art) <= 0) {
        invalid.push(idx);
        return;
      }
      if (isTipoSalida(item.co_tipo) && !isServiceItem(item)) {
        const avail = getAvailableForLine(item);
        const totalOut = getProjectedSalidaNeed(item.co_art, item.co_alma);
        if (totalOut > avail + 0.0001) {
          invalid.push(idx);
        }
      }
    });
    return invalid;
  });

  const isFormValid = $derived(
    Boolean(selectedBranchId) &&
      motivo.trim().length > 0 &&
      selectedItems.length > 0 &&
      invalidStockItems.length === 0,
  );

  const totalEntradaUnits = $derived(
    selectedItems
      .filter((it) => !isTipoSalida(it.co_tipo))
      .reduce((acc, it) => acc + Number(it.total_art || 0), 0),
  );
  const totalSalidaUnits = $derived(
    selectedItems
      .filter((it) => isTipoSalida(it.co_tipo))
      .reduce((acc, it) => acc + Number(it.total_art || 0), 0),
  );

  const filteredSelectedItems = $derived.by(() => {
    const term = cartSearchTerm.trim().toLowerCase();
    const mapped = selectedItems.map((item, originalIndex) => ({ item, originalIndex }));
    if (!term) return mapped;
    return mapped.filter(
      ({ item }) =>
        String(item.co_art || "").toLowerCase().includes(term) ||
        String(item.art_des || "").toLowerCase().includes(term),
    );
  });

  function addItem(article: any) {
    const code = String(article.co_art || article.codigo || "").trim();
    const coAlma = selectedWarehouses[code] || defaultWarehouse || "01";
    const coTipo = selectedLineTipo[code] || defaultCoTipo || "01";
    const isSal = isTipoSalida(coTipo);
    const qty = roundQty(Number(qtyPerArticle[code] || getStep(article)), article);
    const availList = getAllowedDisponibilidad(article);
    const rawStock = getLineRawStock(availList, coAlma);
    const effectiveAvail = getEffectiveStockForSalida(rawStock, code, coAlma);

    const existingIdx = selectedItems.findIndex(
      (i) => i.co_art === code && i.co_alma === coAlma && i.co_tipo === coTipo,
    );

    if (isSal && String(article.tipo || "V").trim().toUpperCase() !== "S") {
      const currentOut = getProjectedSalidaNeed(code, coAlma);
      const currentEntSame = selectedItems
        .filter((i) => i.co_art === code && i.co_alma === coAlma && !isTipoSalida(i.co_tipo))
        .reduce((s, i) => s + Number(i.total_art || 0), 0);
      const existingOutRaw = selectedItems
        .filter((i) => i.co_art === code && i.co_alma === coAlma && isTipoSalida(i.co_tipo))
        .reduce((s, i) => s + Number(i.total_art || 0), 0);
      const projectedNetOut = Math.max(0, existingOutRaw + qty - currentEntSame);
      if (projectedNetOut > effectiveAvail + 0.0001) {
        toast.error(`Stock insuficiente en ${getWarehouseName(coAlma)}. Disponible: ${effectiveAvail} (salida proyectada: ${currentOut + qty})`);
        return;
      }
    }

    const suggestedUsd = Number(article.ultimo_costo_om || article.costo_sugerido_usd || 0);
    const suggestedVes = Number(article.costo_sugerido_ves || suggestedUsd * Number(data.tasaBcv || 1) || 0);
    const defaultCost =
      coMone === "BS"
        ? Math.round(suggestedVes * 100) / 100
        : Math.round(suggestedUsd * 100) / 100;

    if (existingIdx >= 0) {
      selectedItems[existingIdx].total_art += qty;
      selectedItems[existingIdx].disponibilidad = availList;
    } else {
      selectedItems = [
        ...selectedItems,
        {
          co_art: code,
          art_des: String(article.descripcion || article.art_des || code).trim(),
          tipo_art: String(article.tipo || "V").trim().toUpperCase(),
          co_tipo: coTipo,
          co_alma: coAlma,
          co_uni: String(article.co_uni || "UND").trim(),
          des_uni: String(article.unidad || article.co_uni || "UND").trim(),
          total_art: qty,
          cost_unit: defaultCost,
          disponibilidad: availList,
        },
      ];
    }

    toast.success(`Agregado (${isSal ? "Salida" : "Entrada"}): ${article.descripcion || article.art_des}`);
  }

  function updateItemQty(idx: number, val: number) {
    const item = selectedItems[idx];
    if (!item) return;
    selectedItems[idx].total_art = roundQty(val, item);
  }

  function removeItem(idx: number) {
    selectedItems = selectedItems.filter((_, i) => i !== idx);
  }

  function autoFixStock() {
    for (let idx = 0; idx < selectedItems.length; idx++) {
      const it = selectedItems[idx];
      if (!isTipoSalida(it.co_tipo) || isServiceItem(it)) continue;
      const avail = getAvailableForLine(it);
      if (it.total_art > avail) {
        selectedItems[idx].total_art = Math.max(0, Math.floor(avail * 100) / 100);
      }
    }
    selectedItems = selectedItems.filter((it) => Number(it.total_art) > 0);
    toast.success("Cantidades ajustadas al stock disponible.");
  }
</script>

<svelte:head>
  <title>{data.title} — GalpeApp</title>
</svelte:head>

<div class="flex flex-col gap-8 min-h-svh pb-20" in:fade={{ duration: 150 }}>
  <!-- HEADER -->
  <div class="w-full max-w-6xl mx-auto px-4 mt-6 flex flex-col md:flex-row justify-between md:items-center gap-4">
    <div class="flex flex-col gap-2">
      <h1 class="text-4xl font-black tracking-tight flex items-center gap-3 text-text-base">
        <SlidersHorizontal size={40} class="text-brand-500" />
        {data.editingAdjustment ? `Editar Ajuste ${data.editingAdjustment.ajue_num}` : "Nuevo Ajuste"}
      </h1>
      <p class="text-text-muted text-lg">
        {data.editingAdjustment
          ? `Modificando ajuste de inventario ${data.editingAdjustment.ajue_num}`
          : "Registrar ajuste de entrada o salida de inventario en Profit Plus"}
      </p>
    </div>

    {#if data.canRead}
      <div class="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto">
        <a
          href="/dashboard/warehouse/adjustments?branch_id={encodeURIComponent(selectedBranchId)}"
          class="flex items-center justify-center gap-2 px-5 py-3 h-14 rounded-2xl bg-surface-soft hover:bg-surface-strong text-text-base border border-border-subtle transition-all font-bold active:scale-95 shadow-sm shrink-0 w-full sm:w-auto"
        >
          <Clock size={18} class="text-brand-500" />
          Ver Historial
        </a>
      </div>
    {/if}
  </div>

  <!-- STEP PROGRESS INDICATOR -->
  <div class="w-full max-w-4xl mx-auto px-4 mt-2">
    <div class="flex items-center justify-between relative">
      <div class="absolute left-0 top-1/2 -translate-y-1/2 w-full h-[2px] bg-surface-soft z-0"></div>
      <div
        class="absolute left-0 top-1/2 -translate-y-1/2 h-[2px] bg-brand-500 transition-all duration-500 z-0"
        style="width: {activeTab === 0 ? '0%' : activeTab === 1 ? '50%' : '100%'}"
      ></div>

      <button
        type="button"
        onclick={() => goToStep(0)}
        class="relative z-10 flex flex-col items-center gap-2 group cursor-pointer"
      >
        <div class="h-12 w-12 rounded-2xl flex items-center justify-center border-2 transition-all duration-300 {activeTab >= 0 ? 'bg-brand-600 border-brand-500 shadow-lg shadow-brand-500/20 text-white' : 'bg-surface-base border-border-subtle text-text-muted'}">
          <Store size={20} />
        </div>
        <span class="text-[10px] font-black uppercase tracking-widest {activeTab === 0 ? 'text-brand-400' : 'text-text-muted'}">
          CONFIGURACIÓN
        </span>
      </button>

      <button
        type="button"
        onclick={() => goToStep(1)}
        class="relative z-10 flex flex-col items-center gap-2 group cursor-pointer"
      >
        <div class="h-12 w-12 rounded-2xl flex items-center justify-center border-2 transition-all duration-300 {activeTab >= 1 ? 'bg-brand-600 border-brand-500 shadow-lg shadow-brand-500/20 text-white' : 'bg-surface-base border-border-subtle text-text-muted'}">
          <Package size={20} />
        </div>
        <span class="text-[10px] font-black uppercase tracking-widest {activeTab === 1 ? 'text-brand-400' : 'text-text-muted'}">
          ARTÍCULOS
        </span>
      </button>

      <button
        type="button"
        onclick={() => goToStep(2)}
        class="relative z-10 flex flex-col items-center gap-2 group cursor-pointer"
      >
        <div class="h-12 w-12 rounded-2xl flex items-center justify-center border-2 transition-all duration-300 {activeTab >= 2 ? 'bg-brand-600 border-brand-500 shadow-lg shadow-brand-500/20 text-white' : 'bg-surface-base border-border-subtle text-text-muted'}">
          <Check size={20} />
        </div>
        <span class="text-[10px] font-black uppercase tracking-widest {activeTab === 2 ? 'text-brand-400' : 'text-text-muted'}">
          CONFIRMAR
        </span>
      </button>
    </div>
  </div>

  {#if form?.error}
    <div class="max-w-4xl mx-auto px-4 w-full">
      <div class="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 flex items-center gap-3 text-red-400 font-bold text-sm">
        <AlertCircle size={20} class="shrink-0" />
        {form.error}
      </div>
    </div>
  {:else if (form as any)?.success}
    <div class="max-w-4xl mx-auto px-4 w-full">
      <div class="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 flex items-center gap-3 text-emerald-400 font-bold text-sm">
        <Check size={20} class="shrink-0" />
        Ajuste de inventario registrado con éxito.
      </div>
    </div>
  {/if}

  <form
    method="POST"
    use:enhance={({ formData, cancel }) => {
      if (!isFormValid) {
        toast.error("Revisa los campos obligatorios o el stock disponible antes de guardar.");
        cancel();
        return;
      }
      isSubmitting = true;
      formData.set("branch_id", selectedBranchId);
      formData.set("co_mone", coMone);
      formData.set("motivo", motivo.trim());
      formData.set("items", JSON.stringify(selectedItems));
      if (data.editingAdjustment?.ajue_num) {
        formData.set("editing_ajue_num", data.editingAdjustment.ajue_num);
      }

      return async ({ update }) => {
        isSubmitting = false;
        await update();
      };
    }}
    class="w-full max-w-6xl mx-auto px-4 space-y-8"
  >
    <!-- ========================================== -->
    <!-- PASO 1: CONFIGURACIÓN Y MOTIVO             -->
    <!-- ========================================== -->
    {#if activeTab === 0}
      <div class="space-y-6 max-w-5xl mx-auto" transition:fade={{ duration: 150 }}>
        <div class="text-center space-y-2">
          <h2 class="text-3xl font-black text-text-base">Configuración del Ajuste</h2>
          <p class="text-text-muted text-sm max-w-md mx-auto">
            Define sede, almacén, tipo de movimiento por defecto y motivo del ajuste.
          </p>
        </div>

        <div class="glass p-8 md:p-10 rounded-[32px] border border-white/5 shadow-2xl space-y-6 relative z-30">
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <!-- 1. Sede -->
            <div class="space-y-2">
              <label class="text-xs font-bold uppercase tracking-wider text-text-muted ml-1">Sede</label>
              {#if data.editingAdjustment || (data.branches && data.branches.length <= 1)}
                <div class="w-full h-14 bg-white/5 border border-white/5 rounded-2xl px-4 flex items-center gap-3 text-sm font-bold text-text-base opacity-80">
                  <Store size={18} class="text-brand-500 shrink-0" />
                  <span class="truncate">{branchName}</span>
                </div>
              {:else}
                <Combobox
                  options={(data.branches || []).map((b: any) => ({ value: b.id, label: b.name }))}
                  bind:value={selectedBranchId}
                  placeholder="Seleccionar Sede..."
                  icon={Store}
                  class="w-full h-14"
                  onchange={handleBranchSwitch}
                />
              {/if}
            </div>

            <!-- 2. Almacén por defecto -->
            <div class="space-y-2">
              <label for="adj-default-warehouse" class="text-xs font-bold uppercase tracking-wider text-text-muted ml-1">
                Almacén Base
              </label>
              <div class="relative">
                <select
                  id="adj-default-warehouse"
                  bind:value={defaultWarehouse}
                  class="w-full h-14 bg-white/5 border border-white/5 rounded-2xl px-5 text-sm font-bold text-text-base focus:outline-none focus:ring-2 focus:ring-brand-500/50 appearance-none cursor-pointer pr-10"
                >
                  {#each data.warehouses || [] as alm}
                    <option value={alm.co_alma} class="bg-surface-dark text-white">
                      {alm.des_alma || alm.nombre || alm.co_alma} ({alm.co_alma})
                    </option>
                  {/each}
                </select>
                <ChevronDown size={16} class="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
              </div>
            </div>

            <!-- 3. Tipo por defecto -->
            <div class="space-y-2">
              <label for="adj-default-tipo" class="text-xs font-bold uppercase tracking-wider text-text-muted ml-1">
                Tipo de Ajuste
              </label>
              <div class="relative">
                <select
                  id="adj-default-tipo"
                  bind:value={defaultCoTipo}
                  class="w-full h-14 bg-white/5 border border-white/5 rounded-2xl px-5 text-sm font-bold text-text-base focus:outline-none focus:ring-2 focus:ring-brand-500/50 appearance-none cursor-pointer pr-10"
                >
                  {#each data.tiposAjuste || [] as t}
                    <option value={t.co_tipo} class="bg-surface-dark text-white">
                      {t.des_tipo} ({t.co_tipo})
                    </option>
                  {/each}
                </select>
                <ChevronDown size={16} class="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
              </div>
            </div>

            <!-- 4. Moneda -->
            <div class="space-y-2">
              <label for="adj-mone" class="text-xs font-bold uppercase tracking-wider text-text-muted ml-1">
                Moneda del Costo
              </label>
              <div class="relative">
                <select
                  id="adj-mone"
                  bind:value={coMone}
                  class="w-full h-14 bg-white/5 border border-white/5 rounded-2xl px-5 text-sm font-bold text-text-base focus:outline-none focus:ring-2 focus:ring-brand-500/50 appearance-none cursor-pointer pr-10"
                >
                  <option value="USD" class="bg-surface-dark text-white">USD ($)</option>
                  <option value="BS" class="bg-surface-dark text-white">BS (Bolívares)</option>
                </select>
                <ChevronDown size={16} class="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
              </div>
            </div>
          </div>

          <!-- FILA 2: MOTIVO -->
          <div class="space-y-2">
            <label for="adj-motivo" class="text-xs font-bold uppercase tracking-wider text-text-muted ml-1">
              Motivo / Observaciones del Ajuste (Máx. 80 caracteres) *
            </label>
            <input
              id="adj-motivo"
              type="text"
              maxlength="80"
              bind:value={motivo}
              placeholder="Ej. Material de consumo interno / Corte de 12M a 6M / Conteo físico..."
              class="w-full h-14 bg-white/5 border border-white/5 rounded-2xl px-5 text-sm font-bold text-text-base focus:outline-none focus:ring-2 focus:ring-brand-500/50"
            />
          </div>

          <div class="pt-6 flex justify-end">
            <button
              type="button"
              onclick={() => goToStep(1)}
              class="px-8 py-4 rounded-2xl bg-brand-600 hover:bg-brand-500 text-white font-black text-xs uppercase tracking-widest shadow-xl shadow-brand-500/20 hover:shadow-brand-500/40 transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
            >
              Continuar a Artículos
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>
    {/if}

    <!-- ========================================== -->
    <!-- PASO 2: CATÁLOGO DE ARTÍCULOS              -->
    <!-- ========================================== -->
    {#if activeTab === 1}
      <div class="space-y-6" transition:fade={{ duration: 150 }}>
        <div class="text-center space-y-2">
          <h2 class="text-3xl font-black text-text-base">Selección de Artículos</h2>
          <p class="text-text-muted text-sm max-w-md mx-auto">
            Busca artículos de {branchName} e indica si es Entrada o Salida en cada tarjeta o en la confirmación.
          </p>
        </div>

        <!-- BARRA DE FILTROS -->
        <div class="glass p-4 rounded-3xl border border-border-subtle shadow-2xl flex flex-col xl:flex-row gap-4 items-stretch xl:items-center justify-between relative z-10">
          <div class="grid grid-cols-2 md:grid-cols-4 gap-4 flex-1">
            <div class="col-span-2 md:col-span-1">
              <div class="h-14 bg-surface-base rounded-2xl px-4 flex items-center gap-3 text-text-base font-bold text-sm border border-border-subtle">
                <Store size={18} class="text-brand-500 shrink-0" />
                <span class="truncate">{branchName}</span>
              </div>
            </div>

            <div class="flex items-center gap-2 col-span-2 md:col-span-1">
              <div class="relative group flex-1 h-14">
                <input
                  type="text"
                  placeholder="Buscar código o descripción..."
                  bind:value={searchTerm}
                  onkeydown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleSearch();
                    }
                  }}
                  class="w-full h-full bg-surface-base pl-6 pr-14 rounded-2xl border border-border-subtle focus:border-brand-500/30 outline-none transition-all font-bold text-sm placeholder:font-normal placeholder:text-text-secondary/30"
                />
                <button
                  type="button"
                  onclick={() => handleSearch()}
                  class="absolute right-1 top-1 bottom-1 w-12 flex items-center justify-center bg-surface-soft hover:bg-surface-strong text-brand-400 rounded-xl transition-all border border-border-subtle active:scale-95 cursor-pointer"
                  title="Buscar Artículos"
                >
                  <Search size={18} />
                </button>
              </div>
              <BarcodeScanner
                onScan={(code) => {
                  searchTerm = code;
                  handleSearch();
                }}
              />
            </div>

            <div class="col-span-1 md:col-span-1">
              <Combobox
                options={(data.context?.lineas || []).map((l: any) => ({
                  value: l.co_lin,
                  label: l.lin_des,
                }))}
                bind:value={selectedLinea}
                placeholder="Líneas (Todas)"
                allLabel="Líneas (Todas)"
                onchange={() => handleSearch()}
                class="w-full h-14"
              />
            </div>

            <div class="col-span-1 md:col-span-1">
              <Combobox
                options={(filteredCategorias || []).map((c: any) => ({
                  value: c.co_cat,
                  label: c.cat_des,
                }))}
                bind:value={selectedCategoria}
                placeholder="Categorías (Todas)"
                allLabel="Categorías (Todas)"
                onchange={() => handleSearch()}
                class="w-full h-14"
              />
            </div>
          </div>
        </div>

        <!-- GRID DE ARTÍCULOS -->
        {#if loadingArticles}
          <div class="glass p-20 rounded-[40px] border border-border-subtle text-center space-y-4">
            <div class="w-12 h-12 border-4 border-brand-500/20 border-t-brand-500 rounded-full animate-spin mx-auto"></div>
            <p class="text-xl font-bold text-text-muted">Cargando catálogo...</p>
          </div>
        {:else if localArticles.length === 0}
          <div class="glass p-20 rounded-[40px] border border-border-subtle text-center space-y-4">
            <Box size={60} class="text-text-muted/20 mx-auto" />
            <p class="text-xl font-bold text-text-muted">No se encontraron artículos.</p>
          </div>
        {:else}
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {#each displayArticles as article}
              {@const code = String(article.co_art || article.codigo || "").trim()}
              {@const validDispo = getAllowedDisponibilidad(article)}
              {@const curAlmId = selectedWarehouses[code] || defaultWarehouse}
              {@const curAlm = validDispo.find((a: any) => String(a.co_alma).trim() === String(curAlmId).trim()) || validDispo[0]}
              {@const cardTipo = selectedLineTipo[code] || defaultCoTipo}
              {@const cardIsSal = isTipoSalida(cardTipo)}
              {@const effStock = curAlm ? getEffectiveStockForSalida(curAlm.stock, code, curAlm.co_alma) : 0}
              {@const isAdded = selectedItems.some((i) => i.co_art === code)}

              <div class="glass p-4 rounded-3xl border border-border-subtle hover:border-brand-500/30 transition-all flex flex-col group relative overflow-hidden">
                <div class="absolute top-4 right-4 z-10 flex flex-col items-end gap-1">
                  <span class="px-2 py-1 rounded-md bg-surface-soft backdrop-blur text-[10px] font-black text-brand-400 border border-border-bold uppercase">
                    {code}
                  </span>
                </div>

                <div class="h-40 bg-surface-soft rounded-[20px] flex items-center justify-center text-text-muted mb-4 group-hover:bg-brand-500/5 transition-colors overflow-hidden">
                  {#if article.campo7 && article.campo7.trim() !== ""}
                    <!-- svelte-ignore a11y_click_events_have_key_events -->
                    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
                    <img
                      src={article.campo7.startsWith("http")
                        ? article.campo7
                        : `${PUBLIC_SUPABASE_URL}/storage/v1/object/public/articulos/${article.campo7}`}
                      alt={article.descripcion || article.art_des}
                      class="w-full h-full object-contain p-2 drop-shadow-md group-hover:scale-105 transition-transform duration-500 cursor-pointer"
                      onclick={() => {
                        viewerUrl = article.campo7.startsWith("http")
                          ? article.campo7
                          : `${PUBLIC_SUPABASE_URL}/storage/v1/object/public/articulos/${article.campo7}`;
                        viewerOpen = true;
                      }}
                      onerror={(e) => {
                        const target = e.currentTarget as HTMLElement;
                        if (target) target.style.display = "none";
                      }}
                    />
                  {:else}
                    <Package size={48} class="opacity-30 group-hover:scale-110 group-hover:text-brand-500 transition-all duration-500" />
                  {/if}
                </div>

                <h3 class="font-black text-sm leading-tight group-hover:text-brand-400 transition-colors">
                  {article.descripcion || article.art_des || ""}
                </h3>
                <p class="text-[10px] text-text-muted mt-1 font-bold uppercase tracking-wider">
                  <span class="text-brand-400">{article.unidad || "UNID"}</span>
                </p>

                <div class="mt-auto pt-3 border-t border-border-subtle space-y-3">
                  <div class="flex flex-col gap-1">
                    <div class="flex justify-between items-end px-1">
                      <span class="text-[9px] font-black text-text-muted uppercase tracking-wider">Disponibilidad</span>
                      <span class="text-sm font-black {effStock > 0 ? 'text-green-400' : 'text-red-400'}">
                        {String(article.tipo || "V").trim().toUpperCase() === "S" ? "Stock ∞" : effStock}
                      </span>
                    </div>

                    <div class="relative group">
                      {#if validDispo.length === 0}
                        <div class="w-full h-11 bg-red-500/10 border border-red-500/30 rounded-xl px-3 flex items-center text-[10px] font-black text-red-400 uppercase">
                          Sin almacén permitido
                        </div>
                      {:else}
                        <select
                          bind:value={selectedWarehouses[code]}
                          class="w-full h-11 bg-surface-soft hover:bg-surface-strong rounded-xl px-4 text-xs font-black outline-none border border-border-subtle appearance-none transition-all cursor-pointer text-text-muted hover:text-text-base"
                        >
                          {#each validDispo as alm}
                            <option value={alm.co_alma} class="bg-surface-dark text-white text-sm">
                              {alm.des_alma || alm.co_alma} ({getEffectiveStockForSalida(alm.stock, code, alm.co_alma)})
                            </option>
                          {/each}
                        </select>
                        <ChevronDown size={14} class="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted opacity-50 pointer-events-none" />
                      {/if}
                    </div>
                  </div>

                  <!-- Tipo rápido por renglón -->
                  <div class="grid grid-cols-2 gap-1.5">
                    {#each data.tiposAjuste || [] as t}
                      {@const isSelected = selectedLineTipo[code] === t.co_tipo}
                      {@const isT_Sal = String(t.tipo_trans) === "1"}
                      <button
                        type="button"
                        onclick={() => (selectedLineTipo[code] = t.co_tipo)}
                        class="h-8 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer flex items-center justify-center gap-1 {isSelected
                          ? isT_Sal
                            ? 'bg-red-500/20 text-red-400 border-red-500/40'
                            : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                          : 'bg-surface-soft text-text-muted border-border-subtle hover:text-text-base'}"
                      >
                        {#if isT_Sal}<ArrowUpCircle size={12} />{:else}<ArrowDownCircle size={12} />{/if}
                        {t.des_tipo}
                      </button>
                    {/each}
                  </div>

                  <!-- Cantidad + Botón Agregar -->
                  <div class="flex items-center gap-2">
                    <div class="flex-1 flex items-center bg-surface-soft rounded-xl border border-border-bold h-11 focus-within:border-brand-500/30 transition-all overflow-hidden">
                      <button
                        type="button"
                        onclick={() => {
                          const step = getStep(article);
                          const cur = qtyPerArticle[code] || step;
                          qtyPerArticle[code] = Math.max(step, Math.round((cur - step) * 10) / 10);
                        }}
                        class="w-10 h-full flex items-center justify-center text-text-muted hover:text-brand-400 transition-colors bg-surface-soft shrink-0 cursor-pointer"
                        title="Restar"
                      ><Minus size={12} /></button>
                      <input
                        type="number"
                        step={isDecimalAllowed(article) ? "0.5" : "1"}
                        min={isDecimalAllowed(article) ? "0.5" : "1"}
                        bind:value={qtyPerArticle[code]}
                        onfocus={(e) => (e.currentTarget as HTMLInputElement).select()}
                        onblur={(e) => {
                          const v = parseFloat((e.currentTarget as HTMLInputElement).value);
                          qtyPerArticle[code] = roundQty(v, article);
                        }}
                        class="w-full flex-1 text-center text-base font-black bg-transparent outline-none no-arrows text-brand-400 px-1"
                      />
                      <button
                        type="button"
                        onclick={() => {
                          const step = getStep(article);
                          const cur = qtyPerArticle[code] || step;
                          qtyPerArticle[code] = Math.round((cur + step) * 10) / 10;
                        }}
                        class="w-10 h-full flex items-center justify-center text-text-muted hover:text-brand-400 transition-colors bg-surface-soft shrink-0 cursor-pointer"
                        title="Sumar"
                      ><Plus size={12} /></button>
                    </div>

                    <button
                      type="button"
                      disabled={validDispo.length === 0}
                      onclick={() => addItem(article)}
                      class="h-11 w-12 rounded-xl text-white transition-all flex items-center justify-center cursor-pointer active:scale-95 shrink-0 disabled:opacity-30 disabled:cursor-not-allowed {isAdded ? 'bg-emerald-500 hover:bg-emerald-600 shadow-lg shadow-emerald-500/20' : cardIsSal ? 'bg-red-600 hover:bg-red-500 shadow-lg shadow-red-500/20' : 'bg-brand-600 hover:bg-brand-500 shadow-lg shadow-brand-500/20'}"
                      title="Agregar al ajuste"
                    >
                      <Plus size={18} />
                    </button>
                  </div>
                </div>
              </div>
            {/each}
          </div>
        {/if}

        <!-- PAGINACIÓN -->
        {#if localPagination && localPagination.totalPages > 1}
          <div class="flex justify-center gap-4 mt-8 pb-10">
            <button
              type="button"
              disabled={localPagination.page <= 1}
              onclick={() => {
                localPagination.page -= 1;
                fetchArticles();
              }}
              class="h-12 px-6 rounded-2xl bg-surface-soft border border-border-subtle font-bold text-sm text-text-base disabled:opacity-30 transition-all hover:bg-surface-strong cursor-pointer"
            >Anterior</button>
            <div class="h-12 px-6 rounded-2xl bg-brand-500/10 border border-brand-500/20 flex items-center font-black text-brand-400 font-mono text-sm">
              {localPagination.page} / {localPagination.totalPages}
            </div>
            <button
              type="button"
              disabled={localPagination.page >= localPagination.totalPages}
              onclick={() => {
                localPagination.page += 1;
                fetchArticles();
              }}
              class="h-12 px-6 rounded-2xl bg-surface-soft border border-border-subtle font-bold text-sm text-text-base disabled:opacity-30 transition-all hover:bg-surface-strong cursor-pointer"
            >Siguiente</button>
          </div>
        {/if}

        <!-- Floating Cart Pill -->
        {#if selectedItems.length > 0}
          <div class="fixed bottom-8 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md" transition:slide>
            <div class="p-4 rounded-[32px] border border-brand-400/25 bg-brand-600 shadow-2xl flex items-center justify-between gap-4 text-white">
              <div class="flex items-center gap-4">
                <div class="h-12 w-12 rounded-2xl bg-white/15 text-white flex items-center justify-center relative shadow-sm border border-white/10 shrink-0">
                  <SlidersHorizontal size={22} />
                  <span class="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] w-6 h-6 rounded-full flex items-center justify-center font-black border-2 border-brand-600">
                    {selectedItems.length}
                  </span>
                </div>
                <div>
                  <div class="text-[10px] font-black uppercase tracking-widest text-white/70">Ajuste en curso</div>
                  <div class="text-sm font-black text-white flex items-center gap-2">
                    <span>{selectedItems.length} {selectedItems.length === 1 ? "ítem" : "ítems"}</span>
                    {#if totalEntradaUnits > 0}<span class="text-emerald-200 font-mono">+{totalEntradaUnits}</span>{/if}
                    {#if totalSalidaUnits > 0}<span class="text-red-200 font-mono">-{totalSalidaUnits}</span>{/if}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onclick={() => goToStep(2)}
                class="bg-white text-brand-600 hover:bg-brand-50 h-12 px-6 rounded-2xl font-black uppercase text-xs tracking-widest shadow-xl hover:scale-105 active:scale-95 transition-all cursor-pointer shrink-0"
              >
                Confirmar
              </button>
            </div>
          </div>
        {/if}
      </div>
    {/if}

    <!-- ========================================== -->
    <!-- PASO 3: CONFIRMACIÓN Y GUARDADO            -->
    <!-- ========================================== -->
    {#if activeTab === 2}
      <div in:fade class="max-w-4xl mx-auto space-y-8 pb-32 px-4">
        <div class="text-center">
          <h2 class="text-3xl font-black tracking-tight text-text-base uppercase italic">
            Confirmación de Ajuste
          </h2>
          <p class="text-text-muted mt-2 font-medium">
            Verifica motivo, almacén, tipo (Entrada/Salida), cantidad y costo de cada renglón.
          </p>
        </div>

        {#if invalidStockItems.length > 0}
          <div class="bg-red-500/10 border border-red-500/30 rounded-3xl p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-red-400">
            <div class="flex items-start gap-4">
              <div class="h-12 w-12 rounded-2xl bg-red-500/20 text-red-400 flex items-center justify-center shrink-0">
                <AlertCircle size={24} />
              </div>
              <div>
                <h4 class="text-base font-black text-white">Stock Insuficiente para Salida ({invalidStockItems.length})</h4>
                <p class="text-xs text-red-300/80 mt-0.5">
                  Hay renglones de salida cuya cantidad supera el stock disponible en el almacén seleccionado.
                </p>
              </div>
            </div>
            <button
              type="button"
              onclick={autoFixStock}
              class="px-4 py-2.5 rounded-xl bg-red-500 hover:bg-red-600 text-white font-bold text-xs uppercase tracking-wider transition-all cursor-pointer active:scale-95 shadow-lg shadow-red-500/20 shrink-0"
            >
              Ajustar al Máximo
            </button>
          </div>
        {/if}

        <div class="flex flex-col gap-8">
          <!-- CARD 1: MEMBRETE -->
          <div class="glass p-8 rounded-[40px] border border-border-bold space-y-6 relative overflow-hidden bg-surface-soft/20">
            <div class="flex items-center justify-between border-b border-border-subtle pb-5">
              <div class="flex items-center gap-3">
                <Store size={20} class="text-brand-400" />
                <h4 class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted">
                  Membrete del Ajuste
                </h4>
              </div>
              <button
                type="button"
                onclick={() => (activeTab = 0)}
                class="px-4 py-2 rounded-xl bg-surface-soft hover:bg-surface-strong text-[10px] font-black uppercase text-brand-400 tracking-widest transition-all border border-border-subtle cursor-pointer"
              >
                Cambiar Configuración
              </button>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-4 gap-6 border-b border-border-subtle pb-6">
              <div class="space-y-1">
                <span class="text-[10px] font-black uppercase tracking-widest text-text-muted block">Sede</span>
                <span class="text-lg font-black text-brand-400">{branchName}</span>
              </div>
              <div class="space-y-1">
                <span class="text-[10px] font-black uppercase tracking-widest text-text-muted block">Moneda</span>
                <span class="text-lg font-black text-text-base">{coMone}</span>
              </div>
              <div class="space-y-1">
                <span class="text-[10px] font-black uppercase tracking-widest text-text-muted block">Total Entrada</span>
                <span class="text-lg font-black text-emerald-400 font-mono">+{totalEntradaUnits}</span>
              </div>
              <div class="space-y-1">
                <span class="text-[10px] font-black uppercase tracking-widest text-text-muted block">Total Salida</span>
                <span class="text-lg font-black text-red-400 font-mono">-{totalSalidaUnits}</span>
              </div>
            </div>

            <div class="space-y-2">
              <label for="confirm-motivo" class="text-[10px] font-black uppercase tracking-widest text-text-muted block ml-1">
                Motivo / Observaciones (Máx. 80 caracteres) *
              </label>
              <input
                id="confirm-motivo"
                type="text"
                maxlength="80"
                bind:value={motivo}
                placeholder="Escribe el motivo del ajuste..."
                class="w-full h-12 bg-surface-base px-4 rounded-xl border border-border-subtle focus:border-brand-500/40 outline-none text-sm font-bold text-text-base transition-all"
              />
            </div>
          </div>

          <!-- CARD 2: RENGLONES -->
          <div class="glass rounded-[32px] border border-border-subtle overflow-hidden">
            <div class="p-6 md:p-8 border-b border-border-subtle flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 bg-surface-soft/50">
              <div class="relative flex-1 max-w-xl">
                <Search size={16} class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
                <input
                  type="text"
                  bind:value={cartSearchTerm}
                  placeholder={`Buscar artículo en renglones (${selectedItems.length})...`}
                  class="w-full h-12 pl-11 pr-10 rounded-2xl bg-surface-base border border-border-subtle focus:border-brand-500/50 outline-none text-xs font-bold text-text-base transition-all placeholder:text-text-muted"
                />
                {#if cartSearchTerm}
                  <button
                    type="button"
                    onclick={() => (cartSearchTerm = "")}
                    class="absolute right-3.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-white transition-colors cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                {/if}
              </div>

              <button
                type="button"
                onclick={() => goToStep(1)}
                class="px-5 py-3 rounded-2xl bg-surface-soft hover:bg-surface-strong text-xs font-black uppercase text-brand-400 tracking-wider transition-all border border-border-subtle cursor-pointer shrink-0 flex items-center justify-center gap-2 shadow-sm"
              >
                <Plus size={14} />
                Agregar Artículo
              </button>
            </div>

            <div class="divide-y border-border-subtle">
              {#if selectedItems.length === 0}
                <div class="p-12 text-center text-text-muted text-sm font-bold">
                  No hay artículos en el ajuste.
                </div>
              {:else}
                {#each filteredSelectedItems as { item, originalIndex: idx } (item.co_art + "_" + idx)}
                  {@const isSal = isTipoSalida(item.co_tipo)}
                  {@const avail = getAvailableForLine(item)}
                  {@const projectedOut = isSal ? getProjectedSalidaNeed(item.co_art, item.co_alma) : 0}
                  {@const hasStockError = isSal && !isServiceItem(item) && projectedOut > avail + 0.0001}

                  <div class="p-6 md:p-8 flex flex-col lg:flex-row items-start lg:items-center gap-6 transition-all border-b border-border-subtle last:border-0 {hasStockError ? 'bg-red-500/5' : 'hover:bg-surface-soft'}">
                    <!-- Cantidad -->
                    <div class="flex items-center gap-4 shrink-0">
                      <div class="h-14 w-14 rounded-2xl flex items-center justify-center shrink-0 {isSal ? 'bg-red-500/15 text-red-400' : 'bg-emerald-500/15 text-emerald-400'}">
                        {#if isSal}<ArrowUpCircle size={24} />{:else}<ArrowDownCircle size={24} />{/if}
                      </div>

                      <div class="flex items-center rounded-xl border h-12 overflow-hidden shadow-inner shrink-0 {hasStockError ? 'border-red-500/50 bg-red-500/10' : 'bg-surface-base/40 border-border-subtle'}">
                        <button
                          type="button"
                          onclick={() => updateItemQty(idx, item.total_art - getStep(item))}
                          class="w-10 h-full flex items-center justify-center text-text-muted hover:text-brand-400 hover:bg-surface-soft transition-all cursor-pointer"
                        ><Minus size={14} /></button>
                        <input
                          type="number"
                          min={getStep(item)}
                          step={getStep(item)}
                          bind:value={item.total_art}
                          onblur={(e) => {
                            const v = parseFloat((e.currentTarget as HTMLInputElement).value);
                            updateItemQty(idx, v);
                          }}
                          class="w-16 text-center text-base font-black bg-transparent outline-none no-arrows {hasStockError ? 'text-red-400' : 'text-brand-400'}"
                        />
                        <button
                          type="button"
                          onclick={() => updateItemQty(idx, item.total_art + getStep(item))}
                          class="w-10 h-full flex items-center justify-center text-text-muted hover:text-brand-400 hover:bg-surface-soft transition-all cursor-pointer"
                        ><Plus size={14} /></button>
                      </div>
                    </div>

                    <!-- Detalles + Tipo / Almacén / Costo -->
                    <div class="flex-1 min-w-0 space-y-4 w-full">
                      <div>
                        <div class="text-lg font-black text-text-base leading-tight">{item.art_des}</div>
                        <div class="flex flex-wrap items-center gap-3 text-[11px] font-bold uppercase tracking-[0.12em] mt-1">
                          <span class="text-brand-400 font-mono">{item.co_art}</span>
                          <span class="h-1 w-1 rounded-full bg-border-subtle"></span>
                          <span class="text-text-muted">{item.des_uni || item.co_uni || "UND"}</span>
                          <span class="h-1 w-1 rounded-full bg-border-subtle"></span>
                          <span class="{avail > 0 ? 'text-emerald-400' : 'text-text-muted'} font-mono">
                            Stock en {getWarehouseName(item.co_alma)}: {isServiceItem(item) ? "∞" : avail}
                          </span>
                        </div>
                        {#if hasStockError}
                          <div class="text-xs font-bold text-red-400 bg-red-500/10 px-3 py-1.5 rounded-xl border border-red-500/20 mt-2 inline-flex items-center gap-2">
                            <AlertCircle size={14} />
                            Salida neta solicitada ({projectedOut}) supera disponible ({avail}).
                          </div>
                        {/if}
                      </div>

                      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div class="relative">
                          <span class="text-[9px] font-black uppercase tracking-wider text-text-muted block mb-1">Tipo</span>
                          <select
                            bind:value={item.co_tipo}
                            class="w-full h-11 bg-surface-soft rounded-xl px-4 text-sm font-black outline-none border border-border-subtle appearance-none cursor-pointer pr-8 {isSal ? 'text-red-400' : 'text-emerald-400'}"
                          >
                            {#each data.tiposAjuste || [] as t}
                              <option value={t.co_tipo} class="bg-surface-dark text-white">
                                {t.des_tipo} ({t.co_tipo})
                              </option>
                            {/each}
                          </select>
                          <ChevronDown size={14} class="absolute right-3 bottom-3 text-text-muted opacity-50 pointer-events-none" />
                        </div>

                        <div class="relative">
                          <span class="text-[9px] font-black uppercase tracking-wider text-text-muted block mb-1">Almacén</span>
                          <select
                            bind:value={item.co_alma}
                            class="w-full h-11 bg-surface-soft rounded-xl px-4 text-sm font-black outline-none border border-border-subtle appearance-none cursor-pointer text-text-base pr-8"
                          >
                            {#each data.warehouses || [] as alm}
                              {@const wStock = getEffectiveStockForSalida(getLineRawStock(item.disponibilidad || [], alm.co_alma), item.co_art, alm.co_alma)}
                              <option value={alm.co_alma} class="bg-surface-dark text-white">
                                {alm.des_alma || alm.nombre || alm.co_alma} ({isServiceItem(item) ? "∞" : wStock})
                              </option>
                            {/each}
                          </select>
                          <ChevronDown size={14} class="absolute right-3 bottom-3 text-text-muted opacity-50 pointer-events-none" />
                        </div>

                        <div>
                          <span class="text-[9px] font-black uppercase tracking-wider text-text-muted block mb-1">
                            Costo Unit. ({coMone === "BS" ? "Bs." : "$"})
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            bind:value={item.cost_unit}
                            class="w-full h-11 bg-surface-soft rounded-xl px-4 text-sm font-black outline-none border border-border-subtle text-text-base"
                          />
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onclick={() => removeItem(idx)}
                      class="h-10 w-10 rounded-xl bg-surface-soft hover:bg-red-500/10 text-text-muted hover:text-red-400 transition-all flex items-center justify-center border border-border-subtle shrink-0 cursor-pointer lg:self-center"
                      title="Eliminar renglón"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                {/each}
              {/if}
            </div>
          </div>

          <!-- BOTONES DE ACCIÓN -->
          <div class="pt-4 space-y-4">
            {#if !isFormValid}
              <div class="text-center text-xs font-bold text-red-400 flex items-center justify-center gap-2 py-2 bg-red-500/10 border border-red-500/20 rounded-xl px-4">
                <AlertCircle size={15} class="shrink-0" />
                {#if !motivo.trim()}
                  <span>Debes indicar el motivo del ajuste.</span>
                {:else if invalidStockItems.length > 0}
                  <span>Hay {invalidStockItems.length} renglón(es) con error de cantidad o stock insuficiente.</span>
                {:else}
                  <span>Debes incluir al menos un artículo.</span>
                {/if}
              </div>
            {/if}

            <button
              type="submit"
              disabled={!isFormValid || isSubmitting}
              class="w-full h-20 bg-brand-600 hover:bg-brand-500 text-white rounded-[24px] font-black text-xl uppercase tracking-[0.2em] shadow-[0_20px_40px_-10px_rgba(var(--brand-rgb),0.3)] active:scale-[0.97] transition-all flex items-center justify-center gap-4 disabled:opacity-50 disabled:grayscale cursor-pointer group"
            >
              {#if isSubmitting}
                <Loader2 size={32} class="animate-spin text-white/60" />
                <span class="animate-pulse">Procesando Ajuste...</span>
              {:else}
                <div class="bg-surface-strong/50 p-2.5 rounded-xl group-hover:scale-110 transition-transform">
                  <Check size={28} />
                </div>
                {data.editingAdjustment ? "Guardar Cambios del Ajuste" : "Registrar Ajuste de Inventario"}
              {/if}
            </button>

            <div class="grid grid-cols-2 gap-4">
              <button
                type="button"
                onclick={() => {
                  selectedItems = [];
                  activeTab = 0;
                  toast.info("Ajuste descartado");
                }}
                class="h-14 rounded-2xl text-text-muted hover:bg-red-500/10 hover:text-red-400 transition-all text-xs font-black uppercase tracking-widest border border-border-subtle cursor-pointer"
              >
                Descartar todo
              </button>

              <button
                type="button"
                onclick={() => goToStep(1)}
                class="h-14 rounded-2xl text-brand-400 hover:bg-brand-500/10 transition-all text-xs font-black uppercase tracking-widest border border-brand-500/15 cursor-pointer"
              >
                Volver a Edición
              </button>
            </div>
          </div>
        </div>
      </div>
    {/if}
  </form>
</div>

<ImageViewer bind:isOpen={viewerOpen} imageUrl={viewerUrl} altText="Imagen del Artículo" />
