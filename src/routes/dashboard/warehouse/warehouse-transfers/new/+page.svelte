<script lang="ts">
  import { enhance } from "$app/forms";
  import { goto } from "$app/navigation";
  import { fade } from "svelte/transition";
  import { toast } from "svelte-sonner";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import BarcodeScanner from "$lib/components/ui/BarcodeScanner.svelte";
  import ImageViewer from "$lib/components/ui/ImageViewer.svelte";
  import { PUBLIC_SUPABASE_URL } from "$env/static/public";
  import {
    ArrowRightLeft,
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
  } from "lucide-svelte";

  let { data, form } = $props();

  let activeTab = $state(0);

  const origList = $derived(data.originWarehouses || []);

  let selectedBranchId = $state(data.selectedBranchId || data.branches?.[0]?.id || "");
  let almOrig = $state(
    data.editingTransfer?.alm_orig ||
      data.originWarehouses?.[0]?.co_alma ||
      "01",
  );
  let coMone = $state(
    String(data.editingTransfer?.co_mone || "USD").toUpperCase().includes("US")
      ? "USD"
      : String(data.editingTransfer?.co_mone || "USD").toUpperCase() === "BS"
        ? "BS"
        : "USD",
  );
  let motivoGlo = $state(data.editingTransfer?.motivo_glo || "");

  let searchTerm = $state("");
  let selectedLinea = $state("");
  let selectedCategoria = $state("");
  let loadingArticles = $state(false);
  let viewerOpen = $state(false);
  let viewerUrl = $state("");
  let localArticles = $state<any[]>([]);
  let localPagination = $state({ total: 0, page: 1, limit: 24, totalPages: 0 });
  let qtyPerArticle = $state<Record<string, number>>({});

  const initialItems = (data.editingTransfer?.renglones || []).map((r: any) => ({
    co_art: String(r.co_art || "").trim(),
    art_des: String(r.art_des || r.co_art || "").trim(),
    tipo_art: String(r.tipo_art || "V").trim().toUpperCase(),
    co_uni: String(r.co_uni || "01").trim(),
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

  const temporalLabel = $derived(
    `${data.temporalWarehouse?.des_alma || "TEMPORAL"} (${data.temporalWarehouse?.co_alma || "999"})`,
  );

  function getOriginName(code: string): string {
    const w = origList.find(
      (a: any) => String(a.co_alma || "").trim().toUpperCase() === String(code || "").trim().toUpperCase(),
    );
    return String(w?.des_alma || w?.nombre || code || "---").trim();
  }

  function isServiceItem(item: any): boolean {
    return String(item?.tipo_art || item?.tipo || "V").trim().toUpperCase() === "S";
  }

  function getOriginalTransferQty(coArt: string): number {
    if (!data.editingTransfer || !Array.isArray(data.editingTransfer.renglones)) return 0;
    const origEditing = String(data.editingTransfer.alm_orig || "").trim().toUpperCase();
    if (origEditing !== String(almOrig || "").trim().toUpperCase()) return 0;
    const normArt = String(coArt || "").trim().toUpperCase();
    return data.editingTransfer.renglones.reduce((acc: number, r: any) => {
      if (String(r.co_art || "").trim().toUpperCase() === normArt) {
        return acc + Math.abs(Number(r.total_art || 0));
      }
      return acc;
    }, 0);
  }

  function getOriginArticleStock(article: any): number {
    const dispo = Array.isArray(article?.disponibilidad) ? article.disponibilidad : [];
    const target = String(almOrig || "").trim().toUpperCase();
    const match = dispo.find((d: any) => String(d.co_alma || "").trim().toUpperCase() === target);
    const rawStock = Number(match?.stock || 0);
    const code = String(article?.co_art || article?.codigo || "").trim();
    return Math.max(0, rawStock + getOriginalTransferQty(code));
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

  function getArticleCostForForm(article: any): number {
    const tasa =
      Number(data.tasaBcv || article?.tasa_bcv || 1) > 1
        ? Number(data.tasaBcv || article?.tasa_bcv)
        : 1;

    // 1. Último costo real de compra en USD
    let costUsd = Number(article?.ultimo_costo_om || 0);

    // 2. Respaldo: costo calculado desde Precio de Venta 1 / (1 + Margen 1 / 100)
    if (costUsd <= 0) {
      const precios = Array.isArray(article?.precios) ? article.precios : [];
      const p1 =
        precios.find((p: any) => {
          const id = String(p?.id_precio || "").trim();
          return id === "01" || id === "1";
        }) || precios[0];

      const precio = Number(p1?.precio || 0);
      const margen = Number(p1?.margen || 0);
      if (precio > 0 && margen > 0) {
        const pMone = String(p1?.moneda || "USD").trim().toUpperCase();
        const precioUsd = pMone === "BS" || pMone === "VES" ? precio / tasa : precio;
        costUsd = precioUsd / (1 + margen / 100);
      }
    }

    // 3. Respaldo final de costo sugerido devuelto por el catálogo
    if (costUsd <= 0) {
      costUsd = Number(article?.costo_sugerido_usd || 0);
    }

    if (coMone === "BS") {
      return Math.round(costUsd * tasa * 100) / 100;
    }
    return Math.round(costUsd * 100) / 100;
  }

  function formatStock(val: any): string {
    const n = Number(val || 0);
    return n % 1 === 0 ? String(n) : n.toFixed(2);
  }

  async function refreshOriginStocks() {
    if (!selectedBranchId || selectedItems.length === 0) return;
    try {
      const codes = [...new Set(selectedItems.map((i) => i.co_art))];
      const params = new URLSearchParams({
        branch_id: selectedBranchId,
        search: codes.slice(0, 15).join(","),
        limit: "50",
        in_stock: "all",
      });
      const res = await fetch(`/api/agent/articles?${params.toString()}`);
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        const byCode = new Map<string, any>();
        for (const a of json.data) {
          const c = String(a.co_art || a.codigo || "").trim().toUpperCase();
          if (c) byCode.set(c, a);
        }
        selectedItems = selectedItems.map((item) => {
          const found = byCode.get(item.co_art.toUpperCase());
          if (!found) return item;
          const nextCost =
            Number(item.cost_unit || 0) > 0
              ? item.cost_unit
              : getArticleCostForForm(found);
          return {
            ...item,
            cost_unit: nextCost,
            disponibilidad: found.disponibilidad || [],
          };
        });
      }
    } catch {}
  }

  $effect(() => {
    if (selectedItems.length > 0 && selectedItems.some((i) => !i.disponibilidad || i.disponibilidad.length === 0)) {
      refreshOriginStocks();
    }
  });

  function handleCurrencyChange(nextMone: string) {
    const target = nextMone === "BS" ? "BS" : "USD";
    if (coMone === target) return;
    const tasa = Number(data.tasaBcv || 1) > 1 ? Number(data.tasaBcv) : 1;
    selectedItems = selectedItems.map((it) => {
      const c = Number(it.cost_unit || 0);
      if (c <= 0) return it;
      const converted = target === "BS" ? c * tasa : c / tasa;
      return { ...it, cost_unit: Math.round(converted * 100) / 100 };
    });
    coMone = target;
  }

  function handleBranchSwitch(newId: string) {
    if (!newId || newId === data.selectedBranchId || data.editingTransfer) return;
    goto(`/dashboard/warehouse/warehouse-transfers/new?branch_id=${encodeURIComponent(newId)}`);
  }

  async function fetchArticles(page = localPagination.page || 1) {
    loadingArticles = true;
    try {
      const params = new URLSearchParams({
        branch_id: selectedBranchId,
        search: searchTerm.trim(),
        co_lin: selectedLinea,
        co_cat: selectedCategoria,
        page: String(page),
        limit: "24",
        in_stock: "all",
      });
      const res = await fetch(`/api/agent/articles?${params.toString()}`);
      const json = await res.json();
      if (json.success) {
        const rows = json.data || [];
        for (const a of rows) {
          const code = String(a.co_art || a.codigo || "").trim();
          if (code && qtyPerArticle[code] === undefined) {
            qtyPerArticle[code] = getStep(a);
          }
        }
        localArticles = rows;
        localPagination = {
          total: json.pagination?.total_items || json.total || rows.length,
          page,
          limit: 24,
          totalPages: json.pagination?.total_pages || json.total_pages || 1,
        };
      }
    } catch (e) {
      console.error("[TRASLADOS ALMACEN SEARCH ERROR]:", e);
    } finally {
      loadingArticles = false;
    }
  }

  function handleSearch() {
    localPagination.page = 1;
    fetchArticles(1);
  }

  $effect(() => {
    if (activeTab === 1 && localArticles.length === 0 && selectedBranchId && !loadingArticles) {
      fetchArticles(1);
    }
  });

  function addItem(article: any) {
    const code = String(article.co_art || article.codigo || "").trim();
    if (!code) return;
    const step = getStep(article);
    const qty = roundQty(qtyPerArticle[code] || step, article);
    const serv = isServiceItem(article);
    const available = serv ? 999999 : getOriginArticleStock(article);
    const existingIdx = selectedItems.findIndex((i) => i.co_art.toUpperCase() === code.toUpperCase());
    const alreadyAddedQty = existingIdx >= 0 ? Number(selectedItems[existingIdx].total_art || 0) : 0;

    if (!serv && alreadyAddedQty + qty > available + 0.0001) {
      toast.error(
        `Stock insuficiente en ${getOriginName(almOrig)} para ${article.descripcion || article.art_des || code}. Disponible: ${formatStock(available)}`,
      );
      return;
    }

    if (existingIdx >= 0) {
      selectedItems = selectedItems.map((it, idx) =>
        idx === existingIdx
          ? { ...it, total_art: Math.round((Number(it.total_art) + qty) * 100) / 100 }
          : it,
      );
      toast.success(`Sumado (+${qty}) a ${article.descripcion || article.art_des || code}`);
      return;
    }

    selectedItems = [
      ...selectedItems,
      {
        co_art: code,
        art_des: String(article.descripcion || article.art_des || code).trim(),
        tipo_art: String(article.tipo || "V").trim().toUpperCase(),
        co_uni: String(article.co_uni || "01").trim(),
        des_uni: String(article.des_uni || article.unidad || article.co_uni || "UND").trim(),
        total_art: qty,
        cost_unit: getArticleCostForForm(article),
        disponibilidad: article.disponibilidad || [],
      },
    ];
    toast.success(`${article.descripcion || article.art_des || code} agregado al traslado`);
  }

  function updateItemQty(idx: number, nextQty: number) {
    const item = selectedItems[idx];
    if (!item) return;
    const rounded = roundQty(nextQty, item);
    if (!isServiceItem(item) && item.disponibilidad?.length > 0) {
      const avail = getOriginArticleStock(item);
      if (rounded > avail + 0.0001) {
        toast.warning(`Máximo disponible en ${getOriginName(almOrig)}: ${formatStock(avail)}`);
        selectedItems = selectedItems.map((it, i) =>
          i === idx ? { ...it, total_art: avail > 0 ? avail : rounded } : it,
        );
        return;
      }
    }
    selectedItems = selectedItems.map((it, i) => (i === idx ? { ...it, total_art: rounded } : it));
  }

  function removeItem(idx: number) {
    selectedItems = selectedItems.filter((_, i) => i !== idx);
  }

  const invalidStockItems = $derived.by(() => {
    const issues: { co_art: string; art_des: string; requested: number; available: number }[] = [];
    for (const item of selectedItems) {
      if (isServiceItem(item)) continue;
      if (!item.disponibilidad || item.disponibilidad.length === 0) continue;
      const avail = getOriginArticleStock(item);
      if (Number(item.total_art || 0) > avail + 0.0001) {
        issues.push({
          co_art: item.co_art,
          art_des: item.art_des,
          requested: Number(item.total_art || 0),
          available: avail,
        });
      }
    }
    return issues;
  });

  function autoFixStock() {
    selectedItems = selectedItems
      .map((item) => {
        if (isServiceItem(item) || !item.disponibilidad?.length) return item;
        const avail = getOriginArticleStock(item);
        if (Number(item.total_art || 0) <= avail + 0.0001) return item;
        return { ...item, total_art: Math.max(0, Math.floor(avail * 100) / 100) };
      })
      .filter((item) => Number(item.total_art || 0) > 0);
    toast.success("Cantidades ajustadas al stock disponible.");
  }

  const displayArticles = $derived.by(() => {
    return localArticles.map((art) => ({
      ...art,
      _code: String(art.co_art || art.codigo || "").trim(),
    }));
  });

  const filteredSelectedItems = $derived.by(() => {
    const q = cartSearchTerm.trim().toLowerCase();
    return selectedItems
      .map((item, originalIndex) => ({ item, originalIndex }))
      .filter(
        ({ item }) =>
          !q || item.co_art.toLowerCase().includes(q) || item.art_des.toLowerCase().includes(q),
      );
  });

  const totalUnits = $derived(
    selectedItems.reduce((acc, i) => acc + Number(i.total_art || 0), 0),
  );

  const isFormValid = $derived(
    Boolean(
      selectedBranchId &&
        almOrig.trim().length > 0 &&
        motivoGlo.trim().length > 0 &&
        selectedItems.length > 0 &&
        invalidStockItems.length === 0,
    ),
  );

  function goToStep(step: number) {
    if (step > 0 && !almOrig.trim()) {
      toast.warning("Selecciona el almacén de origen.");
      return;
    }
    if (step === 2 && selectedItems.length === 0) {
      toast.warning("Agrega al menos un artículo para continuar.");
      return;
    }
    activeTab = step;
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
        <ArrowRightLeft size={40} class="text-brand-500" />
        {data.editingTransfer ? `Editar Traslado ${data.editingTransfer.tras_num}` : "Nuevo Traslado"}
      </h1>
      <p class="text-text-muted text-lg">
        {data.editingTransfer
          ? `Modificando traslado en tránsito ${data.editingTransfer.tras_num}`
          : `Enviar mercancía a ${temporalLabel} para su posterior autorización`}
      </p>
    </div>

    {#if data.canRead}
      <div class="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto">
        <a
          href="/dashboard/warehouse/warehouse-transfers?branch_id={encodeURIComponent(selectedBranchId)}"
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
        Traslado entre almacenes registrado con éxito.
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
      formData.set("alm_orig", almOrig);
      formData.set("co_mone", coMone);
      formData.set("motivo_glo", motivoGlo.trim());
      formData.set("items", JSON.stringify(selectedItems));
      if (data.editingTransfer?.tras_num) {
        formData.set("editing_tras_num", data.editingTransfer.tras_num);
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
          <h2 class="text-3xl font-black text-text-base">Configuración del Traslado</h2>
          <p class="text-text-muted text-sm max-w-md mx-auto">
            Define sede, almacén de origen (envío hacia {temporalLabel}), moneda y motivo. El almacén destino se elegirá al confirmar.
          </p>
        </div>

        <div class="glass p-8 md:p-10 rounded-[32px] border border-white/5 shadow-2xl space-y-6 relative z-30">
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <!-- 1. Sede -->
            <div class="space-y-2">
              <label class="text-xs font-bold uppercase tracking-wider text-text-muted ml-1">Sede</label>
              {#if data.editingTransfer || (data.branches && data.branches.length <= 1)}
                <div class="w-full h-14 bg-surface-soft/60 border border-border-subtle rounded-2xl px-4 flex items-center gap-3 text-sm font-bold text-text-base opacity-80">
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

            <!-- 2. Almacén Origen -->
            <div class="space-y-2">
              <label for="tras-alm-orig" class="text-xs font-bold uppercase tracking-wider text-text-muted ml-1">
                Almacén Origen (Salida)
              </label>
              <div class="relative">
                <select
                  id="tras-alm-orig"
                  bind:value={almOrig}
                  onchange={() => refreshOriginStocks()}
                  class="w-full h-14 bg-surface-soft/60 border border-border-subtle rounded-2xl px-5 text-sm font-bold text-text-base focus:outline-none focus:ring-2 focus:ring-brand-500/50 appearance-none cursor-pointer pr-10"
                >
                  {#each origList as alm}
                    <option value={alm.co_alma} class="bg-surface-raised text-text-base">
                      {alm.des_alma || alm.nombre || alm.co_alma} ({alm.co_alma})
                    </option>
                  {/each}
                </select>
                <ChevronDown size={16} class="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
              </div>
            </div>

            <!-- 3. Almacén Tránsito (Fijo) -->
            <div class="space-y-2">
              <label class="text-xs font-bold uppercase tracking-wider text-text-muted ml-1">
                Almacén Tránsito
              </label>
              <div class="w-full h-14 bg-amber-500/10 border border-amber-500/30 rounded-2xl px-4 flex items-center gap-3 text-sm font-black text-amber-500">
                <Clock size={18} class="shrink-0" />
                <span class="truncate">{temporalLabel}</span>
              </div>
            </div>

            <!-- 4. Moneda -->
            <div class="space-y-2">
              <label for="tras-mone" class="text-xs font-bold uppercase tracking-wider text-text-muted ml-1">
                Moneda del Costo
              </label>
              <div class="relative">
                <select
                  id="tras-mone"
                  value={coMone}
                  onchange={(e) => handleCurrencyChange((e.currentTarget as HTMLSelectElement).value)}
                  class="w-full h-14 bg-surface-soft/60 border border-border-subtle rounded-2xl px-5 text-sm font-bold text-text-base focus:outline-none focus:ring-2 focus:ring-brand-500/50 appearance-none cursor-pointer pr-10"
                >
                  <option value="USD" class="bg-surface-raised text-text-base">USD ($)</option>
                  <option value="BS" class="bg-surface-raised text-text-base">BS (Bolívares)</option>
                </select>
                <ChevronDown size={16} class="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
              </div>
            </div>
          </div>

          <!-- FILA 2: MOTIVO -->
          <div class="space-y-2">
            <label for="tras-motivo" class="text-xs font-bold uppercase tracking-wider text-text-muted ml-1">
              Motivo / Observaciones del Traslado (Máx. 80 caracteres) *
            </label>
            <input
              id="tras-motivo"
              type="text"
              maxlength="80"
              bind:value={motivoGlo}
              placeholder="Ej. Material para exhibición / Reposición en tránsito..."
              class="w-full h-14 bg-surface-soft/60 border border-border-subtle rounded-2xl px-5 text-sm font-bold text-text-base focus:outline-none focus:ring-2 focus:ring-brand-500/50"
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
            Busca artículos de {branchName} disponibles en {getOriginName(almOrig)} para enviar a {temporalLabel}.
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
              {@const code = article._code}
              {@const serv = isServiceItem(article)}
              {@const origStock = serv ? 999999 : getOriginArticleStock(article)}
              {@const isAdded = selectedItems.some((i) => i.co_art.toUpperCase() === code.toUpperCase())}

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
                      <span class="text-[9px] font-black text-text-muted uppercase tracking-wider">Disponibilidad ({getOriginName(almOrig)})</span>
                      <span class="text-sm font-black {origStock > 0 ? 'text-green-400' : 'text-red-400'}">
                        {serv ? "Stock ∞" : formatStock(origStock)}
                      </span>
                    </div>

                    <div class="w-full h-11 bg-amber-500/10 rounded-xl px-4 text-xs font-black border border-amber-500/25 flex items-center justify-between text-amber-500">
                      <span class="truncate">Tránsito</span>
                      <span class="font-mono shrink-0">{temporalLabel}</span>
                    </div>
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
                      disabled={!serv && origStock <= 0}
                      onclick={() => addItem(article)}
                      class="h-11 w-12 rounded-xl text-white transition-all flex items-center justify-center cursor-pointer active:scale-95 shrink-0 disabled:opacity-30 disabled:cursor-not-allowed {isAdded ? 'bg-emerald-500 hover:bg-emerald-600 shadow-lg shadow-emerald-500/20' : 'bg-brand-600 hover:bg-brand-500 shadow-lg shadow-brand-500/20'}"
                      title="Agregar al traslado"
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
          <div class="fixed bottom-8 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md">
            <div class="p-4 rounded-[32px] border border-brand-400/25 bg-brand-600 shadow-2xl flex items-center justify-between gap-4 text-white">
              <div class="flex items-center gap-4">
                <div class="h-12 w-12 rounded-2xl bg-white/15 text-white flex items-center justify-center relative shadow-sm border border-white/10 shrink-0">
                  <ArrowRightLeft size={22} />
                  <span class="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] w-6 h-6 rounded-full flex items-center justify-center font-black border-2 border-brand-600">
                    {selectedItems.length}
                  </span>
                </div>
                <div>
                  <div class="text-[10px] font-black uppercase tracking-widest text-white/70">Traslado en curso</div>
                  <div class="text-sm font-black text-white flex items-center gap-2">
                    <span>{selectedItems.length} {selectedItems.length === 1 ? "ítem" : "ítems"}</span>
                    <span class="text-brand-100 font-mono">({formatStock(totalUnits)} und.)</span>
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
            Confirmación de Traslado
          </h2>
          <p class="text-text-muted mt-2 font-medium">
            Verifica origen, motivo, cantidad y costo de cada artículo antes de enviar a {temporalLabel}.
          </p>
        </div>

        {#if invalidStockItems.length > 0}
          <div class="bg-red-500/10 border border-red-500/30 rounded-3xl p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-red-400">
            <div class="flex items-start gap-4">
              <div class="h-12 w-12 rounded-2xl bg-red-500/20 text-red-400 flex items-center justify-center shrink-0">
                <AlertCircle size={24} />
              </div>
              <div>
                <h4 class="text-base font-black text-text-base">Stock Insuficiente en Origen ({invalidStockItems.length})</h4>
                <p class="text-xs text-red-400 mt-0.5">
                  Hay renglones cuya cantidad supera el stock disponible en {getOriginName(almOrig)}.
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
                  Membrete del Traslado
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
                <span class="text-[10px] font-black uppercase tracking-widest text-text-muted block">Sede / Moneda</span>
                <span class="text-lg font-black text-brand-400">{branchName} · {coMone}</span>
              </div>
              <div class="space-y-1">
                <span class="text-[10px] font-black uppercase tracking-widest text-text-muted block">Origen</span>
                <span class="text-lg font-black text-text-base">{getOriginName(almOrig)}</span>
              </div>
              <div class="space-y-1">
                <span class="text-[10px] font-black uppercase tracking-widest text-text-muted block">Tránsito</span>
                <span class="text-lg font-black text-amber-500">{temporalLabel}</span>
              </div>
              <div class="space-y-1">
                <span class="text-[10px] font-black uppercase tracking-widest text-text-muted block">Total Unidades</span>
                <span class="text-lg font-black text-brand-400 font-mono">{formatStock(totalUnits)}</span>
              </div>
            </div>

            <div class="space-y-2">
              <label for="confirm-tras-motivo" class="text-[10px] font-black uppercase tracking-widest text-text-muted block ml-1">
                Motivo / Observaciones (Máx. 80 caracteres) *
              </label>
              <input
                id="confirm-tras-motivo"
                type="text"
                maxlength="80"
                bind:value={motivoGlo}
                placeholder="Escribe el motivo del traslado..."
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
                    class="absolute right-3.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-base transition-colors cursor-pointer"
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
                  No hay artículos en el traslado.
                </div>
              {:else}
                {#each filteredSelectedItems as { item, originalIndex: idx } (item.co_art + "_" + idx)}
                  {@const avail = isServiceItem(item) ? 999999 : getOriginArticleStock(item)}
                  {@const hasStockError = !isServiceItem(item) && item.disponibilidad?.length > 0 && Number(item.total_art) > avail + 0.0001}

                  <div class="p-6 md:p-8 flex flex-col lg:flex-row items-start lg:items-center gap-6 transition-all border-b border-border-subtle last:border-0 {hasStockError ? 'bg-red-500/5' : 'hover:bg-surface-soft'}">
                    <!-- Cantidad -->
                    <div class="flex items-center gap-4 shrink-0">
                      <div class="h-14 w-14 rounded-2xl flex items-center justify-center shrink-0 bg-brand-500/15 text-brand-400">
                        <ArrowRightLeft size={24} />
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

                    <!-- Detalles + Costo -->
                    <div class="flex-1 min-w-0 space-y-4 w-full">
                      <div>
                        <div class="text-lg font-black text-text-base leading-tight">{item.art_des}</div>
                        <div class="flex flex-wrap items-center gap-3 text-[11px] font-bold uppercase tracking-[0.12em] mt-1">
                          <span class="text-brand-400 font-mono">{item.co_art}</span>
                          <span class="h-1 w-1 rounded-full bg-border-subtle"></span>
                          <span class="text-text-muted">{item.des_uni || item.co_uni || "UND"}</span>
                          <span class="h-1 w-1 rounded-full bg-border-subtle"></span>
                          <span class="{avail > 0 ? 'text-emerald-400' : 'text-text-muted'} font-mono">
                            Stock en {getOriginName(almOrig)}: {isServiceItem(item) ? "∞" : formatStock(avail)}
                          </span>
                        </div>
                        {#if hasStockError}
                          <div class="text-xs font-bold text-red-400 bg-red-500/10 px-3 py-1.5 rounded-xl border border-red-500/20 mt-2 inline-flex items-center gap-2">
                            <AlertCircle size={14} />
                            Cantidad solicitada ({formatStock(item.total_art)}) supera disponible ({formatStock(avail)}).
                          </div>
                        {/if}
                      </div>

                      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div class="md:col-span-2 flex items-center gap-2 h-11 px-4 rounded-xl bg-surface-soft/50 border border-border-subtle text-xs font-bold text-text-muted">
                          <ArrowRightLeft size={14} class="text-brand-400 shrink-0" />
                          <span class="truncate">{getOriginName(almOrig)} → {temporalLabel}</span>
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
                {#if !almOrig.trim()}
                  <span>Debes indicar el almacén de origen.</span>
                {:else if !motivoGlo.trim()}
                  <span>Debes indicar el motivo del traslado.</span>
                {:else if invalidStockItems.length > 0}
                  <span>Hay {invalidStockItems.length} renglón(es) con stock insuficiente en almacén origen.</span>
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
                <span class="animate-pulse">Procesando Traslado...</span>
              {:else}
                <div class="bg-surface-strong/50 p-2.5 rounded-xl group-hover:scale-110 transition-transform">
                  <Check size={28} />
                </div>
                {data.editingTransfer ? "Guardar Cambios del Traslado" : "Enviar a Tránsito (999)"}
              {/if}
            </button>

            <div class="grid grid-cols-2 gap-4">
              <button
                type="button"
                onclick={() => {
                  selectedItems = [];
                  activeTab = 0;
                  toast.info("Traslado descartado");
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

<style>
  .no-arrows::-webkit-inner-spin-button,
  .no-arrows::-webkit-outer-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }
  .no-arrows {
    -moz-appearance: textfield;
    appearance: textfield;
  }
</style>
