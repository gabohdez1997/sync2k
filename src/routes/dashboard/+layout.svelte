<!-- src/routes/dashboard/+layout.svelte -->
<script lang="ts">
  import { page, navigating } from "$app/stores";
  import type { LayoutData } from "./$types";
  import {
    getThemeConfig,
    updateThemeConfig,
    toggleTheme,
    getTheme,
    DEFAULT_CONFIG,
  } from "$lib/theme.svelte";
  import {
    LayoutDashboard,
    ShoppingBag,
    DollarSign,
    Package,
    ShoppingCart,
    ShieldCheck,
    ChevronDown,
    ChevronRight,
    Users,
    Key,
    Cpu,
    FileText,
    FileSpreadsheet,
    ClipboardCheck,
    ClipboardList,
    Receipt,
    Wallet,
    RotateCcw,
    Truck,
    XCircle,
    ArrowRightLeft,
    Menu,
    X,
    LogOut,
    Sun,
    Moon,
    Settings,
    RefreshCw,
    User,
    Building,
    Store,
    MapPin,
    Layers,
    GitBranch,
    Tag,
    Search,
    Printer,
    SlidersHorizontal,
    Blocks,
    Award,
    Image,
    TrendingUp,
    BarChart2,
    Inbox,
    Boxes,
    BookOpen,
    BookMarked,
    Percent,
    Landmark,
    Scale,
    CreditCard,
    AlertTriangle,
  } from "lucide-svelte";
  import { slide, fade } from "svelte/transition";
  import { onMount } from "svelte";

  let { data, children }: { data: LayoutData; children: any } = $props();

  let profile = $derived(data.profile);
  let permissions = $derived(profile?.permissions ?? {});
  let subscriptionBanner = $derived(data.subscriptionBanner ?? null);
  let isSaasBillingRoute = $derived(
    $page.url.pathname.startsWith("/dashboard/system/subscription")
  );
  let brandName = $derived((data.systemSettings?.app_name || "Sync2K").trim());
  let brandLogoUrl = $derived((data.systemSettings?.app_logo_url || "").trim());
  let brandLogoError = $state(false);
  $effect(() => {
    brandLogoUrl;
    brandLogoError = false;
  });
  let showBrandLogo = $derived(
    Boolean(brandLogoUrl && brandLogoUrl !== "/logo.png" && !brandLogoError)
  );

  // Tasa BCV Oficial
  let currentTasa = $state<number | null>(data.tasaBcv ?? null);
  let isLoadingTasa = $state(false);

  $effect(() => {
    if (data.tasaBcv && currentTasa === null) {
      currentTasa = data.tasaBcv;
    }
  });

  async function loadTasa() {
    try {
      isLoadingTasa = true;
      const res = await fetch("/api/agent/tasa");
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.tasa) {
          currentTasa = Number(json.tasa);
        }
      }
    } catch {
      // Ignorar error de red silencioso
    } finally {
      isLoadingTasa = false;
    }
  }

  onMount(() => {
    if (!currentTasa) {
      loadTasa();
    }
    // Refrescar periódicamente cada 5 minutos
    const interval = setInterval(loadTasa, 5 * 60 * 1000);
    return () => clearInterval(interval);
  });

  function formatTasa(val: number | null): string {
    if (!val) return "0,00";
    return Number(val).toLocaleString("de-DE", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    });
  }

  // Sincronizar tema con el perfil del usuario SOLO una vez al cargar
  let hasSyncedTheme = false;
  $effect(() => {
    if (profile && !hasSyncedTheme) {
      if (profile.theme_config) {
        updateThemeConfig(profile.theme_config);
      } else {
        updateThemeConfig(DEFAULT_CONFIG);
      }
      hasSyncedTheme = true;
    } else if (!profile && hasSyncedTheme) {
      // Si se cierra sesión, resetear bandera
      hasSyncedTheme = false;
    }
  });

  const navGroups = [
    {
      id: "dashboard",
      label: "Inicio",
      icon: LayoutDashboard,
      href: "/dashboard",
    },
    {
      id: "sales",
      label: "Ventas",
      icon: ShoppingBag,
      subItems: [
        {
          id: "sales_customers",
          label: "Clientes",
          href: "/dashboard/sales/customers",
          icon: Users,
        },
        {
          id: "sales_quotes",
          label: "Cotizaciones",
          href: "/dashboard/sales/quotes",
          icon: FileText,
        },
        {
          id: "sales_orders",
          label: "Pedidos",
          href: "/dashboard/sales/orders",
          icon: ShoppingCart,
        },
        {
          id: "sales_price_checker",
          label: "Consultor de Precios",
          href: "/dashboard/sales/price-checker",
          icon: Search,
        },
      ],
    },
    {
      id: "cash",
      label: "Caja",
      icon: DollarSign,
      subItems: [
        {
          id: "cash_billing",
          label: "Factura de Venta",
          href: "/dashboard/billing",
          icon: Receipt,
        },
        {
          id: "cash_payments",
          label: "Cobros",
          href: "/dashboard/cash/payments",
          icon: Wallet,
        },
        {
          id: "cash_credits",
          label: "Devoluciones",
          href: "/dashboard/cash/credits",
          icon: RotateCcw,
        },
        {
          id: "cash_exchange",
          label: "Tasa Cambiaria",
          href: "/dashboard/cash/exchange-rate",
          icon: RefreshCw,
        },
      ],
    },
    {
      id: "warehouse",
      label: "Almacén",
      icon: Package,
      subItems: [
        {
          id: "sec_articles",
          label: "Ubicaciones y Etiquetas",
          href: "/dashboard/warehouse/locations",
          icon: MapPin,
        },
        {
          id: "sec_article_images",
          label: "Imágenes de Artículos",
          href: "/dashboard/warehouse/article-images",
          icon: Image,
        },
        {
          id: "inv_transfers",
          label: "Traslados entre Sedes",
          href: "/dashboard/warehouse/transfers",
          icon: ArrowRightLeft,
        },
        {
          id: "inv_warehouse_transfers",
          label: "Traslados entre Almacenes",
          href: "/dashboard/warehouse/warehouse-transfers",
          icon: ArrowRightLeft,
        },
        {
          id: "inv_adjustments",
          label: "Ajustes de Inventario",
          href: "/dashboard/warehouse/adjustments",
          icon: SlidersHorizontal,
        },
        {
          id: "inv_receipts",
          label: "Notas de Recepción",
          href: "/dashboard/warehouse/receipts",
          icon: Inbox,
        },
        {
          id: "inv_dispatches",
          label: "Despachos",
          href: "/dashboard/warehouse/dispatches",
          icon: Truck,
        },
        {
          id: "inv_physical_count",
          label: "Toma Física (Conteo)",
          href: "/dashboard/warehouse/physical-inventory",
          icon: ClipboardCheck,
        },
        {
          id: "inv_physical_admin",
          label: "Toma Física (Admin.)",
          href: "/dashboard/warehouse/physical-inventory/admin",
          icon: ClipboardList,
        },
      ],
    },
    {
      id: "purchases",
      label: "Compras",
      icon: ShoppingCart,
      subItems: [
        {
          id: "pur_suppliers",
          label: "Proveedores",
          href: "/dashboard/purchases/suppliers",
          icon: Building,
        },
        {
          id: "pur_articles",
          label: "Artículos",
          href: "/dashboard/purchases/articles",
          icon: Package,
        },
        {
          id: "pur_lines",
          label: "Líneas",
          href: "/dashboard/purchases/lines",
          icon: Layers,
        },
        {
          id: "pur_sublines",
          label: "Sub-Líneas",
          href: "/dashboard/purchases/sublines",
          icon: GitBranch,
        },
        {
          id: "pur_categories",
          label: "Categorías",
          href: "/dashboard/purchases/categories",
          icon: Tag,
        },
        {
          id: "pur_margins",
          label: "Márgenes y Precios",
          href: "/dashboard/purchases/margins",
          icon: Percent,
        },
        {
          id: "pur_orders",
          label: "Órdenes de Compra",
          href: "/dashboard/purchases/orders",
          icon: ShoppingCart,
        },
        {
          id: "pur_invoices",
          label: "Factura de Compra",
          href: "/dashboard/purchases/invoices",
          icon: Receipt,
        },
        {
          id: "pur_documents",
          label: "Documentos de Compra",
          href: "/dashboard/purchases/documents",
          icon: FileSpreadsheet,
        },
        {
          id: "pur_payments",
          label: "Pagos a Proveedores",
          href: "/dashboard/purchases/payments",
          icon: Wallet,
        },
      ],
    },
    {
      id: "banks",
      label: "Bancos",
      icon: Landmark,
      subItems: [
        {
          id: "bank_movements",
          label: "Movimientos",
          href: "/dashboard/banks/movements",
          icon: ArrowRightLeft,
        },
        {
          id: "bank_reconciliation",
          label: "Conciliación",
          href: "/dashboard/banks/reconciliation",
          icon: Scale,
        },
        {
          id: "bank_income_expense",
          label: "Cuentas Ingresos y Egresos",
          href: "/dashboard/banks/accounts-ing-egr",
          icon: Layers,
        },
      ],
    },
    {
      id: "reports",
      label: "Reportes",
      icon: FileText,
      subItems: [
        {
          id: "reports_receivables",
          label: "Cuentas por Cobrar",
          href: "/dashboard/reports/receivables",
          icon: Wallet,
        },
        {
          id: "reports_payables",
          label: "Cuentas por Pagar",
          href: "/dashboard/reports/payables",
          icon: Wallet,
        },
        {
          id: "reports_detailed_account",
          label: "Cuenta Detallada",
          href: "/dashboard/reports/detailed-account",
          icon: ClipboardList,
        },
        {
          id: "reports_collections_summary",
          label: "Resumen de Cobros",
          href: "/dashboard/reports/collections-summary",
          icon: ClipboardList,
        },
        {
          id: "reports_cashier_month",
          label: "Cajero del Mes",
          href: "/dashboard/reports/cashier-month",
          icon: Award,
        },
        {
          id: "reports_article_prices",
          label: "Artículos con Precios",
          href: "/dashboard/reports/article-prices",
          icon: Tag,
        },
        {
          id: "reports_article_stock",
          label: "Stock de Artículos",
          href: "/dashboard/reports/article-stock",
          icon: Boxes,
        },
        {
          id: "reports_article_sales",
          label: "Cantidad Real Vendida",
          href: "/dashboard/reports/article-sales",
          icon: ShoppingBag,
        },
        {
          id: "rep_analisis_compras",
          label: "Análisis de Compras",
          href: "/dashboard/reports/purchases-analysis",
          icon: TrendingUp,
        },
        {
          id: "reports_vendor_performance",
          label: "Rendimiento de Vendedores",
          href: "/dashboard/reports/vendor-performance",
          icon: BarChart2,
        },
        {
          id: "reports_sales_analysis",
          label: "Análisis de Ventas",
          href: "/dashboard/reports/sales-analysis",
          icon: ShoppingBag,
        },
        {
          id: "reports_sales_book",
          label: "Libro de Ventas",
          href: "/dashboard/reports/sales-book",
          icon: BookOpen,
        },
        {
          id: "reports_purchases_book",
          label: "Libro de Compras",
          href: "/dashboard/reports/purchases-book",
          icon: BookMarked,
        },

        {
          id: "reports_exchange_diff",
          label: "Diferencial Cambiario",
          href: "/dashboard/reports/exchange-diff",
          icon: ArrowRightLeft,
        },
      ],
    },
    {
      id: "security",
      label: "Sistema",
      icon: Settings,
      subItems: [
        {
          id: "sec_users",
          label: "Usuarios",
          href: "/dashboard/users",
          icon: Users,
        },
        {
          id: "sec_roles",
          label: "Roles y Permisos",
          href: "/dashboard/permissions",
          icon: Key,
        },
        {
          id: "sec_branches",
          label: "Sucursales",
          href: "/dashboard/branches",
          icon: Store,
        },
        {
          id: "sec_printers",
          label: "Impresoras",
          href: "/dashboard/security/printers",
          icon: Printer,
        },
        {
          id: "sec_settings",
          label: "Parametrización",
          href: "/dashboard/settings",
          icon: SlidersHorizontal,
        },
        {
          id: "sec_integrations",
          label: "Integraciones",
          href: "/dashboard/system/integrations",
          icon: Blocks,
        },
        {
          id: "saas_subscription",
          label: "Mi Suscripción",
          href: "/dashboard/system/subscription",
          icon: CreditCard,
        },
        {
          id: "sec_audit",
          label: "Auditoría",
          href: "/dashboard/audit",
          icon: ClipboardList,
        },
      ],
    },
    {
      id: "superadmin",
      label: "SuperAdmin",
      icon: ShieldCheck,
      subItems: [
        {
          id: "saas_dashboard",
          label: "Resumen SaaS",
          href: "/dashboard/superadmin",
          icon: LayoutDashboard,
        },
        {
          id: "saas_companies",
          label: "Empresas y Planes",
          href: "/dashboard/superadmin/companies",
          icon: Building,
        },
        {
          id: "saas_payments",
          label: "Reportes de Pago",
          href: "/dashboard/superadmin/payment-reports",
          icon: Receipt,
        },
      ],
    },
  ];

  // Estado de grupos expandidos (solo para Desktop Sidebar y Móvil)
  let expandedGroups = $state<Record<string, boolean>>({
    sales: false,
    cash: false,
    warehouse: false,
    purchases: false,
    banks: false,
    reports: false,
    security: false,
    superadmin: false,
  });

  // Grupo actualmente en hover o persistente (para el sidebar contraído)
  let hoveredGroup = $state<string | null>(null);
  let stickyGroup = $state<string | null>(null);

  // Navegación móvil
  let activeMobileGroup = $state<any>(null);

  function toggleGroup(id: string) {
    expandedGroups[id] = !expandedGroups[id];
  }

  function handleGroupClick(group: any) {
    if (sidebarOpen) {
      toggleGroup(group.id);
    } else {
      // Toggle sticky state in collapsed mode (Desktop)
      if (group.subItems) {
        stickyGroup = stickyGroup === group.id ? null : group.id;
      } else {
        stickyGroup = null;
      }
    }
  }

  function handleMobileNav(group: any) {
    if (group.subItems) {
      activeMobileGroup = group;
      mobileMenuOpen = true;
    } else {
      mobileMenuOpen = false;
      // Navegación directa para items sin submenú
    }
  }

  let sidebarOpen = $state(true);
  let mobileMenuOpen = $state(false);

  function isActive(href: string | undefined) {
    if (!href) return false;
    if (href === $page.url.pathname) return true;
    if (
      href !== "/dashboard" &&
      href !== "/dashboard/superadmin" &&
      $page.url.pathname.startsWith(href)
    )
      return true;
    return false;
  }

  function getEffectiveHref(item: any) {
    if (item.id === "saas_subscription" && data.isPlatformOwner) {
      return null;
    }
    if (
      item.id === "saas_dashboard" ||
      item.id === "saas_companies" ||
      item.id === "saas_payments"
    ) {
      if (!data.isPlatformOwner) return null;
      if (data.isSuperAdmin) return item.href;
      return profile?.permissions?.[item.id]?.read === true ? item.href : null;
    }

    const isAdmin = profile?.roles?.some(
      (r: any) =>
        (typeof r === "string" &&
          (r.toLowerCase().includes("admin") ||
            r.toLowerCase().includes("administrador"))) ||
        (typeof r === "object" &&
          (r.name?.toLowerCase().includes("admin") ||
            r.name?.toLowerCase().includes("administrador"))),
    );
    const perms = profile?.permissions?.[item.id];
    if (isAdmin && (!perms || perms.read !== false)) return item.href;
    if (!perms) return null;
    if (perms.read) {
      // Si el usuario no tiene permiso de crear y el módulo tiene historial, cargar historial por defecto
      if (!perms.create) {
        const historyModules = [
          "sales_quotes",
          "sales_orders",
          "cash_billing",
          "cash_payments",
          "inv_receipts",
          "inv_dispatches",
          "pur_orders",
          "pur_invoices",
          "pur_documents",
          "pur_payments",
          "bank_movements",
        ];
        if (historyModules.includes(item.id)) {
          return `${item.href}/history`;
        }
      }
      return item.href;
    }
    if (perms.create) return `${item.href}/new`; // Ruta de creación si no puede leer
    return null;
  }

  // Filtrar grupos por permisos dinámicos
  let visibleGroups = $derived.by(() => {
    return navGroups
      .map((group) => {
        // Si es un item directo (como Dashboard)
        if (!group.subItems) {
          const href = getEffectiveHref(group);
          return href ? { ...group, href } : null;
        }

        // Si tiene subitems, filtramos cuáles son permitidos
        const allowedSubs = group.subItems
          .map((sub) => {
            const href = getEffectiveHref(sub);
            return href ? { ...sub, href } : null;
          })
          .filter(Boolean);

        if (allowedSubs.length === 0) return null;
        return { ...group, subItems: allowedSubs };
      })
      .filter(Boolean);
  });

  // Construir mapa de rutas -> etiquetas exactas del menú
  const menuTitleMap = $derived.by(() => {
    const map = new Map<string, string>();
    for (const group of navGroups) {
      if (group.href) map.set(group.href, group.label);
      if (group.subItems) {
        for (const sub of group.subItems) {
          if (sub.href) map.set(sub.href, sub.label);
        }
      }
    }
    return map;
  });

  const pageTitle = $derived.by(() => {
    const path = $page.url.pathname;

    // 1. Coincidencia exacta con un item del menú
    if (menuTitleMap.has(path)) {
      return menuTitleMap.get(path)!;
    }

    // 2. Si la página provee un título específico en data.title (ej. impresiones, edición puntual)
    if ($page.data.title) {
      return $page.data.title;
    }

    // 3. Coincidencia por prefijo de menú
    for (const [href, label] of menuTitleMap.entries()) {
      if (href !== "/dashboard" && href !== "/dashboard/superadmin" && path.startsWith(href)) {
        return label;
      }
    }

    return "Dashboard";
  });
</script>

<svelte:head>
  <title>{pageTitle} — {data.systemSettings?.app_title ?? "GalpeApp"}</title>
</svelte:head>

<div
  class="h-svh bg-surface-base flex flex-col md:flex-row font-sans text-text-base transition-colors duration-500 overflow-hidden"
>
  <!-- ── Mobile Top Bar ───────────────────────────────────── -->
  <div
    class="md:hidden h-16 flex items-center justify-between px-4 glass sticky top-0 z-50"
  >
    <div class="flex items-center min-w-0 max-w-[55%]">
      {#if showBrandLogo}
        <img
          src={brandLogoUrl}
          alt={brandName}
          onerror={() => (brandLogoError = true)}
          class="h-9 max-w-[150px] w-auto object-contain object-left"
        />
      {:else}
        <span class="font-black text-xl sm:text-2xl tracking-tighter text-brand-500 truncate">
          {brandName}
        </span>
      {/if}
    </div>

    <div class="flex items-center gap-2">
      {#if currentTasa}
        <a
          href="/dashboard/cash/exchange-rate"
          class="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-soft/80 border border-border-subtle text-xs font-bold text-text-base select-none"
          title="Tasa BCV Oficial: {formatTasa(currentTasa)} Bs/$"
        >
          <span
            class="flex h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"
          ></span>
          <span class="text-[9px] font-black uppercase text-brand-500">
            BCV
          </span>
          <span class="font-mono text-xs font-bold">
            {formatTasa(currentTasa)}
          </span>
        </a>
      {/if}

      <button
        onclick={toggleTheme}
        class="p-2 text-text-muted hover:text-text-base transition-colors rounded-full hover:bg-surface-soft"
      >
        {#if getTheme() === "dark"}
          <Sun size={18} />
        {:else}
          <Moon size={18} />
        {/if}
      </button>
    </div>
  </div>

  <!-- ── Desktop Sidebar ───────────────────────────────────── -->
  <aside
    class="hidden md:flex flex-col glass transition-all duration-300 sticky top-0 h-screen z-40"
    class:w-64={sidebarOpen}
    class:w-20={!sidebarOpen}
  >
    <!-- Brand -->
    <div
      class="h-16 flex items-center px-4 border-b border-border-subtle gap-2 shrink-0"
    >
      {#if sidebarOpen}
        <div class="flex-1 min-w-0 flex items-center">
          {#if showBrandLogo}
            <img
              src={brandLogoUrl}
              alt={brandName}
              onerror={() => (brandLogoError = true)}
              class="max-h-10 max-w-full w-auto object-contain object-left"
            />
          {:else}
            <span class="font-black text-2xl tracking-tighter text-brand-500 truncate">
              {brandName}
            </span>
          {/if}
        </div>
      {:else if showBrandLogo}
        <img
          src={brandLogoUrl}
          alt={brandName}
          onerror={() => (brandLogoError = true)}
          class="h-8 w-8 object-contain mx-auto shrink-0"
        />
      {:else}
        <div
          class="flex items-center font-black text-xl tracking-tighter shrink-0 mx-auto text-brand-500"
        >
          {brandName[0]?.toUpperCase() ?? "S"}
        </div>
      {/if}
      <button
        onclick={() => (sidebarOpen = !sidebarOpen)}
        class="ml-auto shrink-0 p-1.5 text-text-muted hover:text-text-base rounded-lg hover:bg-surface-soft transition"
      >
        <ChevronRight
          size={18}
          class="transition-transform {sidebarOpen ? 'rotate-180' : ''}"
        />
      </button>
    </div>

    <!-- Navigation -->
    <nav
      class="flex-1 p-3 space-y-1 custom-scrollbar transition-all"
      class:overflow-y-auto={sidebarOpen}
      class:overflow-visible={!sidebarOpen}
    >
      {#each visibleGroups as group}
        {#if group && !group.subItems}
          <a
            href={group.href}
            class="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all group relative {isActive(
              group.href,
            )
              ? 'bg-brand-600 text-white'
              : 'text-text-muted hover:bg-surface-soft hover:text-text-base'}"
          >
            <group.icon
              size={20}
              class="shrink-0 opacity-80 group-hover:opacity-100"
            />
            {#if sidebarOpen}
              <span class="truncate">{group.label}</span>
            {/if}
          </a>
        {:else if group}
          <div class="relative">
            <button
              onclick={() => handleGroupClick(group)}
              class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all group {(expandedGroups[
                group.id
              ] &&
                sidebarOpen) ||
              (stickyGroup === group.id && !sidebarOpen)
                ? 'bg-brand-500/10 text-brand-400'
                : 'text-text-muted hover:bg-surface-soft hover:text-text-base'}"
            >
              <group.icon
                size={20}
                class="shrink-0 opacity-80 group-hover:opacity-100"
              />
              {#if sidebarOpen}
                <span class="truncate">{group.label}</span>
                <ChevronDown
                  size={14}
                  class="ml-auto transition-transform duration-200 {expandedGroups[
                    group.id
                  ]
                    ? 'rotate-180'
                    : ''}"
                />
              {/if}
            </button>

            <!-- Accordion Submenu (Sidebar Open) -->
            {#if sidebarOpen && expandedGroups[group.id]}
              <div class="pl-9 space-y-1 mt-1" transition:slide>
                {#each group.subItems ?? [] as sub}
                  {#if sub}
                    <a
                      href={sub.href}
                      class="flex items-center justify-between gap-2 py-2 pr-2 text-xs font-medium transition-colors hover:text-brand-400"
                      class:text-brand-500={isActive(sub.href)}
                      class:text-text-muted={!isActive(sub.href)}
                    >
                      <span class="flex items-center gap-2.5 min-w-0">
                        <sub.icon size={14} class="opacity-60 shrink-0" />
                        <span class="truncate">{sub.label}</span>
                      </span>
                      {#if sub.id === "saas_payments" && (data.pendingPaymentReportsCount ?? 0) > 0}
                        <span class="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-500">
                          {data.pendingPaymentReportsCount}
                        </span>
                      {/if}
                    </a>
                  {/if}
                {/each}
              </div>
            {/if}

            <!-- Flyout Submenu (Sidebar Collapsed) -->
            {#if !sidebarOpen && stickyGroup === group.id}
              <div
                class="absolute left-full top-0 ml-6 w-48 bg-surface-raised border border-border-subtle rounded-xl shadow-2xl z-50 overflow-hidden ring-1 ring-black/20"
                transition:fade={{ duration: 150 }}
              >
                <div
                  class="p-2 border-b border-border-subtle bg-brand-500/10 mb-1"
                >
                  <span
                    class="text-[10px] uppercase font-bold text-brand-400 tracking-wider p-2"
                  >
                    {group.label}
                  </span>
                </div>
                <div class="p-1 space-y-0.5">
                  {#each group.subItems ?? [] as sub}
                    {#if sub}
                      <a
                        href={sub.href}
                        onclick={() => {
                          stickyGroup = null;
                        }}
                        class="flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-lg transition-colors hover:bg-brand-500/10"
                        class:text-brand-400={isActive(sub.href)}
                        class:text-text-muted={!isActive(sub.href)}
                      >
                        <span class="flex items-center gap-2.5 min-w-0">
                          <sub.icon size={14} class="opacity-60 shrink-0" />
                          <span class="truncate">{sub.label}</span>
                        </span>
                        {#if sub.id === "saas_payments" && (data.pendingPaymentReportsCount ?? 0) > 0}
                          <span class="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-500">
                            {data.pendingPaymentReportsCount}
                          </span>
                        {/if}
                      </a>
                    {/if}
                  {/each}
                </div>
              </div>
            {/if}
          </div>
        {/if}
      {/each}
    </nav>

    <!-- Footer Profile -->
    <div class="p-4 border-t border-border-subtle bg-surface-soft">
      <div class="flex items-center gap-3">
        <div
          class="h-9 w-9 rounded-full bg-linear-to-tr from-brand-600 to-brand-400 flex items-center justify-center text-white font-bold shrink-0 shadow-lg"
        >
          {profile?.full_name?.[0] ?? "U"}
        </div>
        {#if sidebarOpen}
          <div class="min-w-0 flex-1">
            <p class="text-xs font-bold truncate text-text-base">
              {profile?.full_name ?? "Usuario"}
            </p>
            <a
              href="/dashboard/profile"
              class="text-[10px] text-brand-400 hover:text-brand-300 truncate uppercase tracking-tighter font-bold transition-colors"
            >
              Editar mis datos
            </a>
          </div>
          <form method="POST" action="/auth/logout">
            <button
              class="p-2 text-text-muted hover:text-red-400 transition"
              title="Salir"
            >
              <LogOut size={16} />
            </button>
          </form>
        {/if}
      </div>
    </div>
  </aside>

  <!-- ── Mobile Bottom Sheet (Navigation & Account) ────────── -->
  {#if mobileMenuOpen}
    <div
      class="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 md:hidden"
      onclick={() => (mobileMenuOpen = false)}
      onkeydown={(e) => e.key === "Escape" && (mobileMenuOpen = false)}
      role="button"
      tabindex="-1"
      transition:fade
    >
      <div
        class="absolute bottom-0 left-0 right-0 glass flex flex-col p-6 space-y-6 shadow-2xl rounded-t-[32px] border-t border-border-bold"
        onclick={(e) => e.stopPropagation()}
        onkeydown={(e) => e.stopPropagation()}
        role="presentation"
        transition:slide={{ axis: "y", duration: 300 }}
      >
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-3">
            <div class="p-2 bg-brand-500/10 rounded-lg text-brand-400">
              {#if activeMobileGroup === "account"}
                <User size={20} />
              {:else if activeMobileGroup}
                <activeMobileGroup.icon size={20} />
              {/if}
            </div>
            <span class="font-bold text-xl tracking-tight text-text-base">
              {activeMobileGroup === "account"
                ? "Mi Cuenta"
                : (activeMobileGroup?.label ?? "Menú")}
            </span>
          </div>
          <button
            onclick={() => (mobileMenuOpen = false)}
            class="p-2 text-text-muted hover:text-text-base"
          >
            <X size={24} />
          </button>
        </div>

        <nav class="grid grid-cols-1 gap-1 pb-4">
          {#if activeMobileGroup === "account"}
            <a
              href="/dashboard/profile"
              onclick={() => (mobileMenuOpen = false)}
              class="flex items-center gap-4 p-4 rounded-2xl bg-white/10 text-text-base text-lg font-medium active:bg-brand-500 active:text-white transition-all border border-white/5"
            >
              <div class="p-2 rounded-xl bg-white/5">
                <User size={20} class="opacity-70" />
              </div>
              Editar mis datos
            </a>

            <button
              onclick={() => {
                toggleTheme();
                mobileMenuOpen = false;
              }}
              class="flex items-center gap-4 p-4 rounded-2xl bg-white/10 text-text-base text-lg font-medium active:bg-brand-500 active:text-white transition-all border border-white/5 text-left"
            >
              <div class="p-2 rounded-xl bg-white/5">
                {#if getTheme() === "dark"}
                  <Sun size={20} />
                {:else}
                  <Moon size={20} />
                {/if}
              </div>
              Modo {getTheme() === "dark" ? "Claro" : "Oscuro"}
            </button>

            <form
              method="POST"
              action="/auth/logout"
              class="mt-4 pt-4 border-t border-border-subtle"
            >
              <button
                class="w-full flex items-center gap-4 p-4 rounded-2xl text-red-400 font-bold bg-red-500/10 active:bg-red-500 active:text-white transition-all"
              >
                <LogOut size={20} />
                Cerrar Sesión
              </button>
            </form>
          {:else if activeMobileGroup?.subItems}
            {#each activeMobileGroup.subItems as sub}
              <a
                href={sub.href}
                onclick={() => (mobileMenuOpen = false)}
                class="flex items-center justify-between gap-4 p-4 rounded-2xl bg-white/10 text-text-base text-lg font-medium active:bg-brand-500 active:text-white transition-all border border-white/5"
              >
                <span class="flex items-center gap-4 min-w-0">
                  <div class="p-2 rounded-xl bg-white/5">
                    <sub.icon size={20} class="opacity-70" />
                  </div>
                  <span class="truncate">{sub.label}</span>
                </span>
                {#if sub.id === "saas_payments" && (data.pendingPaymentReportsCount ?? 0) > 0}
                  <span class="px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-500/20 text-amber-400">
                    {data.pendingPaymentReportsCount}
                  </span>
                {/if}
              </a>
            {/each}
          {/if}
        </nav>
      </div>
    </div>
  {/if}

  <!-- ── Main Content ──────────────────────────────────────── -->
  <div class="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
    <header
      class="hidden md:flex h-16 items-center px-8 border-b border-border-subtle glass sticky top-0 z-30 justify-between"
    >
      <div class="flex items-center gap-2 text-text-muted text-sm">
        <LayoutDashboard size={14} />
        <span>/</span>
        <span class="text-text-base font-semibold">
          {navGroups
            .flatMap((g) => (g.subItems ? [g, ...g.subItems] : [g]))
            .filter((i) => isActive(i.href || ""))
            .sort((a, b) => (b.href?.length || 0) - (a.href?.length || 0))[0]?.label ?? "Resumen"}
        </span>
      </div>
      <div class="flex items-center gap-3">
        {#if currentTasa}
          <a
            href="/dashboard/cash/exchange-rate"
            class="flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-soft/80 border border-border-subtle shadow-xs text-xs font-bold text-text-base hover:border-brand-500/40 hover:bg-surface-soft transition-all select-none group cursor-pointer"
            title="Tasa BCV Oficial: {formatTasa(
              currentTasa,
            )} Bs/$ (Clic para ver módulo de tasas)"
          >
            <span class="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse"
            ></span>
            <span
              class="text-[10px] font-black uppercase tracking-wider text-brand-500"
            >
              BCV
            </span>
            <span class="font-mono font-black text-text-base tracking-tight">
              {formatTasa(currentTasa)}
            </span>
            <span class="text-[10px] text-text-muted font-bold">Bs/$</span>
          </a>
        {:else if isLoadingTasa}
          <div
            class="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-soft/50 border border-border-subtle text-xs text-text-muted animate-pulse"
          >
            <span
              class="text-[10px] font-black uppercase tracking-wider text-brand-500/60"
            >
              BCV
            </span>
            <span class="text-xs">...</span>
          </div>
        {/if}

        <button
          onclick={toggleTheme}
          class="p-2 text-text-muted hover:text-text-base transition-colors rounded-full hover:bg-surface-soft"
        >
          {#if getTheme() === "dark"}
            <Sun size={20} />
          {:else}
            <Moon size={20} />
          {/if}
        </button>
      </div>
    </header>

    <main
      class="flex-1 p-4 md:p-8 overflow-y-auto relative overscroll-contain touch-auto"
    >
      {#if $navigating}
        <div
          class="fixed inset-0 bg-surface-base/30 backdrop-blur-xs z-50 flex items-center justify-center"
          transition:fade={{ duration: 150 }}
        >
          <div
            class="glass p-8 rounded-3xl border border-border-subtle shadow-2xl flex flex-col items-center justify-center gap-4 bg-surface-soft/90"
          >
            <RefreshCw size={36} class="animate-spin text-brand-500" />
            <p class="text-sm font-black text-text-muted">
              Cargando datos con el agente Profit...
            </p>
          </div>
        </div>
      {/if}
      <div class="max-w-7xl mx-auto pb-20 md:pb-0">
        {#if subscriptionBanner && (subscriptionBanner.effectiveStatus === "expiring_soon" || subscriptionBanner.effectiveStatus === "grace" || subscriptionBanner.effectiveStatus === "expired" || subscriptionBanner.effectiveStatus === "suspended")}
          <div
            class="mb-5 rounded-2xl px-4 py-3 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 {subscriptionBanner.effectiveStatus === 'expired' || subscriptionBanner.effectiveStatus === 'suspended'
              ? 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-300'
              : subscriptionBanner.effectiveStatus === 'grace'
                ? 'bg-orange-500/10 border-orange-500/30 text-orange-700 dark:text-orange-300'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'}"
          >
            <div class="flex items-center gap-2.5 text-xs font-semibold">
              <AlertTriangle size={17} class="shrink-0" />
              <span>
                {#if subscriptionBanner.effectiveStatus === "suspended"}
                  La suscripción de <strong>{subscriptionBanner.companyName}</strong> está suspendida.
                {:else if subscriptionBanner.effectiveStatus === "expired"}
                  La suscripción de <strong>{subscriptionBanner.companyName}</strong> se encuentra vencida.
                {:else if subscriptionBanner.effectiveStatus === "grace"}
                  La suscripción venció y está en período de gracia ({subscriptionBanner.graceDaysLeft} día(s) restante(s)).
                {:else}
                  Tu plan <strong>{subscriptionBanner.planName ?? ""}</strong> vence en {subscriptionBanner.daysRemaining ?? 0} día(s).
                {/if}
              </span>
            </div>
            <a
              href="/dashboard/system/subscription"
              class="inline-flex items-center justify-center px-3.5 py-1.5 rounded-xl text-xs font-bold bg-brand-600 text-white hover:bg-brand-700 transition-colors shrink-0"
            >
              Reportar Pago
            </a>
          </div>
        {/if}

        {#if subscriptionBanner?.isBlocked && !isSaasBillingRoute}
          <div class="glass rounded-3xl border border-red-500/30 p-8 text-center max-w-xl mx-auto my-8 space-y-4">
            <div class="mx-auto w-14 h-14 rounded-2xl bg-red-500/15 text-red-500 flex items-center justify-center">
              <AlertTriangle size={28} />
            </div>
            <h2 class="text-xl font-bold text-text-base">Suscripción Vencida o Suspendida</h2>
            <p class="text-sm text-text-muted">
              El acceso operativo para <strong>{subscriptionBanner.companyName}</strong> se encuentra pausado temporalmente hasta regularizar la suscripción.
            </p>
            <div class="pt-2">
              <a href="/dashboard/system/subscription" class="btn-primary inline-flex text-sm py-2.5 px-6">
                Ir a Mi Suscripción y Reportar Pago
              </a>
            </div>
          </div>
        {:else}
          {@render children?.()}
        {/if}
      </div>
    </main>

    <!-- ── Mobile Bottom Nav ──────────────────────────────────── -->
    <nav
      class="md:hidden h-20 glass fixed bottom-0 left-0 right-0 flex items-center justify-around px-4 z-40 border-t border-border-subtle pb-4"
    >
      {#each visibleGroups as group}
        {#if group}
          {@const groupHref = group.href || ""}
          {#if group.subItems}
            <button
              onclick={() => handleMobileNav(group)}
              class="flex flex-col items-center gap-1 p-2 transition-all relative"
              class:text-brand-400={isActive(groupHref) ||
                (mobileMenuOpen && activeMobileGroup?.id === group.id)}
              class:text-text-muted={!isActive(groupHref) &&
                !(mobileMenuOpen && activeMobileGroup?.id === group.id)}
            >
              <group.icon size={22} />
              <span class="text-[10px] font-bold uppercase tracking-tighter">
                {group.label}
              </span>
              {#if isActive(groupHref)}
                <div
                  class="absolute -top-1 w-1 h-1 bg-brand-500 rounded-full"
                ></div>
              {/if}
            </button>
          {:else}
            <a
              href={groupHref}
              class="flex flex-col items-center gap-1 p-2 transition-all relative"
              class:text-brand-400={isActive(groupHref)}
              class:text-text-muted={!isActive(groupHref)}
            >
              <group.icon size={22} />
              <span class="text-[10px] font-bold uppercase tracking-tighter">
                {group.label}
              </span>
              {#if isActive(groupHref)}
                <div
                  class="absolute -top-1 w-1 h-1 bg-brand-500 rounded-full"
                ></div>
              {/if}
            </a>
          {/if}
        {/if}
      {/each}

      <!-- Account/Theme button on Mobile -->
      <button
        onclick={() => {
          activeMobileGroup = "account";
          mobileMenuOpen = true;
        }}
        class="flex flex-col items-center gap-1 p-2 transition-all relative"
        class:text-brand-400={mobileMenuOpen && activeMobileGroup === "account"}
        class:text-text-muted={!(
          mobileMenuOpen && activeMobileGroup === "account"
        )}
      >
        <User size={22} />
        <span class="text-[10px] font-bold uppercase tracking-tighter">
          Cuenta
        </span>
      </button>
    </nav>
    <footer
      class="hidden md:flex h-8 items-center px-8 border-t border-border-subtle bg-surface-soft text-[10px] text-text-muted"
    >
      {data.systemSettings?.footer_text ??
        `© ${new Date().getFullYear()} GalpeApp. Todos los derechos reservados.`}
    </footer>
  </div>
</div>

<style>
  .custom-scrollbar::-webkit-scrollbar {
    width: 4px;
  }
  .custom-scrollbar::-webkit-scrollbar-thumb {
    background: rgba(255, 255, 255, 0.1);
    border-radius: 10px;
  }

  :global(.glass) {
    background: var(--glass-bg);
    backdrop-filter: blur(var(--blur-glass));
    -webkit-backdrop-filter: blur(var(--blur-glass));
    border-color: var(--border-color);
  }
</style>
