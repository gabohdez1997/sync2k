<script lang="ts">
  import { enhance } from "$app/forms";
  import { goto, invalidateAll } from "$app/navigation";
  import { fade } from "svelte/transition";
  import { toast } from "svelte-sonner";
  import dayjs from "dayjs";
  import { resolveArticleImageUrl } from "$lib/utils/articleImage";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import BarcodeScanner from "$lib/components/ui/BarcodeScanner.svelte";
  import ImageViewer from "$lib/components/ui/ImageViewer.svelte";
  import {
    ClipboardCheck,
    Layers,
    Users,
    Package,
    MapPin,
    Search,
    CheckCircle2,
    Check,
    Clock,
    Plus,
    Minus,
    Trash2,
    Pencil,
    Loader2,
    ChevronRight,
    AlertCircle,
    ShieldCheck,
    Box,
    X,
    Save,
    Lock,
    Unlock,
    QrCode,
    AlertTriangle,
  } from "lucide-svelte";
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import SearchBar from "$lib/components/ui/SearchBar.svelte";
  import { notifyError } from "$lib/utils/errorHandler";

  let { data } = $props();
  const loadError = $derived((data as { error?: string | null }).error ?? null);
  const agentWarning = $derived((data as { agentWarning?: string | null }).agentWarning ?? null);

  $effect(() => {
    if (agentWarning) {
      notifyError(agentWarning, { id: `phys-inv-agent:${agentWarning}` });
    }
  });

  let activeTab = $state<0 | 1 | 2>(0);

  let unlockedAssignmentIds = $state<string[]>([]);

  let searchTerm = $state("");
  let isSearching = $state(false);
  let searchResults = $state<any[]>([]);
  let selectedArticle = $state<any>(null);
  let countQty = $state<string>("1");
  let countNotes = $state<string>("");
  let isSubmittingEntry = $state(false);

  // Filtro en Ronda 3 guiada
  let r3Filter = $state("");

  // Edición inline de borrador en Tab 2 (Confirmación)
  let editingEntryId = $state<string | null>(null);
  let editQty = $state<string>("");
  let editLocation = $state<string>("");
  let isSavingEdit = $state(false);
  let isConfirmingSite = $state(false);

  // Visor de imagen ampliable
  let viewerOpen = $state(false);
  let viewerUrl = $state("");
  let viewerAlt = $state("");

  const session = $derived(data.selectedSession);
  const assignment = $derived(data.selectedAssignment);
  const activeRound = $derived(data.activeRound);
  const myEntries = $derived(data.myEntries || []);
  const round3Targets = $derived(data.round3Targets || []);

  const unlockStorageKey = $derived(
    session?.id ? `inv_unlocked_${session.id}_r${activeRound}` : "",
  );

  $effect(() => {
    if (typeof sessionStorage === "undefined" || !unlockStorageKey) {
      unlockedAssignmentIds = [];
      return;
    }
    try {
      const raw = sessionStorage.getItem(unlockStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      unlockedAssignmentIds = Array.isArray(parsed) ? parsed : [];
    } catch {
      unlockedAssignmentIds = [];
    }
  });

  function isAssignmentUnlocked(assign: any): boolean {
    if (!assign?.id) return false;
    if (assign.status === "confirmado") return true;
    return unlockedAssignmentIds.includes(assign.id);
  }

  function unlockAssignment(assign: any) {
    if (!assign?.id) return;
    if (!unlockedAssignmentIds.includes(assign.id)) {
      const next = [...unlockedAssignmentIds, assign.id];
      unlockedAssignmentIds = next;
      if (typeof sessionStorage !== "undefined" && unlockStorageKey) {
        try {
          sessionStorage.setItem(unlockStorageKey, JSON.stringify(next));
        } catch {}
      }
    }
  }

  $effect(() => {
    if (assignment && !isAssignmentUnlocked(assignment) && activeTab !== 0) {
      activeTab = 0;
    }
  });

  function normalizeQrCode(raw: string): string {
    return String(raw || "")
      .trim()
      .replace(/^UBIC:/i, "")
      .trim()
      .toUpperCase();
  }

  const activeSiteCode = $derived(
    String(assignment?.site?.code || "").trim().toUpperCase(),
  );
  const activeSiteName = $derived(
    String(assignment?.site?.name || assignment?.site?.code || "").trim(),
  );

  const selectedArticleLocations = $derived.by(() => {
    if (!selectedArticle) return [] as string[];
    return [
      selectedArticle.co_ubicacion,
      selectedArticle.co_ubicacion2,
      selectedArticle.co_ubicacion3,
    ]
      .map((u) => String(u || "").trim().toUpperCase())
      .filter(Boolean);
  });

  const hasCrossLocationWarning = $derived.by(() => {
    if (!selectedArticle || !activeSiteCode) return false;
    if (selectedArticleLocations.length === 0) return false;
    return !selectedArticleLocations.includes(activeSiteCode);
  });

  const allowedDecimalUnitsList = $derived(
    String(data.allowDecimalsUnits || "MTS, MTS2, KG")
      .split(",")
      .map((u) => u.trim().toUpperCase())
      .filter(Boolean),
  );

  function articleAllowsDecimals(art: any): boolean {
    const u1 = String(art?.co_uni || "")
      .trim()
      .toUpperCase();
    const u2 = String(art?.des_uni || art?.unidad || "")
      .trim()
      .toUpperCase();
    return allowedDecimalUnitsList.some(
      (a) => a && (u1 === a || u2 === a || u1.includes(a) || u2.includes(a)),
    );
  }

  function getQtyStep(art: any): number {
    return articleAllowsDecimals(art) ? 0.5 : 1;
  }

  function getArticleImageUrl(campo7: string | undefined | null): string {
    return resolveArticleImageUrl(campo7, {
      isLocalMode: data?.isLocalMode,
      supabaseUrl: data?.publicSupabaseUrl,
    });
  }

  function selectSession(sessionId: string) {
    goto(
      `/dashboard/warehouse/physical-inventory?session_id=${encodeURIComponent(sessionId)}`,
    );
  }

  function selectAssignment(assign: any) {
    if (!isAssignmentUnlocked(assign)) {
      toast.warning(
        `Ubicación ${assign?.site?.code || assign?.site?.name || ""} bloqueada. Escanea su QR físico para iniciar el conteo.`,
      );
      return;
    }
    selectedArticle = null;
    searchResults = [];
    searchTerm = "";
    activeTab = 1;
    goto(
      `/dashboard/warehouse/physical-inventory?session_id=${encodeURIComponent(data.selectedSessionId)}&assignment_id=${encodeURIComponent(assign.id)}`,
      { replaceState: true, noScroll: true },
    );
  }

  function handleLocationQrScan(rawCode: string) {
    const codeUpper = normalizeQrCode(rawCode);
    if (!codeUpper) return;

    const match = (data.assignments || []).find((a: any) => {
      const sCode = String(a?.site?.code || "").trim().toUpperCase();
      const sName = String(a?.site?.name || "").trim().toUpperCase();
      return sCode === codeUpper || sName === codeUpper;
    });

    if (!match) {
      toast.error(
        `La ubicación "${codeUpper}" no está asignada a tu grupo en la Ronda ${activeRound}.`,
      );
      return;
    }

    if (match.status === "confirmado") {
      toast.info(
        `La ubicación ${match.site?.code || match.site?.name} ya fue confirmada y cerrada.`,
      );
      selectAssignment(match);
      return;
    }

    unlockAssignment(match);
    toast.success(
      `Ubicación ${match.site?.code || match.site?.name} desbloqueada. ¡Listo para contar!`,
    );
    selectAssignment(match);
  }

  async function runBlindSearch(overrideQuery?: string) {
    const q = (overrideQuery ?? searchTerm).trim();
    if (!q || !session) return;

    // Si el usuario escaneó el QR de una ubicación en el buscador de artículos, interceptarlo para evitar mezclar artículos entre ubicaciones
    const cleanCode = normalizeQrCode(q);
    const isExplicitLocPrefix = /^UBIC:/i.test(q);
    const matchedAssign = (data.assignments || []).find((a: any) => {
      const sCode = String(a?.site?.code || "").trim().toUpperCase();
      return sCode && sCode === cleanCode;
    });
    const matchesKnownProfitLoc = (data.profitLocations || []).some((u: any) => {
      const uCode = String(u?.co_ubicacion || u?.id || "").trim().toUpperCase();
      return uCode && uCode === cleanCode;
    });

    if (isExplicitLocPrefix || matchedAssign || matchesKnownProfitLoc) {
      searchTerm = "";
      if (matchedAssign) {
        if (matchedAssign.id === assignment?.id) {
          toast.info(`Ya estás contando dentro de la ubicación ${cleanCode}.`);
        } else {
          handleLocationQrScan(cleanCode);
        }
      } else {
        toast.error(
          `Escaneaste el código de ubicación "${cleanCode}", pero esa ubicación no corresponde a tu grupo en esta ronda.`,
        );
      }
      return;
    }

    if (activeRound === 3) {
      r3Filter = q;
      const qUpper = q.toUpperCase();
      const exactTarget = round3Targets.find(
        (t: any) =>
          String(t.co_art || "")
            .trim()
            .toUpperCase() === qUpper ||
          String(t.ref || "")
            .trim()
            .toUpperCase() === qUpper,
      );
      if (exactTarget) {
        pickArticle(exactTarget);
      }
      return;
    }

    isSearching = true;
    try {
      const qs = new URLSearchParams({
        branch_id: session.branch_id,
        co_alma: session.co_alma,
        search: q,
        limit: "24",
      });
      const res = await fetch(`/api/inventory/blind-search?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json?.success) {
        toast.error(json?.message || "No se pudo buscar el artículo.");
        searchResults = [];
        return;
      }

      searchResults = json.data || [];
      if (searchResults.length === 0) {
        toast.info("No se encontraron artículos con ese criterio.");
      } else {
        const qUpper = q.toUpperCase();
        const exact = searchResults.find(
          (a: any) =>
            String(a.co_art || "")
              .trim()
              .toUpperCase() === qUpper ||
            String(a.ref || "")
              .trim()
              .toUpperCase() === qUpper,
        );
        if (exact) {
          pickArticle(exact);
        } else if (searchResults.length === 1) {
          pickArticle(searchResults[0]);
        }
      }
    } catch (err: any) {
      toast.error(err?.message || "Error buscando artículo.");
    } finally {
      isSearching = false;
    }
  }

  function pickArticle(article: any) {
    selectedArticle = article;
    countQty = activeRound === 3 ? "0" : String(getQtyStep(article));
    countNotes = "";
  }

  function startEditEntry(entry: any) {
    editingEntryId = entry.id;
    editQty = String(entry.qty ?? 0);
    editLocation = String(entry.co_ubicacion_profit || "").trim();
  }

  function cancelEditEntry() {
    editingEntryId = null;
    editQty = "";
    editLocation = "";
  }

  function formatNumber(val: any, decimals = 2) {
    return Number(val || 0).toLocaleString("de-DE", {
      minimumFractionDigits: 0,
      maximumFractionDigits: decimals,
    });
  }

  const filteredR3Targets = $derived.by(() => {
    const q = r3Filter.trim().toLowerCase();
    if (!q) return round3Targets;
    return round3Targets.filter((t: any) =>
      `${t.co_art} ${t.art_des} ${t.modelo} ${t.ref}`.toLowerCase().includes(q),
    );
  });

  const draftCount = $derived(
    myEntries.filter((e: any) => e.status === "borrador").length,
  );
  const confirmedCount = $derived(
    myEntries.filter((e: any) => e.status === "confirmado").length,
  );
  const myUniqueArticlesCount = $derived(
    new Set(
      myEntries.map((e: any) =>
        String(e.co_art || "")
          .trim()
          .toUpperCase(),
      ),
    ).size,
  );
  const myTotalUnits = $derived(
    myEntries.reduce((acc: number, e: any) => acc + Number(e.qty || 0), 0),
  );
</script>

<svelte:head>
  <title>{data.title} — GalpeApp</title>
</svelte:head>

<div class="space-y-6" in:fade={{ duration: 150 }}>
  <!-- CABECERA -->
  <PageHeader title="Toma Física de Inventario" icon={ClipboardCheck}>
    {#snippet actions()}
      {#if data.sessions && data.sessions.length > 0}
        <div class="w-full sm:w-80">
          <Combobox
            options={data.sessions.map((s: any) => ({
              value: s.id,
              label: `${s.name} — ${s.des_alma || s.co_alma}`,
            }))}
            value={data.selectedSessionId}
            placeholder="Seleccionar Jornada..."
            icon={Layers}
            portal={true}
            buttonClass="h-10"
            class="w-full"
            onchange={(val) => val && selectSession(val)}
          />
        </div>
      {/if}
    {/snippet}
  </PageHeader>

  {#if loadError}
    <ConnectionErrorCard error={loadError} />
  {:else if !session && agentWarning}
    <ConnectionErrorCard error={agentWarning} showToast={false} />
  {:else if !session}
    <div
      class="glass p-12 rounded-[36px] border border-white/5 text-center space-y-3"
    >
      <ClipboardCheck size={48} class="mx-auto text-text-muted opacity-30" />
      <h2 class="text-xl font-black text-text-base">
        Sin jornadas de inventario abiertas
      </h2>
      <p class="text-sm text-text-muted max-w-md mx-auto">
        No hay jornadas de toma física habilitadas para tus sucursales en este
        momento.
      </p>
    </div>
  {:else if data.myGroups.length === 0}
    <div
      class="glass p-12 rounded-[36px] border border-amber-500/20 text-center space-y-3"
    >
      <Users size={48} class="mx-auto text-amber-400 opacity-70" />
      <h2 class="text-xl font-black text-text-base">
        Usuario sin grupo asignado
      </h2>
      <p class="text-sm text-text-muted max-w-md mx-auto">
        Aún no has sido asignado a ningún grupo en la jornada <strong>
          {session.name}
        </strong>
        ({session.des_alma || session.co_alma}). Solicita al administrador
        asociar tu usuario a un Grupo y Sitio.
      </p>
    </div>
  {:else if !activeRound}
    <div
      class="glass p-12 rounded-[36px] border border-brand-500/20 text-center space-y-3"
    >
      <Clock size={48} class="mx-auto text-brand-400 opacity-70" />
      <h2 class="text-xl font-black text-text-base">Jornada en preparación</h2>
      <p class="text-sm text-text-muted max-w-md mx-auto">
        La jornada <strong>{session.name}</strong> está abierta, esperando que el
        supervisor active la Ronda 1, Ronda 2 o Ronda 3.
      </p>
    </div>
  {:else}
    <!-- NAVEGACIÓN POR PESTAÑAS (MISMO ESTILO QUE PEDIDOS) -->
    <div
      class="glass p-2 rounded-3xl border border-white/5 grid grid-cols-3 gap-2"
    >
      <button
        type="button"
        onclick={() => (activeTab = 0)}
        class="h-12 rounded-2xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer {activeTab ===
        0
          ? 'bg-brand-600 text-white shadow-lg shadow-brand-500/20'
          : 'text-text-muted hover:text-text-base hover:bg-surface-soft'}"
      >
        <MapPin size={16} />
        <span class="hidden sm:inline">1. Ubicación y Grupo</span>
        <span class="sm:hidden">1. Ubicación</span>
      </button>

      <button
        type="button"
        disabled={!assignment || !isAssignmentUnlocked(assignment)}
        onclick={() =>
          assignment && isAssignmentUnlocked(assignment) && (activeTab = 1)}
        class="h-12 rounded-2xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-40 {activeTab ===
        1
          ? 'bg-brand-600 text-white shadow-lg shadow-brand-500/20'
          : 'text-text-muted hover:text-text-base hover:bg-surface-soft'}"
      >
        <Search size={16} />
        <span class="hidden sm:inline">2. Conteo de Artículos</span>
        <span class="sm:hidden">2. Contar</span>
      </button>

      <button
        type="button"
        disabled={!assignment || !isAssignmentUnlocked(assignment)}
        onclick={() =>
          assignment && isAssignmentUnlocked(assignment) && (activeTab = 2)}
        class="h-12 rounded-2xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-40 {activeTab ===
        2
          ? 'bg-brand-600 text-white shadow-lg shadow-brand-500/20'
          : 'text-text-muted hover:text-text-base hover:bg-surface-soft'}"
      >
        <ShieldCheck size={16} />
        <span class="hidden sm:inline">
          3. Confirmación ({myEntries.length})
        </span>
        <span class="sm:hidden">3. Confirmar ({myEntries.length})</span>
      </button>
    </div>

    <!-- TAB 0: MI ASIGNACIÓN (SITIO, GRUPO Y ALMACÉN) -->
    {#if activeTab === 0}
      <div class="space-y-6" in:fade={{ duration: 120 }}>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div class="glass p-5 rounded-3xl border border-white/5 space-y-1">
            <span
              class="text-[10px] font-black uppercase tracking-widest text-text-muted"
            >
              Sucursal / Almacén
            </span>
            <p class="text-base font-black text-text-base">
              {session.branch_name}
            </p>
            <p class="text-xs font-bold text-brand-400">
              {session.des_alma || session.co_alma} ({session.co_alma})
            </p>
          </div>
          <div class="glass p-5 rounded-3xl border border-white/5 space-y-1">
            <span
              class="text-[10px] font-black uppercase tracking-widest text-text-muted"
            >
              Ronda Activa
            </span>
            <p class="text-lg font-black text-amber-400">
              {activeRound === 1
                ? "1er Conteo"
                : activeRound === 2
                  ? "2do Conteo (Intercambio)"
                  : "3er Conteo (Desempate)"}
            </p>
            <p class="text-xs text-text-muted">Conteo físico a ciegas</p>
          </div>
          <div class="glass p-5 rounded-3xl border border-white/5 space-y-1">
            <span
              class="text-[10px] font-black uppercase tracking-widest text-text-muted"
            >
              Mi(s) Grupo(s)
            </span>
            <p class="text-base font-black text-emerald-400">
              {data.myGroups.map((g: any) => g.name).join(", ")}
            </p>
            <p class="text-xs text-text-muted">
              Acumulación multi-usuario activa
            </p>
          </div>
        </div>

        <div class="glass p-6 rounded-[32px] border border-white/5 space-y-5">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 class="text-lg font-black text-text-base flex items-center gap-2">
                <MapPin size={20} class="text-brand-500" />
                Ubicaciones Asignadas para Contar (Ronda {activeRound})
              </h2>
              <p class="text-xs text-text-muted mt-0.5">
                Las ubicaciones pendientes permanecen bloqueadas. Escanea el QR físico de la ubicación para desbloquearla e iniciar el conteo.
              </p>
            </div>

            {#if data.assignments.length > 0}
              <div class="flex items-center gap-2 self-start sm:self-auto">
                <span class="text-xs font-black text-brand-400 uppercase tracking-wider inline-flex items-center gap-1.5">
                  <QrCode size={15} />
                  Desbloquear Ubicación
                </span>
                <BarcodeScanner onScan={(code) => handleLocationQrScan(code)} />
              </div>
            {/if}
          </div>

          {#if data.assignments.length === 0}
            <div class="py-10 text-center space-y-2 text-text-muted">
              <AlertCircle size={32} class="mx-auto opacity-40" />
              <p class="text-sm font-bold">
                Tu grupo no tiene ubicaciones asignadas en la Ronda {activeRound}.
              </p>
            </div>
          {:else}
            <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {#each data.assignments as assign}
                {@const isSelected = assignment?.id === assign.id}
                {@const isDone = assign.status === "confirmado"}
                {@const unlocked = isAssignmentUnlocked(assign)}
                <button
                  type="button"
                  onclick={() => selectAssignment(assign)}
                  class="text-left p-5 rounded-3xl border transition-all cursor-pointer group {isSelected && unlocked
                    ? 'bg-brand-500/15 border-brand-500/50 shadow-lg shadow-brand-500/10'
                    : unlocked
                      ? 'bg-surface-soft/50 border-border-subtle hover:border-brand-500/30 hover:bg-surface-soft'
                      : 'bg-surface-base/60 border-amber-500/20 hover:border-amber-500/40'}"
                >
                  <div class="flex items-start justify-between gap-2">
                    <div>
                      <span
                        class="text-[10px] font-black uppercase tracking-widest text-brand-400 block"
                      >
                        {assign.group?.name || "Grupo"} · {assign.site?.code}
                      </span>
                      <h3 class="text-lg font-black text-text-base mt-0.5">
                        {assign.site?.name}
                      </h3>
                    </div>
                    <span
                      class="px-2.5 py-1 rounded-xl text-[10px] font-black uppercase border inline-flex items-center gap-1 {isDone
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                        : unlocked
                          ? 'bg-blue-500/10 border-blue-500/30 text-blue-400'
                          : 'bg-amber-500/10 border-amber-500/30 text-amber-400'}"
                    >
                      {#if isDone}
                        Confirmado
                      {:else if unlocked}
                        <Unlock size={11} />
                        Desbloqueada
                      {:else}
                        <Lock size={11} />
                        Bloqueada
                      {/if}
                    </span>
                  </div>

                  <div
                    class="mt-4 pt-3 border-t border-border-subtle/40 flex items-center justify-between text-xs font-bold {unlocked ? 'text-brand-400' : 'text-amber-400'}"
                  >
                    <span>
                      {isDone
                        ? "Ver registros confirmados"
                        : unlocked
                          ? "Entrar a contar esta ubicación"
                          : "Escanea el QR físico para desbloquear"}
                    </span>
                    {#if unlocked}
                      <ChevronRight
                        size={16}
                        class="group-hover:translate-x-1 transition-transform"
                      />
                    {:else}
                      <QrCode size={16} />
                    {/if}
                  </div>
                </button>
              {/each}
            </div>
          {/if}
        </div>
      </div>

      <!-- TAB 1: CONTEO DE ARTÍCULOS (A CIEGAS) -->
    {:else if activeTab === 1 && assignment && isAssignmentUnlocked(assignment)}
      <div class="space-y-6" in:fade={{ duration: 120 }}>
        <!-- BANNER CONTEXTO ACTIVO (STICKY) -->
        <div
          class="sticky top-2 z-20 glass px-5 py-3.5 rounded-3xl border border-brand-500/30 shadow-xl flex flex-wrap items-center justify-between gap-3 backdrop-blur-xl"
        >
          <div class="flex flex-wrap items-center gap-3 text-xs">
            <span
              class="px-3 py-1.5 rounded-xl bg-brand-600 text-white font-black uppercase tracking-wider inline-flex items-center gap-1.5"
            >
              <MapPin size={14} />
              CONTANDO EN: {activeSiteCode}
            </span>
            <span class="font-black text-sm text-text-base">
              {activeSiteName}
            </span>
            <span class="text-text-muted">|</span>
            <span class="font-bold text-text-muted">
              Ronda <strong class="text-amber-400">{activeRound}</strong> · {assignment.group?.name}
            </span>
          </div>

          <div class="flex items-center gap-2">
            <button
              type="button"
              onclick={() => (activeTab = 0)}
              class="h-10 px-3.5 rounded-xl bg-surface-soft hover:bg-surface-strong text-text-base border border-border-subtle font-black text-xs uppercase cursor-pointer"
            >
              Cambiar
            </button>
            <button
              type="button"
              onclick={() => (activeTab = 2)}
              class="h-10 px-4 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 font-black text-xs uppercase flex items-center gap-2 cursor-pointer"
            >
              <ShieldCheck size={15} />
              Confirmar ({myEntries.length})
            </button>
          </div>
        </div>

        {#if assignment.status === "confirmado"}
          <div
            class="glass p-6 rounded-3xl border border-emerald-500/30 bg-emerald-500/5 text-center space-y-2"
          >
            <CheckCircle2 size={32} class="mx-auto text-emerald-400" />
            <h3 class="text-base font-black text-emerald-400">
              Sitio Confirmado y Cerrado
            </h3>
            <p class="text-xs text-text-muted">
              Este sitio ya fue cerrado para la Ronda {activeRound}. Puedes
              revisar tus registros en la pestaña de Confirmación.
            </p>
          </div>
        {:else}
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <!-- COLUMNA IZQUIERDA: BUSCADOR + QR O COLA RONDA 3 -->
            <div class="lg:col-span-6 space-y-4">
              <div
                class="glass p-5 rounded-3xl border border-white/5 space-y-4"
              >
                <div class="flex items-center gap-2">
                  <SearchBar
                    class="flex-1"
                    bind:value={searchTerm}
                    oninput={() => {
                      if (activeRound === 3) r3Filter = searchTerm;
                    }}
                    onclear={() => {
                      if (activeRound === 3) {
                        r3Filter = "";
                      } else {
                        searchResults = [];
                      }
                    }}
                    placeholder={activeRound === 3
                      ? "Filtrar artículos con diferencia en este sitio..."
                      : "Escanear QR o buscar por código, descripción, modelo o ref..."}
                    {isSearching}
                    onsubmit={() => runBlindSearch()}
                  />

                  <BarcodeScanner
                    onScan={(code) => {
                      searchTerm = code;
                      runBlindSearch(code);
                    }}
                  />
                </div>

                {#if activeRound === 3}
                  <div class="space-y-2">
                    <div
                      class="flex items-center justify-between text-[11px] font-black uppercase tracking-wider text-text-muted px-1"
                    >
                      <span>
                        Cola de Desempate ({filteredR3Targets.length})
                      </span>
                      <span class="text-amber-400">
                        A ciegas (permite 0 si no existe)
                      </span>
                    </div>

                    {#if filteredR3Targets.length === 0}
                      <div
                        class="py-10 text-center text-xs text-text-muted border border-border-subtle rounded-2xl"
                      >
                        No hay artículos pendientes de 3er conteo en este sitio.
                      </div>
                    {:else}
                      <div class="max-h-[420px] overflow-y-auto space-y-2 pr-1">
                        {#each filteredR3Targets as t}
                          {@const isCurrent =
                            selectedArticle?.co_art === t.co_art}
                          <button
                            type="button"
                            onclick={() => pickArticle(t)}
                            class="w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 {isCurrent
                              ? 'bg-brand-500/15 border-brand-500/50'
                              : 'bg-surface-base/60 border-border-subtle hover:border-brand-500/30'}"
                          >
                            <div class="min-w-0">
                              <div class="flex items-center gap-2">
                                <span
                                  class="font-mono text-xs font-black text-brand-400"
                                >
                                  {t.co_art}
                                </span>
                                {#if t.ref}
                                  <span
                                    class="text-[10px] font-mono text-text-muted"
                                  >
                                    Ref: {t.ref}
                                  </span>
                                {/if}
                              </div>
                              <p
                                class="text-xs font-bold text-text-base truncate mt-0.5"
                              >
                                {t.art_des}
                              </p>
                            </div>
                            <span
                              class="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase shrink-0 {t.counted_by_me ||
                              t.status === 'contado'
                                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'}"
                            >
                              {t.counted_by_me || t.status === "contado"
                                ? "Contado"
                                : "Pendiente"}
                            </span>
                          </button>
                        {/each}
                      </div>
                    {/if}
                  </div>
                {:else}
                  <!-- RESULTADOS DE BÚSQUEDA RONDA 1 / 2 -->
                  {#if searchResults.length > 0}
                    <div class="space-y-2 max-h-[430px] overflow-y-auto pr-1">
                      {#each searchResults as art}
                        {@const isCurrent =
                          selectedArticle?.co_art === art.co_art}
                        {@const imgUrl = getArticleImageUrl(art.campo7)}
                        <button
                          type="button"
                          onclick={() => pickArticle(art)}
                          class="w-full text-left p-3 rounded-2xl border transition-all cursor-pointer flex items-center gap-3 {isCurrent
                            ? 'bg-brand-500/15 border-brand-500/50'
                            : 'bg-surface-base/60 border-border-subtle hover:border-brand-500/30'}"
                        >
                          <div
                            class="h-12 w-12 rounded-xl bg-surface-soft border border-border-subtle flex items-center justify-center shrink-0 overflow-hidden"
                          >
                            {#if imgUrl}
                              <img
                                src={imgUrl}
                                alt={art.art_des}
                                class="w-full h-full object-contain p-1"
                              />
                            {:else}
                              <Package
                                size={20}
                                class="text-text-muted opacity-40"
                              />
                            {/if}
                          </div>
                          <div class="min-w-0 flex-1">
                            <div class="flex flex-wrap items-center gap-2">
                              <span
                                class="font-mono text-xs font-black text-brand-400"
                              >
                                {art.co_art}
                              </span>
                              {#if art.modelo}
                                <span
                                  class="text-[10px] px-1.5 py-0.5 rounded bg-surface-soft text-text-muted font-bold"
                                >
                                  Mod: {art.modelo}
                                </span>
                              {/if}
                              {#if art.ref}
                                <span
                                  class="text-[10px] font-mono text-text-muted"
                                >
                                  Ref: {art.ref}
                                </span>
                              {/if}
                            </div>
                            <p
                              class="text-xs font-bold text-text-base line-clamp-2 mt-0.5"
                            >
                              {art.art_des}
                            </p>
                          </div>
                          <span
                            class="text-[10px] font-black uppercase text-brand-400 shrink-0"
                          >
                            {art.des_uni || art.co_uni}
                          </span>
                        </button>
                      {/each}
                    </div>
                  {:else}
                    <div
                      class="py-12 text-center space-y-2 text-text-muted border border-dashed border-border-subtle rounded-2xl"
                    >
                      <Search size={28} class="mx-auto opacity-30" />
                      <p class="text-xs font-bold">
                        Escanea el código QR o busca por código / descripción
                        para comenzar a contar.
                      </p>
                    </div>
                  {/if}
                {/if}
              </div>
            </div>

            <!-- COLUMNA DERECHA: FICHA DEL ARTÍCULO SELECCIONADO + UBICACIÓN + CANTIDAD A CIEGAS -->
            <div class="lg:col-span-6">
              {#if selectedArticle}
                {@const artImg = getArticleImageUrl(selectedArticle.campo7)}
                {@const qtyStep = getQtyStep(selectedArticle)}
                <div
                  class="glass p-6 rounded-[32px] border border-brand-500/30 space-y-5 shadow-2xl"
                >
                  <!-- FICHA ARTÍCULO -->
                  <div
                    class="flex flex-col sm:flex-row gap-4 items-center sm:items-start"
                  >
                    <div
                      class="h-28 w-28 rounded-2xl bg-surface-soft border border-border-subtle flex items-center justify-center shrink-0 overflow-hidden"
                    >
                      {#if artImg}
                        <button
                          type="button"
                          onclick={() => {
                            viewerUrl = artImg;
                            viewerAlt = selectedArticle.art_des;
                            viewerOpen = true;
                          }}
                          class="w-full h-full cursor-zoom-in p-1"
                        >
                          <img
                            src={artImg}
                            alt={selectedArticle.art_des}
                            class="w-full h-full object-contain"
                          />
                        </button>
                      {:else}
                        <Package size={40} class="text-text-muted opacity-30" />
                      {/if}
                    </div>

                    <div
                      class="flex-1 min-w-0 space-y-2 text-center sm:text-left"
                    >
                      <div
                        class="flex flex-wrap items-center justify-center sm:justify-start gap-2"
                      >
                        <span
                          class="px-2.5 py-1 rounded-lg bg-brand-500/15 border border-brand-500/30 font-mono text-xs font-black text-brand-400"
                        >
                          {selectedArticle.co_art}
                        </span>
                        <span
                          class="px-2.5 py-1 rounded-lg bg-surface-soft border border-border-subtle text-xs font-black uppercase text-text-base"
                        >
                          {selectedArticle.des_uni || selectedArticle.co_uni}
                        </span>
                      </div>

                      <h3
                        class="text-base font-black text-text-base leading-snug"
                      >
                        {selectedArticle.art_des}
                      </h3>

                      <div
                        class="flex flex-wrap items-center justify-center sm:justify-start gap-3 text-xs text-text-muted"
                      >
                        <span>
                          Modelo: <strong class="text-text-base font-mono">
                            {selectedArticle.modelo || "---"}
                          </strong>
                        </span>
                        <span>
                          Referencia: <strong class="text-text-base font-mono">
                            {selectedArticle.ref || "---"}
                          </strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  <!-- FORMULARIO DE CONTEO A CIEGAS -->
                  <form
                    method="POST"
                    action="?/addEntry"
                    use:enhance={() => {
                      isSubmittingEntry = true;
                      return async ({ result }) => {
                        isSubmittingEntry = false;
                        if (result.type === "success") {
                          toast.success(
                            (result.data as any)?.message ||
                              "Conteo registrado.",
                          );
                          selectedArticle = null;
                          searchTerm = "";
                          searchResults = [];
                          countNotes = "";
                          countQty = activeRound === 3 ? "0" : "1";
                          await invalidateAll();
                        } else if (result.type === "failure") {
                          toast.error(
                            (result.data as any)?.message ||
                              "No se pudo registrar el conteo.",
                          );
                        } else {
                          toast.error("Error al registrar el conteo.");
                        }
                      };
                    }}
                    class="space-y-4 pt-2 border-t border-border-subtle/50"
                  >
                    <input
                      type="hidden"
                      name="assignment_id"
                      value={assignment.id}
                    />
                    <input
                      type="hidden"
                      name="co_art"
                      value={selectedArticle.co_art}
                    />
                    <input
                      type="hidden"
                      name="art_des"
                      value={selectedArticle.art_des}
                    />
                    <input
                      type="hidden"
                      name="modelo"
                      value={selectedArticle.modelo || ""}
                    />
                    <input
                      type="hidden"
                      name="ref"
                      value={selectedArticle.ref || ""}
                    />
                    <input
                      type="hidden"
                      name="co_uni"
                      value={selectedArticle.co_uni || "UND"}
                    />
                    <input
                      type="hidden"
                      name="des_uni"
                      value={selectedArticle.des_uni ||
                        selectedArticle.co_uni ||
                        "UND"}
                    />
                    <input
                      type="hidden"
                      name="campo7"
                      value={selectedArticle.campo7 || ""}
                    />
                    <input
                      type="hidden"
                      name="co_ubicacion_profit"
                      value={activeSiteCode}
                    />
                    <input
                      type="hidden"
                      name="des_ubicacion_profit"
                      value={activeSiteName}
                    />

                    <!-- UBICACIÓN ASOCIADA AUTOMÁTICAMENTE -->
                    <div class="p-3 rounded-2xl bg-brand-500/10 border border-brand-500/20 flex items-center justify-between gap-2 text-xs">
                      <span class="font-bold text-text-muted flex items-center gap-1.5">
                        <MapPin size={14} class="text-brand-400" />
                        Ubicación de registro:
                      </span>
                      <span class="font-mono font-black text-brand-400">
                        {activeSiteCode} · {activeSiteName}
                      </span>
                    </div>

                    {#if hasCrossLocationWarning}
                      <div class="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-start gap-2.5 text-xs">
                        <AlertTriangle size={18} class="text-amber-500 shrink-0 mt-0.5" />
                        <div class="space-y-0.5">
                          <p class="font-black text-amber-500 uppercase text-[11px]">
                            ¡Verifica la ubicación física!
                          </p>
                          <p class="text-text-base leading-snug">
                            En Profit este artículo figura en <strong class="font-mono">{selectedArticleLocations.join(", ")}</strong>, pero estás contando en <strong class="font-mono">{activeSiteCode}</strong>. Si está físicamente aquí, puedes registrarlo y se propondrá la nueva ubicación.
                          </p>
                        </div>
                      </div>
                    {/if}

                    <!-- CANTIDAD CONTADA -->
                    <div class="space-y-1.5">
                      <label
                        for="count-qty-input"
                        class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1"
                      >
                        Cantidad Contada ({selectedArticle.des_uni ||
                          selectedArticle.co_uni}) *
                      </label>
                      <div class="flex items-center gap-2">
                        <button
                          type="button"
                          onclick={() => {
                            const cur = Number(countQty || 0);
                            const minV = activeRound === 3 ? 0 : qtyStep;
                            const next =
                              Math.round((cur - qtyStep) * 100) / 100;
                            countQty = String(Math.max(minV, next));
                          }}
                          class="h-14 w-14 rounded-2xl bg-surface-soft hover:bg-surface-strong border border-border-subtle flex items-center justify-center cursor-pointer"
                        >
                          <Minus size={18} />
                        </button>
                        <input
                          id="count-qty-input"
                          name="qty"
                          type="number"
                          min={activeRound === 3 ? "0" : String(qtyStep)}
                          step={String(qtyStep)}
                          bind:value={countQty}
                          required
                          class="flex-1 h-14 bg-surface-base border border-border-bold rounded-2xl text-center text-2xl font-black font-mono text-text-base focus:outline-none focus:border-brand-500"
                        />
                        <button
                          type="button"
                          onclick={() => {
                            const cur = Number(countQty || 0);
                            const next =
                              Math.round((cur + qtyStep) * 100) / 100;
                            countQty = String(next);
                          }}
                          class="h-14 w-14 rounded-2xl bg-surface-soft hover:bg-surface-strong border border-border-subtle flex items-center justify-center cursor-pointer"
                        >
                          <Plus size={18} />
                        </button>
                      </div>
                    </div>

                    <div class="space-y-1.5">
                      <label
                        for="count-notes"
                        class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-1"
                      >
                        Observación (opcional)
                      </label>
                      <input
                        id="count-notes"
                        name="notes"
                        type="text"
                        bind:value={countNotes}
                        placeholder="Ej: caja abierta, empaque dañado..."
                        class="w-full h-11 px-4 rounded-2xl bg-surface-base border border-border-subtle text-xs font-semibold text-text-base focus:outline-none focus:border-brand-500"
                      />
                    </div>

                    <div class="flex gap-3 pt-2">
                      <button
                        type="button"
                        onclick={() => (selectedArticle = null)}
                        class="h-14 px-5 rounded-2xl bg-surface-soft hover:bg-surface-strong text-text-muted font-bold text-xs uppercase cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmittingEntry}
                        class="flex-1 h-14 rounded-2xl bg-brand-600 hover:bg-brand-500 text-white font-black text-sm uppercase flex items-center justify-center gap-2 shadow-xl shadow-brand-500/20 cursor-pointer disabled:opacity-50"
                      >
                        {#if isSubmittingEntry}
                          <Loader2 size={18} class="animate-spin" />
                          Guardando...
                        {:else}
                          <Check size={18} />
                          Agregar al Conteo
                        {/if}
                      </button>
                    </div>
                  </form>
                </div>
              {:else}
                <div
                  class="glass p-12 rounded-[32px] border border-white/5 text-center space-y-3"
                >
                  <Box size={44} class="mx-auto text-brand-400 opacity-30" />
                  <h3 class="text-base font-black text-text-base">
                    Selecciona o escanea un artículo
                  </h3>
                  <p class="text-xs text-text-muted max-w-sm mx-auto">
                    Al seleccionar un artículo verás su ficha completa y podrás
                    indicar la ubicación de Profit y la cantidad contada en este
                    sitio.
                  </p>
                </div>
              {/if}
            </div>
          </div>
        {/if}
      </div>

      <!-- TAB 2: CONFIRMACIÓN Y REVISIÓN -->
    {:else if activeTab === 2 && assignment}
      <div class="space-y-6" in:fade={{ duration: 120 }}>
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div class="glass p-5 rounded-3xl border border-white/5">
            <span
              class="text-[10px] font-black uppercase tracking-widest text-text-muted"
            >
              Mis Registros
            </span>
            <div class="text-2xl font-black text-text-base mt-1">
              {myEntries.length}
            </div>
          </div>
          <div class="glass p-5 rounded-3xl border border-white/5">
            <span
              class="text-[10px] font-black uppercase tracking-widest text-text-muted"
            >
              Artículos Distintos
            </span>
            <div class="text-2xl font-black text-brand-400 mt-1">
              {myUniqueArticlesCount}
            </div>
          </div>
          <div class="glass p-5 rounded-3xl border border-white/5">
            <span
              class="text-[10px] font-black uppercase tracking-widest text-text-muted"
            >
              En Borrador
            </span>
            <div class="text-2xl font-black text-amber-400 mt-1">
              {draftCount}
            </div>
          </div>
          <div class="glass p-5 rounded-3xl border border-white/5">
            <span
              class="text-[10px] font-black uppercase tracking-widest text-text-muted"
            >
              Unidades Mías
            </span>
            <div class="text-2xl font-black text-emerald-400 mt-1">
              {formatNumber(myTotalUnits)}
            </div>
          </div>
        </div>

        <div
          class="glass rounded-[32px] border border-white/5 overflow-hidden shadow-2xl"
        >
          <div
            class="p-5 border-b border-border-subtle flex flex-wrap items-center justify-between gap-4"
          >
            <div>
              <h2 class="text-lg font-black text-text-base">
                Artículos Contados — {assignment.site?.name} (Ronda {activeRound})
              </h2>
              <p class="text-xs text-text-muted">
                Revisa tus registros y ubicaciones indicadas antes de confirmar.
                Borradores: {draftCount} · Confirmados: {confirmedCount}.
              </p>
            </div>

            {#if assignment.status !== "confirmado"}
              <div class="flex flex-wrap items-center gap-2">
                {#if draftCount > 0}
                  <form
                    method="POST"
                    action="?/confirmSiteEntries"
                    use:enhance={() => {
                      isConfirmingSite = true;
                      return async ({ result }) => {
                        isConfirmingSite = false;
                        if (result.type === "success") {
                          toast.success(
                            (result.data as any)?.message ||
                              "Conteos confirmados.",
                          );
                          await invalidateAll();
                        } else if (result.type === "failure") {
                          toast.error(
                            (result.data as any)?.message ||
                              "Error al confirmar.",
                          );
                        }
                      };
                    }}
                  >
                    <input
                      type="hidden"
                      name="assignment_id"
                      value={assignment.id}
                    />
                    <input type="hidden" name="close_site" value="false" />
                    <button
                      type="submit"
                      disabled={isConfirmingSite}
                      class="h-11 px-5 rounded-2xl bg-brand-600 hover:bg-brand-500 text-white font-black text-xs uppercase flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Check size={16} />
                      Confirmar Mis Registros
                    </button>
                  </form>
                {/if}

                <form
                  method="POST"
                  action="?/confirmSiteEntries"
                  use:enhance={() => {
                    isConfirmingSite = true;
                    return async ({ result }) => {
                      isConfirmingSite = false;
                      if (result.type === "success") {
                        toast.success(
                          (result.data as any)?.message || "Sitio finalizado.",
                        );
                        await invalidateAll();
                      } else if (result.type === "failure") {
                        toast.error(
                          (result.data as any)?.message ||
                            "Error cerrando sitio.",
                        );
                      }
                    };
                  }}
                >
                  <input
                    type="hidden"
                    name="assignment_id"
                    value={assignment.id}
                  />
                  <input type="hidden" name="close_site" value="true" />
                  <button
                    type="submit"
                    disabled={isConfirmingSite}
                    class="h-11 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 size={16} />
                    Confirmar y Finalizar Sitio
                  </button>
                </form>
              </div>
            {/if}
          </div>

          {#if myEntries.length === 0}
            <div class="p-12 text-center text-sm text-text-muted">
              Aún no has registrado artículos en este sitio. Ve a la pestaña <strong>
                2. Conteo de Artículos
              </strong>.
            </div>
          {:else}
            <div class="overflow-x-auto">
              <table class="w-full text-left border-collapse">
                <thead>
                  <tr
                    class="bg-surface-soft/50 border-b border-border-subtle text-[10px] font-black uppercase tracking-wider text-text-muted"
                  >
                    <th class="px-5 py-4">Hora</th>
                    <th class="px-5 py-4">Código</th>
                    <th class="px-5 py-4">Artículo</th>
                    <th class="px-5 py-4">Ubicación Profit</th>
                    <th class="px-5 py-4 text-right">Cantidad</th>
                    <th class="px-5 py-4 text-center">Estado</th>
                    <th class="px-5 py-4 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody
                  class="divide-y divide-border-subtle/40 text-xs font-semibold"
                >
                  {#each myEntries as entry}
                    {@const isEditing = editingEntryId === entry.id}
                    <tr class="hover:bg-surface-soft/30">
                      <td
                        class="px-5 py-3.5 font-mono text-text-muted whitespace-nowrap"
                      >
                        {dayjs(entry.created_at).format("DD/MM hh:mm A")}
                      </td>
                      <td
                        class="px-5 py-3.5 font-mono font-black text-brand-400 whitespace-nowrap"
                      >
                        {entry.co_art}
                      </td>
                      <td class="px-5 py-3.5 text-text-base">
                        <div class="font-bold">{entry.art_des}</div>
                        {#if entry.notes}
                          <div class="text-[10px] text-text-muted italic">
                            {entry.notes}
                          </div>
                        {/if}
                      </td>
                      <td class="px-5 py-3.5">
                        <span class="px-2.5 py-1 rounded-lg bg-surface-soft border border-border-subtle font-mono text-xs font-bold text-text-base">
                          {entry.co_ubicacion_profit || activeSiteCode || "Sin asignar"}
                        </span>
                      </td>
                      <td class="px-5 py-3.5 text-right whitespace-nowrap">
                        {#if isEditing}
                          {@const editStep = getQtyStep(entry)}
                          <input
                            type="number"
                            min={activeRound === 3 ? "0" : String(editStep)}
                            step={String(editStep)}
                            bind:value={editQty}
                            class="w-24 h-9 px-2 rounded-xl bg-surface-base border border-brand-500 text-right font-mono font-black text-xs text-text-base"
                          />
                        {:else}
                          <span
                            class="font-mono font-black text-sm text-text-base"
                          >
                            {formatNumber(entry.qty)}
                          </span>
                          <span
                            class="text-[10px] uppercase text-text-muted ml-1"
                          >
                            {entry.des_uni || entry.co_uni}
                          </span>
                        {/if}
                      </td>
                      <td class="px-5 py-3.5 text-center">
                        <span
                          class="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border {entry.status ===
                          'confirmado'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                            : 'bg-amber-500/10 border-amber-500/30 text-amber-400'}"
                        >
                          {entry.status === "confirmado"
                            ? "Confirmado"
                            : "Borrador"}
                        </span>
                      </td>
                      <td class="px-5 py-3.5 text-right whitespace-nowrap">
                        {#if entry.status === "borrador" && assignment.status !== "confirmado"}
                          {#if isEditing}
                            <div class="inline-flex items-center gap-1.5">
                              <form
                                method="POST"
                                action="?/updateEntry"
                                use:enhance={() => {
                                  isSavingEdit = true;
                                  return async ({ result }) => {
                                    isSavingEdit = false;
                                    if (result.type === "success") {
                                      toast.success("Registro actualizado.");
                                      cancelEditEntry();
                                      await invalidateAll();
                                    } else if (result.type === "failure") {
                                      toast.error(
                                        (result.data as any)?.message ||
                                          "Error guardando.",
                                      );
                                    } else if (result.type === "error") {
                                      toast.error(
                                        (result.error as any)?.message ||
                                          "Error al procesar la operación.",
                                      );
                                    }
                                  };
                                }}
                              >
                                <input
                                  type="hidden"
                                  name="entry_id"
                                  value={entry.id}
                                />
                                <input
                                  type="hidden"
                                  name="qty"
                                  value={editQty}
                                />
                                <input
                                  type="hidden"
                                  name="co_ubicacion_profit"
                                  value={entry.co_ubicacion_profit || activeSiteCode}
                                />
                                <input
                                  type="hidden"
                                  name="des_ubicacion_profit"
                                  value={entry.des_ubicacion_profit || activeSiteName}
                                />
                                <button
                                  type="submit"
                                  disabled={isSavingEdit}
                                  class="p-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                                  title="Guardar cambios"
                                >
                                  <Save size={15} />
                                </button>
                              </form>
                              <button
                                type="button"
                                onclick={cancelEditEntry}
                                class="p-2 rounded-xl bg-surface-soft text-text-muted hover:text-text-base cursor-pointer"
                                title="Cancelar"
                              >
                                <X size={15} />
                              </button>
                            </div>
                          {:else}
                            <div class="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onclick={() => startEditEntry(entry)}
                                class="p-2 rounded-xl bg-surface-soft hover:bg-amber-500/15 text-text-muted hover:text-amber-400 border border-border-subtle cursor-pointer"
                                title="Editar cantidad o ubicación"
                              >
                                <Pencil size={15} />
                              </button>
                              <form
                                method="POST"
                                action="?/deleteEntry"
                                use:enhance={() => {
                                  return async ({ result }) => {
                                    if (result.type === "success") {
                                      toast.success("Registro eliminado.");
                                      await invalidateAll();
                                    } else if (result.type === "failure") {
                                      toast.error(
                                        (result.data as any)?.message ||
                                          "No se pudo eliminar.",
                                      );
                                    } else if (result.type === "error") {
                                      toast.error(
                                        (result.error as any)?.message ||
                                          "Error al procesar la operación.",
                                      );
                                    }
                                  };
                                }}
                              >
                                <input
                                  type="hidden"
                                  name="entry_id"
                                  value={entry.id}
                                />
                                <button
                                  type="submit"
                                  class="p-2 rounded-xl bg-surface-soft hover:bg-red-500/15 text-text-muted hover:text-red-400 border border-border-subtle cursor-pointer"
                                  title="Eliminar registro"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </form>
                            </div>
                          {/if}
                        {:else}
                          <span class="text-[10px] text-text-muted">—</span>
                        {/if}
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>
      </div>
    {/if}
  {/if}
</div>

<ImageViewer
  bind:isOpen={viewerOpen}
  imageUrl={viewerUrl}
  altText={viewerAlt}
/>
