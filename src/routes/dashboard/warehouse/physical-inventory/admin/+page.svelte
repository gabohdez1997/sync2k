<script lang="ts">
  import { enhance } from "$app/forms";
  import { goto, invalidateAll } from "$app/navigation";
  import { fade } from "svelte/transition";
  import { toast } from "svelte-sonner";
  import dayjs from "dayjs";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";
  import { notifyError } from "$lib/utils/errorHandler";
  import {
    ClipboardList,
    Plus,
    Store,
    Package,
    MapPin,
    Users,
    ArrowRightLeft,
    BarChart3,
    FileSpreadsheet,
    Printer,
    CheckCircle2,
    Clock,
    AlertTriangle,
    RotateCcw,
    Trash2,
    Lock,
    Loader2,
    Search,
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    ChevronUp,
    ShieldCheck,
    Layers,
    Save,
    X,
  } from "lucide-svelte";

  let { data } = $props();
  const agentWarning = $derived((data as { agentWarning?: string | null }).agentWarning ?? null);

  $effect(() => {
    if (agentWarning) {
      notifyError(agentWarning, { id: `phys-admin-agent:${agentWarning}` });
    }
  });

  let activeTab = $state<0 | 1 | 2 | 3>(2);
  let createModalOpen = $state(false);
  let newBranchId = $state(data.selectedBranchId || "");
  let newCoAlma = $state(data.warehouses?.[0]?.co_alma || "");
  let newName = $state(`Inventario Anual ${dayjs().format("YYYY")}`);
  let newNotes = $state("");
  let isCreatingSession = $state(false);
  let modalWarehouses = $state<any[]>(data.warehouses || []);
  let loadingModalWarehouses = $state(false);

  // Tab 0 forms
  let bulkSitesText = $state("");
  let newGroupName = $state("");
  let newGroupDesc = $state("");
  let newGroupIsR3 = $state(false);
  let addMemberUserByGroup = $state<Record<string, string>>({});

  // Tab 1 assignments & Round 3
  let r3GroupId = $state("");
  let pendingAssignGroup = $state<Record<string, string>>({});

  // Tab 2 reports & filters
  let reportMode = $state<"full" | "r1_vs_sys" | "r1_r2_vs_sys">("full");
  let filterMode = $state<string>("all");
  let reportSearch = $state("");
  let reportPage = $state(1);
  const reportPageSize = 50;
  let expandedArticle = $state<string | null>(null);

  // Tab 3 location proposals
  let locSelected = $state<Record<string, boolean>>({});
  let locEdits = $state<Record<string, { u1: string; u2: string; u3: string }>>({});
  let applyLocModalOpen = $state(false);
  let applyLocPassword = $state("");
  let isApplyingLocs = $state(false);

  let deleteSessionModalOpen = $state(false);
  let deleteSessionPassword = $state("");
  let isDeletingSession = $state(false);

  const session = $derived(data.selectedSession);
  const rec = $derived(data.reconciliation);
  const summary = $derived(rec?.summary || null);
  const allArticles = $derived(rec?.articles || []);
  const locationProposals = $derived(rec?.location_proposals || []);

  // Default R3 group selection
  $effect(() => {
    if (!r3GroupId && data.groups?.length > 0) {
      const r3 = data.groups.find((g: any) => g.is_round3_group);
      r3GroupId = r3?.id || data.groups[data.groups.length - 1]?.id || "";
    }
  });

  // Reset pagination when report filter/search changes
  $effect(() => {
    reportMode;
    filterMode;
    reportSearch;
    reportPage = 1;
  });

  const locationOptions = $derived(
    (data.profitLocations || [])
      .filter(Boolean)
      .map((u: any) => {
        const code = String(u?.co_ubicacion || u?.id || "").trim();
        const desc = String(u?.des_ubicacion || u?.descripcion || u?.name || code).trim();
        return {
          value: code,
          label: desc && desc !== code ? `${code} - ${desc}` : code,
        };
      })
      .filter((o: any) => o.value),
  );

  const userOptions = $derived(
    (data.users || []).map((u: any) => ({
      value: u.id,
      label: `${u.full_name || u.email}${u.profit_user ? ` (${u.profit_user})` : ""}`,
    })),
  );

  const groupOptions = $derived(
    (data.groups || []).map((g: any) => ({
      value: g.id,
      label: `${g.name}${g.is_round3_group ? " [R3]" : ""}`,
    })),
  );

  const assignmentMap = $derived.by(() => {
    const m = new Map<string, any>();
    for (const a of data.assignments || []) {
      m.set(`${a.site_id}::${a.round_number}`, a);
    }
    return m;
  });

  const groupNameMap = $derived.by(() => {
    const m = new Map<string, string>();
    for (const g of data.groups || []) m.set(g.id, g.name);
    return m;
  });

  const filteredReportArticles = $derived.by(() => {
    const q = reportSearch.trim().toLowerCase();
    const EPS = 0.0001;
    return allArticles.filter((row: any) => {
      if (q) {
        const hay = `${row.co_art} ${row.art_des} ${row.modelo} ${row.ref} ${row.lin_des} ${row.cat_des}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (reportMode === "r1_vs_sys") {
        if (filterMode === "diffs") return Math.abs(row.diff_r1_vs_act) > EPS || Math.abs(row.diff_r1_vs_total) > EPS;
        if (filterMode === "missing") return row.diff_r1_vs_act < -EPS;
        if (filterMode === "surplus") return row.diff_r1_vs_act > EPS;
        if (filterMode === "uncounted") return row.c1_total === null && (Math.abs(row.stock_act) > EPS || Math.abs(row.stock_des) > EPS);
        if (filterMode === "des_explained") return row.stock_des > EPS && (Math.abs(row.diff_r1_vs_act) <= EPS || Math.abs(row.diff_r1_vs_total) <= EPS);
        return true;
      }

      if (reportMode === "r1_r2_vs_sys") {
        if (filterMode === "diffs" || filterMode === "pending_c3") {
          return row.needs_round3 || Math.abs(row.diff_c1_c2) > EPS || row.status !== "EXACTO";
        }
      }

      switch (filterMode) {
        case "diffs":
          return row.status !== "EXACTO";
        case "missing":
          return row.status === "FALTANTE";
        case "surplus":
          return row.status === "SOBRANTE";
        case "uncounted":
          return row.status === "NO_CONTADO";
        case "des_explained":
          return row.status === "EXPLICADO_POR_DES";
        case "pending_c3":
          return row.status === "PENDIENTE_C3" || row.pending_r3;
        case "exact":
          return row.status === "EXACTO";
        default:
          return true;
      }
    });
  });

  const reportTotalPages = $derived(
    Math.max(1, Math.ceil(filteredReportArticles.length / reportPageSize)),
  );

  const reportPageRows = $derived.by(() => {
    const start = (reportPage - 1) * reportPageSize;
    return filteredReportArticles.slice(start, start + reportPageSize);
  });

  function selectSession(sessionId: string) {
    goto(`/dashboard/warehouse/physical-inventory/admin?session_id=${encodeURIComponent(sessionId)}`);
  }

  async function onNewBranchChange(bId: string) {
    newBranchId = bId;
    if (!bId) return;
    loadingModalWarehouses = true;
    try {
      const res = await fetch(`/api/agent/warehouses?branch_id=${encodeURIComponent(bId)}`);
      const json = await res.json();
      modalWarehouses = json.warehouses || (Array.isArray(json) ? json : []);
      newCoAlma = modalWarehouses[0]?.co_alma || "";
    } catch {
      modalWarehouses = [];
    } finally {
      loadingModalWarehouses = false;
    }
  }

  function getSelectedWarehouseName(): string {
    const w = modalWarehouses.find(
      (x: any) => String(x.co_alma || "").trim() === String(newCoAlma || "").trim(),
    );
    return String(w?.des_alma || w?.nombre || newCoAlma || "").trim();
  }

  function formatNum(val: any, decimals = 2): string {
    if (val === null || val === undefined || val === "") return "---";
    return Number(val).toLocaleString("de-DE", {
      minimumFractionDigits: 0,
      maximumFractionDigits: decimals,
    });
  }

  function getStatusMeta(status: string) {
    switch (status) {
      case "EXACTO":
        return { label: "Exacto", cls: "bg-emerald-500/10 border-emerald-500/30 text-emerald-400" };
      case "EXPLICADO_POR_DES":
        return { label: "Explicado por DES", cls: "bg-blue-500/10 border-blue-500/30 text-blue-400" };
      case "SOBRANTE":
        return { label: "Sobrante", cls: "bg-cyan-500/10 border-cyan-500/30 text-cyan-400" };
      case "FALTANTE":
        return { label: "Faltante", cls: "bg-red-500/10 border-red-500/30 text-red-400" };
      case "NO_CONTADO":
        return { label: "No Contado", cls: "bg-amber-500/10 border-amber-500/30 text-amber-400" };
      case "PENDIENTE_C3":
        return { label: "Pendiente 3er Conteo", cls: "bg-purple-500/10 border-purple-500/30 text-purple-400" };
      default:
        return { label: status, cls: "bg-surface-soft border-border-subtle text-text-muted" };
    }
  }

  function getSessionBadge(st: string) {
    switch (st) {
      case "ronda_1":
        return "bg-brand-500/15 border-brand-500/30 text-brand-400";
      case "ronda_2":
        return "bg-amber-500/15 border-amber-500/30 text-amber-400";
      case "ronda_3":
        return "bg-purple-500/15 border-purple-500/30 text-purple-400";
      case "cerrada":
        return "bg-emerald-500/15 border-emerald-500/30 text-emerald-400";
      default:
        return "bg-surface-soft border-border-subtle text-text-muted";
    }
  }

  function getLocEdit(row: any) {
    if (locEdits[row.co_art]) return locEdits[row.co_art];
    const topProp = row.proposed_locations || [];
    const cur = row.current_profit_locations || [];
    return {
      u1: topProp[0]?.code || cur[0] || "",
      u2: topProp[1]?.code || cur[1] || "",
      u3: topProp[2]?.code || cur[2] || "",
    };
  }

  function setLocEditField(row: any, field: "u1" | "u2" | "u3", val: string) {
    const current = getLocEdit(row);
    locEdits = {
      ...locEdits,
      [row.co_art]: { ...current, [field]: val },
    };
    locSelected = { ...locSelected, [row.co_art]: true };
  }

  const selectedLocUpdates = $derived.by(() => {
    return locationProposals
      .filter((r: any) => locSelected[r.co_art])
      .map((r: any) => {
        const e = getLocEdit(r);
        return {
          co_art: r.co_art,
          co_ubicacion: e.u1 || "",
          co_ubicacion2: e.u2 || "",
          co_ubicacion3: e.u3 || "",
        };
      });
  });

  function exportExcel() {
    if (!session) return;
    const qs = new URLSearchParams({
      session_id: session.id,
      report: reportMode,
      filter: filterMode,
      search: reportSearch.trim(),
    });
    window.open(`/api/inventory/export?${qs.toString()}`, "_blank");
  }

  function openPdfReport() {
    if (!session) return;
    const qs = new URLSearchParams({
      report: reportMode,
      filter: filterMode,
      search: reportSearch.trim(),
    });
    window.open(
      `/dashboard/warehouse/physical-inventory/admin/${encodeURIComponent(session.id)}/print?${qs.toString()}`,
      "_blank",
    );
  }
</script>

<svelte:head>
  <title>{data.title} — GalpeApp</title>
</svelte:head>

<div class="space-y-6" in:fade={{ duration: 150 }}>
  <!-- CABECERA -->
  <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
    <div>
      <h1 class="text-3xl font-black tracking-tight flex items-center gap-3 text-text-base">
        <ClipboardList size={34} class="text-brand-500" />
        Administración y Reportes — Toma Física
      </h1>
      <p class="text-text-muted mt-1 text-sm">
        Configura Sitios, Grupos, Rondas de intercambio, conciliación ACT/DES, 3er Conteo y reportes Excel/PDF.
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-3">
      {#if data.sessions.length > 0}
        <div class="w-72">
          <Combobox
            options={data.sessions.map((s: any) => ({
              value: s.id,
              label: `${s.name} — ${s.des_alma || s.co_alma}`,
            }))}
            value={session?.id || ""}
            placeholder="Seleccionar Jornada..."
            icon={Layers}
            portal={true}
            class="w-full h-12"
            onchange={(val) => val && selectSession(val)}
          />
        </div>
      {/if}

      {#if data.canCreate}
        <button
          type="button"
          onclick={() => (createModalOpen = true)}
          class="h-12 px-6 rounded-2xl bg-brand-600 hover:bg-brand-500 text-white font-black text-xs uppercase flex items-center gap-2 shadow-xl shadow-brand-500/20 cursor-pointer"
        >
          <Plus size={18} />
          Nueva Jornada
        </button>
      {/if}

      {#if session && data.canDelete}
        <button
          type="button"
          onclick={() => {
            deleteSessionPassword = "";
            deleteSessionModalOpen = true;
          }}
          class="h-12 px-4 rounded-2xl bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 font-black text-xs uppercase flex items-center gap-2 cursor-pointer transition-all"
          title="Eliminar jornada permanentemente"
        >
          <Trash2 size={16} />
          Eliminar
        </button>
      {/if}
    </div>
  </div>

  {#if !session && agentWarning}
    <ConnectionErrorCard error={agentWarning} showToast={false} />
  {:else if !session}
    <div class="glass p-12 rounded-[36px] border border-white/5 text-center space-y-4">
      <ClipboardList size={48} class="mx-auto text-brand-400 opacity-40" />
      <h2 class="text-xl font-black text-text-base">No hay jornadas registradas</h2>
      <p class="text-sm text-text-muted max-w-md mx-auto">
        Crea la primera jornada seleccionando la sucursal y el almacén para congelar la foto de existencias (ACT y DES).
      </p>
    </div>
  {:else}
    <!-- ESTADO DE JORNADA + CAMBIO DE RONDA -->
    <div class="glass p-5 rounded-3xl border border-white/5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div class="space-y-1">
        <div class="flex flex-wrap items-center gap-2">
          <span class="px-3 py-1 rounded-xl text-[10px] font-black uppercase border {getSessionBadge(session.status)}">
            {session.status.replace("_", " ")}
          </span>
          <span class="text-sm font-black text-text-base">{session.name}</span>
          <span class="text-xs font-bold text-brand-400">
            · {session.branch_name} ({session.des_alma || session.co_alma})
          </span>
        </div>
        <p class="text-xs text-text-muted">
          Foto del sistema tomada: <strong>{dayjs(session.snapshot_taken_at).format("DD/MM/YYYY hh:mm A")}</strong>
          ({formatNum(session.snapshot_count, 0)} artículos en catálogo)
        </p>
      </div>

      {#if data.canUpdate}
        <form
          method="POST"
          action="?/updateSessionStatus"
          use:enhance={() => {
            return async ({ result }) => {
              if (result.type === "success") {
                toast.success((result.data as any)?.message || "Estado actualizado.");
                await invalidateAll();
              } else if (result.type === "failure") {
                toast.error((result.data as any)?.message || "Error actualizando estado.");
              }
            };
          }}
          class="flex flex-wrap items-center gap-2"
        >
          <input type="hidden" name="session_id" value={session.id} />
          {#each [
            { val: "abierta", label: "Preparación" },
            { val: "ronda_1", label: "Ronda 1" },
            { val: "ronda_2", label: "Ronda 2" },
            { val: "ronda_3", label: "Ronda 3" },
            { val: "cerrada", label: "Cerrar" },
          ] as st}
            <button
              type="submit"
              name="status"
              value={st.val}
              class="h-10 px-4 rounded-xl text-xs font-black uppercase border transition-all cursor-pointer {session.status === st.val
                ? 'bg-brand-600 border-brand-500 text-white shadow-lg shadow-brand-500/20'
                : 'bg-surface-soft hover:bg-surface-strong border-border-subtle text-text-muted hover:text-text-base'}"
            >
              {st.label}
            </button>
          {/each}
        </form>
      {/if}
    </div>

    <!-- KPI RESUMEN -->
    {#if summary}
      <div class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <div class="glass p-4 rounded-3xl border border-white/5">
          <span class="text-[10px] font-black uppercase tracking-widest text-text-muted">Catálogo Profit</span>
          <div class="text-2xl font-black text-text-base mt-1">{formatNum(summary.total_snapshot_skus, 0)}</div>
          <span class="text-[10px] text-text-muted">Relevantes: {formatNum(summary.relevant_skus, 0)}</span>
        </div>
        <div class="glass p-4 rounded-3xl border border-white/5">
          <span class="text-[10px] font-black uppercase tracking-widest text-text-muted">Conteo 1 / Conteo 2</span>
          <div class="text-2xl font-black text-brand-400 mt-1">
            {summary.counted_r1_skus} / {summary.counted_r2_skus}
          </div>
          <span class="text-[10px] text-text-muted">{summary.entries_count} registros totales</span>
        </div>
        <div class="glass p-4 rounded-3xl border border-white/5">
          <span class="text-[10px] font-black uppercase tracking-widest text-text-muted">Pendientes C3</span>
          <div class="text-2xl font-black text-purple-400 mt-1">{summary.pending_r3_skus}</div>
          <span class="text-[10px] text-text-muted">Resueltos C3: {summary.counted_r3_skus}</span>
        </div>
        <div class="glass p-4 rounded-3xl border border-white/5">
          <span class="text-[10px] font-black uppercase tracking-widest text-text-muted">Exactos / Explic. DES</span>
          <div class="text-2xl font-black text-emerald-400 mt-1">
            {summary.exact_skus} / <span class="text-blue-400">{summary.explained_by_des_skus}</span>
          </div>
          <span class="text-[10px] text-text-muted">Stock DES total: {formatNum(summary.total_stock_des)}</span>
        </div>
        <div class="glass p-4 rounded-3xl border border-white/5">
          <span class="text-[10px] font-black uppercase tracking-widest text-text-muted">Sobrantes / Faltantes</span>
          <div class="text-2xl font-black mt-1">
            <span class="text-cyan-400">{summary.surplus_skus}</span>
            <span class="text-text-muted text-base">/</span>
            <span class="text-red-400">{summary.missing_skus}</span>
          </div>
          <span class="text-[10px] text-amber-400">No contados c/stock: {summary.uncounted_with_stock_skus}</span>
        </div>
        <div class="glass p-4 rounded-3xl border border-white/5">
          <span class="text-[10px] font-black uppercase tracking-widest text-text-muted">Ubicaciones Nuevas</span>
          <div class="text-2xl font-black text-amber-400 mt-1">{summary.location_proposal_skus}</div>
          <span class="text-[10px] text-text-muted">Pendientes aprobar a Profit</span>
        </div>
      </div>
    {/if}

    <!-- TABS DE ADMINISTRACIÓN -->
    <div class="glass p-2 rounded-3xl border border-white/5 grid grid-cols-2 lg:grid-cols-4 gap-2">
      <button
        type="button"
        onclick={() => (activeTab = 0)}
        class="h-12 rounded-2xl text-xs font-black uppercase flex items-center justify-center gap-2 cursor-pointer transition-all {activeTab === 0
          ? 'bg-brand-600 text-white shadow-lg'
          : 'text-text-muted hover:text-text-base hover:bg-surface-soft'}"
      >
        <MapPin size={16} />
        1. Sitios y Grupos
      </button>
      <button
        type="button"
        onclick={() => (activeTab = 1)}
        class="h-12 rounded-2xl text-xs font-black uppercase flex items-center justify-center gap-2 cursor-pointer transition-all {activeTab === 1
          ? 'bg-brand-600 text-white shadow-lg'
          : 'text-text-muted hover:text-text-base hover:bg-surface-soft'}"
      >
        <ArrowRightLeft size={16} />
        2. Asignaciones y Rondas
      </button>
      <button
        type="button"
        onclick={() => (activeTab = 2)}
        class="h-12 rounded-2xl text-xs font-black uppercase flex items-center justify-center gap-2 cursor-pointer transition-all {activeTab === 2
          ? 'bg-brand-600 text-white shadow-lg'
          : 'text-text-muted hover:text-text-base hover:bg-surface-soft'}"
      >
        <BarChart3 size={16} />
        3. Reportes y Conciliación
      </button>
      <button
        type="button"
        onclick={() => (activeTab = 3)}
        class="h-12 rounded-2xl text-xs font-black uppercase flex items-center justify-center gap-2 cursor-pointer transition-all {activeTab === 3
          ? 'bg-brand-600 text-white shadow-lg'
          : 'text-text-muted hover:text-text-base hover:bg-surface-soft'}"
      >
        <ShieldCheck size={16} />
        4. Ubicaciones ({locationProposals.length})
      </button>
    </div>

    <!-- TAB 0: SITIOS Y GRUPOS -->
    {#if activeTab === 0}
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6" in:fade={{ duration: 120 }}>
        <!-- PANEL SITIOS -->
        <div class="glass p-6 rounded-[32px] border border-white/5 space-y-5">
          <div class="flex items-center justify-between">
            <h2 class="text-lg font-black text-text-base flex items-center gap-2">
              <MapPin size={20} class="text-brand-500" />
              Sitios de Conteo ({data.sites.length})
            </h2>
          </div>

          <form
            method="POST"
            action="?/createSites"
            use:enhance={() => {
              return async ({ result }) => {
                if (result.type === "success") {
                  toast.success((result.data as any)?.message || "Sitio(s) guardado(s).");
                  bulkSitesText = "";
                  await invalidateAll();
                } else if (result.type === "failure") {
                  toast.error((result.data as any)?.message || "Error guardando sitio.");
                }
              };
            }}
            class="space-y-3"
          >
            <input type="hidden" name="session_id" value={session.id} />
            <label for="bulk-sites" class="text-[10px] font-black uppercase tracking-widest text-text-muted block">
              Agregar Sitio(s) (puedes escribir varios separados por línea o coma)
            </label>
            <textarea
              id="bulk-sites"
              name="bulk_names"
              rows="3"
              bind:value={bulkSitesText}
              placeholder="Planta Baja - Estante A&#10;Primer Piso - Pasillo 1&#10;Patio Exterior"
              class="w-full p-3.5 rounded-2xl bg-surface-base border border-border-bold text-xs font-bold text-text-base focus:outline-none focus:border-brand-500"
            ></textarea>
            <button
              type="submit"
              disabled={!bulkSitesText.trim()}
              class="h-11 px-5 rounded-2xl bg-brand-600 hover:bg-brand-500 text-white font-black text-xs uppercase flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <Plus size={16} />
              Guardar Sitio(s)
            </button>
          </form>

          <div class="space-y-2 max-h-96 overflow-y-auto pr-1">
            {#each data.sites as site}
              <div class="p-3.5 rounded-2xl bg-surface-base/60 border border-border-subtle flex items-center justify-between gap-3">
                <div>
                  <span class="text-[10px] font-mono font-bold text-brand-400">{site.code}</span>
                  <div class="text-sm font-black text-text-base">{site.name}</div>
                </div>
                {#if data.canDelete}
                  <form
                    method="POST"
                    action="?/deleteSite"
                    use:enhance={() => {
                      return async ({ result }) => {
                        if (result.type === "success") {
                          toast.success("Sitio eliminado.");
                          await invalidateAll();
                        } else if (result.type === "failure") {
                          toast.error((result.data as any)?.message || "No se pudo eliminar.");
                        }
                      };
                    }}
                  >
                    <input type="hidden" name="site_id" value={site.id} />
                    <button
                      type="submit"
                      class="p-2 rounded-xl bg-surface-soft hover:bg-red-500/15 text-text-muted hover:text-red-400 cursor-pointer"
                      title="Eliminar sitio"
                    >
                      <Trash2 size={15} />
                    </button>
                  </form>
                {/if}
              </div>
            {/each}
          </div>
        </div>

        <!-- PANEL GRUPOS Y USUARIOS -->
        <div class="glass p-6 rounded-[32px] border border-white/5 space-y-5">
          <h2 class="text-lg font-black text-text-base flex items-center gap-2">
            <Users size={20} class="text-emerald-500" />
            Grupos y Contadores ({data.groups.length})
          </h2>

          <form
            method="POST"
            action="?/createGroup"
            use:enhance={() => {
              return async ({ result }) => {
                if (result.type === "success") {
                  toast.success((result.data as any)?.message || "Grupo creado.");
                  newGroupName = "";
                  newGroupDesc = "";
                  newGroupIsR3 = false;
                  await invalidateAll();
                } else if (result.type === "failure") {
                  toast.error((result.data as any)?.message || "Error creando grupo.");
                }
              };
            }}
            class="p-4 rounded-2xl bg-surface-base/60 border border-border-subtle space-y-3"
          >
            <input type="hidden" name="session_id" value={session.id} />
            <input type="hidden" name="is_round3_group" value={newGroupIsR3 ? "true" : "false"} />
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                name="name"
                bind:value={newGroupName}
                placeholder="Ej: Grupo A"
                required
                class="h-11 px-4 rounded-xl bg-surface-base border border-border-bold text-xs font-bold text-text-base"
              />
              <input
                type="text"
                name="description"
                bind:value={newGroupDesc}
                placeholder="Descripción opcional"
                class="h-11 px-4 rounded-xl bg-surface-base border border-border-subtle text-xs font-semibold text-text-base"
              />
            </div>
            <div class="flex flex-wrap items-center justify-between gap-3">
              <label class="inline-flex items-center gap-2 text-xs font-bold text-text-muted cursor-pointer">
                <input type="checkbox" bind:checked={newGroupIsR3} class="h-4 w-4 accent-purple-500" />
                Grupo exclusivo de 3er Conteo (Desempate)
              </label>
              <button
                type="submit"
                disabled={!newGroupName.trim()}
                class="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase flex items-center gap-2 cursor-pointer disabled:opacity-40"
              >
                <Plus size={15} />
                Crear Grupo
              </button>
            </div>
          </form>

          <div class="space-y-3 max-h-[420px] overflow-y-auto pr-1">
            {#each data.groups as grp}
              {@const grpMembers = (data.members || []).filter((m: any) => m.group_id === grp.id)}
              <div class="p-4 rounded-2xl bg-surface-base/60 border border-border-subtle space-y-3">
                <div class="flex items-center justify-between">
                  <div>
                    <div class="flex items-center gap-2">
                      <span class="text-sm font-black text-text-base">{grp.name}</span>
                      {#if grp.is_round3_group}
                        <span class="px-2 py-0.5 rounded-lg bg-purple-500/15 border border-purple-500/30 text-[10px] font-black text-purple-400 uppercase">
                          Ronda 3
                        </span>
                      {/if}
                    </div>
                    {#if grp.description}
                      <p class="text-[11px] text-text-muted">{grp.description}</p>
                    {/if}
                  </div>
                  {#if data.canDelete}
                    <form
                      method="POST"
                      action="?/deleteGroup"
                      use:enhance={() => {
                        return async ({ result }) => {
                          if (result.type === "success") {
                            toast.success("Grupo eliminado.");
                            await invalidateAll();
                          } else if (result.type === "failure") {
                            toast.error((result.data as any)?.message || "No se pudo eliminar.");
                          }
                        };
                      }}
                    >
                      <input type="hidden" name="group_id" value={grp.id} />
                      <button
                        type="submit"
                        class="p-2 rounded-xl bg-surface-soft hover:bg-red-500/15 text-text-muted hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </form>
                  {/if}
                </div>

                <div class="flex flex-wrap gap-2">
                  {#each grpMembers as mem}
                    <form
                      method="POST"
                      action="?/removeGroupMember"
                      use:enhance={() => {
                        return async ({ result }) => {
                          if (result.type === "success") await invalidateAll();
                        };
                      }}
                      class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-surface-soft border border-border-subtle text-[11px] font-bold"
                    >
                      <input type="hidden" name="member_id" value={mem.id} />
                      <span>{mem.user_name}</span>
                      <button type="submit" class="text-text-muted hover:text-red-400 cursor-pointer">
                        <X size={12} />
                      </button>
                    </form>
                  {/each}
                  {#if grpMembers.length === 0}
                    <span class="text-[11px] text-text-muted italic">Sin usuarios asociados</span>
                  {/if}
                </div>

                <form
                  method="POST"
                  action="?/addGroupMember"
                  use:enhance={() => {
                    return async ({ result }) => {
                      if (result.type === "success") {
                        toast.success((result.data as any)?.message || "Usuario agregado.");
                        addMemberUserByGroup[grp.id] = "";
                        await invalidateAll();
                      } else if (result.type === "failure") {
                        toast.error((result.data as any)?.message || "Error asignando usuario.");
                      }
                    };
                  }}
                  class="flex items-center gap-2 pt-1"
                >
                  <input type="hidden" name="session_id" value={session.id} />
                  <input type="hidden" name="group_id" value={grp.id} />
                  <input type="hidden" name="user_id" value={addMemberUserByGroup[grp.id] || ""} />
                  <div class="flex-1">
                    <Combobox
                      options={userOptions}
                      value={addMemberUserByGroup[grp.id] || ""}
                      placeholder="Agregar contador al grupo..."
                      icon={Users}
                      portal={true}
                      buttonClass="h-10 rounded-xl text-xs bg-surface-base border border-border-subtle"
                      class="w-full"
                      onchange={(v) => (addMemberUserByGroup = { ...addMemberUserByGroup, [grp.id]: v })}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!addMemberUserByGroup[grp.id]}
                    class="h-10 px-4 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-black uppercase cursor-pointer disabled:opacity-40"
                  >
                    Asociar
                  </button>
                </form>
              </div>
            {/each}
          </div>
        </div>
      </div>

    <!-- TAB 1: ASIGNACIONES E INTERCAMBIO -->
    {:else if activeTab === 1}
      <div class="space-y-6" in:fade={{ duration: 120 }}>
        <div class="glass p-5 rounded-3xl border border-white/5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 relative z-20">
          <form
            method="POST"
            action="?/swapRound2Assignments"
            use:enhance={() => {
              return async ({ result }) => {
                if (result.type === "success") {
                  toast.success((result.data as any)?.message || "Sitios intercambiados para Ronda 2.");
                  await invalidateAll();
                } else if (result.type === "failure") {
                  toast.error((result.data as any)?.message || "No se pudo intercambiar.");
                }
              };
            }}
          >
            <input type="hidden" name="session_id" value={session.id} />
            <button
              type="submit"
              class="h-11 px-5 rounded-2xl bg-amber-600 hover:bg-amber-500 text-white font-black text-xs uppercase flex items-center gap-2 cursor-pointer"
            >
              <ArrowRightLeft size={16} />
              Intercambiar Grupos para 2do Conteo
            </button>
          </form>

          <form
            method="POST"
            action="?/generateRound3"
            use:enhance={() => {
              return async ({ result }) => {
                if (result.type === "success") {
                  toast.success((result.data as any)?.message || "3er Conteo generado.");
                  await invalidateAll();
                } else if (result.type === "failure") {
                  toast.error((result.data as any)?.message || "No se pudo generar 3er conteo.");
                }
              };
            }}
            class="flex flex-wrap items-center gap-2"
          >
            <input type="hidden" name="session_id" value={session.id} />
            <input type="hidden" name="round3_group_id" value={r3GroupId} />
            <div class="w-56">
              <Combobox
                options={groupOptions}
                bind:value={r3GroupId}
                placeholder="Grupo 3er Conteo..."
                icon={Users}
                portal={true}
                buttonClass="h-11 rounded-2xl text-xs bg-surface-base border border-border-bold"
                class="w-full"
              />
            </div>
            <button
              type="submit"
              disabled={!r3GroupId}
              class="h-11 px-5 rounded-2xl bg-purple-600 hover:bg-purple-500 text-white font-black text-xs uppercase flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <AlertTriangle size={16} />
              Generar Cola 3er Conteo ({rec?.round3_candidates?.length || 0})
            </button>
          </form>
        </div>

        <div class="glass rounded-[32px] border border-white/5 overflow-hidden shadow-2xl relative z-10">
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="bg-surface-soft/50 border-b border-border-subtle text-[10px] font-black uppercase tracking-wider text-text-muted">
                  <th class="px-5 py-4">Sitio</th>
                  <th class="px-5 py-4">Ronda 1 (1er Conteo)</th>
                  <th class="px-5 py-4">Ronda 2 (2do Conteo — Grupo Distinto)</th>
                  <th class="px-5 py-4">Ronda 3 (Desempate)</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border-subtle/40 text-xs font-semibold">
                {#each data.sites as site}
                  <tr>
                    <td class="px-5 py-4 font-black text-text-base whitespace-nowrap">
                      <span class="text-[10px] font-mono text-brand-400 block">{site.code}</span>
                      {site.name}
                    </td>

                    {#each [1, 2, 3] as rNum}
                      {@const assign = assignmentMap.get(`${site.id}::${rNum}`)}
                      {@const stats = assign ? data.assignmentStats?.[assign.id] : null}
                      {@const key = `${site.id}::${rNum}`}
                      {@const r1GroupId = assignmentMap.get(`${site.id}::1`)?.group_id || ""}
                      {@const cellGroupId = pendingAssignGroup[key] ?? assign?.group_id ?? ""}
                      {@const validGroups = rNum === 2 && r1GroupId
                        ? groupOptions.filter((g: any) => g.value !== r1GroupId)
                        : groupOptions}
                      <td class="px-5 py-4 min-w-[260px] align-top">
                        <div class="space-y-2">
                          <form
                            method="POST"
                            action="?/saveAssignment"
                            use:enhance={() => {
                              return async ({ result }) => {
                                if (result.type === "success") {
                                  toast.success((result.data as any)?.message || "Asignación guardada.");
                                  await invalidateAll();
                                } else if (result.type === "failure") {
                                  toast.error((result.data as any)?.message || "Error guardando asignación.");
                                }
                              };
                            }}
                            class="flex items-center gap-1.5"
                          >
                            <input type="hidden" name="session_id" value={session.id} />
                            <input type="hidden" name="site_id" value={site.id} />
                            <input type="hidden" name="round_number" value={rNum} />
                            <input type="hidden" name="group_id" value={cellGroupId} />
                            <div class="flex-1">
                              <Combobox
                                options={validGroups}
                                value={cellGroupId}
                                placeholder="-- Sin asignar --"
                                portal={true}
                                buttonClass="h-9 rounded-xl text-xs bg-surface-base border border-border-subtle"
                                class="w-full"
                                onchange={(v) => (pendingAssignGroup = { ...pendingAssignGroup, [key]: v })}
                              />
                            </div>
                            <button
                              type="submit"
                              disabled={!cellGroupId}
                              class="h-9 px-3 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-[10px] font-black uppercase cursor-pointer disabled:opacity-40"
                              title="Guardar asignación"
                            >
                              <Save size={13} />
                            </button>
                          </form>

                          {#if assign}
                            <div class="flex items-center justify-between gap-2 text-[10px]">
                              <span
                                class="px-2 py-0.5 rounded-lg font-black uppercase border {assign.status === 'confirmado'
                                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                                  : assign.status === 'en_progreso'
                                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                                    : 'bg-surface-soft border-border-subtle text-text-muted'}"
                              >
                                {assign.status}
                              </span>
                              <span class="font-mono text-text-muted">
                                {stats?.entries || 0} reg · {formatNum(stats?.units || 0)} und
                              </span>
                              {#if assign.status === "confirmado"}
                                <form
                                  method="POST"
                                  action="?/reopenAssignment"
                                  use:enhance={() => {
                                    return async ({ result }) => {
                                      if (result.type === "success") {
                                        toast.success("Sitio reabierto.");
                                        await invalidateAll();
                                      }
                                    };
                                  }}
                                >
                                  <input type="hidden" name="assignment_id" value={assign.id} />
                                  <button
                                    type="submit"
                                    class="text-amber-400 hover:underline font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <RotateCcw size={11} />
                                    Reabrir
                                  </button>
                                </form>
                              {/if}
                            </div>
                          {/if}
                        </div>
                      </td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </div>
      </div>

    <!-- TAB 2: REPORTES Y CONCILIACIÓN -->
    {:else if activeTab === 2}
      <div class="space-y-5" in:fade={{ duration: 120 }}>
        <!-- CONTROLES DE REPORTE -->
        <div class="glass p-5 rounded-3xl border border-white/5 space-y-4">
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2">
              {#each [
                { id: "full", label: "Consolidado General (C1/C2/C3 vs Sistema)" },
                { id: "r1_vs_sys", label: "1er Conteo vs Sistema" },
                { id: "r1_r2_vs_sys", label: "1er y 2do Conteo vs Sistema" },
              ] as mode}
                <button
                  type="button"
                  onclick={() => (reportMode = mode.id as any)}
                  class="h-10 px-4 rounded-xl text-xs font-black uppercase border cursor-pointer transition-all {reportMode === mode.id
                    ? 'bg-brand-600 border-brand-500 text-white shadow-lg shadow-brand-500/20'
                    : 'bg-surface-soft border-border-subtle text-text-muted hover:text-text-base'}"
                >
                  {mode.label}
                </button>
              {/each}
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onclick={exportExcel}
                class="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase flex items-center gap-2 cursor-pointer"
              >
                <FileSpreadsheet size={16} />
                Exportar Excel
              </button>
              <button
                type="button"
                onclick={openPdfReport}
                class="h-10 px-4 rounded-xl bg-surface-soft hover:bg-brand-500/15 text-text-base hover:text-brand-400 border border-border-subtle text-xs font-black uppercase flex items-center gap-2 cursor-pointer"
              >
                <Printer size={16} />
                Imprimir / PDF
              </button>
            </div>
          </div>

          <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-1.5">
              {#each [
                { id: "all", label: "Todos" },
                { id: "diffs", label: "Solo Diferencias" },
                { id: "missing", label: "Faltantes" },
                { id: "surplus", label: "Sobrantes" },
                { id: "des_explained", label: "Explicado DES" },
                { id: "uncounted", label: "No Contados" },
                { id: "pending_c3", label: "Pend. 3er Conteo" },
              ] as flt}
                <button
                  type="button"
                  onclick={() => (filterMode = flt.id)}
                  class="px-3 py-1.5 rounded-xl text-[11px] font-black uppercase border cursor-pointer {filterMode === flt.id
                    ? 'bg-amber-500/20 border-amber-500/40 text-amber-400'
                    : 'bg-surface-base border-border-subtle text-text-muted hover:text-text-base'}"
                >
                  {flt.label}
                </button>
              {/each}
            </div>

            <div class="relative w-full md:w-72">
              <Search size={16} class="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted opacity-50" />
              <input
                type="text"
                bind:value={reportSearch}
                placeholder="Filtrar por código, descripción, ref..."
                class="w-full h-10 pl-10 pr-4 rounded-xl bg-surface-base border border-border-subtle text-xs font-bold text-text-base focus:outline-none focus:border-brand-500"
              />
            </div>
          </div>
        </div>

        <!-- TABLA DE CONCILIACIÓN -->
        <div class="glass rounded-[32px] border border-white/5 overflow-hidden shadow-2xl">
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="bg-surface-soft/60 border-b border-border-subtle text-[10px] font-black uppercase tracking-wider text-text-muted">
                  <th class="px-4 py-4">Código / Artículo</th>
                  <th class="px-3 py-4 text-right">Stock ACT</th>
                  <th class="px-3 py-4 text-right">Por Desp. (DES)</th>
                  <th class="px-3 py-4 text-right">Teórico (ACT+DES)</th>
                  <th class="px-3 py-4 text-right">Conteo 1</th>
                  {#if reportMode !== "r1_vs_sys"}
                    <th class="px-3 py-4 text-right">Conteo 2</th>
                  {/if}
                  {#if reportMode === "full"}
                    <th class="px-3 py-4 text-right">Conteo 3</th>
                    <th class="px-3 py-4 text-right">Real Final</th>
                    <th class="px-3 py-4 text-right">Dif vs ACT</th>
                    <th class="px-3 py-4 text-right">Dif vs (ACT+DES)</th>
                  {:else}
                    <th class="px-3 py-4 text-right">Dif C1 vs ACT</th>
                    <th class="px-3 py-4 text-right">Dif C1 vs (ACT+DES)</th>
                  {/if}
                  <th class="px-3 py-4 text-center">Estado</th>
                  <th class="px-3 py-4 text-right">Sitios</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border-subtle/40 text-xs font-semibold">
                {#each reportPageRows as row}
                  {@const badge = getStatusMeta(row.status)}
                  {@const isExpanded = expandedArticle === row.co_art}
                  <tr class="hover:bg-surface-soft/30">
                    <td class="px-4 py-3 max-w-[260px]">
                      <div class="flex items-center gap-2">
                        <span class="font-mono font-black text-brand-400">{row.co_art}</span>
                        <span class="text-[10px] uppercase text-text-muted">{row.des_uni}</span>
                      </div>
                      <div class="text-text-base font-bold truncate" title={row.art_des}>{row.art_des}</div>
                    </td>
                    <td class="px-3 py-3 text-right font-mono">{formatNum(row.stock_act)}</td>
                    <td class="px-3 py-3 text-right font-mono text-blue-400">{formatNum(row.stock_des)}</td>
                    <td class="px-3 py-3 text-right font-mono font-black">{formatNum(row.stock_teorico)}</td>
                    <td class="px-3 py-3 text-right font-mono font-bold text-brand-400">
                      {row.c1_total !== null ? formatNum(row.c1_total) : "---"}
                    </td>
                    {#if reportMode !== "r1_vs_sys"}
                      <td class="px-3 py-3 text-right font-mono font-bold {row.needs_round3 ? 'text-amber-400' : ''}">
                        {row.c2_total !== null ? formatNum(row.c2_total) : "---"}
                      </td>
                    {/if}
                    {#if reportMode === "full"}
                      <td class="px-3 py-3 text-right font-mono font-bold text-purple-400">
                        {row.c3_total !== null ? formatNum(row.c3_total) : "---"}
                      </td>
                      <td class="px-3 py-3 text-right font-mono font-black text-text-base">
                        {row.final_qty !== null ? formatNum(row.final_qty) : "PEND."}
                      </td>
                      <td class="px-3 py-3 text-right font-mono font-black {(row.diff_final_vs_act ?? 0) < -0.0001 ? 'text-red-400' : (row.diff_final_vs_act ?? 0) > 0.0001 ? 'text-cyan-400' : 'text-emerald-400'}">
                        {row.diff_final_vs_act !== null ? formatNum(row.diff_final_vs_act) : "---"}
                      </td>
                      <td class="px-3 py-3 text-right font-mono font-bold {(row.diff_final_vs_total ?? 0) < -0.0001 ? 'text-red-400' : (row.diff_final_vs_total ?? 0) > 0.0001 ? 'text-cyan-400' : 'text-emerald-400'}">
                        {row.diff_final_vs_total !== null ? formatNum(row.diff_final_vs_total) : "---"}
                      </td>
                    {:else}
                      <td class="px-3 py-3 text-right font-mono font-black {row.diff_r1_vs_act < -0.0001 ? 'text-red-400' : row.diff_r1_vs_act > 0.0001 ? 'text-cyan-400' : 'text-emerald-400'}">
                        {formatNum(row.diff_r1_vs_act)}
                      </td>
                      <td class="px-3 py-3 text-right font-mono font-bold">
                        {formatNum(row.diff_r1_vs_total)}
                      </td>
                    {/if}
                    <td class="px-3 py-3 text-center whitespace-nowrap">
                      <span class="px-2 py-0.5 rounded-lg border text-[10px] font-black uppercase {badge.cls}">
                        {badge.label}
                      </span>
                    </td>
                    <td class="px-3 py-3 text-right">
                      {#if row.site_breakdown.length > 0}
                        <button
                          type="button"
                          onclick={() => (expandedArticle = isExpanded ? null : row.co_art)}
                          class="p-1.5 rounded-lg bg-surface-soft hover:bg-surface-strong text-text-muted cursor-pointer inline-flex items-center gap-1 text-[10px]"
                        >
                          {row.site_breakdown.length}
                          {#if isExpanded}
                            <ChevronUp size={13} />
                          {:else}
                            <ChevronDown size={13} />
                          {/if}
                        </button>
                      {:else}
                        <span class="text-[10px] text-text-muted">0</span>
                      {/if}
                    </td>
                  </tr>

                  {#if isExpanded}
                    <tr class="bg-surface-base/80">
                      <td colspan="12" class="px-6 py-3">
                        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                          {#each row.site_breakdown as sb}
                            <div class="p-3 rounded-xl bg-surface-soft/50 border border-border-subtle text-[11px] space-y-1">
                              <div class="font-black text-text-base flex items-center justify-between">
                                <span>{sb.site_name}</span>
                                {#if sb.needs_round3}
                                  <span class="text-[9px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-400 uppercase">R3</span>
                                {/if}
                              </div>
                              <div class="flex flex-wrap gap-3 font-mono text-[11px]">
                                <span>C1: <strong>{sb.c1_qty !== null ? formatNum(sb.c1_qty) : "---"}</strong> ({sb.c1_group || "-"})</span>
                                <span>C2: <strong>{sb.c2_qty !== null ? formatNum(sb.c2_qty) : "---"}</strong> ({sb.c2_group || "-"})</span>
                                {#if sb.c3_qty !== null}
                                  <span class="text-purple-400">C3: <strong>{formatNum(sb.c3_qty)}</strong> ({sb.c3_group || "-"})</span>
                                {/if}
                              </div>
                              {#if sb.locations.length > 0}
                                <div class="text-[10px] text-brand-400 font-mono">
                                  Ubicaciones: {sb.locations.join(", ")}
                                </div>
                              {/if}
                            </div>
                          {/each}
                        </div>
                      </td>
                    </tr>
                  {/if}
                {/each}
              </tbody>
            </table>
          </div>

          {#if reportTotalPages > 1}
            <div class="px-6 py-4 bg-surface-soft/40 border-t border-border-subtle flex items-center justify-between">
              <p class="text-[10px] font-black uppercase tracking-widest text-text-muted">
                Página {reportPage} de {reportTotalPages} ({formatNum(filteredReportArticles.length, 0)} artículos)
              </p>
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  disabled={reportPage <= 1}
                  onclick={() => (reportPage -= 1)}
                  class="h-9 w-9 rounded-xl bg-surface-soft border border-border-subtle flex items-center justify-center cursor-pointer disabled:opacity-30"
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  type="button"
                  disabled={reportPage >= reportTotalPages}
                  onclick={() => (reportPage += 1)}
                  class="h-9 w-9 rounded-xl bg-surface-soft border border-border-subtle flex items-center justify-center cursor-pointer disabled:opacity-30"
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            </div>
          {/if}
        </div>
      </div>

    <!-- TAB 3: UBICACIONES PROPUESTAS PARA PROFIT PLUS -->
    {:else if activeTab === 3}
      <div class="space-y-5" in:fade={{ duration: 120 }}>
        <div class="glass p-5 rounded-3xl border border-white/5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 class="text-lg font-black text-text-base">Propuestas de Ubicación Profit ({locationProposals.length})</h2>
            <p class="text-xs text-text-muted">
              Se muestran todas las ubicaciones reportadas por los contadores (incluso si superan 3) para que apruebes hasta 3 por almacén en Profit Plus.
            </p>
          </div>

          {#if data.canAuthorize}
            <button
              type="button"
              disabled={selectedLocUpdates.length === 0}
              onclick={() => (applyLocModalOpen = true)}
              class="h-11 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <ShieldCheck size={16} />
              Aplicar en Profit ({selectedLocUpdates.length})
            </button>
          {/if}
        </div>

        {#if locationProposals.length === 0}
          <div class="glass p-12 rounded-[32px] border border-white/5 text-center text-sm text-text-muted">
            No hay ubicaciones nuevas o diferentes respecto a Profit Plus todavía.
          </div>
        {:else}
          <div class="glass rounded-[32px] border border-white/5 overflow-hidden shadow-2xl">
            <div class="overflow-x-auto">
              <table class="w-full text-left border-collapse">
                <thead>
                  <tr class="bg-surface-soft/50 border-b border-border-subtle text-[10px] font-black uppercase tracking-wider text-text-muted">
                    <th class="px-4 py-4 w-10">Sel.</th>
                    <th class="px-4 py-4">Artículo</th>
                    <th class="px-4 py-4">Actual en Profit</th>
                    <th class="px-4 py-4">Reportadas en Conteo</th>
                    <th class="px-4 py-4">Ubicación 1</th>
                    <th class="px-4 py-4">Ubicación 2</th>
                    <th class="px-4 py-4">Ubicación 3</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border-subtle/40 text-xs font-semibold">
                  {#each locationProposals as row}
                    {@const edit = getLocEdit(row)}
                    <tr>
                      <td class="px-4 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(locSelected[row.co_art])}
                          onchange={(e) => {
                            locSelected = { ...locSelected, [row.co_art]: (e.currentTarget as HTMLInputElement).checked };
                          }}
                          class="h-4 w-4 accent-emerald-500 cursor-pointer"
                        />
                      </td>
                      <td class="px-4 py-3 max-w-[220px]">
                        <div class="font-mono font-black text-brand-400">{row.co_art}</div>
                        <div class="truncate text-text-base font-bold">{row.art_des}</div>
                      </td>
                      <td class="px-4 py-3 font-mono text-[11px] text-text-muted">
                        {row.current_profit_locations.join(", ") || "Ninguna"}
                      </td>
                      <td class="px-4 py-3">
                        <div class="flex flex-wrap gap-1">
                          {#each row.proposed_locations as p}
                            <span class="px-2 py-0.5 rounded-lg bg-brand-500/15 border border-brand-500/30 text-[10px] font-mono text-brand-400">
                              {p.code} ({p.count}x)
                            </span>
                          {/each}
                        </div>
                      </td>
                      <td class="px-3 py-3 min-w-[155px]">
                        <Combobox
                          options={locationOptions}
                          value={edit.u1}
                          placeholder="-- Ninguna --"
                          allLabel="-- Ninguna --"
                          portal={true}
                          buttonClass="h-9 rounded-xl text-xs bg-surface-base border border-border-subtle"
                          class="w-full"
                          onchange={(v) => setLocEditField(row, "u1", v)}
                        />
                      </td>
                      <td class="px-3 py-3 min-w-[155px]">
                        <Combobox
                          options={locationOptions}
                          value={edit.u2}
                          placeholder="-- Ninguna --"
                          allLabel="-- Ninguna --"
                          portal={true}
                          buttonClass="h-9 rounded-xl text-xs bg-surface-base border border-border-subtle"
                          class="w-full"
                          onchange={(v) => setLocEditField(row, "u2", v)}
                        />
                      </td>
                      <td class="px-3 py-3 min-w-[155px]">
                        <Combobox
                          options={locationOptions}
                          value={edit.u3}
                          placeholder="-- Ninguna --"
                          allLabel="-- Ninguna --"
                          portal={true}
                          buttonClass="h-9 rounded-xl text-xs bg-surface-base border border-border-subtle"
                          class="w-full"
                          onchange={(v) => setLocEditField(row, "u3", v)}
                        />
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          </div>
        {/if}
      </div>
    {/if}
  {/if}
</div>

<!-- MODAL CREAR NUEVA JORNADA -->
{#if createModalOpen}
  <div class="fixed inset-0 z-[100] flex items-center justify-center p-4" transition:fade={{ duration: 150 }}>
    <div
      class="fixed inset-0 bg-black/70 backdrop-blur-sm"
      onclick={() => !isCreatingSession && (createModalOpen = false)}
      onkeydown={(e) => e.key === "Escape" && !isCreatingSession && (createModalOpen = false)}
      role="button"
      tabindex="-1"
    ></div>

    <div class="bg-surface-raised w-full max-w-lg rounded-[32px] border border-brand-500/30 shadow-2xl relative z-10 p-6 md:p-8 space-y-5 text-text-base">
      <div class="text-center space-y-1">
        <h3 class="text-xl font-black">Nueva Jornada de Toma Física</h3>
        <p class="text-xs text-text-muted">
          Se tomará la foto congelada del almacén en Profit Plus (ACT y DES por separado).
        </p>
      </div>

      <form
        method="POST"
        action="?/createSession"
        use:enhance={() => {
          isCreatingSession = true;
          return async ({ result }) => {
            isCreatingSession = false;
            if (result.type === "success") {
              toast.success((result.data as any)?.message || "Jornada creada.");
              createModalOpen = false;
              const newId = (result.data as any)?.sessionId;
              if (newId) {
                await goto(`/dashboard/warehouse/physical-inventory/admin?session_id=${encodeURIComponent(newId)}`);
              } else {
                await invalidateAll();
              }
            } else if (result.type === "failure") {
              toast.error((result.data as any)?.message || "Error creando jornada.");
            }
          };
        }}
        class="space-y-4"
      >
        <input type="hidden" name="branch_id" value={newBranchId} />
        <input type="hidden" name="co_alma" value={newCoAlma} />
        <input type="hidden" name="des_alma" value={getSelectedWarehouseName()} />

        <div class="space-y-1.5">
          <span class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1">Sucursal *</span>
          <Combobox
            options={(data.branches || []).map((b: any) => ({ value: b.id, label: b.name }))}
            value={newBranchId}
            placeholder="Seleccionar Sucursal..."
            icon={Store}
            portal={true}
            class="w-full h-12"
            onchange={onNewBranchChange}
          />
        </div>

        <div class="space-y-1.5">
          <span class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1">Almacén Profit *</span>
          <Combobox
            options={modalWarehouses.map((w: any) => ({ value: w.co_alma, label: `${w.des_alma || w.co_alma} (${w.co_alma})` }))}
            bind:value={newCoAlma}
            loading={loadingModalWarehouses}
            placeholder="Seleccionar Almacén..."
            icon={Package}
            portal={true}
            class="w-full h-12"
          />
        </div>

        <div class="space-y-1.5">
          <label for="new-sess-name" class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1">Nombre de la Jornada *</label>
          <input
            id="new-sess-name"
            name="name"
            type="text"
            bind:value={newName}
            required
            class="w-full h-12 px-4 rounded-2xl bg-surface-base border border-border-bold text-sm font-bold text-text-base"
          />
        </div>

        <div class="space-y-1.5">
          <label for="new-sess-notes" class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1">Notas (opcional)</label>
          <input
            id="new-sess-notes"
            name="notes"
            type="text"
            bind:value={newNotes}
            placeholder="Ej: Toma anual a puerta cerrada 5 días"
            class="w-full h-11 px-4 rounded-2xl bg-surface-base border border-border-subtle text-xs font-semibold text-text-base"
          />
        </div>

        <div class="flex gap-3 pt-2">
          <button
            type="button"
            disabled={isCreatingSession}
            onclick={() => (createModalOpen = false)}
            class="flex-1 h-12 rounded-2xl bg-surface-soft text-text-muted font-bold text-xs uppercase cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isCreatingSession || !newBranchId || !newCoAlma || !newName.trim()}
            class="flex-1 h-12 rounded-2xl bg-brand-600 hover:bg-brand-500 text-white font-black text-xs uppercase flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {#if isCreatingSession}
              <Loader2 size={16} class="animate-spin" />
              Tomando Foto...
            {:else}
              Crear y Congelar Foto
            {/if}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<!-- MODAL AUTORIZACIÓN PARA APLICAR UBICACIONES EN PROFIT -->
{#if applyLocModalOpen && session}
  <div class="fixed inset-0 z-[100] flex items-center justify-center p-4" transition:fade={{ duration: 150 }}>
    <div
      class="fixed inset-0 bg-black/70 backdrop-blur-sm"
      onclick={() => !isApplyingLocs && (applyLocModalOpen = false)}
      onkeydown={(e) => e.key === "Escape" && !isApplyingLocs && (applyLocModalOpen = false)}
      role="button"
      tabindex="-1"
    ></div>

    <div class="bg-surface-raised w-full max-w-md rounded-[32px] border border-emerald-500/30 shadow-2xl relative z-10 p-6 md:p-8 space-y-5 text-text-base">
      <div class="text-center space-y-2">
        <div class="h-14 w-14 rounded-2xl bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 flex items-center justify-center mx-auto">
          <ShieldCheck size={28} />
        </div>
        <h3 class="text-xl font-black">Actualizar Ubicaciones en Profit</h3>
        <p class="text-xs text-text-muted">
          Se escribirán las hasta 3 ubicaciones elegidas para <strong>{selectedLocUpdates.length}</strong> artículo(s) en el almacén <strong>{session.des_alma || session.co_alma}</strong>.
        </p>
      </div>

      <form
        method="POST"
        action="?/applyProfitLocations"
        use:enhance={() => {
          isApplyingLocs = true;
          return async ({ result }) => {
            isApplyingLocs = false;
            if (result.type === "success") {
              toast.success((result.data as any)?.message || "Ubicaciones aplicadas.");
              applyLocModalOpen = false;
              applyLocPassword = "";
              locSelected = {};
              await invalidateAll();
            } else if (result.type === "failure") {
              toast.error((result.data as any)?.message || "Error aplicando ubicaciones.");
            }
          };
        }}
        class="space-y-4"
      >
        <input type="hidden" name="session_id" value={session.id} />
        <input type="hidden" name="location_updates" value={JSON.stringify(selectedLocUpdates)} />

        <div class="relative">
          <Lock size={18} class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40" />
          <input
            type="password"
            name="password"
            bind:value={applyLocPassword}
            required
            placeholder="Contraseña de autorización"
            class="w-full h-12 bg-surface-base border border-border-bold rounded-2xl pl-12 pr-4 focus:border-emerald-500 outline-none text-sm text-text-base"
          />
        </div>

        <div class="flex gap-3">
          <button
            type="button"
            disabled={isApplyingLocs}
            onclick={() => (applyLocModalOpen = false)}
            class="flex-1 h-12 rounded-2xl bg-surface-soft text-text-muted font-bold text-xs uppercase cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isApplyingLocs || !applyLocPassword}
            class="flex-1 h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {#if isApplyingLocs}
              <Loader2 size={16} class="animate-spin" />
              Aplicando...
            {:else}
              Confirmar
            {/if}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<!-- MODAL ELIMINACIÓN PERMANENTE DE JORNADA -->
{#if deleteSessionModalOpen && session}
  <div class="fixed inset-0 z-[100] flex items-center justify-center p-4" transition:fade={{ duration: 150 }}>
    <div
      class="fixed inset-0 bg-black/70 backdrop-blur-sm"
      onclick={() => !isDeletingSession && (deleteSessionModalOpen = false)}
      onkeydown={(e) => e.key === "Escape" && !isDeletingSession && (deleteSessionModalOpen = false)}
      role="button"
      tabindex="-1"
    ></div>

    <div class="bg-surface-raised w-full max-w-md rounded-[32px] border border-red-500/30 shadow-2xl relative z-10 p-6 md:p-8 space-y-5 text-text-base">
      <div class="text-center space-y-2">
        <div class="h-14 w-14 rounded-2xl bg-red-500/15 text-red-500 border border-red-500/30 flex items-center justify-center mx-auto">
          <Trash2 size={28} />
        </div>
        <h3 class="text-xl font-black">Eliminar Jornada</h3>
        <p class="text-xs text-text-muted leading-relaxed">
          ¿Estás seguro de eliminar permanentemente <strong class="text-text-base">{session.name}</strong> ({session.des_alma || session.co_alma})? Se borrarán también sus Sitios, Grupos, foto del sistema y todos los conteos registrados.
        </p>
      </div>

      <form
        method="POST"
        action="?/deleteSession"
        use:enhance={() => {
          isDeletingSession = true;
          return async ({ result }) => {
            isDeletingSession = false;
            if (result.type === "success") {
              toast.success((result.data as any)?.message || "Jornada eliminada.");
              deleteSessionModalOpen = false;
              deleteSessionPassword = "";
              await goto("/dashboard/warehouse/physical-inventory/admin", { invalidateAll: true });
            } else if (result.type === "failure") {
              toast.error((result.data as any)?.message || "Error eliminando la jornada.");
            }
          };
        }}
        class="space-y-4"
      >
        <input type="hidden" name="session_id" value={session.id} />

        <div class="relative">
          <Lock size={18} class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40" />
          <input
            type="password"
            name="password"
            bind:value={deleteSessionPassword}
            required
            placeholder="Contraseña de confirmación"
            class="w-full h-12 bg-surface-base border border-border-bold rounded-2xl pl-12 pr-4 focus:border-red-500 outline-none text-sm text-text-base"
          />
        </div>

        <div class="flex gap-3">
          <button
            type="button"
            disabled={isDeletingSession}
            onclick={() => (deleteSessionModalOpen = false)}
            class="flex-1 h-12 rounded-2xl bg-surface-soft text-text-muted font-bold text-xs uppercase cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isDeletingSession || !deleteSessionPassword}
            class="flex-1 h-12 rounded-2xl bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {#if isDeletingSession}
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

