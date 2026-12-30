<script lang="ts">
  import { enhance } from "$app/forms";
  import { goto, invalidateAll } from "$app/navigation";
  import { fade } from "svelte/transition";
  import { toast } from "svelte-sonner";
  import dayjs from "dayjs";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import SearchBar from "$lib/components/ui/SearchBar.svelte";
  import BarcodeScanner from "$lib/components/ui/BarcodeScanner.svelte";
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
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    ChevronUp,
    ShieldCheck,
    Layers,
    Save,
    X,
    QrCode,
    CheckSquare,
    Square,
    RefreshCw,
    Pencil,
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
  let refreshSnapshotModalOpen = $state(false);
  let refreshSnapshotScope = $state<"all" | "uncounted_only">("all");
  let isRefreshingSnapshot = $state(false);
  let editingSessionName = $state(false);
  let editSessionNameVal = $state("");
  let isSavingSessionName = $state(false);
  let editingGroupId = $state("");
  let editGroupName = $state("");
  let editGroupDesc = $state("");
  let editGroupR3 = $state(false);
  let addGuestNameByGroup = $state<Record<string, string>>({});
  let newBranchId = $state(data.selectedBranchId || "");
  let newCoAlma = $state(data.warehouses?.[0]?.co_alma || "");
  let newName = $state(`Inventario Anual ${dayjs().format("YYYY")}`);
  let newNotes = $state("");
  let isCreatingSession = $state(false);
  let modalWarehouses = $state<any[]>(data.warehouses || []);
  let loadingModalWarehouses = $state(false);

  // Tab 0 forms
  let newGroupName = $state("");
  let newGroupDesc = $state("");
  let newGroupIsR3 = $state(false);
  let addMemberUserByGroup = $state<Record<string, string>>({});

  // Tab 1 assignments & Profit locations association
  let r3GroupId = $state("");
  let pendingAssignGroup = $state<Record<string, string>>({});
  let assignLocSearch = $state("");
  let assignLocScope = $state<"warehouse" | "all">("warehouse");
  let selectedBulkLocCodes = $state<string[]>([]);
  let bulkAssignGroupId = $state("");
  let isBulkAssigning = $state(false);

  // Tab 2 reports & filters
  let reportMode = $state<"full" | "r1_vs_sys" | "r1_r2_vs_sys">("full");
  let filterMode = $state<string>("all");
  let reportSearch = $state("");
  let reportLinea = $state("");
  let reportSublinea = $state("");
  let reportCategoria = $state("");
  let reportUbicacion = $state("");
  let reportGroupId = $state("");
  let reportPage = $state(1);
  let reportPageSizeStr = $state("50");
  const reportPageSize = $derived(
    Math.max(1, parseInt(reportPageSizeStr, 10) || 50),
  );
  const pageSizeOptions = [
    { value: "25", label: "25 por página" },
    { value: "50", label: "50 por página" },
    { value: "100", label: "100 por página" },
    { value: "200", label: "200 por página" },
    { value: "500", label: "500 por página" },
  ];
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
  const r1Base = $derived(summary?.relevant_skus || summary?.skus_with_stock || 0);
  const r1Pct = $derived(
    r1Base > 0
      ? Math.min(100, Math.round(((summary?.counted_r1_skus || 0) / r1Base) * 1000) / 10)
      : 0,
  );
  const r2Pct = $derived(
    r1Base > 0
      ? Math.min(100, Math.round(((summary?.counted_r2_skus || 0) / r1Base) * 1000) / 10)
      : 0,
  );
  const r3Total = $derived((summary?.pending_r3_skus || 0) + (summary?.counted_r3_skus || 0));
  const r3Pct = $derived(
    r3Total > 0
      ? Math.min(100, Math.round(((summary?.counted_r3_skus || 0) / r3Total) * 1000) / 10)
      : 0,
  );
  const allArticles = $derived(rec?.articles || []);
  const roundBreakdown = $derived.by(() => {
    const EPS = 0.0001;
    let r1Exact = 0;
    let r1Surplus = 0;
    let r1Missing = 0;
    let r2Exact = 0;
    let r2Surplus = 0;
    let r2Missing = 0;

    for (const row of allArticles) {
      const stockAct = Number(row.stock_act || 0);
      const stockDes = Number(row.stock_des || 0);
      const stockTeorico = Number(row.stock_teorico ?? stockAct + stockDes);

      if (row.c1_total !== null && row.c1_total !== undefined) {
        const c1 = Number(row.c1_total);
        const isExact =
          Math.abs(c1 - stockAct) <= EPS ||
          (stockDes > EPS && Math.abs(c1 - stockTeorico) <= EPS);
        if (isExact) r1Exact += 1;
        else if (c1 - stockAct > EPS) r1Surplus += 1;
        else r1Missing += 1;
      }

      if (row.c2_total !== null && row.c2_total !== undefined) {
        const c2 = Number(row.c2_total);
        const isExact =
          Math.abs(c2 - stockAct) <= EPS ||
          (stockDes > EPS && Math.abs(c2 - stockTeorico) <= EPS);
        if (isExact) r2Exact += 1;
        else if (c2 - stockAct > EPS) r2Surplus += 1;
        else r2Missing += 1;
      }
    }

    const base = r1Base;
    const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);
    const r1Counted = r1Exact + r1Surplus + r1Missing;
    const r2Counted = r2Exact + r2Surplus + r2Missing;

    const r1Uncounted = Math.max(0, base - r1Counted);
    const r2Uncounted = Math.max(0, base - r2Counted);

    return {
      r1: {
        exact: r1Exact,
        surplus: r1Surplus,
        missing: r1Missing,
        uncounted: r1Uncounted,
        counted: r1Counted,
        exactPct: pct(r1Exact, base),
        surplusPct: pct(r1Surplus, base),
        missingPct: pct(r1Missing, base),
        uncountedPct: pct(r1Uncounted, base),
        exactOfCountedPct: pct(r1Exact, r1Counted),
        surplusOfCountedPct: pct(r1Surplus, r1Counted),
        missingOfCountedPct: pct(r1Missing, r1Counted),
      },
      r2: {
        exact: r2Exact,
        surplus: r2Surplus,
        missing: r2Missing,
        uncounted: r2Uncounted,
        counted: r2Counted,
        exactPct: pct(r2Exact, base),
        surplusPct: pct(r2Surplus, base),
        missingPct: pct(r2Missing, base),
        uncountedPct: pct(r2Uncounted, base),
        exactOfCountedPct: pct(r2Exact, r2Counted),
        surplusOfCountedPct: pct(r2Surplus, r2Counted),
        missingOfCountedPct: pct(r2Missing, r2Counted),
      },
    };
  });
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
    reportLinea;
    reportSublinea;
    reportCategoria;
    reportUbicacion;
    reportGroupId;
    reportPageSizeStr;
    reportPage = 1;
  });

  const lineaOptions = $derived.by(() => {
    const raw = Array.isArray((data as any).lineas) ? (data as any).lineas : [];
    if (raw.length > 0) {
      return raw.map((l: any) => ({
        value: String(l.co_lin || "").trim(),
        label: String(l.lin_des || l.co_lin || "").trim(),
      }));
    }
    const map = new Map<string, string>();
    for (const r of allArticles) {
      const code = String(r.co_lin || "").trim();
      if (code && !map.has(code)) {
        map.set(code, String(r.lin_des || code).trim());
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([value, label]) => ({ value, label }));
  });

  const sublineaOptions = $derived.by(() => {
    const raw = Array.isArray((data as any).sublineas) ? (data as any).sublineas : [];
    const lin = reportLinea.trim();
    const filtered = lin
      ? raw.filter((s: any) => String(s.co_lin || "").trim() === lin)
      : raw;
    return filtered.map((s: any) => ({
      value: String(s.co_subl || "").trim(),
      label: String(s.subl_des || s.co_subl || "").trim(),
    }));
  });

  const categoriaOptions = $derived.by(() => {
    const allCats = Array.isArray((data as any).categorias) ? (data as any).categorias : [];
    const lin = reportLinea.trim();
    let list = allCats;
    if (lin) {
      const numericPrefix = String(parseInt(lin, 10));
      const catsInLine = new Set(
        allArticles
          .filter((r: any) => String(r.co_lin || "").trim() === lin && r.co_cat)
          .map((r: any) => String(r.co_cat).trim()),
      );
      const filtered = allCats.filter((c: any) => {
        const code = String(c.co_cat || "").trim();
        return (numericPrefix !== "NaN" && code.startsWith(numericPrefix)) || catsInLine.has(code);
      });
      if (filtered.length > 0) list = filtered;
    }
    return list.map((c: any) => ({
      value: String(c.co_cat || "").trim(),
      label: String(c.cat_des || c.co_cat || "").trim(),
    }));
  });

  $effect(() => {
    if (reportLinea) {
      if (reportSublinea && !sublineaOptions.some((o: any) => o.value === reportSublinea)) {
        reportSublinea = "";
      }
      if (reportCategoria && !categoriaOptions.some((o: any) => o.value === reportCategoria)) {
        reportCategoria = "";
      }
    }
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

  // ── FILTRO Y RESUMEN DE CARGA POR GRUPO EN ASIGNACIONES ─────────────────────
  let assignTableGroupFilter = $state("");
  let assignTableRoundFilter = $state<"" | "1" | "2" | "3">("");
  let assignTableSearch = $state("");

  const artCountByLocCode = $derived.by(() => {
    const m = new Map<string, number>();
    for (const u of data.profitLocations || []) {
      const code = String(u?.co_ubicacion || u?.id || "").trim().toUpperCase();
      if (code) m.set(code, Number(u?.art_count || 0));
    }
    return m;
  });

  const groupWorkloadSummary = $derived.by(() => {
    const sites = data.sites || [];
    return (data.groups || []).map((g: any) => {
      let r1 = 0;
      let r2 = 0;
      let r3 = 0;
      let artR1 = 0;
      let artR2 = 0;
      let artR3 = 0;
      for (const s of sites) {
        const locCode = String(s.code || "").trim().toUpperCase();
        const artCount = artCountByLocCode.get(locCode) || 0;
        if (assignmentMap.get(`${s.id}::1`)?.group_id === g.id) {
          r1++;
          artR1 += artCount;
        }
        if (assignmentMap.get(`${s.id}::2`)?.group_id === g.id) {
          r2++;
          artR2 += artCount;
        }
        if (assignmentMap.get(`${s.id}::3`)?.group_id === g.id) {
          r3++;
          artR3 += artCount;
        }
      }
      return {
        id: g.id,
        name: g.name,
        is_round3_group: Boolean(g.is_round3_group),
        r1,
        r2,
        r3,
        total: r1 + r2 + r3,
        artR1,
        artR2,
        artR3,
      };
    });
  });

  const assignTableGroupOptions = $derived([
    { value: "__unassigned__", label: "Sin asignar (R1 o R2)" },
    ...groupOptions,
  ]);

  const filteredAssignedSites = $derived.by(() => {
    const sites = data.sites || [];
    const q = assignTableSearch.trim().toLowerCase();
    const gFilter = assignTableGroupFilter;
    const rFilter = assignTableRoundFilter;

    return sites.filter((site: any) => {
      if (q) {
        const hay = `${site.code || ""} ${site.name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      const r1G = assignmentMap.get(`${site.id}::1`)?.group_id || "";
      const r2G = assignmentMap.get(`${site.id}::2`)?.group_id || "";
      const r3G = assignmentMap.get(`${site.id}::3`)?.group_id || "";

      if (!gFilter) {
        if (!rFilter) return true;
        if (rFilter === "1") return Boolean(r1G);
        if (rFilter === "2") return Boolean(r2G);
        return Boolean(r3G);
      }

      if (gFilter === "__unassigned__") {
        if (rFilter === "1") return !r1G;
        if (rFilter === "2") return !r2G;
        if (rFilter === "3") return !r3G;
        return !r1G || !r2G;
      }

      if (rFilter === "1") return r1G === gFilter;
      if (rFilter === "2") return r2G === gFilter;
      if (rFilter === "3") return r3G === gFilter;
      return r1G === gFilter || r2G === gFilter || r3G === gFilter;
    });
  });

  const groupNameMap = $derived.by(() => {
    const m = new Map<string, string>();
    for (const g of data.groups || []) m.set(g.id, g.name);
    return m;
  });

  const siteByCodeMap = $derived.by(() => {
    const m = new Map<string, any>();
    for (const s of data.sites || []) {
      const code = String(s.code || "").trim().toUpperCase();
      if (code) m.set(code, s);
    }
    return m;
  });

  const hasWarehouseLocMeta = $derived(
    (data.profitLocations || []).some((u: any) => Boolean(u?.in_warehouse)),
  );

  const filteredProfitLocationsForAssign = $derived.by(() => {
    const raw = Array.isArray(data.profitLocations) ? data.profitLocations : [];
    const q = assignLocSearch.trim().toLowerCase();
    return raw.filter((u: any) => {
      if (assignLocScope === "warehouse" && hasWarehouseLocMeta && !u?.in_warehouse) {
        return false;
      }
      if (q) {
        const hay = `${u.co_ubicacion || u.id || ""} ${u.des_ubicacion || u.descripcion || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  });

  const selectedBulkPayload = $derived.by(() => {
    const byCode = new Map<string, string>();
    for (const u of data.profitLocations || []) {
      const code = String(u?.co_ubicacion || u?.id || "").trim().toUpperCase();
      if (code) {
        byCode.set(code, String(u?.des_ubicacion || u?.descripcion || code).trim());
      }
    }
    return selectedBulkLocCodes.map((code) => ({
      code,
      name: byCode.get(code) || code,
    }));
  });

  function toggleBulkLocCode(code: string) {
    const upper = code.trim().toUpperCase();
    if (selectedBulkLocCodes.includes(upper)) {
      selectedBulkLocCodes = selectedBulkLocCodes.filter((c) => c !== upper);
    } else {
      selectedBulkLocCodes = [...selectedBulkLocCodes, upper];
    }
  }

  function selectAllVisibleBulkLocs() {
    const visibleCodes = filteredProfitLocationsForAssign
      .map((u: any) => String(u?.co_ubicacion || u?.id || "").trim().toUpperCase())
      .filter(Boolean);
    const allSelected =
      visibleCodes.length > 0 &&
      visibleCodes.every((c: string) => selectedBulkLocCodes.includes(c));
    if (allSelected) {
      const visSet = new Set(visibleCodes);
      selectedBulkLocCodes = selectedBulkLocCodes.filter((c) => !visSet.has(c));
    } else {
      selectedBulkLocCodes = Array.from(new Set([...selectedBulkLocCodes, ...visibleCodes]));
    }
  }

  function openSessionLocationQRs() {
    if (!session) return;
    const codesToPrint =
      selectedBulkLocCodes.length > 0
        ? selectedBulkLocCodes
        : (data.sites || []).map((s: any) => String(s.code || "").trim()).filter(Boolean);
    const qs = new URLSearchParams({ branch_id: session.branch_id });
    if (codesToPrint.length > 0) {
      qs.set("codes", codesToPrint.join(","));
    }
    window.open(`/dashboard/warehouse/locations/qr?${qs.toString()}`, "_blank");
  }

  const siteCodeByIdMap = $derived.by(() => {
    const m = new Map<string, string>();
    for (const s of data.sites || []) {
      const code = String(s.code || "").trim().toUpperCase();
      if (code) m.set(s.id, code);
    }
    return m;
  });

  const reportUbicacionOptions = $derived.by(() => {
    const descByCode = new Map<string, string>();
    for (const u of data.profitLocations || []) {
      const code = String(u?.co_ubicacion || u?.id || "").trim().toUpperCase();
      const desc = String(u?.des_ubicacion || u?.descripcion || u?.name || "").trim();
      if (code && !descByCode.has(code)) descByCode.set(code, desc);
    }
    for (const s of data.sites || []) {
      const code = String(s?.code || "").trim().toUpperCase();
      const desc = String(s?.name || "").trim();
      if (code && (!descByCode.has(code) || !descByCode.get(code))) descByCode.set(code, desc);
    }

    const usedCodes = new Map<string, string>();
    for (const s of data.sites || []) {
      const code = String(s?.code || "").trim().toUpperCase();
      if (code) usedCodes.set(code, descByCode.get(code) || String(s?.name || "").trim());
    }
    for (const row of allArticles) {
      for (const c of row.current_profit_locations || []) {
        const code = String(c || "").trim().toUpperCase();
        if (code && !usedCodes.has(code)) usedCodes.set(code, descByCode.get(code) || "");
      }
      for (const p of row.proposed_locations || []) {
        const code = String(p?.code || "").trim().toUpperCase();
        if (code && !usedCodes.has(code)) {
          usedCodes.set(code, String(p?.desc || descByCode.get(code) || "").trim());
        }
      }
      for (const sb of row.site_breakdown || []) {
        for (const c of sb.locations || []) {
          const code = String(c || "").trim().toUpperCase();
          if (code && !usedCodes.has(code)) usedCodes.set(code, descByCode.get(code) || "");
        }
        const sc = siteCodeByIdMap.get(sb.site_id);
        if (sc && !usedCodes.has(sc)) usedCodes.set(sc, descByCode.get(sc) || "");
      }
    }

    const sorted = [...usedCodes.entries()]
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }))
      .map(([code, desc]) => ({
        value: code,
        label: desc && desc !== code ? `${code} - ${desc}` : code,
      }));

    return [{ value: "__NONE__", label: "Sin ubicación" }, ...sorted];
  });

  const filteredReportArticles = $derived.by(() => {
    const q = reportSearch.trim().toLowerCase();
    const fLin = reportLinea.trim().toUpperCase();
    const fSubl = reportSublinea.trim().toUpperCase();
    const fCat = reportCategoria.trim().toUpperCase();
    const fUbic = reportUbicacion.trim().toUpperCase();
    const fGroup = reportGroupId.trim();
    const EPS = 0.0001;
    return allArticles.filter((row: any) => {
      if (fLin && String(row.co_lin || "").trim().toUpperCase() !== fLin) {
        return false;
      }
      if (fSubl && !String(row.co_art || "").trim().toUpperCase().startsWith(fSubl)) {
        return false;
      }
      if (fCat && String(row.co_cat || "").trim().toUpperCase() !== fCat) {
        return false;
      }
      if (fGroup && !(row.counted_group_ids || []).includes(fGroup)) {
        return false;
      }
      if (fUbic) {
        const codes = new Set<string>();
        for (const c of row.current_profit_locations || []) {
          const nc = String(c || "").trim().toUpperCase();
          if (nc) codes.add(nc);
        }
        for (const p of row.proposed_locations || []) {
          const nc = String(p?.code || "").trim().toUpperCase();
          if (nc) codes.add(nc);
        }
        for (const sb of row.site_breakdown || []) {
          for (const c of sb.locations || []) {
            const nc = String(c || "").trim().toUpperCase();
            if (nc) codes.add(nc);
          }
          const sc = siteCodeByIdMap.get(sb.site_id);
          if (sc) codes.add(sc);
        }
        if (fUbic === "__NONE__") {
          if (codes.size > 0) return false;
        } else if (!codes.has(fUbic)) {
          return false;
        }
      }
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
    if (reportLinea.trim()) qs.set("linea", reportLinea.trim());
    if (reportSublinea.trim()) qs.set("sublinea", reportSublinea.trim());
    if (reportCategoria.trim()) qs.set("categoria", reportCategoria.trim());
    if (reportUbicacion.trim()) qs.set("ubicacion", reportUbicacion.trim());
    if (reportGroupId.trim()) qs.set("group_id", reportGroupId.trim());
    window.open(`/api/inventory/export?${qs.toString()}`, "_blank");
  }

  function openPdfReport() {
    if (!session) return;
    const qs = new URLSearchParams({
      report: reportMode,
      filter: filterMode,
      search: reportSearch.trim(),
    });
    if (reportLinea.trim()) qs.set("linea", reportLinea.trim());
    if (reportSublinea.trim()) qs.set("sublinea", reportSublinea.trim());
    if (reportCategoria.trim()) qs.set("categoria", reportCategoria.trim());
    if (reportUbicacion.trim()) qs.set("ubicacion", reportUbicacion.trim());
    if (reportGroupId.trim()) qs.set("group_id", reportGroupId.trim());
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
  <PageHeader title="Administración y Reportes — Toma Física" icon={ClipboardList}>
    {#snippet actions()}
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
            buttonClass="h-10"
            class="w-full"
            onchange={(val) => val && selectSession(val)}
          />
        </div>
      {/if}

      {#if data.canCreate}
        <button
          type="button"
          onclick={() => (createModalOpen = true)}
          class="header-btn-primary"
        >
          <Plus size={16} />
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
          class="header-btn-danger"
          title="Eliminar jornada permanentemente"
        >
          <Trash2 size={16} />
          Eliminar
        </button>
      {/if}
    {/snippet}
  </PageHeader>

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
          {#if editingSessionName}
            <form
              method="POST"
              action="?/updateSession"
              use:enhance={() => {
                isSavingSessionName = true;
                return async ({ result }) => {
                  isSavingSessionName = false;
                  if (result.type === "success") {
                    toast.success((result.data as any)?.message || "Nombre de jornada actualizado.");
                    editingSessionName = false;
                    await invalidateAll();
                  } else if (result.type === "failure") {
                    toast.error((result.data as any)?.message || "No se pudo actualizar el nombre.");
                  } else if (result.type === "error") {
                    toast.error((result.error as any)?.message || "Error actualizando el nombre.");
                  }
                };
              }}
              class="inline-flex items-center gap-1.5"
            >
              <input type="hidden" name="session_id" value={session.id} />
              <input
                type="text"
                name="name"
                bind:value={editSessionNameVal}
                required
                placeholder="Nombre de la jornada"
                class="h-8 w-60 sm:w-72 px-3 rounded-xl bg-surface-base border border-border-bold text-xs font-black text-text-base"
              />
              <button
                type="submit"
                disabled={isSavingSessionName || !editSessionNameVal.trim()}
                class="h-8 px-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-[11px] font-black uppercase inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                title="Guardar nombre"
              >
                {#if isSavingSessionName}
                  <Loader2 size={12} class="animate-spin" />
                {:else}
                  <Save size={12} />
                {/if}
              </button>
              <button
                type="button"
                disabled={isSavingSessionName}
                onclick={() => (editingSessionName = false)}
                class="h-8 px-2 rounded-xl bg-surface-soft text-text-muted hover:text-text-base cursor-pointer disabled:opacity-40"
                title="Cancelar"
              >
                <X size={13} />
              </button>
            </form>
          {:else}
            <span class="text-sm font-black text-text-base">{session.name}</span>
            {#if data.canUpdate}
              <button
                type="button"
                onclick={() => {
                  editSessionNameVal = session.name || "";
                  editingSessionName = true;
                }}
                class="p-1.5 rounded-lg bg-surface-soft hover:bg-amber-500/15 text-text-muted hover:text-amber-400 cursor-pointer transition-colors"
                title="Editar nombre de la jornada"
              >
                <Pencil size={12} />
              </button>
            {/if}
          {/if}
          <span class="text-xs font-bold text-brand-400">
            · {session.branch_name} ({session.des_alma || session.co_alma})
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-xs text-text-muted">
          <p>
            Foto del sistema tomada: <strong>{dayjs(session.snapshot_taken_at).format("DD/MM/YYYY hh:mm A")}</strong>
            ({formatNum(session.snapshot_count, 0)} artículos en catálogo)
          </p>
          {#if data.canUpdate && session.status !== "cerrada"}
            <button
              type="button"
              onclick={() => {
                const hasCounts = Boolean(
                  (summary?.counted_r1_skus || 0) > 0 || (summary?.counted_r2_skus || 0) > 0,
                );
                refreshSnapshotScope = hasCounts ? "uncounted_only" : "all";
                refreshSnapshotModalOpen = true;
              }}
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-brand-500/10 hover:bg-brand-500/20 text-brand-400 border border-brand-500/25 text-[10px] font-black uppercase cursor-pointer transition-colors"
              title="Actualizar existencias ACT/DES desde Profit Plus sin borrar grupos ni conteos"
            >
              <RefreshCw size={12} />
              Actualizar Foto
            </button>
          {/if}
        </div>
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
          <span class="text-[10px] font-black uppercase tracking-widest text-text-muted">Stock en Almacén</span>
          <div class="text-2xl font-black text-text-base mt-1">{formatNum(summary.skus_with_stock ?? summary.relevant_skus, 0)}</div>
          <span class="text-[10px] text-text-muted">Catálogo Profit: {formatNum(summary.total_snapshot_skus, 0)}</span>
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

      <!-- AVANCE GRÁFICO POR RONDA -->
      <div class="glass p-4 rounded-3xl border border-white/5">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <span class="text-[10px] font-black uppercase tracking-widest text-text-muted">
            Avance por Ronda
          </span>
          <span class="text-[10px] text-text-muted">
            Base R1/R2: {formatNum(r1Base, 0)} art. relevantes (stock o contados)
          </span>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          <!-- Ronda 1 -->
          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5">
                <span class="text-xs font-black text-text-base">Ronda 1</span>
                <span class="text-[10px] text-text-muted">(1er Conteo)</span>
                {#if session.status === "ronda_1"}
                  <span class="px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase bg-brand-500/15 text-brand-400 border border-brand-500/30">
                    Activa
                  </span>
                {/if}
              </div>
              <span class="text-sm font-black font-mono text-brand-400">{formatNum(r1Pct, 1)}%</span>
            </div>
            <div class="relative group cursor-pointer">
              <div class="flex h-2.5 w-full rounded-full bg-surface-soft overflow-hidden">
                <div
                  class="h-full bg-emerald-500 transition-all duration-500 hover:brightness-110"
                  style="width: {roundBreakdown.r1.exactPct}%"
                ></div>
                <div
                  class="h-full bg-cyan-400 transition-all duration-500 hover:brightness-110"
                  style="width: {roundBreakdown.r1.surplusPct}%"
                ></div>
                <div
                  class="h-full bg-red-500 transition-all duration-500 hover:brightness-110"
                  style="width: {roundBreakdown.r1.missingPct}%"
                ></div>
              </div>
              <div class="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full left-0 mb-2 z-30 w-64 p-3 rounded-2xl bg-surface-base/95 backdrop-blur-md border border-border-bold shadow-2xl text-[11px] space-y-1.5">
                <div class="flex items-center justify-between border-b border-border-subtle pb-1">
                  <span class="font-black text-text-base">Desglose Ronda 1</span>
                  <span class="font-mono font-black text-brand-400">{formatNum(r1Pct, 1)}%</span>
                </div>
                <div class="flex items-center justify-between">
                  <span class="inline-flex items-center gap-1.5 text-text-muted">
                    <span class="w-2 h-2 rounded-full bg-emerald-500"></span>
                    Exactos / DES
                  </span>
                  <span class="font-mono font-bold text-text-base">
                    {formatNum(roundBreakdown.r1.exact, 0)} ({formatNum(roundBreakdown.r1.exactPct, 1)}%)
                  </span>
                </div>
                <div class="flex items-center justify-between">
                  <span class="inline-flex items-center gap-1.5 text-text-muted">
                    <span class="w-2 h-2 rounded-full bg-cyan-400"></span>
                    Sobrantes
                  </span>
                  <span class="font-mono font-bold text-cyan-500">
                    {formatNum(roundBreakdown.r1.surplus, 0)} ({formatNum(roundBreakdown.r1.surplusPct, 1)}%)
                  </span>
                </div>
                <div class="flex items-center justify-between">
                  <span class="inline-flex items-center gap-1.5 text-text-muted">
                    <span class="w-2 h-2 rounded-full bg-red-500"></span>
                    Faltantes
                  </span>
                  <span class="font-mono font-bold text-red-500">
                    {formatNum(roundBreakdown.r1.missing, 0)} ({formatNum(roundBreakdown.r1.missingPct, 1)}%)
                  </span>
                </div>
                <div class="flex items-center justify-between">
                  <span class="inline-flex items-center gap-1.5 text-text-muted">
                    <span class="w-2 h-2 rounded-full bg-slate-400/50"></span>
                    No contado
                  </span>
                  <span class="font-mono font-bold text-text-muted">
                    {formatNum(roundBreakdown.r1.uncounted, 0)} ({formatNum(roundBreakdown.r1.uncountedPct, 1)}%)
                  </span>
                </div>
                {#if roundBreakdown.r1.counted > 0}
                  <div class="pt-1 border-t border-border-subtle text-[10px] text-text-muted">
                    Sobre lo contado: Exactos {formatNum(roundBreakdown.r1.exactOfCountedPct, 1)}% · Sob. {formatNum(roundBreakdown.r1.surplusOfCountedPct, 1)}% · Falt. {formatNum(roundBreakdown.r1.missingOfCountedPct, 1)}%
                  </div>
                {/if}
              </div>
            </div>
            <div class="flex items-center justify-between text-[10px] text-text-muted font-medium">
              <span>{formatNum(summary.counted_r1_skus, 0)} / {formatNum(r1Base, 0)} art.</span>
              <span>No contado: {formatNum(Math.max(0, r1Base - (summary.counted_r1_skus || 0)), 0)}</span>
            </div>
            {#if roundBreakdown.r1.counted > 0}
              <div class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-bold">
                <span class="inline-flex items-center gap-1 text-emerald-500">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                  Exactos {formatNum(roundBreakdown.r1.exactPct, 1)}%
                </span>
                <span class="inline-flex items-center gap-1 text-cyan-500">
                  <span class="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
                  Sob. {formatNum(roundBreakdown.r1.surplusPct, 1)}%
                </span>
                <span class="inline-flex items-center gap-1 text-red-500">
                  <span class="w-1.5 h-1.5 rounded-full bg-red-500"></span>
                  Falt. {formatNum(roundBreakdown.r1.missingPct, 1)}%
                </span>
              </div>
            {/if}
          </div>

          <!-- Ronda 2 -->
          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5">
                <span class="text-xs font-black text-text-base">Ronda 2</span>
                <span class="text-[10px] text-text-muted">(2do Conteo)</span>
                {#if session.status === "ronda_2"}
                  <span class="px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase bg-amber-500/15 text-amber-400 border border-amber-500/30">
                    Activa
                  </span>
                {/if}
              </div>
              <span class="text-sm font-black font-mono text-amber-400">{formatNum(r2Pct, 1)}%</span>
            </div>
            <div class="relative group cursor-pointer">
              <div class="flex h-2.5 w-full rounded-full bg-surface-soft overflow-hidden">
                <div
                  class="h-full bg-emerald-500 transition-all duration-500 hover:brightness-110"
                  style="width: {roundBreakdown.r2.exactPct}%"
                ></div>
                <div
                  class="h-full bg-cyan-400 transition-all duration-500 hover:brightness-110"
                  style="width: {roundBreakdown.r2.surplusPct}%"
                ></div>
                <div
                  class="h-full bg-red-500 transition-all duration-500 hover:brightness-110"
                  style="width: {roundBreakdown.r2.missingPct}%"
                ></div>
              </div>
              <div class="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full left-0 mb-2 z-30 w-64 p-3 rounded-2xl bg-surface-base/95 backdrop-blur-md border border-border-bold shadow-2xl text-[11px] space-y-1.5">
                <div class="flex items-center justify-between border-b border-border-subtle pb-1">
                  <span class="font-black text-text-base">Desglose Ronda 2</span>
                  <span class="font-mono font-black text-amber-400">{formatNum(r2Pct, 1)}%</span>
                </div>
                <div class="flex items-center justify-between">
                  <span class="inline-flex items-center gap-1.5 text-text-muted">
                    <span class="w-2 h-2 rounded-full bg-emerald-500"></span>
                    Exactos / DES
                  </span>
                  <span class="font-mono font-bold text-text-base">
                    {formatNum(roundBreakdown.r2.exact, 0)} ({formatNum(roundBreakdown.r2.exactPct, 1)}%)
                  </span>
                </div>
                <div class="flex items-center justify-between">
                  <span class="inline-flex items-center gap-1.5 text-text-muted">
                    <span class="w-2 h-2 rounded-full bg-cyan-400"></span>
                    Sobrantes
                  </span>
                  <span class="font-mono font-bold text-cyan-500">
                    {formatNum(roundBreakdown.r2.surplus, 0)} ({formatNum(roundBreakdown.r2.surplusPct, 1)}%)
                  </span>
                </div>
                <div class="flex items-center justify-between">
                  <span class="inline-flex items-center gap-1.5 text-text-muted">
                    <span class="w-2 h-2 rounded-full bg-red-500"></span>
                    Faltantes
                  </span>
                  <span class="font-mono font-bold text-red-500">
                    {formatNum(roundBreakdown.r2.missing, 0)} ({formatNum(roundBreakdown.r2.missingPct, 1)}%)
                  </span>
                </div>
                <div class="flex items-center justify-between">
                  <span class="inline-flex items-center gap-1.5 text-text-muted">
                    <span class="w-2 h-2 rounded-full bg-slate-400/50"></span>
                    No contado
                  </span>
                  <span class="font-mono font-bold text-text-muted">
                    {formatNum(roundBreakdown.r2.uncounted, 0)} ({formatNum(roundBreakdown.r2.uncountedPct, 1)}%)
                  </span>
                </div>
                {#if roundBreakdown.r2.counted > 0}
                  <div class="pt-1 border-t border-border-subtle text-[10px] text-text-muted">
                    Sobre lo contado: Exactos {formatNum(roundBreakdown.r2.exactOfCountedPct, 1)}% · Sob. {formatNum(roundBreakdown.r2.surplusOfCountedPct, 1)}% · Falt. {formatNum(roundBreakdown.r2.missingOfCountedPct, 1)}%
                  </div>
                {/if}
              </div>
            </div>
            <div class="flex items-center justify-between text-[10px] text-text-muted font-medium">
              <span>{formatNum(summary.counted_r2_skus, 0)} / {formatNum(r1Base, 0)} art.</span>
              <span>No contado: {formatNum(Math.max(0, r1Base - (summary.counted_r2_skus || 0)), 0)}</span>
            </div>
            {#if roundBreakdown.r2.counted > 0}
              <div class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-bold">
                <span class="inline-flex items-center gap-1 text-emerald-500">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                  Exactos {formatNum(roundBreakdown.r2.exactPct, 1)}%
                </span>
                <span class="inline-flex items-center gap-1 text-cyan-500">
                  <span class="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
                  Sob. {formatNum(roundBreakdown.r2.surplusPct, 1)}%
                </span>
                <span class="inline-flex items-center gap-1 text-red-500">
                  <span class="w-1.5 h-1.5 rounded-full bg-red-500"></span>
                  Falt. {formatNum(roundBreakdown.r2.missingPct, 1)}%
                </span>
              </div>
            {/if}
          </div>

          <!-- Ronda 3 -->
          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5">
                <span class="text-xs font-black text-text-base">Ronda 3</span>
                <span class="text-[10px] text-text-muted">(Desempate)</span>
                {#if session.status === "ronda_3"}
                  <span class="px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase bg-purple-500/15 text-purple-400 border border-purple-500/30">
                    Activa
                  </span>
                {/if}
              </div>
              <span class="text-sm font-black font-mono text-purple-400">{formatNum(r3Pct, 1)}%</span>
            </div>
            <div class="relative group cursor-pointer">
              <div class="h-2.5 w-full rounded-full bg-surface-soft overflow-hidden">
                <div
                  class="h-full rounded-full bg-gradient-to-r from-purple-600 to-fuchsia-400 transition-all duration-500 hover:brightness-110"
                  style="width: {r3Pct}%"
                ></div>
              </div>
              <div class="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full right-0 mb-2 z-30 w-56 p-3 rounded-2xl bg-surface-base/95 backdrop-blur-md border border-border-bold shadow-2xl text-[11px] space-y-1.5">
                <div class="flex items-center justify-between border-b border-border-subtle pb-1">
                  <span class="font-black text-text-base">Desglose Ronda 3</span>
                  <span class="font-mono font-black text-purple-400">{formatNum(r3Pct, 1)}%</span>
                </div>
                <div class="flex items-center justify-between">
                  <span class="inline-flex items-center gap-1.5 text-text-muted">
                    <span class="w-2 h-2 rounded-full bg-purple-500"></span>
                    Resueltos C3
                  </span>
                  <span class="font-mono font-bold text-text-base">{formatNum(summary.counted_r3_skus || 0, 0)}</span>
                </div>
                <div class="flex items-center justify-between">
                  <span class="inline-flex items-center gap-1.5 text-text-muted">
                    <span class="w-2 h-2 rounded-full bg-slate-400/50"></span>
                    Pendientes C3
                  </span>
                  <span class="font-mono font-bold text-text-muted">{formatNum(summary.pending_r3_skus || 0, 0)}</span>
                </div>
              </div>
            </div>
            <div class="flex items-center justify-between text-[10px] text-text-muted font-medium">
              <span>
                {r3Total > 0
                  ? `${formatNum(summary.counted_r3_skus, 0)} / ${formatNum(r3Total, 0)} disp.`
                  : "Sin discrepancias"}
              </span>
              {#if r3Total > 0}
                <span>Pendientes: {formatNum(summary.pending_r3_skus || 0, 0)}</span>
              {/if}
            </div>
          </div>
        </div>
      </div>
    {/if}

    <!-- TABS DE ADMINISTRACIÓN -->
    <div class="filter-tabs grid grid-cols-2 lg:grid-cols-4 w-full gap-1.5">
      <button
        type="button"
        onclick={() => (activeTab = 0)}
        class="filter-tab w-full {activeTab === 0
          ? 'filter-tab-active'
          : 'filter-tab-inactive'}"
      >
        <Users size={16} />
        1. Grupos
      </button>
      <button
        type="button"
        onclick={() => (activeTab = 1)}
        class="filter-tab w-full {activeTab === 1
          ? 'filter-tab-active'
          : 'filter-tab-inactive'}"
      >
        <ArrowRightLeft size={16} />
        2. Asignaciones y Rondas
      </button>
      <button
        type="button"
        onclick={() => (activeTab = 2)}
        class="filter-tab w-full {activeTab === 2
          ? 'filter-tab-active'
          : 'filter-tab-inactive'}"
      >
        <BarChart3 size={16} />
        3. Reportes y Conciliación
      </button>
      <button
        type="button"
        onclick={() => (activeTab = 3)}
        class="filter-tab w-full {activeTab === 3
          ? 'filter-tab-active'
          : 'filter-tab-inactive'}"
      >
        <ShieldCheck size={16} />
        4. Ubicaciones ({locationProposals.length})
      </button>
    </div>

    <!-- TAB 0: GRUPOS Y CONTADORES -->
    {#if activeTab === 0}
      <div class="glass p-6 rounded-[32px] border border-white/5 space-y-5" in:fade={{ duration: 120 }}>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-lg font-black text-text-base flex items-center gap-2">
              <Users size={20} class="text-emerald-500" />
              Grupos y Contadores ({data.groups.length})
            </h2>
            <p class="text-xs text-text-muted mt-0.5">
              Crea los grupos de conteo y asocia los contadores. Las ubicaciones de Profit se asignan en la pestaña <strong class="text-text-base">2. Asignaciones y Rondas</strong>.
            </p>
          </div>
        </div>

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
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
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

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {#each data.groups as grp}
            {@const grpMembers = (data.members || []).filter((m: any) => m.group_id === grp.id)}
            <div class="p-4 rounded-2xl bg-surface-base/60 border border-border-subtle space-y-3">
              <div class="flex items-start justify-between gap-2">
                {#if editingGroupId === grp.id}
                  <form
                    method="POST"
                    action="?/updateGroup"
                    use:enhance={() => {
                      return async ({ result }) => {
                        if (result.type === "success") {
                          toast.success((result.data as any)?.message || "Grupo actualizado.");
                          editingGroupId = "";
                          await invalidateAll();
                        } else if (result.type === "failure") {
                          toast.error((result.data as any)?.message || "No se pudo actualizar el grupo.");
                        } else if (result.type === "error") {
                          toast.error((result.error as any)?.message || "Error actualizando grupo.");
                        }
                      };
                    }}
                    class="flex-1 space-y-2"
                  >
                    <input type="hidden" name="group_id" value={grp.id} />
                    <input type="hidden" name="is_round3_group" value={editGroupR3 ? "true" : "false"} />
                    <input
                      type="text"
                      name="name"
                      bind:value={editGroupName}
                      required
                      placeholder="Nombre del grupo"
                      class="w-full h-9 px-3 rounded-xl bg-surface-base border border-border-bold text-xs font-black text-text-base"
                    />
                    <input
                      type="text"
                      name="description"
                      bind:value={editGroupDesc}
                      placeholder="Descripción opcional"
                      class="w-full h-9 px-3 rounded-xl bg-surface-base border border-border-subtle text-xs font-semibold text-text-base"
                    />
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <label class="inline-flex items-center gap-1.5 text-[11px] font-bold text-text-muted cursor-pointer">
                        <input type="checkbox" bind:checked={editGroupR3} class="rounded" />
                        <span>Exclusivo 3er Conteo</span>
                      </label>
                      <div class="flex items-center gap-1.5">
                        <button
                          type="button"
                          onclick={() => (editingGroupId = "")}
                          class="h-8 px-3 rounded-xl bg-surface-soft text-text-muted text-[11px] font-bold cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={!editGroupName.trim()}
                          class="h-8 px-3 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-[11px] font-black uppercase inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          <Save size={12} />
                          Guardar
                        </button>
                      </div>
                    </div>
                  </form>
                {:else}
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
                  <div class="flex items-center gap-1.5 shrink-0">
                    {#if data.canUpdate}
                      <button
                        type="button"
                        onclick={() => {
                          editingGroupId = grp.id;
                          editGroupName = grp.name || "";
                          editGroupDesc = grp.description || "";
                          editGroupR3 = Boolean(grp.is_round3_group);
                        }}
                        class="p-2 rounded-xl bg-surface-soft hover:bg-amber-500/15 text-text-muted hover:text-amber-400 cursor-pointer"
                        title="Editar grupo"
                      >
                        <Pencil size={14} />
                      </button>
                    {/if}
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
                          title="Eliminar grupo"
                        >
                          <Trash2 size={14} />
                        </button>
                      </form>
                    {/if}
                  </div>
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
                    {#if mem.user_email === "apoyo"}
                      <span class="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 uppercase font-black">
                        Apoyo
                      </span>
                    {/if}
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

              <form
                method="POST"
                action="?/addGuestMember"
                use:enhance={() => {
                  return async ({ result }) => {
                    if (result.type === "success") {
                      toast.success((result.data as any)?.message || "Apoyo agregado.");
                      addGuestNameByGroup = { ...addGuestNameByGroup, [grp.id]: "" };
                      await invalidateAll();
                    } else if (result.type === "failure") {
                      toast.error((result.data as any)?.message || "Error agregando apoyo.");
                    } else if (result.type === "error") {
                      toast.error((result.error as any)?.message || "Error agregando apoyo.");
                    }
                  };
                }}
                class="flex items-center gap-2"
              >
                <input type="hidden" name="session_id" value={session.id} />
                <input type="hidden" name="group_id" value={grp.id} />
                <input
                  type="text"
                  name="guest_name"
                  bind:value={addGuestNameByGroup[grp.id]}
                  placeholder="Agregar nombre sin usuario (apoyo)..."
                  class="flex-1 h-9 px-3 rounded-xl bg-surface-base border border-border-subtle text-xs font-semibold text-text-base"
                />
                <button
                  type="submit"
                  disabled={!(addGuestNameByGroup[grp.id] || "").trim()}
                  class="h-9 px-3 rounded-xl bg-surface-soft hover:bg-amber-500/15 border border-border-subtle hover:border-amber-500/30 text-text-base hover:text-amber-400 text-[11px] font-black uppercase cursor-pointer disabled:opacity-40 whitespace-nowrap"
                >
                  + Apoyo
                </button>
              </form>
            </div>
          {/each}
        </div>
      </div>

    <!-- TAB 1: ASIGNACIONES E INTERCAMBIO -->
    {:else if activeTab === 1}
      <div class="space-y-6" in:fade={{ duration: 120 }}>
        <!-- PANEL ASOCIAR UBICACIONES DE PROFIT A GRUPO -->
        <div class="glass p-6 rounded-[32px] border border-white/5 space-y-4 relative z-30">
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 class="text-base font-black text-text-base flex items-center gap-2">
                <MapPin size={18} class="text-brand-500" />
                Asociar Ubicaciones de Profit Plus a Grupo ({data.profitLocations?.length || 0} en sede)
              </h2>
              <p class="text-xs text-text-muted mt-0.5">
                Selecciona una o varias ubicaciones de Profit y asígnalas a un grupo para iniciar el 1er conteo (los contadores las desbloquearán escaneando su QR).
              </p>
            </div>

            <button
              type="button"
              onclick={openSessionLocationQRs}
              class="h-10 px-4 rounded-xl bg-surface-soft hover:bg-brand-500/15 text-text-base hover:text-brand-400 border border-border-subtle text-xs font-black uppercase flex items-center gap-2 cursor-pointer shrink-0"
            >
              <QrCode size={15} />
              Imprimir QR ({selectedBulkLocCodes.length > 0 ? selectedBulkLocCodes.length : data.sites.length})
            </button>
          </div>

          <div class="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
            <div class="lg:col-span-5">
              <SearchBar
                bind:value={assignLocSearch}
                placeholder="Buscar ubicación Profit por código o descripción..."
                compact={true}
              />
            </div>

            <div class="lg:col-span-3">
              <div class="filter-tabs h-10 w-full">
                <button
                  type="button"
                  onclick={() => (assignLocScope = "warehouse")}
                  class="filter-tab h-full py-0 text-[11px] flex-1 {assignLocScope === 'warehouse' ? 'filter-tab-active' : 'filter-tab-inactive'}"
                >
                  Almacén {session.co_alma}
                </button>
                <button
                  type="button"
                  onclick={() => (assignLocScope = "all")}
                  class="filter-tab h-full py-0 text-[11px] flex-1 {assignLocScope === 'all' ? 'filter-tab-active' : 'filter-tab-inactive'}"
                >
                  Toda la sede
                </button>
              </div>
            </div>

            <form
              method="POST"
              action="?/bulkAssignLocations"
              use:enhance={() => {
                isBulkAssigning = true;
                return async ({ result }) => {
                  isBulkAssigning = false;
                  if (result.type === "success") {
                    toast.success((result.data as any)?.message || "Ubicaciones asignadas.");
                    selectedBulkLocCodes = [];
                    await invalidateAll();
                  } else if (result.type === "failure") {
                    toast.error((result.data as any)?.message || "No se pudieron asignar.");
                  }
                };
              }}
              class="lg:col-span-4 flex items-center gap-2"
            >
              <input type="hidden" name="session_id" value={session.id} />
              <input type="hidden" name="round_number" value="1" />
              <input type="hidden" name="group_id" value={bulkAssignGroupId} />
              <input type="hidden" name="locations_json" value={JSON.stringify(selectedBulkPayload)} />
              <div class="flex-1">
                <Combobox
                  options={groupOptions}
                  bind:value={bulkAssignGroupId}
                  placeholder="Seleccionar Grupo..."
                  icon={Users}
                  portal={true}
                  buttonClass="h-10 rounded-xl text-xs bg-surface-base border border-border-bold"
                  class="w-full"
                />
              </div>
              <button
                type="submit"
                disabled={isBulkAssigning || !bulkAssignGroupId || selectedBulkLocCodes.length === 0}
                class="h-10 px-4 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-40 shrink-0"
              >
                {#if isBulkAssigning}
                  <Loader2 size={14} class="animate-spin" />
                {:else}
                  <Plus size={14} />
                {/if}
                Asignar ({selectedBulkLocCodes.length})
              </button>
            </form>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div class="flex items-center gap-3">
              <button
                type="button"
                onclick={selectAllVisibleBulkLocs}
                class="px-3 py-1.5 rounded-xl bg-surface-soft hover:bg-surface-strong border border-border-subtle text-xs font-bold text-text-base cursor-pointer inline-flex items-center gap-1.5"
              >
                <CheckSquare size={14} class="text-brand-400" />
                Seleccionar / Quitar visibles ({filteredProfitLocationsForAssign.length})
              </button>
              {#if selectedBulkLocCodes.length > 0}
                <button
                  type="button"
                  onclick={() => (selectedBulkLocCodes = [])}
                  class="text-xs text-text-muted hover:text-red-400 font-bold cursor-pointer"
                >
                  Limpiar selección
                </button>
              {/if}
            </div>
            {#if assignLocScope === "warehouse" && !hasWarehouseLocMeta}
              <span class="text-[11px] text-amber-400 font-semibold">
                Este almacén no tiene artículos con ubicación previa en Profit; mostrando todas las de la sede.
              </span>
            {/if}
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 max-h-64 overflow-y-auto pr-1">
            {#each filteredProfitLocationsForAssign as loc}
              {@const locCode = String(loc?.co_ubicacion || loc?.id || "").trim().toUpperCase()}
              {@const locDesc = String(loc?.des_ubicacion || loc?.descripcion || locCode).trim()}
              {@const isChecked = selectedBulkLocCodes.includes(locCode)}
              {@const existingSite = siteByCodeMap.get(locCode)}
              {@const existingR1 = existingSite ? assignmentMap.get(`${existingSite.id}::1`) : null}
              <button
                type="button"
                onclick={() => toggleBulkLocCode(locCode)}
                class="text-left p-3 rounded-2xl border transition-all cursor-pointer flex items-start gap-2.5 {isChecked
                  ? 'bg-brand-500/15 border-brand-500/50'
                  : 'bg-surface-base/60 border-border-subtle hover:border-brand-500/30'}"
              >
                <span class="mt-0.5 text-brand-400 shrink-0">
                  {#if isChecked}
                    <CheckSquare size={16} />
                  {:else}
                    <Square size={16} class="text-text-muted" />
                  {/if}
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center justify-between gap-1">
                    <span class="font-mono text-xs font-black text-brand-400">{locCode}</span>
                    {#if existingR1}
                      <span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 text-[9px] font-black uppercase">
                        {groupNameMap.get(existingR1.group_id) || 'Asignada'}
                      </span>
                    {:else if Number(loc.art_count || 0) > 0}
                      <span class="text-[10px] font-bold text-text-muted">{loc.art_count} art.</span>
                    {/if}
                  </div>
                  <p class="text-[11px] font-bold text-text-base truncate mt-0.5">{locDesc}</p>
                </div>
              </button>
            {/each}
          </div>
        </div>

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

        <!-- RESUMEN DE CARGA Y FILTRO POR GRUPO -->
        {#if (data.sites || []).length > 0}
          <div class="glass p-5 rounded-3xl border border-white/5 space-y-4 relative z-20">
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onclick={() => (assignTableGroupFilter = "")}
                class="px-3.5 py-2 rounded-2xl border text-[11px] font-black transition-all cursor-pointer flex items-center gap-2 {assignTableGroupFilter === ''
                  ? 'bg-brand-600 text-white border-brand-500 shadow-lg shadow-brand-600/20'
                  : 'bg-surface-base/60 border-border-subtle text-text-muted hover:border-brand-500/30 hover:text-text-base'}"
              >
                <span>Todos</span>
                <span class="px-1.5 py-0.5 rounded-lg text-[10px] {assignTableGroupFilter === '' ? 'bg-white/20 text-white' : 'bg-surface-soft text-text-base'}">
                  {(data.sites || []).length} ubic.
                </span>
              </button>

              {#each groupWorkloadSummary as g}
                {@const isActive = assignTableGroupFilter === g.id}
                {@const hasArtEst = g.artR1 > 0 || g.artR2 > 0 || g.artR3 > 0}
                <button
                  type="button"
                  onclick={() => (assignTableGroupFilter = isActive ? "" : g.id)}
                  class="px-3.5 py-2 rounded-2xl border text-[11px] font-black transition-all cursor-pointer flex flex-wrap items-center gap-1.5 {isActive
                    ? 'bg-brand-600 text-white border-brand-500 shadow-lg shadow-brand-600/20'
                    : 'bg-surface-base/60 border-border-subtle text-text-base hover:border-brand-500/30'}"
                  title={hasArtEst
                    ? `R1: ${g.r1} ubic. (${g.artR1} art.) · R2: ${g.r2} ubic. (${g.artR2} art.)${g.r3 > 0 ? ` · R3: ${g.r3} ubic. (${g.artR3} art.)` : ''}`
                    : `R1: ${g.r1} ubic. · R2: ${g.r2} ubic.${g.r3 > 0 ? ` · R3: ${g.r3} ubic.` : ''}`}
                >
                  <span>{g.name}</span>
                  <span class="px-1.5 py-0.5 rounded-lg text-[10px] font-mono {isActive ? 'bg-white/20 text-white' : 'bg-blue-500/10 text-blue-400'}">
                    R1:{g.r1}
                  </span>
                  <span class="px-1.5 py-0.5 rounded-lg text-[10px] font-mono {isActive ? 'bg-white/20 text-white' : 'bg-amber-500/10 text-amber-400'}">
                    R2:{g.r2}
                  </span>
                  {#if g.r3 > 0}
                    <span class="px-1.5 py-0.5 rounded-lg text-[10px] font-mono {isActive ? 'bg-white/20 text-white' : 'bg-purple-500/10 text-purple-400'}">
                      R3:{g.r3}
                    </span>
                  {/if}
                  {#if hasArtEst}
                    <span class="text-[10px] font-bold {isActive ? 'text-white/80' : 'text-text-muted'}">
                      ({g.artR1 + g.artR2 + g.artR3} art.)
                    </span>
                  {/if}
                </button>
              {/each}
            </div>

            <div class="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div class="md:col-span-4">
                <Combobox
                  options={assignTableGroupOptions}
                  bind:value={assignTableGroupFilter}
                  placeholder="Filtrar por grupo..."
                  allLabel="Todos los grupos"
                  icon={Users}
                  portal={true}
                  buttonClass="h-10 rounded-2xl text-xs bg-surface-base border border-border-subtle"
                  class="w-full"
                />
              </div>
              <div class="md:col-span-3 flex items-center gap-1 p-1 rounded-2xl bg-surface-base border border-border-subtle">
                {#each [
                  { val: "", label: "Todas" },
                  { val: "1", label: "R1" },
                  { val: "2", label: "R2" },
                  { val: "3", label: "R3" },
                ] as rOpt}
                  <button
                    type="button"
                    onclick={() => (assignTableRoundFilter = rOpt.val as "" | "1" | "2" | "3")}
                    class="flex-1 h-8 rounded-xl text-[11px] font-black transition-all cursor-pointer {assignTableRoundFilter === rOpt.val
                      ? 'bg-brand-600 text-white shadow'
                      : 'text-text-muted hover:text-text-base'}"
                  >
                    {rOpt.label}
                  </button>
                {/each}
              </div>
              <div class="md:col-span-5 flex items-center gap-3">
                <div class="flex-1">
                  <SearchBar
                    bind:value={assignTableSearch}
                    placeholder="Buscar ubicación en asignaciones..."
                    compact={true}
                  />
                </div>
                <span class="text-[11px] font-bold text-text-muted whitespace-nowrap">
                  {filteredAssignedSites.length} / {(data.sites || []).length}
                </span>
              </div>
            </div>
          </div>
        {/if}

        <div class="glass rounded-[32px] border border-white/5 overflow-hidden shadow-2xl relative z-10">
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="bg-surface-soft/50 border-b border-border-subtle text-[10px] font-black uppercase tracking-wider text-text-muted">
                  <th class="px-5 py-4">Ubicación Profit</th>
                  <th class="px-5 py-4">Ronda 1 (1er Conteo)</th>
                  <th class="px-5 py-4">Ronda 2 (2do Conteo — Grupo Distinto)</th>
                  <th class="px-5 py-4">Ronda 3 (Desempate)</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border-subtle/40 text-xs font-semibold">
                {#each filteredAssignedSites as site}
                  {@const r1Assign = assignmentMap.get(`${site.id}::1`)}
                  {@const r2Assign = assignmentMap.get(`${site.id}::2`)}
                  {@const r3Assign = assignmentMap.get(`${site.id}::3`)}
                  {@const hasAnyEntries = Boolean(
                    (r1Assign && data.assignmentStats?.[r1Assign.id]?.entries) ||
                    (r2Assign && data.assignmentStats?.[r2Assign.id]?.entries) ||
                    (r3Assign && data.assignmentStats?.[r3Assign.id]?.entries)
                  )}
                  <tr>
                    <td class="px-5 py-4 font-black text-text-base whitespace-nowrap">
                      <div class="flex items-center justify-between gap-2">
                        <div>
                          <span class="text-[10px] font-mono text-brand-400 block">{site.code}</span>
                          {site.name}
                        </div>
                        {#if data.canDelete && !hasAnyEntries}
                          <form
                            method="POST"
                            action="?/deleteSite"
                            use:enhance={() => {
                              return async ({ result }) => {
                                if (result.type === "success") {
                                  toast.success("Ubicación quitada de la jornada.");
                                  await invalidateAll();
                                } else if (result.type === "failure") {
                                  toast.error((result.data as any)?.message || "No se pudo quitar.");
                                }
                              };
                            }}
                          >
                            <input type="hidden" name="site_id" value={site.id} />
                            <button
                              type="submit"
                              class="p-1.5 rounded-lg bg-surface-soft hover:bg-red-500/15 text-text-muted hover:text-red-400 cursor-pointer"
                              title="Quitar ubicación de la jornada"
                            >
                              <Trash2 size={13} />
                            </button>
                          </form>
                        {/if}
                      </div>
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
                                        toast.success(
                                          (result.data as any)?.message || "Sitio reabierto.",
                                        );
                                        await invalidateAll();
                                      } else if (result.type === "failure") {
                                        toast.error(
                                          (result.data as any)?.message || "No se pudo reabrir el sitio.",
                                        );
                                      } else if (result.type === "error") {
                                        toast.error(
                                          (result.error as any)?.message || "Error al reabrir el sitio.",
                                        );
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
                {:else}
                  <tr>
                    <td colspan="4" class="px-5 py-12 text-center text-text-muted font-bold text-xs">
                      No hay ubicaciones que coincidan con el filtro seleccionado.
                    </td>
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
            <div class="filter-tabs">
              {#each [
                { id: "full", label: "Consolidado General (C1/C2/C3 vs Sistema)" },
                { id: "r1_vs_sys", label: "1er Conteo vs Sistema" },
                { id: "r1_r2_vs_sys", label: "1er y 2do Conteo vs Sistema" },
              ] as mode}
                <button
                  type="button"
                  onclick={() => (reportMode = mode.id as any)}
                  class="filter-tab {reportMode === mode.id
                    ? 'filter-tab-active'
                    : 'filter-tab-inactive'}"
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

          <div class="space-y-3">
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

            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-3 items-center">
              <div class="flex items-center gap-2 lg:col-span-6">
                <SearchBar
                  bind:value={reportSearch}
                  placeholder="Filtrar por código, descripción, ref..."
                  className="flex-1"
                  compact={true}
                />
                <BarcodeScanner
                  onScan={(code) => {
                    reportSearch = code;
                  }}
                />
              </div>

              <div class="lg:col-span-3">
                <Combobox
                  options={reportUbicacionOptions}
                  bind:value={reportUbicacion}
                  placeholder="Ubicaciones (Todas)"
                  allLabel="Ubicaciones (Todas)"
                  icon={MapPin}
                  portal={true}
                  buttonClass="h-10"
                  class="w-full"
                />
              </div>

              <div class="lg:col-span-3">
                <Combobox
                  options={groupOptions}
                  bind:value={reportGroupId}
                  placeholder="Grupos (Todos)"
                  allLabel="Grupos (Todos)"
                  icon={Users}
                  portal={true}
                  buttonClass="h-10"
                  class="w-full"
                />
              </div>

              <div class="lg:col-span-4">
                <Combobox
                  options={lineaOptions}
                  bind:value={reportLinea}
                  placeholder="Líneas (Todas)"
                  allLabel="Líneas (Todas)"
                  portal={true}
                  buttonClass="h-10"
                  class="w-full"
                />
              </div>

              <div class="lg:col-span-4">
                <Combobox
                  options={sublineaOptions}
                  bind:value={reportSublinea}
                  placeholder="Sublíneas (Todas)"
                  allLabel="Sublíneas (Todas)"
                  portal={true}
                  buttonClass="h-10"
                  class="w-full"
                />
              </div>

              <div class="lg:col-span-4">
                <Combobox
                  options={categoriaOptions}
                  bind:value={reportCategoria}
                  placeholder="Categorías (Todas)"
                  allLabel="Categorías (Todas)"
                  portal={true}
                  buttonClass="h-10"
                  class="w-full"
                />
              </div>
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
                {#if reportPageRows.length === 0}
                  <tr>
                    <td colspan="12" class="px-6 py-16 text-center text-text-muted">
                      <Package size={36} class="mx-auto mb-3 opacity-30" />
                      <p class="font-bold text-sm">No se encontraron artículos con los filtros aplicados</p>
                      {#if reportSearch || reportLinea || reportSublinea || reportCategoria || reportUbicacion || reportGroupId || filterMode !== "all"}
                        <button
                          type="button"
                          onclick={() => {
                            reportSearch = "";
                            reportLinea = "";
                            reportSublinea = "";
                            reportCategoria = "";
                            reportUbicacion = "";
                            reportGroupId = "";
                            filterMode = "all";
                          }}
                          class="mt-3 px-4 py-2 rounded-xl bg-brand-500/10 hover:bg-brand-500/20 text-brand-400 text-xs font-black cursor-pointer"
                        >
                          Limpiar filtros
                        </button>
                      {/if}
                    </td>
                  </tr>
                {:else}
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
                {/if}
              </tbody>
            </table>
          </div>

          <div class="px-6 py-4 bg-surface-soft/40 border-t border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p class="text-[10px] font-black uppercase tracking-widest text-text-muted">
              Página {reportPage} de {reportTotalPages} ({formatNum(filteredReportArticles.length, 0)} artículos)
            </p>
            <div class="flex items-center gap-3 self-end sm:self-auto">
              <div class="w-40">
                <Combobox
                  options={pageSizeOptions}
                  bind:value={reportPageSizeStr}
                  clearable={false}
                  searchable={false}
                  direction="up"
                  portal={true}
                  buttonClass="h-9 text-xs"
                  class="w-full"
                />
              </div>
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
          </div>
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

{#if refreshSnapshotModalOpen && session}
  <div class="fixed inset-0 z-50 flex items-center justify-center p-4" transition:fade>
    <div
      class="absolute inset-0 bg-black/60 backdrop-blur-sm"
      onclick={() => !isRefreshingSnapshot && (refreshSnapshotModalOpen = false)}
      onkeydown={(e) => e.key === "Escape" && !isRefreshingSnapshot && (refreshSnapshotModalOpen = false)}
      role="button"
      tabindex="-1"
    ></div>

    <div class="bg-surface-raised w-full max-w-lg rounded-[32px] border border-border-bold shadow-2xl relative z-10 overflow-hidden text-text-base p-6 space-y-5">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2.5">
          <div class="h-10 w-10 rounded-2xl bg-brand-500/15 text-brand-400 flex items-center justify-center">
            <RefreshCw size={20} />
          </div>
          <div>
            <h2 class="text-lg font-black">Actualizar Foto del Sistema</h2>
            <p class="text-[11px] text-text-muted">{session.branch_name} ({session.des_alma || session.co_alma})</p>
          </div>
        </div>
        <button
          type="button"
          onclick={() => (refreshSnapshotModalOpen = false)}
          disabled={isRefreshingSnapshot}
          class="p-2 rounded-full hover:bg-surface-soft text-text-muted cursor-pointer disabled:opacity-40"
        >
          <X size={18} />
        </button>
      </div>

      <p class="text-xs text-text-muted leading-relaxed">
        Vuelve a consultar <strong>Stock Actual (ACT)</strong>, <strong>Por Despachar (DES)</strong> y ubicaciones actuales en Profit Plus.
        No se borran grupos, asignaciones ni registros de conteo.
      </p>

      <div class="space-y-2.5">
        <button
          type="button"
          onclick={() => (refreshSnapshotScope = "all")}
          class="w-full text-left p-4 rounded-2xl border transition-all cursor-pointer {refreshSnapshotScope === 'all'
            ? 'bg-brand-500/10 border-brand-500/40'
            : 'bg-surface-base border-border-subtle hover:border-brand-500/25'}"
        >
          <p class="text-xs font-black text-text-base">Todo el catálogo</p>
          <p class="text-[11px] text-text-muted mt-0.5">
            Recomendado justo al cerrar tienda o antes de empezar a contar. Actualiza todos los artículos del almacén.
          </p>
        </button>

        <button
          type="button"
          onclick={() => (refreshSnapshotScope = "uncounted_only")}
          class="w-full text-left p-4 rounded-2xl border transition-all cursor-pointer {refreshSnapshotScope === 'uncounted_only'
            ? 'bg-brand-500/10 border-brand-500/40'
            : 'bg-surface-base border-border-subtle hover:border-brand-500/25'}"
        >
          <p class="text-xs font-black text-text-base">Solo artículos aún no contados</p>
          <p class="text-[11px] text-text-muted mt-0.5">
            Recomendado si ya adelantaron conteo de baja rotación con la tienda abierta. Conserva la foto de los artículos ya contados.
          </p>
        </button>
      </div>

      <form
        method="POST"
        action="?/refreshSnapshot"
        use:enhance={() => {
          isRefreshingSnapshot = true;
          return async ({ result }) => {
            isRefreshingSnapshot = false;
            if (result.type === "success") {
              toast.success((result.data as any)?.message || "Foto actualizada correctamente.");
              refreshSnapshotModalOpen = false;
              await invalidateAll();
            } else if (result.type === "failure") {
              toast.error((result.data as any)?.message || "No se pudo actualizar la foto.");
            } else if (result.type === "error") {
              toast.error((result.error as any)?.message || "Error al actualizar la foto.");
            }
          };
        }}
        class="flex gap-3 pt-1"
      >
        <input type="hidden" name="session_id" value={session.id} />
        <input type="hidden" name="scope" value={refreshSnapshotScope} />

        <button
          type="button"
          disabled={isRefreshingSnapshot}
          onclick={() => (refreshSnapshotModalOpen = false)}
          class="flex-1 h-12 rounded-2xl bg-surface-soft border border-border-subtle text-text-muted font-bold text-xs uppercase cursor-pointer disabled:opacity-40"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={isRefreshingSnapshot}
          class="flex-1 h-12 rounded-2xl bg-brand-600 hover:bg-brand-500 text-white font-black text-xs uppercase flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          {#if isRefreshingSnapshot}
            <Loader2 size={16} class="animate-spin" />
            Actualizando...
          {:else}
            <RefreshCw size={16} />
            Actualizar Foto
          {/if}
        </button>
      </form>
    </div>
  </div>
{/if}

