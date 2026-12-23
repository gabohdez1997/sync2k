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
    ChevronLeft,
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
    Bell,
    ChevronsUpDown,
    Coins,
  } from "lucide-svelte";
  import { slide, fade } from "svelte/transition";
  import { onMount } from "svelte";
  import { goto, afterNavigate } from "$app/navigation";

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

  let notifications = $state<any[]>([]);
  let unreadNotificationsCount = $state(0);
  let loadingNotifications = $state(false);

  async function loadNotifications(showSpinner = false) {
    if (showSpinner) loadingNotifications = true;
    try {
      const res = await fetch("/api/notifications?limit=25");
      if (res.ok) {
        const json = await res.json();
        notifications = Array.isArray(json?.notifications) ? json.notifications : [];
        unreadNotificationsCount = Number(json?.unreadCount || 0);
      }
    } catch {
      // Silencioso para no interrumpir la navegación
    } finally {
      if (showSpinner) loadingNotifications = false;
    }
  }

  async function markAllNotificationsRead() {
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAll: true }),
      });
      if (res.ok) {
        const json = await res.json();
        notifications = Array.isArray(json?.notifications) ? json.notifications : [];
        unreadNotificationsCount = Number(json?.unreadCount || 0);
      }
    } catch {}
  }

  async function openNotification(n: any) {
    if (n && !n.is_read) {
      try {
        const res = await fetch("/api/notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: n.id }),
        });
        if (res.ok) {
          const json = await res.json();
          notifications = Array.isArray(json?.notifications) ? json.notifications : [];
          unreadNotificationsCount = Number(json?.unreadCount || 0);
        }
      } catch {}
    }
    notificationsOpen = false;
    if (n?.link) {
      goto(n.link);
    }
  }

  function formatNotificationTime(iso?: string) {
    if (!iso) return "";
    const diffMs = Date.now() - new Date(iso).getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return "Ahora";
    if (diffMin < 60) return `Hace ${diffMin} min`;
    const diffHrs = Math.floor(diffMin / 60);
    if (diffHrs < 24) return `Hace ${diffHrs} h`;
    const diffDays = Math.floor(diffHrs / 24);
    if (diffDays === 1) return "Ayer";
    return `Hace ${diffDays} d`;
  }

  async function deleteNotification(e: Event, id: string) {
    e.stopPropagation();
    try {
      const res = await fetch("/api/notifications", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        const json = await res.json();
        notifications = Array.isArray(json?.notifications) ? json.notifications : [];
        unreadNotificationsCount = Number(json?.unreadCount || 0);
      }
    } catch {}
  }

  async function clearAllNotifications() {
    try {
      const res = await fetch("/api/notifications", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deleteAll: true }),
      });
      if (res.ok) {
        const json = await res.json();
        notifications = Array.isArray(json?.notifications) ? json.notifications : [];
        unreadNotificationsCount = Number(json?.unreadCount || 0);
      }
    } catch {}
  }

  afterNavigate(() => {
    loadNotifications(false);
  });

  onMount(() => {
    if (!currentTasa) {
      loadTasa();
    }
    loadNotifications(false);
    // Refrescar periódicamente cada 5 minutos
    const interval = setInterval(loadTasa, 5 * 60 * 1000);
    // Refrescar notificaciones cada 8 segundos cuando la pestaña esté visible
    const notifInterval = setInterval(() => {
      if (document.visibilityState === "visible") {
        loadNotifications(false);
      }
    }, 8 * 1000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        loadNotifications(false);
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      clearInterval(interval);
      clearInterval(notifInterval);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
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
          id: "cash_advances",
          label: "Anticipos",
          href: "/dashboard/cash/advances",
          icon: Coins,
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
  let notificationsOpen = $state(false);
  let userMenuOpen = $state(false);
  let mobileNavEl = $state<HTMLElement | null>(null);
  let canScrollLeft = $state(false);
  let canScrollRight = $state(false);
  let isDraggingNav = false;
  let dragStartX = 0;
  let dragStartScrollLeft = 0;
  let didDragNav = false;

  function updateMobileNavScroll() {
    if (!mobileNavEl) return;
    const { scrollLeft, scrollWidth, clientWidth } = mobileNavEl;
    canScrollLeft = scrollLeft > 4;
    canScrollRight = scrollLeft + clientWidth < scrollWidth - 4;
  }

  function scrollMobileNav(delta: number) {
    if (!mobileNavEl) return;
    mobileNavEl.scrollBy({ left: delta, behavior: "smooth" });
  }

  function handleNavPointerDown(e: PointerEvent) {
    if (e.pointerType !== "mouse" || e.button !== 0 || !mobileNavEl) return;
    isDraggingNav = true;
    didDragNav = false;
    dragStartX = e.clientX;
    dragStartScrollLeft = mobileNavEl.scrollLeft;
  }

  function handleNavClickCapture(e: MouseEvent) {
    if (didDragNav) {
      e.preventDefault();
      e.stopPropagation();
      didDragNav = false;
    }
  }

  $effect(() => {
    const el = mobileNavEl;
    visibleGroups;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
        updateMobileNavScroll();
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!isDraggingNav || e.pointerType !== "mouse") return;
      const dx = e.clientX - dragStartX;
      if (Math.abs(dx) > 6) {
        didDragNav = true;
      }
      if (didDragNav) {
        el.scrollLeft = dragStartScrollLeft - dx;
        updateMobileNavScroll();
      }
    };

    const handlePointerUp = () => {
      if (!isDraggingNav) return;
      isDraggingNav = false;
      setTimeout(() => {
        didDragNav = false;
      }, 0);
    };

    updateMobileNavScroll();
    const rafId = requestAnimationFrame(updateMobileNavScroll);

    const ro = new ResizeObserver(updateMobileNavScroll);
    ro.observe(el);
    if (el.firstElementChild) {
      ro.observe(el.firstElementChild);
    }

    el.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      el.removeEventListener("wheel", handleWheel);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  });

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

  function isGroupActive(group: any): boolean {
    if (!group) return false;
    if (group.subItems) {
      return group.subItems.some((sub: any) => isActive(sub?.href));
    }
    return isActive(group.href);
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
    const permKey = item.permissionId || item.id;
    const perms = profile?.permissions?.[permKey];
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
          "cash_advances",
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

<svelte:window
  onclick={() => {
    notificationsOpen = false;
    userMenuOpen = false;
  }}
  onkeydown={(e) => {
    if (e.key === "Escape") {
      notificationsOpen = false;
      userMenuOpen = false;
    }
  }}
/>

<div
  class="h-svh bg-surface-base flex flex-col md:flex-row font-sans text-text-base transition-colors duration-500 overflow-hidden"
>
  <!-- ── Mobile Top Bar ───────────────────────────────────── -->
  <div class="md:hidden sticky top-0 z-50 bg-surface-base/95 backdrop-blur-md">
    <div class="w-[95%] mx-auto h-16 flex items-center justify-between gap-2">
      <div class="flex items-center min-w-0 max-w-[46%]">
        {#if showBrandLogo}
          <img
            src={brandLogoUrl}
            alt={brandName}
            onerror={() => (brandLogoError = true)}
            class="h-9 max-w-[140px] w-auto object-contain object-left"
          />
        {:else}
          <span class="font-black text-xl sm:text-2xl tracking-tighter text-brand-500 truncate">
            {brandName}
          </span>
        {/if}
      </div>

      <div class="flex items-center gap-2 shrink-0">
        {#if currentTasa}
          <a
            href="/dashboard/cash/exchange-rate"
            class="flex items-center gap-1.5 h-9 px-3 rounded-full bg-surface-raised border border-border-subtle shadow-xs text-xs font-bold text-text-base select-none hover:border-brand-500/40 transition-all"
            title="Tasa BCV Oficial: {formatTasa(currentTasa)} Bs/$"
          >
            <span class="flex h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
            <span class="text-[9px] font-black uppercase text-brand-500">BCV</span>
            <span class="font-mono text-xs font-bold">{formatTasa(currentTasa)}</span>
          </a>
        {/if}

        <button
          type="button"
          onclick={(e) => {
            e.stopPropagation();
            userMenuOpen = false;
            notificationsOpen = !notificationsOpen;
            if (notificationsOpen) loadNotifications(notifications.length === 0);
          }}
          aria-label="Notificaciones"
          title="Notificaciones"
          class="relative h-9 w-9 rounded-full bg-surface-raised border border-border-subtle shadow-xs flex items-center justify-center text-text-muted hover:text-text-base hover:border-brand-500/40 transition-all cursor-pointer"
        >
          <Bell size={17} />
          {#if unreadNotificationsCount > 0}
            <span class="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center shadow-sm">
              {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
            </span>
          {/if}
        </button>

        <button
          type="button"
          onclick={toggleTheme}
          aria-label="Cambiar tema"
          title="Cambiar tema"
          class="h-9 w-9 rounded-full bg-surface-raised border border-border-subtle shadow-xs flex items-center justify-center text-text-muted hover:text-text-base hover:border-brand-500/40 transition-all cursor-pointer"
        >
          {#if getTheme() === "dark"}
            <Sun size={17} />
          {:else}
            <Moon size={17} />
          {/if}
        </button>
      </div>
    </div>

    {#if notificationsOpen}
      <div
        class="md:hidden fixed top-16 right-[2.5%] w-[95%] max-w-sm bg-surface-raised border border-border-bold rounded-2xl shadow-xl p-4 z-[60]"
        onclick={(e) => e.stopPropagation()}
        onkeydown={(e) => e.stopPropagation()}
        role="dialog"
        tabindex="-1"
        transition:fade={{ duration: 120 }}
      >
        <div class="flex items-center justify-between pb-2.5 mb-2 border-b border-border-subtle">
          <span class="text-sm font-bold text-text-base flex items-center gap-2">
            <Bell size={15} class="text-brand-500" />
            Notificaciones
            {#if unreadNotificationsCount > 0}
              <span class="px-1.5 py-0.5 rounded-full bg-red-500/15 text-red-500 text-[10px] font-black">
                {unreadNotificationsCount}
              </span>
            {/if}
          </span>
          <div class="flex items-center gap-2.5">
            {#if unreadNotificationsCount > 0}
              <button
                type="button"
                onclick={markAllNotificationsRead}
                class="text-[10px] font-bold text-brand-500 hover:underline cursor-pointer"
              >
                Marcar leídas
              </button>
            {/if}
            {#if notifications.length > 0}
              <button
                type="button"
                onclick={clearAllNotifications}
                class="text-[10px] font-bold text-red-500 hover:underline cursor-pointer"
              >
                Vaciar
              </button>
            {:else if unreadNotificationsCount === 0}
              <span class="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                Al día
              </span>
            {/if}
          </div>
        </div>
        {#if loadingNotifications && notifications.length === 0}
          <div class="py-5 text-center text-xs text-text-muted">Cargando notificaciones...</div>
        {:else if notifications.length === 0}
          <div class="py-5 text-center space-y-1">
            <p class="text-sm font-medium text-text-base">No tienes notificaciones pendientes.</p>
            <p class="text-xs text-text-muted">Aquí verás avisos y alertas del sistema.</p>
          </div>
        {:else}
          <div class="max-h-72 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
            {#each notifications as n (n.id)}
              <div
                class="group relative w-full text-left p-2.5 pr-8 rounded-xl border transition-all {n.is_read
                  ? 'bg-transparent border-transparent hover:bg-surface-soft/70 opacity-75'
                  : 'bg-brand-500/5 border-brand-500/20 hover:bg-brand-500/10'}"
              >
                <button
                  type="button"
                  onclick={() => openNotification(n)}
                  class="w-full text-left cursor-pointer"
                >
                  <div class="flex items-start justify-between gap-2">
                    <p class="text-xs font-bold text-text-base leading-snug">{n.title}</p>
                    {#if !n.is_read}
                      <span class="h-2 w-2 rounded-full bg-brand-500 shrink-0 mt-1"></span>
                    {/if}
                  </div>
                  <p class="text-[11px] text-text-muted mt-0.5 leading-snug">{n.message}</p>
                  <p class="text-[10px] text-text-muted/70 mt-1 font-medium">{formatNotificationTime(n.created_at)}</p>
                </button>
                <button
                  type="button"
                  onclick={(e) => deleteNotification(e, n.id)}
                  title="Eliminar notificación"
                  aria-label="Eliminar notificación"
                  class="absolute top-2 right-2 h-5 w-5 rounded-md flex items-center justify-center text-text-muted hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                >
                  <X size={12} />
                </button>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>

  <!-- ── Desktop Sidebar ───────────────────────────────────── -->
  <aside
    class="hidden md:flex flex-col bg-surface-raised border-r border-border-subtle transition-all duration-300 sticky top-0 h-screen z-40"
    class:w-64={sidebarOpen}
    class:w-20={!sidebarOpen}
  >
    <!-- Brand -->
    <div class="h-16 flex items-center px-4 gap-2 shrink-0">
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
            class="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all group relative {isActive(
              group.href,
            )
              ? 'bg-brand-600 text-white shadow-sm shadow-brand-600/20 font-semibold'
              : 'text-text-muted font-medium hover:bg-surface-soft hover:text-text-base'}"
          >
            <group.icon
              size={20}
              class="shrink-0 opacity-85 group-hover:opacity-100"
            />
            {#if sidebarOpen}
              <span class="truncate">{group.label}</span>
            {/if}
          </a>
        {:else if group}
          <div class="relative">
            <button
              onclick={() => handleGroupClick(group)}
              class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all group {(expandedGroups[
                group.id
              ] &&
                sidebarOpen) ||
              (stickyGroup === group.id && !sidebarOpen) ||
              isGroupActive(group)
                ? 'bg-brand-500/10 text-brand-600 dark:text-brand-400 font-semibold'
                : 'text-text-muted font-medium hover:bg-surface-soft hover:text-text-base'}"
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
    <div class="p-3 shrink-0 relative">
      {#if sidebarOpen}
        <button
          type="button"
          onclick={(e) => {
            e.stopPropagation();
            notificationsOpen = false;
            userMenuOpen = !userMenuOpen;
          }}
          class="w-full flex items-center gap-3 p-2.5 rounded-2xl bg-surface-soft/80 hover:bg-surface-strong border border-border-subtle transition-all cursor-pointer text-left"
          aria-expanded={userMenuOpen}
        >
          <div
            class="h-9 w-9 rounded-xl bg-linear-to-tr from-brand-600 to-brand-400 flex items-center justify-center text-white font-bold shrink-0 shadow-sm"
          >
            {profile?.full_name?.[0]?.toUpperCase() ?? "U"}
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-xs font-bold truncate text-text-base">
              {profile?.full_name ?? "Usuario"}
            </p>
            <p class="text-[11px] text-text-muted truncate">
              {profile?.email ||
                profile?.roles?.[0]?.name ||
                profile?.roles?.[0] ||
                "Cuenta activa"}
            </p>
          </div>
          <ChevronsUpDown size={15} class="text-text-muted shrink-0" />
        </button>
      {:else}
        <button
          type="button"
          onclick={(e) => {
            e.stopPropagation();
            notificationsOpen = false;
            userMenuOpen = !userMenuOpen;
          }}
          title={profile?.full_name ?? "Mi cuenta"}
          class="mx-auto h-10 w-10 rounded-xl bg-linear-to-tr from-brand-600 to-brand-400 flex items-center justify-center text-white font-bold shadow-sm hover:opacity-90 transition cursor-pointer"
        >
          {profile?.full_name?.[0]?.toUpperCase() ?? "U"}
        </button>
      {/if}

      {#if userMenuOpen}
        <div
          class="absolute z-50 bg-surface-raised border border-border-bold rounded-2xl shadow-2xl p-2 space-y-1 {sidebarOpen
            ? 'bottom-full left-3 right-3 mb-2'
            : 'left-full bottom-3 ml-3 w-56'}"
          onclick={(e) => e.stopPropagation()}
          onkeydown={(e) => e.stopPropagation()}
          role="menu"
          tabindex="-1"
          transition:fade={{ duration: 120 }}
        >
          <div class="px-3 py-2 border-b border-border-subtle mb-1">
            <p class="text-xs font-bold text-text-base truncate">
              {profile?.full_name ?? "Usuario"}
            </p>
            <p class="text-[11px] text-text-muted truncate">
              {profile?.email ||
                profile?.roles?.[0]?.name ||
                profile?.roles?.[0] ||
                "Cuenta activa"}
            </p>
          </div>

          <a
            href="/dashboard/profile"
            onclick={() => (userMenuOpen = false)}
            class="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-text-base hover:bg-surface-soft transition-colors"
          >
            <User size={15} class="text-brand-500 shrink-0" />
            Editar mis datos
          </a>

          <button
            type="button"
            onclick={() => {
              toggleTheme();
              userMenuOpen = false;
            }}
            class="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-text-base hover:bg-surface-soft transition-colors text-left cursor-pointer"
          >
            {#if getTheme() === "dark"}
              <Sun size={15} class="text-amber-500 shrink-0" />
              Modo Claro
            {:else}
              <Moon size={15} class="text-brand-500 shrink-0" />
              Modo Oscuro
            {/if}
          </button>

          <form method="POST" action="/auth/logout" class="pt-1 border-t border-border-subtle">
            <button
              class="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
            >
              <LogOut size={15} class="shrink-0" />
              Cerrar sesión
            </button>
          </form>
        </div>
      {/if}
    </div>
  </aside>

  <!-- ── Mobile Bottom Sheet (Navigation & Account) ────────── -->
  {#if mobileMenuOpen}
    <div
      class="fixed inset-0 bg-[var(--modal-backdrop)] backdrop-blur-sm z-[60] md:hidden"
      onclick={() => (mobileMenuOpen = false)}
      onkeydown={(e) => e.key === "Escape" && (mobileMenuOpen = false)}
      role="button"
      tabindex="-1"
      transition:fade
    >
      <div
        class="absolute bottom-0 left-0 right-0 bg-surface-raised text-text-base flex flex-col px-5 pt-3 pb-6 gap-4 shadow-2xl rounded-t-[32px] border-t border-border-bold max-h-[82svh]"
        onclick={(e) => e.stopPropagation()}
        onkeydown={(e) => e.stopPropagation()}
        role="presentation"
        transition:slide={{ axis: "y", duration: 300 }}
      >
        <div class="w-10 h-1 rounded-full bg-border-bold mx-auto shrink-0"></div>

        <div class="flex items-center justify-between shrink-0">
          <div class="flex items-center gap-3">
            <div class="p-2 bg-brand-500/10 rounded-xl text-brand-600 dark:text-brand-400">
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
            class="p-2 rounded-full text-text-muted hover:text-text-base hover:bg-surface-soft transition-colors"
            aria-label="Cerrar menú"
          >
            <X size={24} />
          </button>
        </div>

        <nav class="grid grid-cols-1 gap-2 overflow-y-auto overscroll-contain flex-1 min-h-0 pb-2">
          {#if activeMobileGroup === "account"}
            <a
              href="/dashboard/profile"
              onclick={() => (mobileMenuOpen = false)}
              class="flex items-center gap-4 p-4 rounded-2xl bg-surface-soft hover:bg-surface-strong text-text-base text-lg font-medium active:bg-brand-500 active:text-white transition-all border border-border-subtle"
            >
              <div class="p-2 rounded-xl bg-surface-raised border border-border-subtle">
                <User size={20} class="opacity-70" />
              </div>
              Editar mis datos
            </a>

            <button
              onclick={() => {
                toggleTheme();
                mobileMenuOpen = false;
              }}
              class="flex items-center gap-4 p-4 rounded-2xl bg-surface-soft hover:bg-surface-strong text-text-base text-lg font-medium active:bg-brand-500 active:text-white transition-all border border-border-subtle text-left"
            >
              <div class="p-2 rounded-xl bg-surface-raised border border-border-subtle">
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
              class="mt-2 pt-4 border-t border-border-subtle"
            >
              <button
                class="w-full flex items-center gap-4 p-4 rounded-2xl text-red-600 dark:text-red-400 font-bold bg-red-500/10 border border-red-500/20 active:bg-red-500 active:text-white transition-all"
              >
                <LogOut size={20} />
                Cerrar Sesión
              </button>
            </form>
          {:else if activeMobileGroup?.subItems}
            {#each activeMobileGroup.subItems as sub}
              {@const subActive = isActive(sub.href)}
              <a
                href={sub.href}
                onclick={() => (mobileMenuOpen = false)}
                class="flex items-center justify-between gap-4 p-4 rounded-2xl text-lg font-medium active:bg-brand-500 active:text-white transition-all border {subActive
                  ? 'bg-brand-500/10 border-brand-500/30 text-brand-600 dark:text-brand-400'
                  : 'bg-surface-soft hover:bg-surface-strong border-border-subtle text-text-base'}"
              >
                <span class="flex items-center gap-4 min-w-0">
                  <div
                    class="p-2 rounded-xl border {subActive
                      ? 'bg-brand-500/15 border-brand-500/20 text-brand-600 dark:text-brand-400'
                      : 'bg-surface-raised border-border-subtle'}"
                  >
                    <sub.icon size={20} class={subActive ? "" : "opacity-70"} />
                  </div>
                  <span class="truncate">{sub.label}</span>
                </span>
                {#if sub.id === "saas_payments" && (data.pendingPaymentReportsCount ?? 0) > 0}
                  <span class="px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-500/15 text-amber-600 dark:text-amber-400">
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
      class="hidden md:block sticky top-0 z-30 bg-surface-base/90 backdrop-blur-md pt-3 pb-1"
    >
      <div class="w-[90%] mx-auto h-12 flex items-center justify-end gap-2.5">
        {#if currentTasa}
          <a
            href="/dashboard/cash/exchange-rate"
            class="flex items-center gap-2 h-10 px-3.5 rounded-full bg-surface-raised border border-border-subtle shadow-xs text-xs font-bold text-text-base hover:border-brand-500/40 transition-all select-none group cursor-pointer"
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
            class="flex items-center gap-1.5 h-10 px-3.5 rounded-full bg-surface-raised border border-border-subtle shadow-xs text-xs text-text-muted animate-pulse"
          >
            <span
              class="text-[10px] font-black uppercase tracking-wider text-brand-500/60"
            >
              BCV
            </span>
            <span class="text-xs">...</span>
          </div>
        {/if}

        <div class="relative">
          <button
            type="button"
            onclick={(e) => {
              e.stopPropagation();
              userMenuOpen = false;
              notificationsOpen = !notificationsOpen;
              if (notificationsOpen) loadNotifications(notifications.length === 0);
            }}
            aria-label="Notificaciones"
            title="Notificaciones"
            class="relative h-10 w-10 rounded-full bg-surface-raised border border-border-subtle shadow-xs flex items-center justify-center text-text-muted hover:text-text-base hover:border-brand-500/40 transition-all cursor-pointer"
          >
            <Bell size={18} />
            {#if unreadNotificationsCount > 0}
              <span class="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center shadow-sm">
                {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
              </span>
            {/if}
          </button>

          {#if notificationsOpen}
            <div
              class="absolute right-0 top-12 w-96 bg-surface-raised border border-border-bold rounded-2xl shadow-xl p-4 z-50"
              onclick={(e) => e.stopPropagation()}
              onkeydown={(e) => e.stopPropagation()}
              role="dialog"
              tabindex="-1"
              transition:fade={{ duration: 120 }}
            >
              <div class="flex items-center justify-between pb-2.5 mb-2 border-b border-border-subtle">
                <span class="text-sm font-bold text-text-base flex items-center gap-2">
                  <Bell size={15} class="text-brand-500" />
                  Notificaciones
                  {#if unreadNotificationsCount > 0}
                    <span class="px-1.5 py-0.5 rounded-full bg-red-500/15 text-red-500 text-[10px] font-black">
                      {unreadNotificationsCount}
                    </span>
                  {/if}
                </span>
                <div class="flex items-center gap-2.5">
                  {#if unreadNotificationsCount > 0}
                    <button
                      type="button"
                      onclick={markAllNotificationsRead}
                      class="text-[10px] font-bold text-brand-500 hover:underline cursor-pointer"
                    >
                      Marcar leídas
                    </button>
                  {/if}
                  {#if notifications.length > 0}
                    <button
                      type="button"
                      onclick={clearAllNotifications}
                      class="text-[10px] font-bold text-red-500 hover:underline cursor-pointer"
                    >
                      Vaciar
                    </button>
                  {:else if unreadNotificationsCount === 0}
                    <span class="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                      Al día
                    </span>
                  {/if}
                </div>
              </div>
              {#if loadingNotifications && notifications.length === 0}
                <div class="py-5 text-center text-xs text-text-muted">Cargando notificaciones...</div>
              {:else if notifications.length === 0}
                <div class="py-5 text-center space-y-1">
                  <p class="text-sm font-medium text-text-base">No tienes notificaciones pendientes.</p>
                  <p class="text-xs text-text-muted">Aquí verás avisos y alertas del sistema.</p>
                </div>
              {:else}
                <div class="max-h-80 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                  {#each notifications as n (n.id)}
                    <div
                      class="group relative w-full text-left p-2.5 pr-8 rounded-xl border transition-all {n.is_read
                        ? 'bg-transparent border-transparent hover:bg-surface-soft/70 opacity-75'
                        : 'bg-brand-500/5 border-brand-500/20 hover:bg-brand-500/10'}"
                    >
                      <button
                        type="button"
                        onclick={() => openNotification(n)}
                        class="w-full text-left cursor-pointer"
                      >
                        <div class="flex items-start justify-between gap-2">
                          <p class="text-xs font-bold text-text-base leading-snug">{n.title}</p>
                          {#if !n.is_read}
                            <span class="h-2 w-2 rounded-full bg-brand-500 shrink-0 mt-1"></span>
                          {/if}
                        </div>
                        <p class="text-[11px] text-text-muted mt-0.5 leading-snug">{n.message}</p>
                        <p class="text-[10px] text-text-muted/70 mt-1 font-medium">{formatNotificationTime(n.created_at)}</p>
                      </button>
                      <button
                        type="button"
                        onclick={(e) => deleteNotification(e, n.id)}
                        title="Eliminar notificación"
                        aria-label="Eliminar notificación"
                        class="absolute top-2 right-2 h-5 w-5 rounded-md flex items-center justify-center text-text-muted hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  {/each}
                </div>
              {/if}
            </div>
          {/if}
        </div>

        <button
          type="button"
          onclick={toggleTheme}
          aria-label="Cambiar tema"
          title="Cambiar tema"
          class="h-10 w-10 rounded-full bg-surface-raised border border-border-subtle shadow-xs flex items-center justify-center text-text-muted hover:text-text-base hover:border-brand-500/40 transition-all cursor-pointer"
        >
          {#if getTheme() === "dark"}
            <Sun size={18} />
          {:else}
            <Moon size={18} />
          {/if}
        </button>
      </div>
    </header>

    <main
      class="flex-1 py-3 md:py-5 overflow-y-auto relative overscroll-contain touch-auto"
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
              Cargando datos...
            </p>
          </div>
        </div>
      {/if}
      <div class="w-[95%] md:w-[90%] mx-auto pb-24 md:pb-8">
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
        <div class="mt-10 pt-2 text-center text-[11px] text-text-muted/60 hidden md:block">
          {data.systemSettings?.footer_text ??
            `© ${new Date().getFullYear()} GalpeApp. Todos los derechos reservados.`}
        </div>
      </div>
    </main>

    <!-- ── Mobile Bottom Nav ──────────────────────────────────── -->
    <div
      class="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-surface-raised/95 backdrop-blur-md border-t border-border-subtle pb-[env(safe-area-inset-bottom)]"
    >
      {#if canScrollLeft}
        <button
          type="button"
          onclick={() => scrollMobileNav(-180)}
          aria-label="Desplazar menú a la izquierda"
          class="absolute inset-y-0 left-0 z-20 flex items-center pl-1 pr-3 bg-linear-to-r from-surface-raised via-surface-raised/95 to-transparent text-text-muted hover:text-brand-500 active:scale-95 transition-colors cursor-pointer"
        >
          <ChevronLeft size={18} />
        </button>
      {/if}
      {#if canScrollRight}
        <button
          type="button"
          onclick={() => scrollMobileNav(180)}
          aria-label="Desplazar menú a la derecha"
          class="absolute inset-y-0 right-0 z-20 flex items-center pr-1 pl-3 bg-linear-to-l from-surface-raised via-surface-raised/95 to-transparent text-text-muted hover:text-brand-500 active:scale-95 transition-colors cursor-pointer"
        >
          <ChevronRight size={18} />
        </button>
      {/if}

      <nav
        bind:this={mobileNavEl}
        onscroll={updateMobileNavScroll}
        onpointerdown={handleNavPointerDown}
        onclickcapture={handleNavClickCapture}
        ondragstart={(e) => e.preventDefault()}
        aria-label="Navegación móvil"
        class="mobile-nav-scroll flex w-full overflow-x-auto overflow-y-hidden touch-pan-x select-none"
      >
        <div class="flex flex-nowrap items-center justify-around shrink-0 min-w-full w-max px-3 py-1.5 gap-1">
          {#each visibleGroups as group}
            {#if group}
              {@const groupActive = isGroupActive(group)}
              {@const groupSelected =
                groupActive || (mobileMenuOpen && activeMobileGroup?.id === group.id)}
              {#if group.subItems}
                <button
                  onclick={() => handleMobileNav(group)}
                  class="shrink-0 min-w-[68px] flex flex-col items-center justify-center gap-1 px-2 py-2 rounded-xl transition-all relative {groupSelected
                    ? 'text-brand-600 dark:text-brand-400'
                    : 'text-text-muted'}"
                >
                  {#if groupActive}
                    <div
                      class="absolute top-0.5 w-5 h-0.5 bg-brand-500 rounded-full"
                    ></div>
                  {/if}
                  <group.icon size={22} />
                  <span class="text-[10px] font-bold uppercase tracking-tighter whitespace-nowrap">
                    {group.label}
                  </span>
                </button>
              {:else}
                <a
                  href={group.href || "/dashboard"}
                  class="shrink-0 min-w-[68px] flex flex-col items-center justify-center gap-1 px-2 py-2 rounded-xl transition-all relative {groupActive
                    ? 'text-brand-600 dark:text-brand-400'
                    : 'text-text-muted'}"
                >
                  {#if groupActive}
                    <div
                      class="absolute top-0.5 w-5 h-0.5 bg-brand-500 rounded-full"
                    ></div>
                  {/if}
                  <group.icon size={22} />
                  <span class="text-[10px] font-bold uppercase tracking-tighter whitespace-nowrap">
                    {group.label}
                  </span>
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
            class="shrink-0 min-w-[68px] flex flex-col items-center justify-center gap-1 px-2 py-2 rounded-xl transition-all relative {mobileMenuOpen &&
            activeMobileGroup === 'account'
              ? 'text-brand-600 dark:text-brand-400'
              : 'text-text-muted'}"
          >
            <User size={22} />
            <span class="text-[10px] font-bold uppercase tracking-tighter whitespace-nowrap">
              Cuenta
            </span>
          </button>
        </div>
      </nav>
    </div>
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

  .mobile-nav-scroll {
    scrollbar-width: none;
    -ms-overflow-style: none;
    -webkit-overflow-scrolling: touch;
  }

  .mobile-nav-scroll::-webkit-scrollbar {
    display: none;
  }
</style>
