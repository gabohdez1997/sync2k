<!-- src/routes/dashboard/reports/collections-summary/+page.svelte -->
<script lang="ts">
    import { fade, slide } from "svelte/transition";
    import {
        RefreshCw,
        AlertTriangle,
        FileSpreadsheet,
        ClipboardList,
        Wallet,
        Calendar,
        User,
        Landmark,
        CreditCard,
        Check,
        Printer,
        Layers,
        Search,
        X
    } from "lucide-svelte";
    import { goto } from "$app/navigation";
    import { page } from "$app/stores";
    import dayjs from "dayjs";
    import "dayjs/locale/es";

    let { data } = $props();

    dayjs.locale("es");

    let isSearching = $state(false);
    let initializedFromUrl = false;
    const today = dayjs().format("YYYY-MM-DD");

    // Estados de filtro
    let filterBranch = $state("all");
    let filterDesde = $state(today);
    let filterHasta = $state(today);
    let filterCriterio = $state("fe_us_in");
    let filterVista = $state<"bancos" | "cajeros">("bancos");
    let filterModo = $state<"general" | "detallado">("general");
    let filterMoneda = $state<"all" | "BS" | "USD">("all");
    let selectedCashiers = $state<string[]>([]);

    const criterioLabels: Record<string, string> = {
        fe_us_in: "Creación (saCobro.fe_us_in)",
        fe_us_mo: "Modificación (saCobro.fe_us_mo)",
        fecha: "Emisión de Cobro (saCobro.fecha)"
    };
    const criterioLabel = $derived(criterioLabels[filterCriterio] || filterCriterio);

    $effect(() => {
        const sp = $page.url.searchParams;
        filterBranch = data.selectedBranchId || sp.get("branch_id") || "all";
        const legacyFecha = sp.get("fecha") || "";
        filterDesde = data.selectedFechaDesde || sp.get("fecha_desde") || legacyFecha || today;
        filterHasta = data.selectedFechaHasta || sp.get("fecha_hasta") || legacyFecha || filterDesde;
        filterCriterio = data.selectedCriterio || sp.get("criterio") || "fe_us_in";

        if (!initializedFromUrl) {
            const urlVista = sp.get("vista");
            if (urlVista === "bancos" || urlVista === "cajeros") {
                filterVista = urlVista;
            }

            const urlModo = sp.get("modo") || sp.get("tipo");
            if (urlModo === "detallado") {
                filterModo = "detallado";
            } else if (urlModo === "general" || urlModo === "resumen") {
                filterModo = "general";
            }

            const urlMon = sp.get("moneda");
            if (urlMon === "BS" || urlMon === "USD" || urlMon === "all") {
                filterMoneda = urlMon;
            }

            const cajerosRaw = sp.get("cajeros");
            if (cajerosRaw !== null) {
                selectedCashiers = cajerosRaw
                    .split(",")
                    .map((c) => c.trim().toUpperCase())
                    .filter(Boolean);
            }
            initializedFromUrl = true;
        }
    });

    async function applyFilters() {
        isSearching = true;
        const params = new URLSearchParams($page.url.searchParams);

        if (filterBranch && filterBranch !== "all") {
            params.set("branch_id", filterBranch);
        } else {
            params.delete("branch_id");
        }

        let desde = filterDesde || today;
        let hasta = filterHasta || desde;
        if (desde > hasta) {
            [desde, hasta] = [hasta, desde];
            filterDesde = desde;
            filterHasta = hasta;
        }

        params.set("fecha_desde", desde);
        params.set("fecha_hasta", hasta);
        params.delete("fecha");
        params.set("criterio", filterCriterio || "fe_us_in");
        params.set("vista", filterVista);
        params.set("modo", filterModo);
        params.set("moneda", filterMoneda);

        if (selectedCashiers.length > 0) {
            params.set("cajeros", selectedCashiers.join(","));
        } else {
            params.delete("cajeros");
        }

        try {
            await goto(`?${params.toString()}`, {
                invalidateAll: true,
                noScroll: true,
                keepFocus: true
            });
        } finally {
            isSearching = false;
        }
    }

    function applyDatePreset(preset: "hoy" | "ayer" | "7dias" | "mes") {
        const now = dayjs();
        if (preset === "hoy") {
            filterDesde = now.format("YYYY-MM-DD");
            filterHasta = now.format("YYYY-MM-DD");
        } else if (preset === "ayer") {
            const y = now.subtract(1, "day").format("YYYY-MM-DD");
            filterDesde = y;
            filterHasta = y;
        } else if (preset === "7dias") {
            filterDesde = now.subtract(6, "day").format("YYYY-MM-DD");
            filterHasta = now.format("YYYY-MM-DD");
        } else if (preset === "mes") {
            filterDesde = now.startOf("month").format("YYYY-MM-DD");
            filterHasta = now.format("YYYY-MM-DD");
        }
        applyFilters();
    }

    function toggleCashier(code: string) {
        const norm = code.trim().toUpperCase();
        if (selectedCashiers.includes(norm)) {
            selectedCashiers = selectedCashiers.filter((c) => c !== norm);
        } else {
            selectedCashiers = [...selectedCashiers, norm];
        }
    }

    function clearCashiers() {
        selectedCashiers = [];
    }

    function setVista(v: "bancos" | "cajeros") {
        filterVista = v;
    }

    function setModo(m: "general" | "detallado") {
        filterModo = m;
    }

    function setMoneda(mon: "all" | "BS" | "USD") {
        filterMoneda = mon;
    }

    function formatFormaPag(code: string, moneda?: string): string {
        const c = (code || "").trim().toUpperCase();
        if (c === "TP") {
            return (moneda || "").toUpperCase() === "USD" ? "Transferencia / Divisa" : "Transferencia";
        }
        if (c === "DP") return "Depósito / Pago Móvil";
        if (c === "TJ") return "Tarjeta (POS)";
        if (c === "CH") return "Cheque";
        if (c === "EF") return "Efectivo";
        return c || "N/A";
    }

    function formaPagBadgeClass(code: string): string {
        const c = (code || "").trim().toUpperCase();
        if (c === "TP") return "bg-violet-500/15 text-violet-600 dark:text-violet-400 border-violet-500/25";
        if (c === "DP") return "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/25";
        if (c === "TJ") return "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25";
        if (c === "CH") return "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/25";
        return "bg-surface-strong text-text-base border-border-subtle";
    }

    const reportData = $derived(data.report?.data || []);
    const tasaDia = $derived(data.report?.tasa_dia || 1);

    // Lista de cajeros disponibles en el rango consultado
    const availableCashiers = $derived.by(() => {
        const map = new Map<
            string,
            { usuario: string; usuario_nombre: string; operaciones: number; total_bs: number; total_usd: number }
        >();
        for (const row of reportData) {
            const uid = String(row.usuario || "").trim().toUpperCase();
            if (!uid) continue;
            if (!map.has(uid)) {
                map.set(uid, {
                    usuario: uid,
                    usuario_nombre: String(row.usuario_nombre || uid),
                    operaciones: 0,
                    total_bs: 0,
                    total_usd: 0
                });
            }
            const entry = map.get(uid)!;
            entry.operaciones += Number(row.operaciones || 0);
            entry.total_bs += Number(row.total_bs || 0);
            entry.total_usd += Number(row.total_usd || 0);
        }
        return Array.from(map.values()).sort((a, b) =>
            a.usuario_nombre.localeCompare(b.usuario_nombre, "es")
        );
    });

    // Filas filtradas por los cajeros seleccionados
    const cashierFilteredRows = $derived.by(() => {
        if (selectedCashiers.length === 0) return reportData;
        const set = new Set(selectedCashiers);
        return reportData.filter((row: any) => set.has(String(row.usuario || "").trim().toUpperCase()));
    });

    // Resuelve código/nombre/moneda de banco incluso si el agente aún no se ha reiniciado
    const LEGACY_BANK_MAP: Record<string, { codigo: string; nombre: string; moneda?: string }> = {
        BANES2: { codigo: "0134", nombre: "BANESCO BANCO UNIVERSAL", moneda: "BS" },
        BANESC: { codigo: "0134", nombre: "BANESCO BANCO UNIVERSAL", moneda: "BS" },
        BANES4: { codigo: "0134", nombre: "BANESCO BANCO UNIVERSAL", moneda: "BS" },
        CUSTBA: { codigo: "0134", nombre: "BANESCO (CUSTODIA)", moneda: "USD" },
        VENEZ: { codigo: "0102", nombre: "BANCO DE VENEZUELA", moneda: "BS" },
        MERC: { codigo: "0105", nombre: "BANCO MERCANTIL", moneda: "BS" },
        MERCA4: { codigo: "0105", nombre: "BANCO MERCANTIL", moneda: "BS" },
        BCARIB: { codigo: "0114", nombre: "BANCARIBE", moneda: "BS" },
        PROVIN: { codigo: "0108", nombre: "BANCO PROVINCIAL", moneda: "BS" },
        PROVI4: { codigo: "0108", nombre: "BANCO PROVINCIAL", moneda: "BS" },
        TESORO: { codigo: "0163", nombre: "BANCO DEL TESORO", moneda: "BS" },
        BANPLU: { codigo: "0174", nombre: "BANPLUS", moneda: "BS" },
        "100XBA": { codigo: "0156", nombre: "100% BANCO", moneda: "BS" },
        ZELLE: { codigo: "ZELLE", nombre: "ZELLE", moneda: "USD" },
        USDT: { codigo: "USDT", nombre: "BINANCE (USDT)", moneda: "USD" }
    };

    function resolveBankMeta(row: any) {
        const rawCode = String(row.banco_codigo || "").trim();
        const rawName = String(row.banco_nombre || "").trim();
        const rawDet = String(row.detalle || "").trim().toUpperCase();
        const rawMon = String(row.cuenta_moneda || "").trim().toUpperCase();
        const fallback = LEGACY_BANK_MAP[rawDet];

        const codigo = rawCode || fallback?.codigo || "";
        const nombre = rawName || fallback?.nombre || rawDet || "SIN BANCO";
        const moneda = rawMon || fallback?.moneda || "BS";
        return { codigo, nombre, moneda };
    }

    // ── VISTA BANCOS ──────────────────────────────────────────────────
    const bankFilteredRows = $derived.by(() => {
        return cashierFilteredRows.filter((row: any) => {
            const fp = String(row.forma_pag || "").trim().toUpperCase();
            if (fp === "EF") return false;
            if (filterMoneda !== "all") {
                const { moneda } = resolveBankMeta(row);
                if (moneda !== filterMoneda) return false;
            }
            return true;
        });
    });

    const groupedByBank = $derived.by(() => {
        const map = new Map<
            string,
            {
                key: string;
                banco_codigo: string;
                banco_nombre: string;
                cuenta_moneda: string;
                operaciones: number;
                total_bs: number;
                total_usd: number;
                items: Array<{
                    forma_pag: string;
                    forma_label: string;
                    cuentas: string[];
                    cuenta_moneda: string;
                    operaciones: number;
                    total_bs: number;
                    total_usd: number;
                }>;
            }
        >();

        for (const row of bankFilteredRows) {
            const { codigo, nombre, moneda } = resolveBankMeta(row);
            const bankKey = `${codigo || nombre}__${moneda}`;

            if (!map.has(bankKey)) {
                map.set(bankKey, {
                    key: bankKey,
                    banco_codigo: codigo,
                    banco_nombre: nombre,
                    cuenta_moneda: moneda,
                    operaciones: 0,
                    total_bs: 0,
                    total_usd: 0,
                    items: []
                });
            }

            const bank = map.get(bankKey)!;
            const fp = String(row.forma_pag || "").trim().toUpperCase();
            const det = String(row.detalle || "---").trim();
            const ops = Number(row.operaciones || 0);
            const bs = Number(row.total_bs || 0);
            const usd = Number(row.total_usd || 0);

            bank.operaciones += ops;
            bank.total_bs += bs;
            bank.total_usd += usd;

            // Agrupa por instrumento dentro del banco, sumando cuentas y cajeros seleccionados
            const existingItem = bank.items.find((it) => it.forma_pag === fp);
            if (existingItem) {
                existingItem.operaciones += ops;
                existingItem.total_bs += bs;
                existingItem.total_usd += usd;
                if (det && det !== "---" && !existingItem.cuentas.includes(det)) {
                    existingItem.cuentas.push(det);
                }
            } else {
                bank.items.push({
                    forma_pag: fp,
                    forma_label: formatFormaPag(fp, moneda),
                    cuentas: det && det !== "---" ? [det] : [],
                    cuenta_moneda: moneda,
                    operaciones: ops,
                    total_bs: bs,
                    total_usd: usd
                });
            }
        }

        const result = Array.from(map.values()).sort((a, b) => b.total_bs - a.total_bs);
        for (const bank of result) {
            bank.items.sort((a, b) => b.total_bs - a.total_bs);
            for (const it of bank.items) {
                it.cuentas.sort();
            }
        }
        return result;
    });

    const bankInstrumentSummary = $derived.by(() => {
        const map = new Map<
            string,
            { forma_pag: string; label: string; operaciones: number; total_bs: number; total_usd: number }
        >();
        for (const row of bankFilteredRows) {
            const fp = String(row.forma_pag || "").trim().toUpperCase();
            if (!map.has(fp)) {
                map.set(fp, {
                    forma_pag: fp,
                    label: formatFormaPag(fp),
                    operaciones: 0,
                    total_bs: 0,
                    total_usd: 0
                });
            }
            const item = map.get(fp)!;
            item.operaciones += Number(row.operaciones || 0);
            item.total_bs += Number(row.total_bs || 0);
            item.total_usd += Number(row.total_usd || 0);
        }
        return Array.from(map.values()).sort((a, b) => b.total_bs - a.total_bs);
    });

    const bankStats = $derived.by(() => {
        let totalBs = 0;
        let totalUsd = 0;
        let totalOps = 0;
        for (const b of groupedByBank) {
            totalBs += b.total_bs;
            totalUsd += b.total_usd;
            totalOps += b.operaciones;
        }
        return {
            banksCount: groupedByBank.length,
            totalOps,
            totalBs,
            totalUsd
        };
    });

    // ── VISTA CAJEROS (clásica mejorada) ──────────────────────────────
    const groupedByUser = $derived.by(() => {
        const map = new Map<
            string,
            {
                usuario: string;
                usuario_nombre: string;
                operaciones: number;
                total_bs: number;
                total_usd: number;
                items: Array<{
                    forma_pag: string;
                    forma_label: string;
                    detalle: string;
                    banco_nombre: string;
                    cuenta_desc: string;
                    operaciones: number;
                    total_bs: number;
                    total_usd: number;
                }>;
            }
        >();

        for (const row of cashierFilteredRows) {
            const uid = String(row.usuario || "").trim().toUpperCase();
            if (!map.has(uid)) {
                map.set(uid, {
                    usuario: uid,
                    usuario_nombre: String(row.usuario_nombre || uid),
                    operaciones: 0,
                    total_bs: 0,
                    total_usd: 0,
                    items: []
                });
            }
            const userGroup = map.get(uid)!;
            const fp = String(row.forma_pag || "").trim().toUpperCase();
            const ops = Number(row.operaciones || 0);
            const bs = Number(row.total_bs || 0);
            const usd = Number(row.total_usd || 0);
            const mon = String(row.cuenta_moneda || "BS").trim().toUpperCase();

            if (filterModo === "general") {
                const existing = userGroup.items.find((i) => i.forma_pag === fp);
                if (existing) {
                    existing.operaciones += ops;
                    existing.total_bs += bs;
                    existing.total_usd += usd;
                } else {
                    userGroup.items.push({
                        forma_pag: fp,
                        forma_label: formatFormaPag(fp, mon),
                        detalle: "---",
                        banco_nombre: "",
                        cuenta_desc: "",
                        operaciones: ops,
                        total_bs: bs,
                        total_usd: usd
                    });
                }
            } else {
                const bankMeta = fp !== "EF" ? resolveBankMeta(row) : { nombre: "" };
                userGroup.items.push({
                    forma_pag: fp,
                    forma_label: formatFormaPag(fp, mon),
                    detalle: String(row.detalle || "---"),
                    banco_nombre: bankMeta.nombre,
                    cuenta_desc: String(row.cuenta_desc || ""),
                    operaciones: ops,
                    total_bs: bs,
                    total_usd: usd
                });
            }

            userGroup.operaciones += ops;
            userGroup.total_bs += bs;
            userGroup.total_usd += usd;
        }
        return Array.from(map.values()).sort((a, b) => b.total_bs - a.total_bs);
    });

    const userStats = $derived.by(() => {
        let totalBs = 0;
        let totalUsd = 0;
        let totalOps = 0;
        for (const u of groupedByUser) {
            totalBs += u.total_bs;
            totalUsd += u.total_usd;
            totalOps += u.operaciones;
        }
        return { count: groupedByUser.length, totalOps, totalBs, totalUsd };
    });

    function formatBS(val: number | string) {
        const num = Number(val);
        if (isNaN(num)) return "Bs. 0,00";
        return (
            "Bs. " +
            num.toLocaleString("de-DE", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            })
        );
    }

    function formatUSD(val: number | string) {
        const num = Number(val);
        if (isNaN(num)) return "$ 0,00";
        return (
            "$ " +
            num.toLocaleString("de-DE", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            })
        );
    }

    const activeRowCount = $derived(
        filterVista === "bancos" ? groupedByBank.length : groupedByUser.length
    );

    const selectedCashiersLabel = $derived.by(() => {
        if (selectedCashiers.length === 0) return "Todos los cajeros";
        return selectedCashiers
            .map((code) => availableCashiers.find((c) => c.usuario === code)?.usuario_nombre || code)
            .join(", ");
    });

    function exportToExcel() {
        if (activeRowCount === 0) return;

        let csvContent = "\uFEFFsep=;\n";
        const csvNum = (n: number) => n.toFixed(2).replace(".", ",");
        const csvText = (s: string) => `"${String(s || "").trim().replace(/"/g, '""')}"`;

        if (filterVista === "bancos") {
            if (filterModo === "general") {
                csvContent += "Banco Codigo;Banco Nombre;Moneda;Operaciones;Total (BS);Equivalente (USD);Participacion (%)\n";
                for (const b of groupedByBank) {
                    const pct = bankStats.totalBs > 0 ? (b.total_bs / bankStats.totalBs) * 100 : 0;
                    csvContent += `${csvText(b.banco_codigo)};${csvText(b.banco_nombre)};${csvText(b.cuenta_moneda)};${b.operaciones};${csvNum(b.total_bs)};${csvNum(b.total_usd)};${csvNum(pct)}\n`;
                }
                csvContent += `;;TOTAL GENERAL;${bankStats.totalOps};${csvNum(bankStats.totalBs)};${csvNum(bankStats.totalUsd)};100,00\n`;
            } else {
                csvContent += "Banco Codigo;Banco Nombre;Moneda;Codigo Forma;Instrumento de Pago;Cuentas / Puntos;Operaciones;Total (BS);Equivalente (USD)\n";
                for (const b of groupedByBank) {
                    for (const it of b.items) {
                        csvContent += `${csvText(b.banco_codigo)};${csvText(b.banco_nombre)};${csvText(it.cuenta_moneda)};${csvText(it.forma_pag)};${csvText(it.forma_label)};${csvText(it.cuentas.join(", "))};${it.operaciones};${csvNum(it.total_bs)};${csvNum(it.total_usd)}\n`;
                    }
                }
                csvContent += `;;;;;TOTAL GENERAL;${bankStats.totalOps};${csvNum(bankStats.totalBs)};${csvNum(bankStats.totalUsd)}\n`;
            }
        } else {
            if (filterModo === "general") {
                csvContent += "Usuario ID;Nombre Cajero;Codigo Forma;Forma de Pago;Operaciones;Total (BS);Equivalente (USD)\n";
            } else {
                csvContent += "Usuario ID;Nombre Cajero;Codigo Forma;Forma de Pago;Banco;Cuenta / Punto;Detalle;Operaciones;Total (BS);Equivalente (USD)\n";
            }
            for (const u of groupedByUser) {
                for (const item of u.items) {
                    if (filterModo === "general") {
                        csvContent += `${csvText(u.usuario)};${csvText(u.usuario_nombre)};${csvText(item.forma_pag)};${csvText(item.forma_label)};${item.operaciones};${csvNum(item.total_bs)};${csvNum(item.total_usd)}\n`;
                    } else {
                        csvContent += `${csvText(u.usuario)};${csvText(u.usuario_nombre)};${csvText(item.forma_pag)};${csvText(item.forma_label)};${csvText(item.banco_nombre)};${csvText(item.detalle)};${csvText(item.cuenta_desc)};${item.operaciones};${csvNum(item.total_bs)};${csvNum(item.total_usd)}\n`;
                    }
                }
            }
        }

        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const branchName = data.branches.find((b: any) => b.id === filterBranch)?.name || "general";
        const formattedBranch = branchName.toLowerCase().replace(/[^a-z0-9]+/g, "_");
        const filename = `cobros_${filterVista}_${filterModo}_${filterDesde}_${filterHasta}_${formattedBranch}.csv`;

        link.setAttribute("href", url);
        link.setAttribute("download", filename);
        link.style.visibility = "hidden";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }
</script>

<div class="space-y-6 print:space-y-4" in:fade>
    {#if data.error}
        <div
            class="glass border-red-500/20 p-6 rounded-3xl flex items-center gap-6 bg-red-500/5 shadow-xl shadow-red-500/10 print:hidden"
            in:slide
        >
            <div class="h-12 w-12 rounded-2xl bg-red-500/20 flex items-center justify-center text-red-500 shrink-0">
                <AlertTriangle size={24} />
            </div>
            <div class="flex-1">
                <h3 class="text-sm font-black text-red-500 uppercase tracking-widest mb-1">Error de Comunicación</h3>
                <p class="text-text-muted font-bold text-sm leading-relaxed">{data.error}</p>
            </div>
            <button
                type="button"
                onclick={() => window.location.reload()}
                class="px-5 py-2 rounded-xl bg-surface-soft hover:bg-surface-strong border border-border-subtle text-xs font-black transition-all cursor-pointer"
            >
                Reintentar
            </button>
        </div>
    {/if}

    <!-- TOP HEADER -->
    <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:flex-row print:justify-between">
        <div class="flex flex-col gap-1.5">
            <h1 class="text-3xl sm:text-4xl font-black tracking-tight flex items-center gap-3 print:text-2xl">
                {#if filterVista === "bancos"}
                    <Landmark size={36} class="text-brand-500 print:h-7 print:w-7" />
                    Resumen de Cobros en Bancos
                {:else}
                    <ClipboardList size={36} class="text-brand-500 print:h-7 print:w-7" />
                    Resumen de Cobros por Cajero
                {/if}
            </h1>
            <p class="text-text-muted text-sm sm:text-base print:text-xs">
                Rango: <strong>{dayjs(filterDesde).format("DD/MM/YYYY")}</strong> al
                <strong>{dayjs(filterHasta).format("DD/MM/YYYY")}</strong> · Cajeros:
                <strong>{selectedCashiersLabel}</strong> · Tasa ref.: <strong>{formatBS(tasaDia)}</strong>
            </p>
            <div class="hidden print:block text-[10px] text-text-muted">
                <span>Sucursal: <strong>{data.branches.find((b: any) => b.id === filterBranch)?.name || "General"}</strong></span>
                <span class="mx-2">|</span>
                <span>Criterio: <strong>{criterioLabel}</strong></span>
                <span class="mx-2">|</span>
                <span>Modo: <strong>{filterModo.toUpperCase()}</strong></span>
                <span class="mx-2">|</span>
                <span>Generado: <strong>{dayjs().format("DD/MM/YYYY hh:mm A")}</strong></span>
            </div>
        </div>

        <div class="flex flex-wrap items-center gap-2.5 print:hidden">
            <button
                type="button"
                onclick={() => window.print()}
                disabled={activeRowCount === 0}
                class="px-4 py-2.5 bg-surface-raised hover:bg-surface-strong border border-border-subtle text-text-base text-xs font-black rounded-xl transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
                <Printer size={15} />
                Imprimir
            </button>
            <button
                type="button"
                onclick={exportToExcel}
                disabled={activeRowCount === 0}
                class="px-5 py-2.5 bg-brand-600 hover:bg-brand-500 text-white text-xs font-black rounded-xl shadow-lg shadow-brand-600/20 hover:shadow-brand-500/30 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
                <FileSpreadsheet size={16} />
                Exportar Excel
            </button>
        </div>
    </div>

    <!-- METRICS CARDS -->
    {#if filterVista === "bancos"}
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-4 print:grid-cols-4 print:gap-3">
            <div class="bg-surface-raised border border-border-subtle rounded-3xl p-5 print:p-3 print:rounded-xl">
                <div class="p-2 w-fit rounded-xl bg-brand-500/10 text-brand-500 border border-brand-500/20 mb-2.5 print:hidden">
                    <Landmark size={18} />
                </div>
                <p class="text-text-muted text-[11px] font-bold uppercase tracking-wider">Bancos</p>
                <p class="text-2xl sm:text-3xl font-black text-text-base mt-0.5 print:text-lg">{bankStats.banksCount}</p>
                <p class="text-[10px] text-text-muted font-semibold mt-1">Entidades con movimientos</p>
            </div>

            <div class="bg-surface-raised border border-border-subtle rounded-3xl p-5 print:p-3 print:rounded-xl">
                <div class="p-2 w-fit rounded-xl bg-violet-500/10 text-violet-500 border border-violet-500/20 mb-2.5 print:hidden">
                    <Layers size={18} />
                </div>
                <p class="text-text-muted text-[11px] font-bold uppercase tracking-wider">Operaciones</p>
                <p class="text-2xl sm:text-3xl font-black text-text-base mt-0.5 print:text-lg">{bankStats.totalOps}</p>
                <p class="text-[10px] text-text-muted font-semibold mt-1">Transacciones bancarias</p>
            </div>

            <div class="bg-surface-raised border border-border-subtle rounded-3xl p-5 print:p-3 print:rounded-xl">
                <div class="p-2 w-fit rounded-xl bg-blue-500/10 text-blue-500 border border-blue-500/20 mb-2.5 print:hidden">
                    <Wallet size={18} />
                </div>
                <p class="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">Total Bancos (BS)</p>
                <p class="text-2xl sm:text-3xl font-black text-blue-600 dark:text-blue-400 mt-0.5 print:text-lg">{formatBS(bankStats.totalBs)}</p>
                <p class="text-[10px] text-text-muted font-semibold mt-1">Sin incluir efectivo de caja</p>
            </div>

            <div class="bg-surface-raised border border-border-subtle rounded-3xl p-5 print:p-3 print:rounded-xl">
                <div class="p-2 w-fit rounded-xl bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 mb-2.5 print:hidden">
                    <Wallet size={18} />
                </div>
                <p class="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Equivalente (USD)</p>
                <p class="text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5 print:text-lg">{formatUSD(bankStats.totalUsd)}</p>
                <p class="text-[10px] text-text-muted font-semibold mt-1">A tasa de cada cobro</p>
            </div>
        </div>
    {:else}
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 print:grid-cols-3 print:gap-3">
            <div class="bg-surface-raised border border-border-subtle rounded-3xl p-5 print:p-3 print:rounded-xl">
                <div class="p-2 w-fit rounded-xl bg-brand-500/10 text-brand-500 border border-brand-500/20 mb-2.5 print:hidden">
                    <User size={18} />
                </div>
                <p class="text-text-muted text-[11px] font-bold uppercase tracking-wider">Cajas / Usuarios</p>
                <p class="text-2xl sm:text-3xl font-black text-text-base mt-0.5 print:text-lg">{userStats.count}</p>
                <p class="text-[10px] text-text-muted font-semibold mt-1">{userStats.totalOps} operaciones totales</p>
            </div>

            <div class="bg-surface-raised border border-border-subtle rounded-3xl p-5 print:p-3 print:rounded-xl">
                <div class="p-2 w-fit rounded-xl bg-blue-500/10 text-blue-500 border border-blue-500/20 mb-2.5 print:hidden">
                    <Wallet size={18} />
                </div>
                <p class="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">Total Cobrado (BS)</p>
                <p class="text-2xl sm:text-3xl font-black text-blue-600 dark:text-blue-400 mt-0.5 print:text-lg">{formatBS(userStats.totalBs)}</p>
                <p class="text-[10px] text-text-muted font-semibold mt-1">Bancos + Efectivo</p>
            </div>

            <div class="bg-surface-raised border border-border-subtle rounded-3xl p-5 print:p-3 print:rounded-xl">
                <div class="p-2 w-fit rounded-xl bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 mb-2.5 print:hidden">
                    <Wallet size={18} />
                </div>
                <p class="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Equivalente (USD)</p>
                <p class="text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5 print:text-lg">{formatUSD(userStats.totalUsd)}</p>
                <p class="text-[10px] text-text-muted font-semibold mt-1">A tasa de cada cobro</p>
            </div>
        </div>
    {/if}

    <!-- FILTERS BAR -->
    <div class="glass p-5 rounded-3xl border border-border-subtle shadow-xl print:hidden space-y-4">
        <div class="flex flex-wrap items-end gap-3">
            {#if data.branches.length > 1}
                <div class="min-w-[170px] flex-1 flex flex-col gap-1.5">
                    <label for="filter-branch" class="text-[10px] font-black uppercase tracking-wider text-text-muted ml-1">
                        Sucursal
                    </label>
                    <select
                        id="filter-branch"
                        bind:value={filterBranch}
                        onchange={applyFilters}
                        class="w-full bg-surface-base border border-border-subtle rounded-xl px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-brand-500 cursor-pointer"
                    >
                        {#each data.branches as b}
                            <option value={b.id}>{b.name}</option>
                        {/each}
                    </select>
                </div>
            {/if}

            <div class="min-w-[165px] flex-1 flex flex-col gap-1.5">
                <label for="filter-desde" class="text-[10px] font-black uppercase tracking-wider text-text-muted ml-1">
                    Fecha Desde
                </label>
                <div class="relative">
                    <Calendar size={15} class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
                    <input
                        id="filter-desde"
                        type="date"
                        bind:value={filterDesde}
                        class="w-full bg-surface-base border border-border-subtle rounded-xl pl-9 pr-3 py-2.5 text-sm font-semibold outline-none focus:border-brand-500 cursor-pointer"
                    />
                </div>
            </div>

            <div class="min-w-[165px] flex-1 flex flex-col gap-1.5">
                <label for="filter-hasta" class="text-[10px] font-black uppercase tracking-wider text-text-muted ml-1">
                    Fecha Hasta
                </label>
                <div class="relative">
                    <Calendar size={15} class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
                    <input
                        id="filter-hasta"
                        type="date"
                        bind:value={filterHasta}
                        class="w-full bg-surface-base border border-border-subtle rounded-xl pl-9 pr-3 py-2.5 text-sm font-semibold outline-none focus:border-brand-500 cursor-pointer"
                    />
                </div>
            </div>

            <div class="min-w-[210px] flex-1 flex flex-col gap-1.5">
                <label for="filter-criterio" class="text-[10px] font-black uppercase tracking-wider text-text-muted ml-1">
                    Criterio de Fecha
                </label>
                <select
                    id="filter-criterio"
                    bind:value={filterCriterio}
                    onchange={applyFilters}
                    class="w-full bg-surface-base border border-border-subtle rounded-xl px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-brand-500 cursor-pointer"
                >
                    <option value="fe_us_in">Creación (saCobro.fe_us_in)</option>
                    <option value="fe_us_mo">Modificación (saCobro.fe_us_mo)</option>
                    <option value="fecha">Emisión / Cobro (saCobro.fecha)</option>
                </select>
            </div>

            <button
                type="button"
                onclick={applyFilters}
                disabled={isSearching}
                class="px-5 py-2.5 bg-brand-600 hover:bg-brand-500 text-white text-xs font-black rounded-xl shadow-md transition-all flex items-center gap-2 cursor-pointer disabled:opacity-60 h-[42px]"
            >
                {#if isSearching}
                    <RefreshCw size={15} class="animate-spin" />
                {:else}
                    <Search size={15} />
                {/if}
                Consultar
            </button>
        </div>

        <!-- Presets + Vista / Modo / Moneda -->
        <div class="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
            <!-- Presets de fecha -->
            <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[10px] font-black uppercase tracking-wider text-text-muted mr-1">Rápido:</span>
                <button
                    type="button"
                    onclick={() => applyDatePreset("hoy")}
                    class="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-border-subtle bg-surface-soft text-text-muted hover:text-text-base hover:bg-surface-strong transition-colors cursor-pointer"
                >
                    Hoy
                </button>
                <button
                    type="button"
                    onclick={() => applyDatePreset("ayer")}
                    class="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-border-subtle bg-surface-soft text-text-muted hover:text-text-base hover:bg-surface-strong transition-colors cursor-pointer"
                >
                    Ayer
                </button>
                <button
                    type="button"
                    onclick={() => applyDatePreset("7dias")}
                    class="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-border-subtle bg-surface-soft text-text-muted hover:text-text-base hover:bg-surface-strong transition-colors cursor-pointer"
                >
                    Últimos 7 días
                </button>
                <button
                    type="button"
                    onclick={() => applyDatePreset("mes")}
                    class="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-border-subtle bg-surface-soft text-text-muted hover:text-text-base hover:bg-surface-strong transition-colors cursor-pointer"
                >
                    Este Mes
                </button>
            </div>

            <div class="flex flex-wrap items-center gap-3">
                <!-- Vista -->
                <div class="inline-flex rounded-xl bg-surface-soft p-1 border border-border-subtle">
                    <button
                        type="button"
                        onclick={() => setVista("bancos")}
                        class="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer {filterVista === 'bancos'
                            ? 'bg-brand-600 text-white shadow-sm'
                            : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
                    >
                        <Landmark size={13} />
                        Cobros en Bancos
                    </button>
                    <button
                        type="button"
                        onclick={() => setVista("cajeros")}
                        class="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer {filterVista === 'cajeros'
                            ? 'bg-brand-600 text-white shadow-sm'
                            : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
                    >
                        <User size={13} />
                        Por Cajero
                    </button>
                </div>

                <!-- Modo -->
                <div class="inline-flex rounded-xl bg-surface-soft p-1 border border-border-subtle">
                    <button
                        type="button"
                        onclick={() => setModo("general")}
                        class="px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer {filterModo === 'general'
                            ? 'bg-brand-600 text-white shadow-sm'
                            : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
                    >
                        General (Totalizado)
                    </button>
                    <button
                        type="button"
                        onclick={() => setModo("detallado")}
                        class="px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer {filterModo === 'detallado'
                            ? 'bg-brand-600 text-white shadow-sm'
                            : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
                    >
                        Detallado (Por Instrumento)
                    </button>
                </div>

                <!-- Moneda (solo vista Bancos) -->
                {#if filterVista === "bancos"}
                    <div class="inline-flex rounded-xl bg-surface-soft p-1 border border-border-subtle">
                        <button
                            type="button"
                            onclick={() => setMoneda("all")}
                            class="px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer {filterMoneda === 'all'
                                ? 'bg-brand-600 text-white shadow-sm'
                                : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
                        >
                            Todas
                        </button>
                        <button
                            type="button"
                            onclick={() => setMoneda("BS")}
                            class="px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer {filterMoneda === 'BS'
                                ? 'bg-brand-600 text-white shadow-sm'
                                : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
                        >
                            Bs
                        </button>
                        <button
                            type="button"
                            onclick={() => setMoneda("USD")}
                            class="px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer {filterMoneda === 'USD'
                                ? 'bg-brand-600 text-white shadow-sm'
                                : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
                        >
                            USD / Zelle
                        </button>
                    </div>
                {/if}
            </div>
        </div>

        <!-- Selector Multi-Cajero -->
        {#if availableCashiers.length > 0}
            <div class="pt-3 border-t border-border-subtle space-y-2">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-[10px] font-black uppercase tracking-wider text-text-muted flex items-center gap-1.5">
                        <User size={12} class="text-brand-500" />
                        Filtrar por Cajero(s) — puedes seleccionar 1 o varios:
                    </span>
                    {#if selectedCashiers.length > 0}
                        <button
                            type="button"
                            onclick={clearCashiers}
                            class="text-[11px] font-bold text-rose-500 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                            <X size={12} />
                            Limpiar ({selectedCashiers.length})
                        </button>
                    {/if}
                </div>

                <div class="flex flex-wrap gap-1.5">
                    <button
                        type="button"
                        onclick={clearCashiers}
                        class="px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer {selectedCashiers.length === 0
                            ? 'bg-brand-600 border-brand-600 text-white shadow-sm'
                            : 'bg-surface-soft border-border-subtle text-text-muted hover:text-text-base hover:bg-surface-strong'}"
                    >
                        {#if selectedCashiers.length === 0}<Check size={12} />{/if}
                        Todos ({availableCashiers.length})
                    </button>

                    {#each availableCashiers as c (c.usuario)}
                        {@const active = selectedCashiers.includes(c.usuario)}
                        <button
                            type="button"
                            onclick={() => toggleCashier(c.usuario)}
                            class="px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer {active
                                ? 'bg-brand-600 border-brand-600 text-white shadow-sm'
                                : 'bg-surface-soft border-border-subtle text-text-muted hover:text-text-base hover:bg-surface-strong'}"
                        >
                            {#if active}<Check size={12} />{/if}
                            <span>{c.usuario_nombre}</span>
                            <span class="font-mono text-[10px] opacity-80">({c.usuario})</span>
                        </button>
                    {/each}
                </div>
            </div>
        {/if}
    </div>

    <!-- CONTENIDO DEL REPORTE -->
    {#if filterVista === "bancos"}
        {#if groupedByBank.length === 0}
            <div class="glass rounded-3xl border border-border-subtle p-16 flex justify-center">
                {#if isSearching}
                    <div class="flex flex-col items-center gap-3 text-text-muted font-bold">
                        <RefreshCw size={24} class="animate-spin text-brand-500" />
                        <span>Consultando cobros en bancos...</span>
                    </div>
                {:else}
                    <div class="flex flex-col items-center gap-2 text-text-muted font-bold text-center">
                        <AlertTriangle size={32} class="text-amber-500/60" />
                        <span>No se encontraron cobros bancarios para el rango y cajeros seleccionados.</span>
                    </div>
                {/if}
            </div>
        {:else if filterModo === "general"}
            <!-- MODO GENERAL: TOTALIZADO POR BANCO -->
            <div class="glass rounded-3xl border border-border-subtle overflow-hidden shadow-2xl">
                <div class="px-6 py-4 border-b border-border-subtle bg-surface-soft/80 flex items-center justify-between">
                    <div class="flex items-center gap-2.5">
                        <Landmark size={18} class="text-brand-500" />
                        <h2 class="text-sm font-black text-text-base">Totalizado General por Banco</h2>
                    </div>
                    <span class="text-xs font-bold text-text-muted">{groupedByBank.length} banco(s)</span>
                </div>

                <div class="overflow-x-auto">
                    <table class="w-full border-collapse text-left text-sm print:text-xs">
                        <thead>
                            <tr class="bg-surface-base text-text-muted font-black uppercase tracking-wider text-[10px] border-b border-border-subtle print:bg-gray-100 print:text-black">
                                <th class="px-6 py-3.5 print:px-3 print:py-2">Banco</th>
                                <th class="px-4 py-3.5 text-center print:px-2 print:py-2">Moneda</th>
                                <th class="px-4 py-3.5 text-center print:px-2 print:py-2">Operaciones</th>
                                <th class="px-6 py-3.5 text-right print:px-3 print:py-2">Monto Cobrado (BS)</th>
                                <th class="px-6 py-3.5 text-right print:px-3 print:py-2">Equivalente (USD)</th>
                                <th class="px-6 py-3.5 text-right print:px-3 print:py-2">% Part.</th>
                            </tr>
                        </thead>
                        <tbody class="divide-y divide-border-subtle text-text-base print:text-black">
                            {#each groupedByBank as b (b.key)}
                                {@const pct = bankStats.totalBs > 0 ? (b.total_bs / bankStats.totalBs) * 100 : 0}
                                <tr class="hover:bg-surface-soft/50 transition-colors">
                                    <td class="px-6 py-3.5 print:px-3 print:py-2">
                                        <p class="font-bold text-sm text-text-base print:text-black">{b.banco_nombre}</p>
                                        {#if b.banco_codigo}
                                            <p class="text-[11px] font-mono text-text-muted">{b.banco_codigo}</p>
                                        {/if}
                                    </td>
                                    <td class="px-4 py-3.5 text-center">
                                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-black border {b.cuenta_moneda === 'USD'
                                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                                            : 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/25'}">
                                            {b.cuenta_moneda}
                                        </span>
                                    </td>
                                    <td class="px-4 py-3.5 text-center font-mono font-bold text-xs text-text-muted">
                                        {b.operaciones > 0 ? b.operaciones : "—"}
                                    </td>
                                    <td class="px-6 py-3.5 text-right font-bold text-blue-500 print:text-black print:px-3 print:py-2">
                                        {formatBS(b.total_bs)}
                                    </td>
                                    <td class="px-6 py-3.5 text-right font-black text-emerald-500 print:text-black print:px-3 print:py-2">
                                        {formatUSD(b.total_usd)}
                                    </td>
                                    <td class="px-6 py-3.5 text-right font-mono text-xs text-text-muted">
                                        {pct.toFixed(1)}%
                                    </td>
                                </tr>
                            {/each}
                        </tbody>
                        <tfoot>
                            <tr class="bg-surface-soft/90 border-t-2 border-border-bold font-black text-sm print:bg-gray-100 print:text-black">
                                <td class="px-6 py-4 print:px-3 print:py-2" colspan="2">TOTAL GENERAL BANCOS</td>
                                <td class="px-4 py-4 text-center font-mono">{bankStats.totalOps > 0 ? bankStats.totalOps : "—"}</td>
                                <td class="px-6 py-4 text-right text-blue-500 print:text-black">{formatBS(bankStats.totalBs)}</td>
                                <td class="px-6 py-4 text-right text-emerald-500 print:text-black">{formatUSD(bankStats.totalUsd)}</td>
                                <td class="px-6 py-4 text-right font-mono text-xs">100.0%</td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
            </div>
        {:else}
            <!-- MODO DETALLADO: DESGLOSE POR BANCO E INSTRUMENTO DE PAGO -->
            <div class="space-y-5">
                <!-- Resumen global por instrumento -->
                {#if bankInstrumentSummary.length > 0}
                    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {#each bankInstrumentSummary as inst (inst.forma_pag)}
                            <div class="glass rounded-2xl p-4 border border-border-subtle flex items-center justify-between gap-3">
                                <div class="min-w-0">
                                    <div class="flex items-center gap-1.5">
                                        <span class="px-2 py-0.5 rounded-md text-[10px] font-black border {formaPagBadgeClass(inst.forma_pag)}">
                                            {inst.forma_pag}
                                        </span>
                                        <span class="text-xs font-bold text-text-base truncate">{inst.label}</span>
                                    </div>
                                    <p class="text-[11px] text-text-muted mt-1">{inst.operaciones > 0 ? `${inst.operaciones} op.` : "—"}</p>
                                </div>
                                <div class="text-right shrink-0">
                                    <p class="text-xs font-black text-blue-500">{formatBS(inst.total_bs)}</p>
                                    <p class="text-xs font-black text-emerald-500">{formatUSD(inst.total_usd)}</p>
                                </div>
                            </div>
                        {/each}
                    </div>
                {/if}

                {#each groupedByBank as b (b.key)}
                    <div class="glass rounded-3xl border border-border-subtle overflow-hidden shadow-xl">
                        <div class="bg-surface-soft/80 px-6 py-4 border-b border-border-subtle flex flex-wrap items-center justify-between gap-3">
                            <div class="flex items-center gap-3">
                                <div class="h-9 w-9 rounded-xl bg-brand-500/15 flex items-center justify-center text-brand-500 border border-brand-500/20">
                                    <Landmark size={17} />
                                </div>
                                <div>
                                    <div class="flex items-center gap-2">
                                        <h3 class="text-sm font-black text-text-base">{b.banco_nombre}</h3>
                                        <span class="px-2 py-0.5 rounded-full text-[10px] font-black border {b.cuenta_moneda === 'USD'
                                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                                            : 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/25'}">
                                            {b.cuenta_moneda}
                                        </span>
                                    </div>
                                    <p class="text-[11px] text-text-muted">
                                        {#if b.banco_codigo}Cód. {b.banco_codigo} · {/if}{b.operaciones > 0 ? `${b.operaciones} operaciones` : "Totalizado por instrumento"}
                                    </p>
                                </div>
                            </div>

                            <div class="flex items-center gap-3 text-xs font-black">
                                <div class="text-blue-500 bg-blue-500/10 px-3 py-1.5 rounded-lg border border-blue-500/20">
                                    {formatBS(b.total_bs)}
                                </div>
                                <div class="text-emerald-500 bg-emerald-500/10 px-3 py-1.5 rounded-lg border border-emerald-500/20">
                                    {formatUSD(b.total_usd)}
                                </div>
                            </div>
                        </div>

                        <div class="overflow-x-auto">
                            <table class="w-full border-collapse text-left text-sm print:text-xs">
                                <thead>
                                    <tr class="bg-surface-base text-text-muted font-black uppercase tracking-wider text-[10px] border-b border-border-subtle print:bg-gray-100 print:text-black">
                                        <th class="px-6 py-3 print:px-3 print:py-2 w-[32%]">Instrumento de Pago</th>
                                        <th class="px-6 py-3 print:px-3 print:py-2 w-[28%]">Cuentas / Puntos</th>
                                        <th class="px-4 py-3 text-center print:px-2 print:py-2">Operaciones</th>
                                        <th class="px-6 py-3 text-right print:px-3 print:py-2">Monto (BS)</th>
                                        <th class="px-6 py-3 text-right print:px-3 print:py-2">Equivalente (USD)</th>
                                    </tr>
                                </thead>
                                <tbody class="divide-y divide-border-subtle text-text-base print:text-black">
                                    {#each b.items as it (it.forma_pag)}
                                        <tr class="hover:bg-surface-soft/30 transition-colors">
                                            <td class="px-6 py-3 print:px-3 print:py-2">
                                                <div class="flex items-center gap-2">
                                                    <span class="px-2 py-0.5 rounded-md font-mono text-[10px] font-black border {formaPagBadgeClass(it.forma_pag)}">
                                                        {it.forma_pag}
                                                    </span>
                                                    <span class="font-bold text-xs">{it.forma_label}</span>
                                                </div>
                                            </td>
                                            <td class="px-6 py-3 print:px-3 print:py-2">
                                                <div class="flex flex-wrap items-center gap-1.5 text-xs">
                                                    {#if it.forma_pag === "TJ"}
                                                        <CreditCard size={13} class="text-text-muted shrink-0" />
                                                    {/if}
                                                    {#each it.cuentas as cta}
                                                        <span class="px-2 py-0.5 rounded-md bg-surface-soft border border-border-subtle font-mono text-[11px] font-bold text-text-base">
                                                            {cta}
                                                        </span>
                                                    {/each}
                                                    {#if it.cuentas.length === 0}
                                                        <span class="text-text-muted">—</span>
                                                    {/if}
                                                </div>
                                            </td>
                                            <td class="px-4 py-3 text-center font-mono text-xs text-text-muted">
                                                {it.operaciones > 0 ? it.operaciones : "—"}
                                            </td>
                                            <td class="px-6 py-3 text-right font-bold text-blue-500 print:text-black print:px-3 print:py-2">
                                                {formatBS(it.total_bs)}
                                            </td>
                                            <td class="px-6 py-3 text-right font-black text-emerald-500 print:text-black print:px-3 print:py-2">
                                                {formatUSD(it.total_usd)}
                                            </td>
                                        </tr>
                                    {/each}
                                </tbody>
                            </table>
                        </div>
                    </div>
                {/each}

                <!-- TOTAL GENERAL FOOTER BAR -->
                <div class="glass rounded-2xl px-6 py-4 border-2 border-brand-500/30 bg-brand-500/5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <p class="text-xs font-black uppercase tracking-wider text-brand-500">Total General en Bancos</p>
                        <p class="text-xs text-text-muted">{bankStats.banksCount} banco(s) · {bankStats.totalOps} operaciones</p>
                    </div>
                    <div class="flex items-center gap-4 text-sm font-black">
                        <span class="text-blue-500">{formatBS(bankStats.totalBs)}</span>
                        <span class="text-emerald-500">{formatUSD(bankStats.totalUsd)}</span>
                    </div>
                </div>
            </div>
        {/if}
    {:else}
        <!-- VISTA CLÁSICA: POR CAJERO -->
        {#if groupedByUser.length > 0}
            <div class="space-y-5">
                {#each groupedByUser as userGroup (userGroup.usuario)}
                    <div class="glass rounded-3xl border border-border-subtle overflow-hidden shadow-2xl">
                        <div class="bg-surface-soft/80 px-6 py-4 border-b border-border-subtle flex flex-wrap items-center justify-between gap-3">
                            <div class="flex items-center gap-3">
                                <div class="h-8 w-8 rounded-full bg-brand-500/20 flex items-center justify-center text-brand-500">
                                    <User size={16} />
                                </div>
                                <div>
                                    <h3 class="text-sm font-black tracking-tight text-text-base">
                                        {userGroup.usuario_nombre}
                                        <span class="text-brand-500 text-xs font-mono ml-2">({userGroup.usuario})</span>
                                    </h3>
                                    <p class="text-[11px] text-text-muted">{userGroup.operaciones} operaciones</p>
                                </div>
                            </div>
                            <div class="flex items-center gap-3 text-xs font-black">
                                <div class="text-blue-500 bg-blue-500/10 px-3 py-1.5 rounded-lg border border-blue-500/20">
                                    {formatBS(userGroup.total_bs)}
                                </div>
                                <div class="text-emerald-500 bg-emerald-500/10 px-3 py-1.5 rounded-lg border border-emerald-500/20">
                                    {formatUSD(userGroup.total_usd)}
                                </div>
                            </div>
                        </div>

                        <div class="overflow-x-auto w-full">
                            <table class="w-full border-collapse text-left text-sm print:text-xs">
                                <thead>
                                    <tr class="bg-surface-base text-text-muted font-black uppercase tracking-wider text-[10px] border-b border-border-subtle print:bg-gray-100 print:text-black">
                                        <th class="px-6 py-3 print:px-3 print:py-2 w-[28%]">Forma de Pago</th>
                                        {#if filterModo === "detallado"}
                                            <th class="px-6 py-3 print:px-3 print:py-2 w-[32%]">Banco / Caja / Detalle</th>
                                        {/if}
                                        <th class="px-4 py-3 text-center print:px-2 print:py-2">Op.</th>
                                        <th class="px-6 py-3 text-right print:px-3 print:py-2">Monto (BS)</th>
                                        <th class="px-6 py-3 text-right print:px-3 print:py-2">Equivalente (USD)</th>
                                    </tr>
                                </thead>
                                <tbody class="divide-y divide-border-subtle text-text-base print:text-black">
                                    {#each userGroup.items as item (`${item.forma_pag}_${item.detalle}`)}
                                        <tr class="hover:bg-surface-soft/30 transition-colors">
                                            <td class="px-6 py-3 print:px-3 print:py-2">
                                                <div class="flex items-center gap-2">
                                                    <span class="px-2 py-0.5 rounded-md font-mono text-[10px] font-black border {formaPagBadgeClass(item.forma_pag)}">
                                                        {item.forma_pag || "N/A"}
                                                    </span>
                                                    <span class="font-bold text-xs">{item.forma_label}</span>
                                                </div>
                                            </td>
                                            {#if filterModo === "detallado"}
                                                <td class="px-6 py-3 text-xs print:px-3 print:py-2">
                                                    <span class="font-mono font-bold text-text-base">{item.detalle}</span>
                                                    {#if item.banco_nombre}
                                                        <span class="text-text-muted ml-1.5">· {item.banco_nombre}</span>
                                                    {/if}
                                                </td>
                                            {/if}
                                            <td class="px-4 py-3 text-center font-mono text-xs text-text-muted">
                                                {item.operaciones}
                                            </td>
                                            <td class="px-6 py-3 text-right font-bold text-blue-500 print:text-black print:px-3 print:py-2">
                                                {formatBS(item.total_bs)}
                                            </td>
                                            <td class="px-6 py-3 text-right font-black text-emerald-500 print:text-black print:px-3 print:py-2">
                                                {formatUSD(item.total_usd)}
                                            </td>
                                        </tr>
                                    {/each}
                                </tbody>
                            </table>
                        </div>
                    </div>
                {/each}
            </div>
        {:else}
            <div class="glass rounded-3xl border border-border-subtle p-16 flex justify-center">
                {#if isSearching}
                    <div class="flex flex-col items-center gap-3 text-text-muted font-bold">
                        <RefreshCw size={24} class="animate-spin text-brand-500" />
                        <span>Consultando datos...</span>
                    </div>
                {:else}
                    <div class="flex flex-col items-center gap-2 text-text-muted font-bold">
                        <AlertTriangle size={32} class="text-amber-500/60" />
                        <span>No se encontraron cobros en el rango seleccionado.</span>
                    </div>
                {/if}
            </div>
        {/if}
    {/if}
</div>
