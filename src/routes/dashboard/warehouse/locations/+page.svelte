<script lang="ts">
  import { enhance } from "$app/forms";
  import { page } from "$app/stores";
  import { goto, invalidateAll } from "$app/navigation";
  import { fade } from "svelte/transition";
  import {
    Package,
    Store,
    Box,
    AlertCircle,
    ShoppingBag,
    Plus,
    Minus,
    ImagePlus,
    ListFilter,
    MapPin,
    X,
    CheckSquare,
    Square,
    Printer,
    Save,
    Check,
    Pencil,
    QrCode,
    Loader2,
    Trash2,
  } from "lucide-svelte";
  import { toast } from "svelte-sonner";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import BarcodeScanner from "$lib/components/ui/BarcodeScanner.svelte";
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import SearchBar from "$lib/components/ui/SearchBar.svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData; form?: any } = $props();

  // Permisos CRUD del usuario para esta sección
  const canUpdate = data.crud?.update ?? false;
  const canCreate = data.crud?.create ?? false;
  const canDelete = data.crud?.delete ?? false;

  // Pestaña activa: 'articles' (Asignar a Artículos y Etiquetas) | 'master' (Maestro de Ubicaciones y QR)
  let locationTab = $state<'articles' | 'master'>(
    $page.url.searchParams.get('tab') === 'master' ? 'master' : 'articles'
  );
  let masterLocSearch = $state('');
  let selectedLocCodes = $state(new Set<string>());
  let locModalOpen = $state(false);
  let locModalMode = $state<'create' | 'edit'>('create');
  let locFormCode = $state('');
  let locFormDesc = $state('');
  let isSavingLocMaster = $state(false);
  let deleteLocTarget = $state<{ co_ubicacion: string; des_ubicacion: string } | null>(null);
  let isDeletingLocMaster = $state(false);

  const masterLocationsList = $derived(
    (data.context?.ubicaciones || []).map((u: any) => ({
      co_ubicacion: String(u?.co_ubicacion || u?.id || '').trim(),
      des_ubicacion: String(u?.des_ubicacion || u?.descripcion || u?.co_ubicacion || '').trim()
    }))
      .filter((u: any) => u.co_ubicacion)
      .sort((a: any, b: any) => a.co_ubicacion.localeCompare(b.co_ubicacion, undefined, { numeric: true, sensitivity: 'base' }))
  );

  const filteredMasterLocations = $derived.by(() => {
    const q = masterLocSearch.trim().toLowerCase();
    if (!q) return masterLocationsList;
    return masterLocationsList.filter((u: any) =>
      `${u.co_ubicacion} ${u.des_ubicacion}`.toLowerCase().includes(q)
    );
  });

  const allMasterSelected = $derived(
    filteredMasterLocations.length > 0 &&
    filteredMasterLocations.every((u: any) => selectedLocCodes.has(u.co_ubicacion))
  );

  function toggleMasterLocation(code: string) {
    const next = new Set(selectedLocCodes);
    if (next.has(code)) next.delete(code);
    else next.add(code);
    selectedLocCodes = next;
  }

  function toggleAllMasterLocations() {
    const next = new Set(selectedLocCodes);
    if (allMasterSelected) {
      filteredMasterLocations.forEach((u: any) => next.delete(u.co_ubicacion));
    } else {
      filteredMasterLocations.forEach((u: any) => next.add(u.co_ubicacion));
    }
    selectedLocCodes = next;
  }

  function openCreateLocationModal() {
    locModalMode = 'create';
    locFormCode = '';
    locFormDesc = '';
    locModalOpen = true;
  }

  function openEditLocationModal(loc: { co_ubicacion: string; des_ubicacion: string }) {
    locModalMode = 'edit';
    locFormCode = loc.co_ubicacion;
    locFormDesc = loc.des_ubicacion;
    locModalOpen = true;
  }

  function handlePrintLocationQRs(codesOverride?: string[]) {
    const branchToUse = selectedBranch || data.context?.branchId || '';
    const url = new URL($page.url.origin + '/dashboard/warehouse/locations/qr');
    if (branchToUse) url.searchParams.set('branch_id', branchToUse);
    const list = codesOverride ?? Array.from(selectedLocCodes);
    if (list.length > 0) {
      url.searchParams.set('codes', list.join(','));
    }
    window.open(url.toString(), '_blank');
  }

  $effect(() => {
    if (data.branches) {
      console.log(
        "[SYNC2K] Available Branches (Client):",
        data.branches.map((b: any) => ({
          id: b.id.slice(0, 4),
          name: b.name,
          code: b.co_sucu,
        })),
      );
    }
  });

  let selectedBranch = $state($page.url.searchParams.get("branch_id") || "");

  // Auto-selección si solo hay una sucursal
  $effect(() => {
    if (!selectedBranch && data.branches?.length === 1) {
      selectedBranch = data.branches[0].id;
      handleSearch();
    }
  });

  let searchTerm = $state($page.url.searchParams.get("search") || "");

  // ── ARTICLE SELECTION & LABEL QUANTITIES ───────────────────────────────────
  const MIN_LABEL_QTY = 1;
  const MAX_LABEL_QTY = 50;

  let selectedCodes = $state(new Set<string>());
  let labelQuantities = $state<Record<string, number>>({});
  let selectedPrintFormat = $state("standard");

  function clampLabelQty(raw: unknown): number {
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n) || n < MIN_LABEL_QTY) return MIN_LABEL_QTY;
    if (n > MAX_LABEL_QTY) return MAX_LABEL_QTY;
    return n;
  }

  function getLabelQty(code: string): number {
    return clampLabelQty(labelQuantities[code] ?? MIN_LABEL_QTY);
  }

  function setLabelQty(code: string, rawVal: unknown, autoSelect = true) {
    const qty = clampLabelQty(rawVal);
    labelQuantities = { ...labelQuantities, [code]: qty };
    if (autoSelect && qty > MIN_LABEL_QTY && !selectedCodes.has(code)) {
      const next = new Set(selectedCodes);
      next.add(code);
      selectedCodes = next;
    }
  }

  function handleQtyInput(code: string, e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const raw = input.value.trim();
    if (raw === "") return;
    const parsed = Math.floor(Number(raw));
    if (!Number.isFinite(parsed) || parsed < MIN_LABEL_QTY) {
      setLabelQty(code, MIN_LABEL_QTY);
      input.value = String(MIN_LABEL_QTY);
      return;
    }
    if (parsed > MAX_LABEL_QTY) {
      setLabelQty(code, MAX_LABEL_QTY);
      input.value = String(MAX_LABEL_QTY);
      return;
    }
    setLabelQty(code, parsed);
    if (String(parsed) !== raw) {
      input.value = String(parsed);
    }
  }

  function handleQtyBlur(code: string, e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    setLabelQty(code, input.value);
    input.value = String(getLabelQty(code));
  }

  const totalSelectedLabels = $derived.by(() => {
    let total = 0;
    for (const code of selectedCodes) {
      total += getLabelQty(code);
    }
    return total;
  });

  const visibleArticles = $derived(
    (data.articles || []).filter(
      (a: any, i: number, arr: any[]) =>
        arr.findIndex(
          (b: any) => (b.co_art || b.codigo) === (a.co_art || a.codigo),
        ) === i,
    ),
  );

  const allVisibleSelected = $derived(
    visibleArticles.length > 0 &&
      visibleArticles.every((a: any) =>
        selectedCodes.has(a.co_art || a.codigo || a.id),
      ),
  );

  function toggleArticle(code: string) {
    const next = new Set(selectedCodes);
    if (next.has(code)) next.delete(code);
    else next.add(code);
    selectedCodes = next;
  }

  function toggleAll() {
    if (allVisibleSelected) {
      const next = new Set(selectedCodes);
      visibleArticles.forEach((a: any) =>
        next.delete(a.co_art || a.codigo || a.id),
      );
      selectedCodes = next;
    } else {
      const next = new Set(selectedCodes);
      visibleArticles.forEach((a: any) =>
        next.add(a.co_art || a.codigo || a.id),
      );
      selectedCodes = next;
    }
  }

  // ── UBICACIONES CATALOG & LAZY LOADING ────────────────────────────────────
  let ubicacionesList = $state<any[]>(data.context?.ubicaciones || []);
  let isLoadingUbicaciones = $state(false);

  $effect(() => {
    if (data.context?.ubicaciones && data.context.ubicaciones.length > 0) {
      ubicacionesList = data.context.ubicaciones;
    }
  });

  const ubicacionesOptions = $derived(
    (ubicacionesList || [])
      .filter(Boolean)
      .map((u: any) => ({
        value: String(u?.co_ubicacion || u?.id || '').trim(),
        label: `${u?.co_ubicacion || u?.id || ''} - ${u?.des_ubicacion || u?.descripcion || u?.name || u?.co_ubicacion || u?.id || ''}`,
      }))
      .sort((a: any, b: any) => a.value.localeCompare(b.value, undefined, { numeric: true, sensitivity: 'base' })),
  );

  const warehouseOptions = $derived(
    (data.context?.warehouses || [])
      .filter((a: any) => !data.context?.finalWarehouseIds?.length || (data.context?.finalWarehouseIds || []).includes(a?.co_alma || a?.id))
      .map((w: any) => ({
        value: String(w?.co_alma || w?.id || ''),
        label: String(w?.des_alma || w?.nombre || w?.id || ''),
      }))
  );

  async function ensureUbicacionesLoaded() {
    if (ubicacionesList.length > 0) return;
    if (!selectedBranch) return;
    isLoadingUbicaciones = true;
    try {
      const res = await fetch(`/api/agent/catalogos/ubicaciones?branch_id=${selectedBranch}`);
      if (res.ok) {
        const json = await res.json();
        ubicacionesList = json.data || [];
      }
    } catch (e) {
      console.error('[LOCATIONS] Error loading ubicaciones catalog:', e);
    } finally {
      isLoadingUbicaciones = false;
    }
  }

  // ── PER-CARD WAREHOUSE LOCATION SWITCHER & SAVER ───────────────────────────
  let cardWarehouse = $state<Record<string, string>>({});
  let cardLocations = $state<Record<string, { u1: string; u2: string; u3: string }>>({});
  let cardOriginalLocations = $state<Record<string, { u1: string; u2: string; u3: string; warehouse: string }>>({});
  let cardLoadingMap = $state<Record<string, boolean>>({});
  let cardSavingMap = $state<Record<string, boolean>>({});

  function getCardWarehouse(artCode: string, article: any): string {
    if (cardWarehouse[artCode] !== undefined) return cardWarehouse[artCode];
    if (selectedWarehouse) return selectedWarehouse;
    const firstLoc = article.ubicaciones?.[0];
    const defaultWh = firstLoc?.co_alma || data.context?.warehouses?.[0]?.co_alma || data.context?.warehouses?.[0]?.id || "01";
    return defaultWh;
  }

  function getCardLocations(artCode: string, article: any) {
    if (cardLocations[artCode]) return cardLocations[artCode];
    const wh = getCardWarehouse(artCode, article);

    if (article.ubicaciones_map && article.ubicaciones_map[wh]) {
      const u = article.ubicaciones_map[wh];
      return {
        u1: u.co_ubicacion || "",
        u2: u.co_ubicacion2 || "",
        u3: u.co_ubicacion3 || "",
      };
    }

    const found = (article.ubicaciones || []).find((u: any) => (u.co_alma || '').trim() === wh.trim());
    if (found) {
      return {
        u1: found.co_ubicacion || "",
        u2: found.co_ubicacion2 || "",
        u3: found.co_ubicacion3 || "",
      };
    }

    if (article.co_alma && article.co_alma.trim() === wh.trim()) {
      return {
        u1: article.co_ubicacion || "",
        u2: article.co_ubicacion2 || "",
        u3: article.co_ubicacion3 || "",
      };
    }

    return {
      u1: "",
      u2: "",
      u3: "",
    };
  }

  function updateCardLocation(artCode: string, article: any, field: 'u1' | 'u2' | 'u3', val: string) {
    const current = getCardLocations(artCode, article);
    const wh = getCardWarehouse(artCode, article);

    if (!cardOriginalLocations[artCode]) {
      cardOriginalLocations = {
        ...cardOriginalLocations,
        [artCode]: { ...current, warehouse: wh },
      };
    }

    cardLocations = {
      ...cardLocations,
      [artCode]: {
        ...current,
        [field]: val,
      },
    };
  }

  function hasCardChanges(artCode: string, article: any): boolean {
    const orig = cardOriginalLocations[artCode];
    if (!orig) return false;
    const current = getCardLocations(artCode, article);
    const currentWh = getCardWarehouse(artCode, article);
    return (
      orig.warehouse !== currentWh ||
      orig.u1 !== current.u1 ||
      orig.u2 !== current.u2 ||
      orig.u3 !== current.u3
    );
  }

  async function onCardWarehouseChange(artCode: string, newAlma: string, article: any) {
    cardWarehouse = { ...cardWarehouse, [artCode]: newAlma };
    if (!newAlma) return;

    if (article.ubicaciones_map && article.ubicaciones_map[newAlma] !== undefined) {
      const u = article.ubicaciones_map[newAlma] || {};
      const locObj = {
        u1: u.co_ubicacion || "",
        u2: u.co_ubicacion2 || "",
        u3: u.co_ubicacion3 || "",
      };
      cardLocations = { ...cardLocations, [artCode]: locObj };
      cardOriginalLocations = { ...cardOriginalLocations, [artCode]: { ...locObj, warehouse: newAlma } };
      return;
    }

    const found = (article.ubicaciones || []).find((u: any) => (u.co_alma || '').trim() === newAlma.trim());
    if (found) {
      const locObj = {
        u1: found.co_ubicacion || "",
        u2: found.co_ubicacion2 || "",
        u3: found.co_ubicacion3 || "",
      };
      cardLocations = { ...cardLocations, [artCode]: locObj };
      cardOriginalLocations = { ...cardOriginalLocations, [artCode]: { ...locObj, warehouse: newAlma } };
      return;
    }

    if (!selectedBranch) return;

    cardLoadingMap = { ...cardLoadingMap, [artCode]: true };
    try {
      const params = new URLSearchParams();
      params.set('branch_id', selectedBranch);
      params.set('co_art', artCode);
      params.set('co_alma', newAlma);
      params.set('in_stock', 'all');
      params.set('limit', '1');
      const res = await fetch(`/api/agent/articles?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        const items = json.data || [];
        if (items.length > 0) {
          const art = items[0];
          const locObj = {
            u1: art.co_ubicacion || "",
            u2: art.co_ubicacion2 || "",
            u3: art.co_ubicacion3 || "",
          };
          if (!article.ubicaciones_map) article.ubicaciones_map = {};
          article.ubicaciones_map[newAlma] = {
            co_alma: newAlma,
            co_ubicacion: locObj.u1,
            co_ubicacion2: locObj.u2,
            co_ubicacion3: locObj.u3,
          };
          cardLocations = {
            ...cardLocations,
            [artCode]: locObj,
          };
          cardOriginalLocations = {
            ...cardOriginalLocations,
            [artCode]: { ...locObj, warehouse: newAlma },
          };
        } else {
          const emptyObj = { u1: "", u2: "", u3: "" };
          cardLocations = {
            ...cardLocations,
            [artCode]: emptyObj,
          };
          cardOriginalLocations = {
            ...cardOriginalLocations,
            [artCode]: { ...emptyObj, warehouse: newAlma },
          };
        }
      }
    } catch (e) {
      console.error('[CARD LOCATIONS] Error:', e);
    } finally {
      cardLoadingMap = { ...cardLoadingMap, [artCode]: false };
    }
  }

  async function saveCardLocations(artCode: string, article: any) {
    if (!selectedBranch) {
      toast.error("Selecciona una sucursal");
      return;
    }
    const currentWh = getCardWarehouse(artCode, article);
    if (!currentWh) {
      toast.error("Selecciona un almacén");
      return;
    }
    const locs = getCardLocations(artCode, article);

    cardSavingMap = { ...cardSavingMap, [artCode]: true };
    try {
      const formData = new FormData();
      formData.append('co_art', artCode);
      formData.append('co_alma', currentWh);
      formData.append('branchId', selectedBranch);
      formData.append('co_ubicacion', locs.u1);
      formData.append('co_ubicacion2', locs.u2);
      formData.append('co_ubicacion3', locs.u3);

      const res = await fetch('?/assignLocations', {
        method: 'POST',
        body: formData,
      });

      const raw = await res.text();
      let result: any = null;
      try {
        result = JSON.parse(raw);
      } catch {
        result = { success: res.ok };
      }

      if (res.ok && result?.type !== 'failure') {
        toast.success(`Ubicaciones guardadas para ${artCode}`);
        if (!article.ubicaciones_map) article.ubicaciones_map = {};
        article.ubicaciones_map[currentWh] = {
          co_alma: currentWh,
          co_ubicacion: locs.u1,
          co_ubicacion2: locs.u2,
          co_ubicacion3: locs.u3,
        };
        cardOriginalLocations = {
          ...cardOriginalLocations,
          [artCode]: { ...locs, warehouse: currentWh },
        };
      } else {
        const errMsg = result?.data?.error || result?.error || "Error al guardar ubicaciones";
        toast.error(typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg));
      }
    } catch (e: any) {
      console.error('[SAVE LOCATIONS] Error:', e);
      toast.error(`Error: ${e.message}`);
    } finally {
      cardSavingMap = { ...cardSavingMap, [artCode]: false };
    }
  }
  let isSearching = $state(false);

  let selectedWarehouse = $state($page.url.searchParams.get("co_alma") || "");
  let selectedLinea = $state($page.url.searchParams.get("linea") || "");
  let selectedCategoria = $state($page.url.searchParams.get("categoria") || "");
  let selectedUbicacion = $state(
    $page.url.searchParams.get("co_ubicacion") || "",
  );

  const filteredCategorias = $derived(
    !selectedLinea
      ? data.context?.categorias || []
      : (data.context?.categorias || []).filter((c) =>
          c.co_cat?.startsWith(parseInt(selectedLinea, 10).toString()),
        ),
  );

  $effect(() => {
    selectedBranch =
      data.context?.branchId || $page.url.searchParams.get("branch_id") || "";
    selectedWarehouse =
      data.context?.selectedWarehouse || $page.url.searchParams.get("co_alma") || "";
    selectedLinea = $page.url.searchParams.get("linea") || "";
    selectedCategoria = $page.url.searchParams.get("categoria") || "";
    selectedUbicacion = $page.url.searchParams.get("co_ubicacion") || "";
  });

  let showAll = $state($page.url.searchParams.get("show_all") === "true");

  let showUSD = $state(true);

  function handleSearch(e?: Event) {
    if (e) e.preventDefault();
    isSearching = true;
    const url = new URL($page.url);
    if (searchTerm) {
      url.searchParams.set("search", searchTerm);
    } else {
      url.searchParams.delete("search");
    }

    if (selectedBranch) {
      url.searchParams.set("branch_id", selectedBranch);
    } else {
      url.searchParams.delete("branch_id");
    }

    if (selectedWarehouse) {
      url.searchParams.set("co_alma", selectedWarehouse);
    } else {
      url.searchParams.delete("co_alma");
    }

    if (selectedLinea) {
      url.searchParams.set("linea", selectedLinea);
    } else {
      url.searchParams.delete("linea");
    }

    if (selectedCategoria) {
      url.searchParams.set("categoria", selectedCategoria);
    } else {
      url.searchParams.delete("categoria");
    }

    if (selectedUbicacion) {
      url.searchParams.set("co_ubicacion", selectedUbicacion);
    } else {
      url.searchParams.delete("co_ubicacion");
    }

    if (showAll) {
      url.searchParams.set("show_all", "true");
    } else {
      url.searchParams.delete("show_all");
    }

    url.searchParams.set("page", "1");
    goto(url.toString(), { keepFocus: true, noScroll: true }).finally(
      () => (isSearching = false),
    );
  }

  function toggleShowAll(val: boolean) {
    showAll = val;
    handleSearch();
  }

  function handlePrintLabels(format: string = "standard") {
    // Points to printable standalone HTML endpoints
    const endpoint = format === "small" ? "/api/labels/small" : "/api/labels";
    const url = new URL($page.url.origin + endpoint);
    if (selectedBranch) url.searchParams.set("branch_id", selectedBranch);

    if (selectedCodes.size > 0) {
      // Print only selected articles — pass codes directly, skip filters
      url.searchParams.set("co_arts", Array.from(selectedCodes).join(","));
      const qtyPayload: Record<string, number> = {};
      let hasCustomQty = false;
      for (const code of selectedCodes) {
        const qty = getLabelQty(code);
        qtyPayload[code] = qty;
        if (qty > MIN_LABEL_QTY) hasCustomQty = true;
      }
      if (hasCustomQty) {
        url.searchParams.set("qtys", JSON.stringify(qtyPayload));
      }
    } else {
      // No selection → print ALL matching the current filters (up to 500)
      if (searchTerm) url.searchParams.set("search", searchTerm);
      if (selectedLinea) url.searchParams.set("linea", selectedLinea);
      if (selectedCategoria)
        url.searchParams.set("categoria", selectedCategoria);
      if (selectedUbicacion)
        url.searchParams.set("co_ubicacion", selectedUbicacion);
    }

    window.open(url.toString(), "_blank");
  }
</script>

<div class="flex flex-col gap-8" in:fade>
  <PageHeader title="Ubicaciones y Etiquetas" icon={MapPin}>
    {#snippet actions()}
      {#if locationTab === 'articles'}
        <Combobox
          options={[
            { value: "standard", label: "Etiquetas Estándar" },
            { value: "small", label: "Etiquetas Pequeñas (6x3)" },
          ]}
          bind:value={selectedPrintFormat}
          icon={Printer}
          compact={true}
          clearable={false}
          searchable={false}
          class="min-w-[180px]"
        />

        <button
          onclick={() => handlePrintLabels(selectedPrintFormat)}
          class="header-btn-primary group"
          title={selectedCodes.size > 0
            ? `Imprimir ${totalSelectedLabels} etiqueta(s) de ${selectedCodes.size} artículo(s) seleccionado(s)`
            : "Imprimir todas las etiquetas filtradas (hasta 500)"}
        >
          <Printer
            size={16}
            class="text-white group-hover:scale-110 transition-transform"
          />
          <span>Imprimir</span>
          {#if selectedCodes.size > 0}
            <span
              class="bg-white/20 text-white text-xs font-black px-2 py-0.5 rounded-full"
              >{totalSelectedLabels}</span
            >
          {/if}
        </button>
      {:else}
        {#if canCreate}
          <button
            type="button"
            onclick={openCreateLocationModal}
            class="header-btn-primary"
          >
            <Plus size={16} />
            Nueva Ubicación
          </button>
        {/if}

        <button
          type="button"
          onclick={() => handlePrintLocationQRs()}
          class="header-btn-secondary"
          title={selectedLocCodes.size > 0
            ? `Imprimir QR de ${selectedLocCodes.size} ubicación(es) seleccionada(s)`
            : "Imprimir QR de todas las ubicaciones de la sucursal"}
        >
          <QrCode size={16} />
          <span>Imprimir QR</span>
          {#if selectedLocCodes.size > 0}
            <span class="bg-brand-500/20 text-brand-400 text-xs font-black px-2 py-0.5 rounded-full">
              {selectedLocCodes.size}
            </span>
          {/if}
        </button>
      {/if}
    {/snippet}
  </PageHeader>

  <!-- SELECTOR DE MODO / PESTAÑAS -->
  <div class="filter-tabs w-full sm:w-fit">
    <button
      type="button"
      onclick={() => (locationTab = 'articles')}
      class="filter-tab {locationTab === 'articles' ? 'filter-tab-active' : 'filter-tab-inactive'}"
    >
      <Package size={16} />
      Asignar a Artículos y Etiquetas
    </button>
    <button
      type="button"
      onclick={() => (locationTab = 'master')}
      class="filter-tab {locationTab === 'master' ? 'filter-tab-active' : 'filter-tab-inactive'}"
    >
      <QrCode size={16} />
      Maestro de Ubicaciones y QR ({masterLocationsList.length})
    </button>
  </div>

  {#if locationTab === 'master'}
    <!-- MAESTRO DE UBICACIONES PROFIT + IMPRESIÓN QR -->
    <div class="glass p-6 rounded-3xl border border-white/5 shadow-2xl space-y-5">
      <div class="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
        {#if data.branches && data.branches.length > 0}
          <div class="md:col-span-4">
            <Combobox
              options={data.branches.map((b: any) => ({
                value: b.id,
                label: b.name,
              }))}
              bind:value={selectedBranch}
              placeholder="Sucursal..."
              icon={Store}
              class="w-full"
              onchange={() => {
                selectedLocCodes = new Set();
                handleSearch();
              }}
            />
          </div>
        {/if}
        <div class={data.branches && data.branches.length > 0 ? "md:col-span-8" : "md:col-span-12"}>
          <SearchBar
            bind:value={masterLocSearch}
            placeholder="Buscar ubicación por código o descripción..."
            compact={true}
          />
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <button
            type="button"
            onclick={toggleAllMasterLocations}
            class="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all border cursor-pointer
              {allMasterSelected
              ? 'bg-brand-500/20 border-brand-500/40 text-brand-400'
              : 'bg-surface-raised border-border-subtle text-text-muted hover:text-text-base'}"
          >
            {#if allMasterSelected}
              <CheckSquare size={15} />
              Deseleccionar visibles
            {:else}
              <Square size={15} />
              Seleccionar visibles
            {/if}
          </button>
          {#if selectedLocCodes.size > 0}
            <span class="text-xs font-black text-brand-400">
              {selectedLocCodes.size} ubicación(es) seleccionada(s)
            </span>
            <button
              type="button"
              onclick={() => (selectedLocCodes = new Set())}
              class="text-xs text-text-muted hover:text-red-400 flex items-center gap-1 cursor-pointer"
            >
              <X size={12} /> Limpiar
            </button>
          {/if}
        </div>
        <span class="text-[11px] font-bold text-text-muted">
          Mostrando {filteredMasterLocations.length} de {masterLocationsList.length} ubicaciones en Profit Plus
        </span>
      </div>

      {#if filteredMasterLocations.length === 0}
        <div class="py-16 text-center text-text-muted space-y-2 border border-dashed border-border-subtle rounded-2xl">
          <MapPin size={40} class="mx-auto opacity-30" />
          <p class="font-bold text-sm">No se encontraron ubicaciones</p>
        </div>
      {:else}
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {#each filteredMasterLocations as loc}
            {@const isChecked = selectedLocCodes.has(loc.co_ubicacion)}
            <div
              class="p-4 rounded-2xl border transition-all flex flex-col justify-between gap-3 {isChecked
                ? 'bg-brand-500/10 border-brand-500/40'
                : 'bg-surface-base/60 border-border-subtle hover:border-brand-500/25'}"
            >
              <div class="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onclick={() => toggleMasterLocation(loc.co_ubicacion)}
                  class="flex items-start gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                >
                  <span class="mt-0.5 text-brand-400 shrink-0">
                    {#if isChecked}
                      <CheckSquare size={17} />
                    {:else}
                      <Square size={17} class="text-text-muted" />
                    {/if}
                  </span>
                  <div class="min-w-0">
                    <span class="font-mono text-sm font-black text-brand-400 block">
                      {loc.co_ubicacion}
                    </span>
                    <span class="text-xs font-bold text-text-base line-clamp-2">
                      {loc.des_ubicacion}
                    </span>
                  </div>
                </button>
              </div>

              <div class="flex items-center justify-end gap-1.5 pt-2 border-t border-border-subtle/50">
                {#if canUpdate}
                  <button
                    type="button"
                    onclick={() => openEditLocationModal(loc)}
                    class="px-2.5 py-1.5 rounded-xl bg-surface-soft hover:bg-amber-500/15 text-text-muted hover:text-amber-400 border border-border-subtle text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    title="Editar descripción en Profit"
                  >
                    <Pencil size={12} />
                    Editar
                  </button>
                {/if}
                {#if canDelete}
                  <button
                    type="button"
                    onclick={() => (deleteLocTarget = loc)}
                    class="px-2.5 py-1.5 rounded-xl bg-surface-soft hover:bg-red-500/15 text-text-muted hover:text-red-400 border border-border-subtle text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    title="Eliminar ubicación en Profit"
                  >
                    <Trash2 size={12} />
                    Eliminar
                  </button>
                {/if}
                <button
                  type="button"
                  onclick={() => handlePrintLocationQRs([loc.co_ubicacion])}
                  class="px-2.5 py-1.5 rounded-xl bg-brand-500/10 hover:bg-brand-500/20 text-brand-400 border border-brand-500/25 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                  title="Imprimir etiqueta QR de esta ubicación"
                >
                  <QrCode size={12} />
                  QR
                </button>
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {:else}

  <!-- SEARCH & FILTERS SECTION -->
  <div
    class="glass p-4 rounded-3xl border border-white/5 shadow-2xl grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-center relative z-10 mb-8 w-full"
  >
    <!-- 1. Sede -->
    {#if data.branches && data.branches.length > 0}
      <div class="w-full">
        <Combobox
          options={data.branches.map((b: any) => ({
            value: b.id,
            label: b.name,
          }))}
          bind:value={selectedBranch}
          placeholder="Sucursal..."
          allLabel="Todas las Sucursales"
          icon={Store}
          class="w-full"
          onchange={() => handleSearch()}
        />
      </div>
    {/if}

    <!-- 2. Almacén (Depósito Profit) -->
    {#if warehouseOptions.length > 0}
      <div class="w-full">
        <Combobox
          options={warehouseOptions}
          bind:value={selectedWarehouse}
          placeholder="Almacén / Depósito..."
          allLabel="Todos los Almacenes"
          icon={Package}
          class="w-full"
          onchange={() => handleSearch()}
        />
      </div>
    {/if}

    <!-- 2. Buscador + Scanner -->
    <div class="w-full flex items-center gap-2">
      <SearchBar
        class="flex-1"
        bind:value={searchTerm}
        placeholder="Buscar código, descripción o referencia..."
        {isSearching}
        onsubmit={handleSearch}
      />
      <BarcodeScanner
        onScan={(code) => {
          searchTerm = code;
          handleSearch();
        }}
      />
    </div>

    <!-- 3. Linea -->
    <div class="w-full">
      <Combobox
        options={(data.context?.lineas || []).map((l: any) => ({
          value: l.co_lin,
          label: l.lin_des,
        }))}
        bind:value={selectedLinea}
        placeholder="Línea..."
        allLabel="Todas las Líneas"
        icon={ListFilter}
        class="w-full"
        onchange={() => {
          selectedCategoria = "";
          handleSearch();
        }}
      />
    </div>

    <!-- 4. Categoria -->
    <div class="w-full">
      <Combobox
        options={filteredCategorias.map((c: any) => ({
          value: c.co_cat,
          label: c.cat_des,
        }))}
        bind:value={selectedCategoria}
        placeholder="Categoría..."
        allLabel="Todas las Categorías"
        icon={ListFilter}
        class="w-full"
        onchange={() => handleSearch()}
      />
    </div>

    <!-- 5. Ubicación -->
    {#if ubicacionesOptions.length > 0}
      <div class="w-full">
        <Combobox
          options={ubicacionesOptions}
          bind:value={selectedUbicacion}
          placeholder="Ubicación..."
          allLabel="Todas las Ubicaciones"
          icon={MapPin}
          class="w-full"
          onchange={() => handleSearch()}
        />
      </div>
    {/if}

    <!-- 6. Switch Stock (Estilo USD/BS) -->
    <div class="w-full h-12 flex items-center justify-start xl:justify-center">
      <div class="filter-tabs h-12">
        <button
          type="button"
          onclick={() => toggleShowAll(false)}
          class="filter-tab h-full py-0 {!showAll ? 'filter-tab-active' : 'filter-tab-inactive'}"
        >
          Con Stock
        </button>
        <button
          type="button"
          onclick={() => toggleShowAll(true)}
          class="filter-tab h-full py-0 {showAll ? 'filter-tab-active' : 'filter-tab-inactive'}"
        >
          Sin Stock
        </button>
      </div>
    </div>
  </div>

  <!-- Resultados -->
  {#if data.requireBranchSelection}
    <div
      class="glass p-12 rounded-3xl border border-white/5 flex flex-col items-center justify-center text-center gap-4 opacity-70 mt-8"
    >
      <Store size={48} class="text-text-muted/30" />
      <div>
        <h3 class="text-xl font-bold">
          Selecciona una Sucursal (Nodo de Datos)
        </h3>
        <p class="text-text-muted mt-2">
          Utiliza el menú desplegable superior para elegir la sucursal de la
          cual extraeremos el listado de inventario.
        </p>
      </div>
    </div>
  {:else if data.error}
    <ConnectionErrorCard error={data.error} class="mt-8" />
  {:else if data.articles?.length === 0}
    <div
      class="glass p-12 rounded-3xl border border-white/5 flex flex-col items-center justify-center text-center gap-4 opacity-70"
    >
      <Package size={48} class="text-text-muted/30" />
      <div>
        <h3 class="text-xl font-bold">No se encontraron artículos</h3>
        <p class="text-text-muted mt-2">
          Prueba con otra búsqueda o asegúrate de que el Agente esté en línea.
        </p>
      </div>
    </div>
  {:else}
    <!-- Selection toolbar -->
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
            >{selectedCodes.size} artículo(s) · {totalSelectedLabels} etiqueta(s)</span
          >
          <button
            onclick={() => {
              selectedCodes = new Set();
              labelQuantities = {};
            }}
            class="text-xs text-text-muted hover:text-red-400 transition-colors flex items-center gap-1 cursor-pointer"
          >
            <X size={12} /> Limpiar
          </button>
        {/if}
      </div>
      {#if selectedCodes.size === 0}
        <span class="text-xs text-text-muted italic">
          Sin selección → imprime todos los del filtro (hasta 500)
        </span>
      {/if}
    </div>

    <div
      class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6"
    >
      {#each visibleArticles as article}
        {@const artCode = article.co_art || article.codigo || article.id || ""}
        {@const isSelected = selectedCodes.has(artCode)}
        {@const labelQty = getLabelQty(artCode)}
        {@const currentWh = getCardWarehouse(artCode, article)}
        {@const locs = getCardLocations(artCode, article)}
        {@const isModified = hasCardChanges(artCode, article)}
        {@const isSaving = cardSavingMap[artCode] || false}
        {@const isLoadingCard = cardLoadingMap[artCode] || false}

        <div
          class="glass p-6 rounded-3xl border transition-all hover:shadow-2xl flex flex-col gap-4 select-none
            {isSelected
            ? 'border-brand-500/60 shadow-brand-500/10 bg-brand-500/5'
            : 'border-white/5 hover:border-brand-500/30 hover:shadow-brand-500/5'}"
        >
          <div class="flex justify-between items-start relative group">
            <button
              type="button"
              onclick={() => toggleArticle(artCode)}
              class="h-12 w-12 rounded-2xl flex items-center justify-center transition-all cursor-pointer active:scale-95
                {isSelected
                ? 'bg-brand-500 text-white shadow-lg shadow-brand-500/30'
                : 'bg-brand-500/10 text-brand-500 hover:bg-brand-500/20'}"
              title={isSelected ? "Deseleccionar artículo" : "Seleccionar artículo para impresión"}
            >
              {#if isSelected}
                <CheckSquare size={22} />
              {:else}
                <Square size={22} />
              {/if}
            </button>
            <span
              class="px-2.5 py-1 rounded-lg bg-surface-base border border-border-subtle text-xs font-mono text-text-muted"
            >
              {artCode || "N/A"}
            </span>
          </div>

          <div class="mt-1 text-sm">
            <h3 class="text-lg font-bold leading-tight mb-1 text-text-base">
              {article.art_des ||
                article.descripcion ||
                article.name ||
                "Sin título"}
            </h3>
            {#if article.referencia || article.ref}
              <div class="text-[11px] text-text-muted mb-3 font-mono">
                REF: <span class="font-bold text-text-primary">{article.referencia || article.ref}</span>
              </div>
            {:else}
              <div class="h-2 font-mono"></div>
            {/if}

            <!-- Cantidad de Etiquetas QR a imprimir (1-50) -->
            <div
              class={`mt-1 mb-2.5 px-3 py-2 rounded-2xl border flex items-center justify-between gap-2 transition-colors ${
                isSelected || labelQty > 1
                  ? "bg-brand-500/10 border-brand-500/40"
                  : "bg-surface-base/40 border-white/5"
              }`}
            >
              <div class="flex flex-col leading-tight">
                <span class="text-[10px] uppercase font-black tracking-widest text-text-muted">
                  Etiquetas (QR)
                </span>
                <span class="text-[10px] text-text-muted/70">Mín 1 · Máx 50</span>
              </div>

              <div class="flex items-center gap-1">
                <button
                  type="button"
                  onclick={() => setLabelQty(artCode, labelQty - 1, false)}
                  disabled={labelQty <= MIN_LABEL_QTY}
                  class="h-8 w-8 rounded-lg bg-surface-soft hover:bg-surface-strong border border-border-subtle flex items-center justify-center text-text-base transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed active:scale-95"
                  title="Disminuir cantidad de etiquetas"
                  aria-label="Disminuir cantidad de etiquetas"
                >
                  <Minus size={14} />
                </button>
                <input
                  type="number"
                  min={MIN_LABEL_QTY}
                  max={MAX_LABEL_QTY}
                  step="1"
                  value={labelQty}
                  onkeydown={(e) => {
                    if (["-", "+", "e", "E", ".", ","].includes(e.key)) {
                      e.preventDefault();
                    }
                  }}
                  oninput={(e) => handleQtyInput(artCode, e)}
                  onblur={(e) => handleQtyBlur(artCode, e)}
                  aria-label={`Cantidad de etiquetas para ${artCode}`}
                  class={`w-12 h-8 text-center rounded-lg border text-xs font-black font-mono outline-none transition-colors bg-surface-base [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                    isSelected || labelQty > 1
                      ? "border-brand-500/50 text-brand-400 focus:border-brand-400"
                      : "border-border-subtle text-text-base focus:border-brand-500"
                  }`}
                />
                <button
                  type="button"
                  onclick={() => setLabelQty(artCode, labelQty + 1, true)}
                  disabled={labelQty >= MAX_LABEL_QTY}
                  class="h-8 w-8 rounded-lg bg-surface-soft hover:bg-surface-strong border border-border-subtle flex items-center justify-center text-text-base transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed active:scale-95"
                  title="Aumentar cantidad de etiquetas"
                  aria-label="Aumentar cantidad de etiquetas"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>

            <div class="flex flex-col gap-2.5 mt-2 mb-2">
              <!-- 1. Almacén Combobox -->
              <div class="space-y-1">
                <label
                  class="text-[10px] uppercase font-black tracking-widest text-brand-400 ml-0.5"
                  >Almacén / Depósito Profit</label
                >
                <Combobox
                  options={warehouseOptions}
                  value={currentWh}
                  placeholder="-- Seleccionar Almacén --"
                  icon={Package}
                  buttonClass="h-11 rounded-xl text-xs bg-surface-base/60 border border-white/5"
                  class="w-full"
                  onchange={(val) => onCardWarehouseChange(artCode, val, article)}
                />
              </div>

              <!-- 2. Location Selectors -->
              {#if isLoadingCard}
                <div class="flex items-center justify-center gap-2 py-8 text-brand-400 bg-surface-base/30 rounded-2xl border border-white/5">
                  <span class="animate-spin text-base">⟳</span>
                  <span class="text-xs font-bold">Cargando ubicaciones...</span>
                </div>
              {:else}
                <!-- Ubicación Principal -->
                <div class="space-y-1">
                  <label class="text-[10px] uppercase font-black tracking-widest text-text-muted ml-0.5">Ubicación Principal</label>
                  <Combobox
                    options={ubicacionesOptions}
                    value={locs.u1}
                    placeholder="-- Ninguna --"
                    allLabel="-- Ninguna --"
                    icon={MapPin}
                    buttonClass="h-11 rounded-xl text-xs bg-surface-base/60 border border-white/5"
                    class="w-full"
                    onopen={ensureUbicacionesLoaded}
                    loading={isLoadingUbicaciones}
                    onchange={(val) => updateCardLocation(artCode, article, 'u1', val)}
                  />
                </div>

                <!-- Ubicación Secundaria -->
                <div class="space-y-1">
                  <label class="text-[10px] uppercase font-black tracking-widest text-text-muted ml-0.5">Ubicación Secundaria</label>
                  <Combobox
                    options={ubicacionesOptions}
                    value={locs.u2}
                    placeholder="-- Ninguna --"
                    allLabel="-- Ninguna --"
                    icon={MapPin}
                    buttonClass="h-11 rounded-xl text-xs bg-surface-base/60 border border-white/5"
                    class="w-full"
                    onopen={ensureUbicacionesLoaded}
                    loading={isLoadingUbicaciones}
                    onchange={(val) => updateCardLocation(artCode, article, 'u2', val)}
                  />
                </div>

                <!-- Ubicación Terciaria -->
                <div class="space-y-1">
                  <label class="text-[10px] uppercase font-black tracking-widest text-text-muted ml-0.5">Ubicación Terciaria</label>
                  <Combobox
                    options={ubicacionesOptions}
                    value={locs.u3}
                    placeholder="-- Ninguna --"
                    allLabel="-- Ninguna --"
                    icon={MapPin}
                    buttonClass="h-11 rounded-xl text-xs bg-surface-base/60 border border-white/5"
                    class="w-full"
                    onopen={ensureUbicacionesLoaded}
                    loading={isLoadingUbicaciones}
                    onchange={(val) => updateCardLocation(artCode, article, 'u3', val)}
                  />
                </div>
              {/if}

              <!-- 3. Botón Guardar Ubicaciones -->
              {#if canUpdate}
                <button
                  type="button"
                  onclick={() => saveCardLocations(artCode, article)}
                  disabled={isSaving || !currentWh || isLoadingCard}
                  class="mt-1 w-full h-11 font-bold rounded-xl transition-all text-xs active:scale-95 flex items-center justify-center gap-2 shadow-md
                    {isSaving
                      ? 'bg-brand-500/30 text-brand-300 cursor-wait'
                      : !currentWh
                        ? 'bg-white/5 text-text-muted/40 cursor-not-allowed'
                        : isModified
                          ? 'bg-brand-600 hover:bg-brand-500 text-white shadow-brand-500/25 border border-brand-500/40'
                          : 'bg-brand-500/10 hover:bg-brand-500/20 text-brand-400 border border-brand-500/20'}"
                >
                  {#if isSaving}
                    <span class="animate-spin text-sm">⟳</span>
                    <span>Guardando...</span>
                  {:else if isModified}
                    <Save size={15} />
                    <span>Guardar Cambios</span>
                  {:else}
                    <Save size={15} />
                    <span>Guardar Ubicaciones</span>
                  {/if}
                </button>
              {/if}
            </div>
          </div>

          <div
            class="mt-auto pt-4 border-t border-white/5 flex flex-col gap-2"
          >
            <span
              class="text-[10px] uppercase font-black tracking-widest text-text-muted mb-1"
              >Existencia por Almacén</span
            >

            {#if article.disponibilidad && Array.isArray(article.disponibilidad)}
              {#each article.disponibilidad.filter((alm: any) => !data.context?.finalWarehouseIds?.length || (data.context?.finalWarehouseIds || []).includes(alm?.co_alma)) as alm}
                <div
                  class="flex items-center justify-between py-1 bg-surface-base/50 px-2 rounded-md border border-white/5"
                >
                  <span class="text-xs text-text-muted">{alm.des_alma}</span>
                  <span class="font-bold text-brand-400 text-sm"
                    >{alm.stock ?? alm.cant_stock ?? 0}</span
                  >
                </div>
              {/each}
            {:else}
              <div
                class="flex items-center justify-between py-1 bg-surface-base/50 px-2 rounded-md border border-white/5"
              >
                <span class="text-xs text-text-muted">Total (Global)</span>
                <span class="text-lg font-black text-brand-400">
                  {article.stock !== undefined
                    ? article.stock
                    : article.s_actual || "0"}
                </span>
              </div>
            {/if}
          </div>
        </div>
      {/each}
    </div>

    <!-- Paginación Simple -->
    {#if data.pagination && data.pagination.totalPages > 1}
      <div class="flex justify-center gap-2 mt-8">
        <button
          disabled={data.pagination.page <= 1}
          onclick={() => {
            const u = new URL($page.url);
            u.searchParams.set("page", (data.pagination.page - 1).toString());
            goto(u.toString());
          }}
          class="px-4 py-2 rounded-xl bg-surface-base border border-border-subtle font-bold text-sm disabled:opacity-50 hover:bg-white/5 transition-colors"
        >
          Anterior
        </button>
        <span
          class="px-4 py-2 rounded-xl bg-brand-500/10 text-brand-500 font-bold border border-brand-500/20 text-sm"
        >
          Pág {data.pagination.page} de {data.pagination.totalPages}
        </span>
        <button
          disabled={data.pagination.page >= data.pagination.totalPages}
          onclick={() => {
            const u = new URL($page.url);
            u.searchParams.set("page", (data.pagination.page + 1).toString());
            goto(u.toString());
          }}
          class="px-4 py-2 rounded-xl bg-surface-base border border-border-subtle font-bold text-sm disabled:opacity-50 hover:bg-white/5 transition-colors"
        >
          Siguiente
        </button>
      </div>
    {/if}
  {/if}
  {/if}
</div>

<!-- MODAL CREAR / EDITAR UBICACIÓN PROFIT -->
{#if locModalOpen}
  <div class="fixed inset-0 z-[70] flex items-center justify-center p-4">
    <div
      class="absolute inset-0 bg-black/60 backdrop-blur-sm"
      onclick={() => !isSavingLocMaster && (locModalOpen = false)}
      onkeydown={(e) => e.key === "Escape" && !isSavingLocMaster && (locModalOpen = false)}
      role="button"
      tabindex="-1"
    ></div>

    <div class="bg-surface-raised w-full max-w-md rounded-[32px] border border-border-bold shadow-2xl relative z-10 overflow-hidden text-text-base p-6 space-y-5">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2.5">
          <div class="h-10 w-10 rounded-2xl bg-brand-500/15 text-brand-400 flex items-center justify-center">
            <MapPin size={20} />
          </div>
          <div>
            <h2 class="text-lg font-black">
              {locModalMode === 'create' ? 'Nueva Ubicación Profit' : `Editar Ubicación ${locFormCode}`}
            </h2>
            <p class="text-[11px] text-text-muted">Se sincroniza directamente con saUbicacion</p>
          </div>
        </div>
        <button
          type="button"
          onclick={() => (locModalOpen = false)}
          class="p-2 rounded-full hover:bg-surface-soft text-text-muted cursor-pointer"
        >
          <X size={18} />
        </button>
      </div>

      <form
        method="POST"
        action={locModalMode === 'create' ? '?/createLocation' : '?/updateLocation'}
        use:enhance={() => {
          isSavingLocMaster = true;
          return async ({ result }) => {
            isSavingLocMaster = false;
            if (result.type === 'success') {
              toast.success((result.data as any)?.message || 'Ubicación guardada.');
              locModalOpen = false;
              await invalidateAll();
            } else if (result.type === 'failure') {
              toast.error((result.data as any)?.message || 'Error guardando ubicación.');
            } else {
              toast.error('Error guardando ubicación.');
            }
          };
        }}
        class="space-y-4"
      >
        <input type="hidden" name="branchId" value={selectedBranch || data.context?.branchId || ''} />

        <div class="space-y-1.5">
          <label for="loc-code-input" class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1">
            Código de Ubicación (máx. 6 caracteres)
          </label>
          <input
            id="loc-code-input"
            type="text"
            name="co_ubicacion"
            bind:value={locFormCode}
            maxlength="6"
            required
            readonly={locModalMode === 'edit'}
            placeholder="Ej: SP02AV"
            class="w-full h-12 px-4 rounded-2xl bg-surface-base border border-border-bold font-mono text-sm font-black uppercase text-text-base read-only:opacity-60"
          />
        </div>

        <div class="space-y-1.5">
          <label for="loc-desc-input" class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1">
            Descripción
          </label>
          <input
            id="loc-desc-input"
            type="text"
            name="des_ubicacion"
            bind:value={locFormDesc}
            maxlength="60"
            required
            placeholder="Ej: Pasillo 2 - Estante A Vertical"
            class="w-full h-12 px-4 rounded-2xl bg-surface-base border border-border-bold text-sm font-bold text-text-base"
          />
        </div>

        <div class="flex gap-3 pt-2">
          <button
            type="button"
            onclick={() => (locModalOpen = false)}
            disabled={isSavingLocMaster}
            class="flex-1 h-12 rounded-2xl bg-surface-soft border border-border-subtle font-bold text-text-muted hover:text-text-base cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSavingLocMaster || !locFormCode.trim() || !locFormDesc.trim()}
            class="flex-1 h-12 rounded-2xl bg-brand-600 hover:bg-brand-500 text-white font-black flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
          >
            {#if isSavingLocMaster}
              <Loader2 size={16} class="animate-spin" />
              Guardando...
            {:else}
              <Save size={16} />
              Guardar
            {/if}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

{#if deleteLocTarget}
  <div class="fixed inset-0 z-50 flex items-center justify-center p-4" transition:fade>
    <div
      class="absolute inset-0 bg-black/60 backdrop-blur-sm"
      onclick={() => !isDeletingLocMaster && (deleteLocTarget = null)}
      onkeydown={(e) => e.key === "Escape" && !isDeletingLocMaster && (deleteLocTarget = null)}
      role="button"
      tabindex="-1"
    ></div>

    <div class="bg-surface-raised w-full max-w-md rounded-[32px] border border-border-bold shadow-2xl relative z-10 overflow-hidden text-text-base p-6 space-y-5">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2.5">
          <div class="h-10 w-10 rounded-2xl bg-red-500/15 text-red-400 flex items-center justify-center">
            <Trash2 size={20} />
          </div>
          <div>
            <h2 class="text-lg font-black">Eliminar Ubicación</h2>
            <p class="text-[11px] text-text-muted">Se eliminará de saUbicacion en Profit Plus</p>
          </div>
        </div>
        <button
          type="button"
          onclick={() => (deleteLocTarget = null)}
          disabled={isDeletingLocMaster}
          class="p-2 rounded-full hover:bg-surface-soft text-text-muted cursor-pointer disabled:opacity-40"
        >
          <X size={18} />
        </button>
      </div>

      <div class="p-4 rounded-2xl bg-surface-base border border-border-subtle space-y-1">
        <span class="font-mono text-sm font-black text-red-400 block">
          {deleteLocTarget.co_ubicacion}
        </span>
        <span class="text-xs font-bold text-text-base block">
          {deleteLocTarget.des_ubicacion}
        </span>
      </div>

      <p class="text-xs text-text-muted leading-relaxed">
        Esta acción es permanente y solo se permite si la ubicación no tiene artículos asociados en Profit Plus.
      </p>

      <form
        method="POST"
        action="?/deleteLocation"
        use:enhance={() => {
          isDeletingLocMaster = true;
          const deletedCode = deleteLocTarget?.co_ubicacion;
          return async ({ result }) => {
            isDeletingLocMaster = false;
            if (result.type === 'success') {
              toast.success((result.data as any)?.message || 'Ubicación eliminada.');
              if (deletedCode && selectedLocCodes.has(deletedCode)) {
                const next = new Set(selectedLocCodes);
                next.delete(deletedCode);
                selectedLocCodes = next;
              }
              deleteLocTarget = null;
              await invalidateAll();
            } else if (result.type === 'failure') {
              toast.error((result.data as any)?.message || 'Error eliminando ubicación.');
            } else {
              toast.error('Error eliminando ubicación.');
            }
          };
        }}
        class="flex gap-3 pt-1"
      >
        <input type="hidden" name="branchId" value={selectedBranch || data.context?.branchId || ''} />
        <input type="hidden" name="co_ubicacion" value={deleteLocTarget.co_ubicacion} />

        <button
          type="button"
          onclick={() => (deleteLocTarget = null)}
          disabled={isDeletingLocMaster}
          class="flex-1 h-12 rounded-2xl bg-surface-soft border border-border-subtle font-bold text-text-muted hover:text-text-base cursor-pointer disabled:opacity-40"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={isDeletingLocMaster}
          class="flex-1 h-12 rounded-2xl bg-red-600 hover:bg-red-500 text-white font-black flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
        >
          {#if isDeletingLocMaster}
            <Loader2 size={16} class="animate-spin" />
            Eliminando...
          {:else}
            <Trash2 size={16} />
            Eliminar
          {/if}
        </button>
      </form>
    </div>
  </div>
{/if}

