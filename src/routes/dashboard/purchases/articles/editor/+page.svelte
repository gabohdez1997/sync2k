<script lang="ts">
  import { fade } from "svelte/transition";
  import { enhance } from "$app/forms";
  import { goto } from "$app/navigation";
  import {
    ArrowLeft, Save, Package, Tag, ListFilter,
    MapPin, DollarSign, Percent, AlertCircle, Plus, Edit2, Box,
    Check, Settings, ChevronRight, Lock, Trash2
  } from "lucide-svelte";
  import { toast } from "svelte-sonner";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";

  let { data, form } = $props();
  const loadError = $derived((data as { error?: string | null }).error ?? null);

  let isEditing = $state(!!data.article);
  let loading = $state(false);
  let activeTab = $state(0); // 0=General, 1=Adicional, 2=Precios

  // ── General ──
  let co_art = $state(data.article?.co_art || "");
  let art_des = $state(data.article?.art_des || "");
  let tipo = $state(String(data.article?.tipo || "V").trim().toUpperCase() || "V");
  let co_lin = $state(data.article?.co_lin || "");
  let co_subl = $state(data.article?.co_subl || "");
  let co_cat = $state(data.article?.co_cat || "");
  let co_color = $state(data.article?.co_color || "");
  let co_ubicacion = $state(data.article?.co_ubicacion || "");
  let cod_proc = $state(data.article?.cod_proc || "");
  let modelo = $state(data.article?.modelo || "");
  let referencia = $state(data.article?.ref || "");

  // ── Adicional ──
  let co_uni = $state(data.article?.uni_venta || data.article?.co_uni || "");
  let sCo_Uni_Sec = $state(data.article?.sSco_Uni || "");
  let bManeja_Serial = $state(data.article?.bManeja_Serial ?? false);
  let bManeja_Lote = $state(data.article?.bManeja_Lote ?? false);
  function normalizePriceCode(code: any): string {
    const s = String(code ?? "").trim();
    if (!s) return "";
    if (/^\d+$/.test(s)) return String(parseInt(s, 10));
    return s.toUpperCase();
  }

  function formatPriceTypeLabel(coPrecio: string, desPrecio?: string): string {
    const desc = String(desPrecio || "").trim();
    if (!desc || /^precio\s+\d+$/i.test(desc)) return `Precio ${coPrecio}`;
    return desc;
  }

  function formatIvaPct(val: any): string {
    const n = Number(val || 0);
    return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
  }

  // ── I.V.A. dinámico desde saImpuestoSobreVentaReng ──
  const rawTipoImp = String(data.article?.tipo_imp || "1").trim();

  const ivaOptions = $derived.by(() => {
    const rawList = Array.isArray(data.catalogs?.impuestosIva) ? data.catalogs.impuestosIva : [];
    const standardOrder = ["1", "4", "2", "3"];
    const baseDefaults = [
      { tipo_imp: "1", nombre: "Tasa General", porcentaje: 16, ventas: true },
      { tipo_imp: "4", nombre: "Exento", porcentaje: 0, ventas: true },
      { tipo_imp: "2", nombre: "Tasa Reducida", porcentaje: 8, ventas: true },
      { tipo_imp: "3", nombre: "Tasa Suntuaria", porcentaje: 31, ventas: true }
    ];

    const source = rawList.length > 0 ? rawList : baseDefaults;
    const filtered = source.filter((item: any) => {
      const code = String(item.tipo_imp || "").trim();
      const pct = Number(item.porcentaje ?? (Number(item.porc_tasa || 0) + Number(item.porc_suntuario || 0)));
      return standardOrder.includes(code) || (item.ventas && pct > 0) || code === rawTipoImp;
    });

    const listToFormat = filtered.length > 0 ? filtered : baseDefaults;
    listToFormat.sort((a: any, b: any) => {
      const ca = String(a.tipo_imp || "").trim();
      const cb = String(b.tipo_imp || "").trim();
      const ia = standardOrder.indexOf(ca);
      const ib = standardOrder.indexOf(cb);
      if (ia !== -1 || ib !== -1) {
        if (ia === -1) return 1;
        if (ib === -1) return -1;
        return ia - ib;
      }
      return (parseInt(ca, 10) || 999) - (parseInt(cb, 10) || 999);
    });

    return listToFormat.map((item: any) => {
      const code = String(item.tipo_imp || "").trim();
      const pct = Number(item.porcentaje ?? (Number(item.porc_tasa || 0) + Number(item.porc_suntuario || 0)));
      const nombre = String(item.nombre || `Tipo ${code}`).trim();
      return {
        tipo_imp: code,
        nombre,
        porcentaje: pct,
        label: `${nombre} (${formatIvaPct(pct)}%)`
      };
    });
  });

  const initialIvaCodes = (Array.isArray(data.catalogs?.impuestosIva) ? data.catalogs.impuestosIva : [])
    .map((x: any) => String(x.tipo_imp || "").trim());
  const defaultTipoImp = initialIvaCodes.includes(rawTipoImp)
    ? rawTipoImp
    : (["4", "5", "6", "7"].includes(rawTipoImp) ? "4" : rawTipoImp || "1");
  let tipo_imp = $state(defaultTipoImp);
  let peso = $state(data.article?.peso || 0);
  let volumen = $state(data.article?.volumen || 0);
  let stock_min = $state(data.article?.stock_min || 0);
  let stock_max = $state(data.article?.stock_max || 0);
  let garantia = $state(data.article?.garantia || "0");

  // ── Precios / Márgenes Dinámicos (todos los N tipos de saTipoPrecio) ──
  let costo_act = $state(data.article?.costo_act || 0);
  let priceEntries = $state<Array<{tipo: string, margen: number | null, precio: number | null}>>(
    (data.article?.precios || [])
      .filter((p: any) => (p.margen || 0) > 0 || (p.precio || 0) > 0)
      .map((p: any) => ({
        tipo: normalizePriceCode(p.id_precio ?? p.co_precio),
        margen: p.margen || null,
        precio: p.precio || null
      }))
      .filter((p: any) => Boolean(p.tipo))
      .sort((a: any, b: any) => {
        const na = /^\d+$/.test(a.tipo) ? parseInt(a.tipo, 10) : Number.MAX_SAFE_INTEGER;
        const nb = /^\d+$/.test(b.tipo) ? parseInt(b.tipo, 10) : Number.MAX_SAFE_INTEGER;
        return na !== nb ? na - nb : a.tipo.localeCompare(b.tipo);
      })
  );

  const priceTypes = $derived.by(() => {
    const raw = Array.isArray(data.catalogs?.tiposPrecio) ? data.catalogs.tiposPrecio : [];
    const map = new Map<string, { co_precio: string; label: string }>();
    const seed = raw.length > 0
      ? raw
      : ["1", "2", "3", "4", "5"].map(c => ({ co_precio: c, des_precio: `Precio ${c}` }));

    for (const tp of seed) {
      const code = normalizePriceCode(tp.co_precio);
      if (!code || map.has(code)) continue;
      map.set(code, {
        co_precio: code,
        label: formatPriceTypeLabel(code, tp.des_precio)
      });
    }

    for (const entry of priceEntries) {
      const code = normalizePriceCode(entry.tipo);
      if (code && !map.has(code)) {
        map.set(code, { co_precio: code, label: `Precio ${code}` });
      }
    }

    return [...map.values()].sort((a, b) => {
      const na = /^\d+$/.test(a.co_precio) ? parseInt(a.co_precio, 10) : Number.MAX_SAFE_INTEGER;
      const nb = /^\d+$/.test(b.co_precio) ? parseInt(b.co_precio, 10) : Number.MAX_SAFE_INTEGER;
      return na !== nb ? na - nb : a.co_precio.localeCompare(b.co_precio);
    });
  });

  function getPriceTypeLabel(code: string) {
    return priceTypes.find(pt => pt.co_precio === code)?.label || `Precio ${code}`;
  }

  const usedPriceTypes = $derived(priceEntries.map(e => e.tipo));
  const availablePriceTypes = $derived(
    priceTypes.map(pt => pt.co_precio).filter(t => !usedPriceTypes.includes(t))
  );

  function addPriceEntry() {
    if (availablePriceTypes.length === 0) return;
    priceEntries = [...priceEntries, { tipo: availablePriceTypes[0], margen: null, precio: null }];
  }

  function removePriceEntry(index: number) {
    priceEntries = priceEntries.filter((_, i) => i !== index);
  }



  // ── Cascade Filtering ──
  const filteredSublineas = $derived(
    !co_lin ? (data.catalogs?.sublineas || [])
    : (data.catalogs?.sublineas || []).filter((s: any) => s.co_subl?.startsWith(co_lin.trim()))
  );

  const filteredCategorias = $derived(() => {
    const all = data.catalogs?.categorias || [];
    if (!co_subl) return all;
    const linTrim = co_lin.trim();
    const sublTrim = co_subl.trim();
    const sublSuffix = sublTrim.slice(-2);
    const linShort = parseInt(linTrim, 10).toString();
    const prefix = linShort + sublSuffix;
    return all.filter((c: any) => c.co_cat?.startsWith(prefix));
  });

  const codePrefix = $derived(() => {
    if (!co_lin || !co_subl || !co_cat) return "";
    const linTrim = co_lin.trim();
    const sublSuffix = co_subl.trim().slice(-2);
    const catSuffix = co_cat.trim().slice(-3);
    return linTrim + sublSuffix + catSuffix;
  });

  $effect(() => {
    if (co_lin && !isEditing) {
      const valid = filteredSublineas.some((s: any) => s.co_subl === co_subl);
      if (!valid) { co_subl = ""; co_cat = ""; }
    }
  });

  $effect(() => {
    if (co_subl && !isEditing) {
      const cats = filteredCategorias();
      const valid = cats.some((c: any) => c.co_cat === co_cat);
      if (!valid) co_cat = "";
    }
  });

  // Auto-completar el código sumando 1
  let lastFetchedPrefix = "";
  let fetchingCode = false;

  $effect(() => {
    const prefix = codePrefix();
    if (prefix && !isEditing && prefix.length === 7) {
      if (prefix !== lastFetchedPrefix) {
        lastFetchedPrefix = prefix;
        fetchingCode = true;
        fetch(`/api/next-code?prefix=${prefix}`)
          .then(res => res.json())
          .then(res => {
            fetchingCode = false;
            if (res.success && res.nextCode) {
              if (!co_art || co_art.length <= 7 || co_art.startsWith(prefix)) {
                co_art = res.nextCode;
              }
            }
          })
          .catch(() => fetchingCode = false);
      }
    }
  });



  $effect(() => {
    if (form?.success) {
      if (form.warning) {
        toast.warning(form.warning as string, { duration: 10000 });
      } else {
        toast.success(isEditing ? "Artículo actualizado" : "Artículo creado exitosamente");
      }
      goto("/dashboard/purchases/articles");
    } else if (form?.error) {
      toast.error(form.error as string);
    }
  });

  function handleEnhance({ cancel }) {
    if (!co_art || !co_art.trim()) {
      toast.error("No se puede guardar el artículo sin código");
      activeTab = 0;
      cancel();
      return;
    }
    if (!art_des || !art_des.trim()) {
      toast.error("No se puede guardar el artículo sin descripción");
      activeTab = 0;
      cancel();
      return;
    }
    if (!co_uni || !co_uni.trim()) {
      toast.error("No se puede guardar el artículo sin unidad de medida");
      activeTab = 0;
      cancel();
      return;
    }
    if (priceEntries.length === 0) {
      toast.error("No se puede guardar el artículo sin márgenes de precio");
      activeTab = 2;
      cancel();
      return;
    }
    for (const entry of priceEntries) {
      const label = getPriceTypeLabel(entry.tipo);
      if (entry.margen === undefined || entry.margen === null || isNaN(entry.margen) || entry.margen <= 0) {
        toast.error(`El margen para el ${label} debe ser mayor a 0%`);
        activeTab = 2;
        cancel();
        return;
      }
      if (entry.precio === undefined || entry.precio === null || isNaN(entry.precio) || entry.precio <= 0) {
        toast.error(`El precio para el ${label} debe ser mayor a 0 USD`);
        activeTab = 2;
        cancel();
        return;
      }
    }
    loading = true;

    return async ({ update }) => {
      loading = false;
      await update();
    };
  }

  const steps = [
    { icon: Package, label: "General" },
    { icon: Settings, label: "Adicional" },
    { icon: DollarSign, label: "Venta" }
  ];
</script>

<div class="flex flex-col gap-6" in:fade>
  <!-- Cabecera -->
  <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
    <div class="flex items-center gap-4">

      <div>
        <h1 class="text-3xl font-black tracking-tight text-text-base flex items-center gap-3">
          {#if isEditing}<Edit2 size={32} class="text-brand-500" /> Editar Artículo{:else}<Plus size={32} class="text-brand-500" /> Nuevo Artículo{/if}
        </h1>
        <p class="text-text-muted text-sm mt-1 font-mono">{co_art || "SIN_CÓDIGO"}</p>
      </div>
    </div>
    <button onclick={() => goto('/dashboard/purchases/articles')} class="h-14 px-8 bg-surface-base hover:bg-surface-soft border border-border-subtle text-text-muted hover:text-text-base font-bold rounded-2xl flex items-center gap-3 transition-all active:scale-95">
      <ListFilter size={20} /> Ver Artículos
    </button>
  </div>

  {#if loadError}
    <ConnectionErrorCard error={loadError} />
  {:else}
  <!-- Step Bar -->
  <div class="glass rounded-3xl border border-white/5 shadow-xl p-6">
    <div class="flex items-center justify-center gap-0 relative max-w-2xl mx-auto">
      <div class="absolute left-[16.67%] right-[16.67%] top-1/2 -translate-y-[calc(50%+12px)] h-[2px] bg-white/10 z-0"></div>
      <div class="absolute left-[16.67%] top-1/2 -translate-y-[calc(50%+12px)] h-[2px] bg-brand-500 transition-all duration-500 z-0" style="width: {activeTab === 0 ? '0%' : activeTab === 1 ? '33.33%' : '66.67%'}"></div>
      {#each steps as step, i}
        <button onclick={() => activeTab = i} class="relative z-10 flex flex-col items-center gap-2 group flex-1">
          <div class={`h-12 w-12 rounded-2xl flex items-center justify-center border-2 transition-all duration-300 ${activeTab >= i ? 'bg-brand-600 border-brand-500 shadow-lg shadow-brand-500/20' : 'bg-surface-base border-white/5'}`}>
            <svelte:component this={step.icon} size={20} class={activeTab >= i ? 'text-white' : 'text-text-muted'} />
          </div>
          <span class={`text-[10px] font-black uppercase tracking-widest ${activeTab === i ? 'text-brand-400' : 'text-text-muted'}`}>{step.label}</span>
        </button>
      {/each}
    </div>
  </div>

  <!-- Contenido Formulario Completo -->
  <div class="glass rounded-3xl border border-white/5 shadow-xl flex flex-col">
    <form id="articleForm" method="POST" use:enhance={handleEnhance} novalidate class="p-6 flex-1 bg-surface-base/20 rounded-3xl">
      <input type="hidden" name="co_art_ori" value={data.article?.co_art || ""} />
      <input type="hidden" name="is_new" value={isEditing ? 'false' : 'true'} />
      <input type="hidden" name="precios_json" value={JSON.stringify(priceEntries.map(e => ({ co_precio: e.tipo, margen: e.margen, precio: e.precio })))} />

      <!-- TAB 0: GENERAL -->
      <div class:hidden={activeTab !== 0}>
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <div class="space-y-2 lg:col-span-1">
            <label class="text-xs uppercase font-black tracking-widest text-text-muted flex gap-1">Código <span class="text-brand-500">*</span>{#if isEditing}<Lock size={10} class="text-text-muted/40 ml-1" />{/if}</label>
            <div class="relative">
              <input type="text" name="co_art" bind:value={co_art} readonly={isEditing} required maxlength="30" class="w-full bg-surface-base h-12 px-4 {isEditing ? 'pr-10' : ''} rounded-xl border border-border-subtle outline-none font-mono text-sm transition-all uppercase {isEditing ? 'opacity-60 cursor-not-allowed bg-surface-raised !border-white/5 select-none' : 'focus:border-brand-500'}" placeholder="Ej: 0101001001" />
              {#if isEditing}<Lock size={16} class="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted/40" />{/if}
            </div>
            {#if codePrefix() && !isEditing}
              <div class="flex items-center gap-1.5 mt-1 text-[10px] text-brand-400 font-bold" in:fade>
                <span>Sugerido:</span>
                <span class="font-mono text-brand-300">{co_art || codePrefix() + "___"}</span>
                {#if fetchingCode}
                  <div class="w-2.5 h-2.5 border border-brand-500/30 border-t-brand-500 rounded-full animate-spin"></div>
                {/if}
              </div>
            {/if}
          </div>
              <div class="space-y-2 lg:col-span-2">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted flex gap-1">Descripción <span class="text-brand-500">*</span></label>
                <input type="text" name="art_des" bind:value={art_des} required maxlength="60" class="w-full bg-surface-base h-12 px-4 rounded-xl border border-border-subtle focus:border-brand-500 outline-none text-sm transition-all" placeholder="Nombre del artículo" />
              </div>
              <div class="space-y-2">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Tipo</label>
                <select name="tipo" bind:value={tipo} class="w-full bg-surface-base h-12 px-4 rounded-xl border border-border-subtle focus:border-brand-500 outline-none text-sm transition-all">
                  <option value="V">Venta</option><option value="S">Servicio</option><option value="C">Consumo</option>
                </select>
              </div>
              <!-- Línea -->
              <div class="space-y-2 relative">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Línea</label>
                <Combobox options={data.catalogs?.lineas.map(c => ({value: c.co_lin, label: `${c.co_lin} - ${c.lin_des}`})) || []} bind:value={co_lin} name="co_lin" placeholder="Línea..." class="w-full h-12" />
              </div>
              <!-- Sub-Línea (filtrada) -->
              <div class="space-y-2 relative">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Sub-Línea {#if co_lin}<span class="text-brand-500/60 text-[9px]">({filteredSublineas.length})</span>{/if}</label>
                <Combobox options={filteredSublineas.map(c => ({value: c.co_subl, label: `${c.co_subl} - ${c.subl_des}`})) || []} bind:value={co_subl} name="co_subl" placeholder="Sub-Línea..." class="w-full h-12" />
              </div>
              <!-- Categoría (filtrada) -->
              <div class="space-y-2 relative">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Categoría {#if co_subl}<span class="text-brand-500/60 text-[9px]">({filteredCategorias().length})</span>{/if}</label>
                <Combobox options={filteredCategorias().map(c => ({value: c.co_cat, label: `${c.co_cat} - ${c.cat_des}`})) || []} bind:value={co_cat} name="co_cat" placeholder="Categoría..." class="w-full h-12" />
              </div>
              <!-- Color -->
              <div class="space-y-2 relative">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Color</label>
                <Combobox options={data.catalogs?.colores?.map(c => ({value: c.co_color, label: `${c.co_color} - ${c.des_color}`})) || []} bind:value={co_color} name="co_color" placeholder="Color..." class="w-full h-12" />
              </div>
              <!-- Unidad Primaria -->
              <div class="space-y-2 relative">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Unidad de Medida <span class="text-brand-500">*</span></label>
                <Combobox options={data.catalogs?.unidades.map(u => ({value: u.co_uni, label: `${u.co_uni} - ${u.des_uni}`})) || []} bind:value={co_uni} name="co_uni" placeholder="Unidad principal..." class="w-full h-12" />
              </div>
              <!-- Procedencia -->
              <div class="space-y-2 relative">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Procedencia</label>
                <Combobox options={data.catalogs?.procedencias?.map(c => ({value: c.cod_proc, label: `${c.cod_proc} - ${c.des_proc}`})) || []} bind:value={cod_proc} name="cod_proc" placeholder="Procedencia..." class="w-full h-12" />
              </div>
              <!-- Modelo / Ref -->
              <div class="space-y-2">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Modelo</label>
                <input type="text" name="modelo" bind:value={modelo} maxlength="20" class="w-full bg-surface-base h-12 px-4 rounded-xl border border-border-subtle focus:border-brand-500 outline-none text-sm transition-all" placeholder="Modelo..." />
              </div>
              <div class="space-y-2">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Referencia</label>
                <input type="text" name="ref" bind:value={referencia} maxlength="20" class="w-full bg-surface-base h-12 px-4 rounded-xl border border-border-subtle focus:border-brand-500 outline-none text-sm transition-all" placeholder="Referencia..." />
              </div>
            </div>

            <div class="flex justify-end mt-6">
              <button type="button" onclick={() => activeTab = 1} class="px-6 py-3 bg-brand-600 hover:bg-brand-500 text-white font-bold rounded-xl flex items-center gap-2 transition-all">
                Siguiente <ChevronRight size={18} />
              </button>
            </div>
          </div>

          <!-- TAB 1: ADICIONAL -->
          <div class:hidden={activeTab !== 1}>
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <!-- ADICIONAL: Peso, Volumen, Min, Max, Garantia, Comentario -->
              <div class="space-y-2">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Peso</label>
                <input type="number" step="0.01" name="peso" bind:value={peso} class="w-full bg-surface-base h-12 px-4 rounded-xl border border-border-subtle focus:border-brand-500 outline-none text-sm font-mono text-right" />
              </div>
              <div class="space-y-2">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Volumen</label>
                <input type="number" step="0.01" name="volumen" bind:value={volumen} class="w-full bg-surface-base h-12 px-4 rounded-xl border border-border-subtle focus:border-brand-500 outline-none text-sm font-mono text-right" />
              </div>
              <div class="space-y-2">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Existencia Mínima</label>
                <input type="number" step="0.01" name="stock_min" bind:value={stock_min} class="w-full bg-surface-base h-12 px-4 rounded-xl border border-border-subtle focus:border-brand-500 outline-none text-sm font-mono text-right" />
              </div>
              <div class="space-y-2">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Existencia Máxima</label>
                <input type="number" step="0.01" name="stock_max" bind:value={stock_max} class="w-full bg-surface-base h-12 px-4 rounded-xl border border-border-subtle focus:border-brand-500 outline-none text-sm font-mono text-right" />
              </div>
              <div class="space-y-2">
                <label class="text-xs uppercase font-black tracking-widest text-text-muted">Garantía (Días)</label>
                <input type="number" step="1" name="garantia" bind:value={garantia} class="w-full bg-surface-base h-12 px-4 rounded-xl border border-border-subtle focus:border-brand-500 outline-none text-sm font-mono text-right" placeholder="0" />
              </div>
            </div>

            <div class="flex justify-between mt-6">
              <button type="button" onclick={() => activeTab = 0} class="px-6 py-3 bg-surface-base hover:bg-surface-soft border border-border-subtle text-text-muted font-bold rounded-xl flex items-center gap-2 transition-all">
                <ArrowLeft size={18} /> Anterior
              </button>
              <button type="button" onclick={() => activeTab = 2} class="px-6 py-3 bg-brand-600 hover:bg-brand-500 text-white font-bold rounded-xl flex items-center gap-2 transition-all">
                Siguiente <ChevronRight size={18} />
              </button>
            </div>
          </div>

          <!-- TAB 2: VENTA -->
          <div class:hidden={activeTab !== 2}>
            <div class="flex flex-col gap-6">
              
              <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                <!-- IVA -->
                <div class="space-y-2">
                  <label class="text-xs uppercase font-black tracking-widest text-text-muted">I.V.A.</label>
                  <select name="tipo_imp" bind:value={tipo_imp} class="w-full bg-surface-base h-12 px-4 rounded-xl border border-border-subtle focus:border-brand-500 outline-none text-sm transition-all">
                    {#each ivaOptions as opt (opt.tipo_imp)}
                      <option value={opt.tipo_imp}>{opt.label}</option>
                    {/each}
                  </select>
                </div>
              </div>

              <!-- Márgenes Dinámicos -->
              <div class="space-y-4">
                <div class="flex items-center justify-between">
                  <h3 class="text-xs uppercase font-black tracking-widest text-text-muted">Márgenes y Precios</h3>
                  {#if availablePriceTypes.length > 0}
                    <button type="button" onclick={addPriceEntry} class="h-9 px-4 bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold rounded-lg flex items-center gap-2 transition-all active:scale-95 shadow-md shadow-brand-600/20">
                      <Plus size={14} /> Agregar Margen
                    </button>
                  {/if}
                </div>

                {#if priceEntries.length === 0}
                  <div class="text-center py-10 border border-dashed border-white/10 rounded-2xl bg-surface-base/30">
                    <DollarSign size={36} class="mx-auto mb-3 text-text-muted/30" />
                    <p class="text-sm text-text-muted/60 font-medium">Sin márgenes configurados</p>
                    <p class="text-xs text-text-muted/40 mt-1">Presiona "Agregar Margen" para establecer precios de venta.</p>
                  </div>
                {:else}
                  <div class="flex flex-col gap-3">
                    <!-- Cabeceras de Columnas -->
                    <div class="hidden md:flex items-center gap-3 px-3 text-[10px] font-black uppercase tracking-widest text-text-muted/50 mb-1">
                      <div class="min-w-[140px]">Categoría</div>
                      <div class="flex-1 text-center">Margen de Ganancia</div>
                      <div class="flex-1 text-center">Precio de Venta</div>
                      <div class="w-10"></div>
                    </div>
                    {#each priceEntries as entry, i (entry.tipo)}
                      <div class="flex flex-col gap-3 bg-surface-base/60 border border-border-subtle rounded-xl p-3 group hover:border-brand-500/30 transition-all md:flex-row md:items-center md:gap-3" in:fade={{duration: 150}}>
                        <!-- Fila del Selector de Categoría y Eliminar en Móvil -->
                        <div class="flex items-center gap-2 w-full md:w-auto">
                          <select bind:value={entry.tipo} class="bg-surface-raised h-10 px-3 rounded-lg border border-border-subtle focus:border-brand-500 outline-none text-sm font-bold transition-all w-full md:w-[140px] md:min-w-[140px]">
                            {#each priceTypes as pt (pt.co_precio)}
                              {#if pt.co_precio === entry.tipo || !usedPriceTypes.includes(pt.co_precio)}
                                <option value={pt.co_precio}>{pt.label}</option>
                              {/if}
                            {/each}
                          </select>
                          <button type="button" onclick={() => removePriceEntry(i)} class="md:hidden h-10 w-10 flex items-center justify-center rounded-lg text-text-muted/40 hover:text-red-400 hover:bg-red-500/10 border border-transparent hover:border-red-500/20 transition-all shrink-0">
                            <Trash2 size={16} />
                          </button>
                        </div>
                        
                        <!-- Inputs de Margen y Precio (Lado a lado en móvil y escritorio) -->
                        <div class="flex items-center gap-3 flex-1 w-full">
                          <div class="relative flex-1">
                            <input type="number" step="0.01" min="0" max="1000" bind:value={entry.margen} class="w-full bg-surface-base h-10 px-3 pr-8 rounded-lg border border-border-subtle focus:border-brand-500 outline-none text-sm font-mono text-right transition-all" placeholder="Margen %" />
                            <Percent size={14} class="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted/50" />
                          </div>
                          <div class="relative flex-1">
                            <input type="number" step="0.01" min="0" bind:value={entry.precio} class="w-full bg-surface-base h-10 px-3 pr-8 rounded-lg border border-border-subtle focus:border-brand-500 outline-none text-sm font-mono text-right transition-all" placeholder="Precio USD" />
                            <DollarSign size={14} class="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted/50" />
                          </div>
                        </div>
                        
                        <!-- Botón de Eliminar para Escritorio -->
                        <button type="button" onclick={() => removePriceEntry(i)} class="hidden md:flex h-10 w-10 items-center justify-center rounded-lg text-text-muted/40 hover:text-red-400 hover:bg-red-500/10 border border-transparent hover:border-red-500/20 transition-all shrink-0">
                          <Trash2 size={16} />
                        </button>
                        
                        <input type="hidden" name={`margen_${entry.tipo}`} value={entry.margen} />
                        <input type="hidden" name={`precio_${entry.tipo}`} value={entry.precio} />
                      </div>
                    {/each}
                  </div>
                {/if}
              </div>

              <div class="flex justify-between mt-2">
                <button type="button" onclick={() => activeTab = 1} class="px-6 py-3 bg-surface-base hover:bg-surface-soft border border-border-subtle text-text-muted font-bold rounded-xl flex items-center gap-2 transition-all">
                  <ArrowLeft size={18} /> Anterior
                </button>
                <button type="submit" disabled={loading} class="px-8 py-3 bg-brand-600 hover:bg-brand-500 shadow-lg shadow-brand-600/20 text-white font-bold rounded-xl flex items-center gap-2 transition-all active:scale-95 disabled:opacity-50">
                  {#if loading}<div class="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>{:else}<Check size={18} />{/if}
                  Guardar Artículo
                </button>
              </div>
            </div>
          </div>

    </form>
  </div>
  {/if}
</div>
