<script lang="ts">
  import { untrack } from "svelte";
  import { enhance } from "$app/forms";
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { browser } from "$app/environment";
  import { fade, slide, scale } from "svelte/transition";
  import {
    Package,
    Search,
    Store,
    Box,
    AlertCircle,
    ShoppingBag,
    ArrowDownAZ,
    ArrowUpAZ,
    Plus,
    Minus,
    ImagePlus,
    ListFilter,
    User,
    MapPin,
    Phone,
    Mail,
    Check,
    ChevronRight,
    ChevronLeft,
    ChevronDown,
    CreditCard,
    Tag,
    FileText,
    Trash2,
    Loader2,
    RefreshCw,
    Info,
    ShoppingCart,
    Globe,
    LayoutGrid,
    ShieldCheck,
    UserCircle,
    Clock,
    Users,
    X,
    Briefcase,
    Building2,
    KeyRound,
  } from "lucide-svelte";
  import { toast } from "svelte-sonner";
  import { deserialize } from "$app/forms";
  import Combobox from "$lib/components/ui/Combobox.svelte";
  import SearchBar from "$lib/components/ui/SearchBar.svelte";
  import BarcodeScanner from "$lib/components/ui/BarcodeScanner.svelte";
  import ImageViewer from "$lib/components/ui/ImageViewer.svelte";
  import AuthorizeEditModal from "$lib/components/ui/AuthorizeEditModal.svelte";
  import dayjs from "dayjs";
  import "dayjs/locale/es";
  import ImportItemCard from "$lib/components/ui/ImportItemCard.svelte";
  import {
    isPersonaNaturalClient,
    inferTipoPerFromRif,
    isContribuyenteEspecialClient,
    getEffectivePorcEsp,
    isFleteServiceItem,
    isCorteOrService09Item,
  } from "$lib/retention-eligibility";
  import type { PageData } from "./$types";
  import { resolveArticleImageUrl } from "$lib/utils/articleImage";

  dayjs.locale("es");

  let { data }: { data: PageData } = $props();

  function normalizePriceCode(code: any): string {
    const s = String(code || "").trim().toUpperCase();
    if (!s) return "1";
    if (/^\d+$/.test(s)) return String(parseInt(s, 10));
    return s;
  }

  // --- ESTADO GLOBAL ---
  let activeTab = $state(0); // 0: Cliente, 1: Artículos, 2: Confirmación
  let searchTerm = $state($page.url.searchParams.get("search") || "");
  let isSearching = $state(false);
  let viewerOpen = $state(false);
  let viewerUrl = $state("");

  // --- CONTEXTO (Sedes/Almacenes) ---
  let selectedBranch = $state(data.selectedBranchId || "");
  let selectedWarehouse = $state("");

  let selectedBranchConfig = $derived(
    Array.isArray(data.branches)
      ? data.branches.find((b: any) => String(b.id) === String(selectedBranch))
      : null,
  );
  const allowEditablePrices = $derived(
    Boolean(
      selectedBranchConfig?.allow_editable_prices ??
        selectedBranchConfig?.sql_config?.profit_defaults
          ?.allow_editable_prices ??
        false,
    ),
  );
  let priceAuthModal = $state<{
    open: boolean;
    cartIndex: number;
    item: any;
    initialPrice: number;
  }>({ open: false, cartIndex: -1, item: null, initialPrice: 0 });

  $effect(() => {
    // Si solo hay una sucursal, seleccionarla por defecto
    const branches = data.context?.branches || [];
    if (branches.length === 1) {
      selectedBranch = branches[0].id;
    } else {
      selectedBranch =
        data.context?.branchId || $page.url.searchParams.get("branch_id") || "";
    }

    selectedWarehouse =
      data.context?.warehouseId || $page.url.searchParams.get("co_alma") || "";
  });

  // Limpiar cliente al cambiar de sede si estamos en el paso 1
  $effect(() => {
    if (activeTab === 0 && selectedBranch) {
      selectedClient = null;
      showRegistrationForm = false;
    }
  });
  let selectedLinea = $state($page.url.searchParams.get("linea") || "");
  let selectedCategoria = $state($page.url.searchParams.get("categoria") || "");

  const filteredCategorias = $derived(
    !selectedLinea
      ? data.context?.categorias || []
      : (data.context?.categorias || []).filter((c) =>
          c.co_cat?.startsWith(parseInt(selectedLinea, 10).toString()),
        ),
  );

  let sortOption = $state<"relevance" | "price_asc" | "price_desc">(
    ($page.url.searchParams.get("sort") as any) || "relevance",
  );
  let showUSD = $state(true);
  let dragX = $state(32); // offset px desde la derecha
  let dragY = $state(90); // offset px desde abajo (inicialmente por encima del menú móvil)
  let activeDrag = false;
  let startX = 0;
  let startY = 0;
  let startDragX = 32;
  let startDragY = 90;

  $effect(() => {
    if (typeof window !== "undefined") {
      const savedX = localStorage.getItem("currency_switch_x");
      const savedY = localStorage.getItem("currency_switch_y");
      if (savedX) dragX = parseInt(savedX, 10);
      if (savedY) dragY = parseInt(savedY, 10);
    }
  });

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const target = e.target as HTMLElement;
    if (target.closest("button")) return;
    activeDrag = true;
    startX = e.clientX;
    startY = e.clientY;
    startDragX = dragX;
    startDragY = dragY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: PointerEvent) {
    if (!activeDrag) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    dragX = Math.max(16, Math.min(window.innerWidth - 180, startDragX - dx));
    dragY = Math.max(16, Math.min(window.innerHeight - 80, startDragY - dy));
  }

  function onPointerUp(e: PointerEvent) {
    if (!activeDrag) return;
    activeDrag = false;
    localStorage.setItem("currency_switch_x", dragX.toString());
    localStorage.setItem("currency_switch_y", dragY.toString());
  }

  const EXEMPT_TAX_CODES = ["4", "5", "6", "7"];
  function isServiceArticle(item: any): boolean {
    const t = String(item?.tipo || item?.tipo_art || "")
      .trim()
      .toUpperCase();
    return t === "S";
  }
  function isExemptArticle(item: any): boolean {
    const ti = String(item?.art_tipo_imp ?? item?.tipo_imp ?? "1").trim();
    return EXEMPT_TAX_CODES.includes(ti);
  }

  let quoteTaxRate = $state(16); // 16 o 0 (global para items no exentos)
  let quoteDescription = $state("");
  let masterBranchId = $state(""); // Sede donde se inició el pedido (dueña del cliente)

  // --- PASO 1: CLIENTE ---
  let rifInput = $state("");
  let searchingClient = $state(false);
  let selectedClient = $state<any>(null);
  let showRegistrationForm = $state(false);
  let matchingClients = $state<any[]>([]);
  let showClientSelectionModal = $state(false);

  // --- PASO 2: ARTÍCULOS Y CARRITO ---
  let quantities = $state<Record<string, number>>({});
  let selectedItemWarehouse = $state<Record<string, string>>({});
  let selectedItemPriceIndex = $state<Record<string, number>>({});
  let showCardIva = $state<Record<string, boolean>>({});
  let cart = $state<any[]>([]);
  let lastLoadedDoc = $state("");
  let isInitializing = false;

  // --- BUSCADOR EN RENGLONES (CARRITO) ---
  let cartSearchTerm = $state("");

  let filteredCart = $derived.by(() => {
    const term = cartSearchTerm.trim().toLowerCase();
    if (!term)
      return cart.map((item, originalIndex) => ({ item, originalIndex }));
    return cart
      .map((item, originalIndex) => ({ item, originalIndex }))
      .filter(({ item }) => {
        const code = String(
          item.article?.co_art || item.article?.codigo || item.co_art || "",
        ).toLowerCase();
        const desc = String(
          item.article?.art_des ||
            item.article?.descripcion ||
            item.art_des ||
            "",
        ).toLowerCase();
        return code.includes(term) || desc.includes(term);
      });
  });

  // --- ESTADO IMPORTACIÓN ---
  let showImportModal = $state(false);
  let importBranch = $state("");
  let importSearch = $state("");
  let importQuotesList = $state<any[]>([]);
  let isSearchingQuotes = $state(false);
  let isLoadingQuoteDetail = $state(false);
  let selectedImportQuote = $state<any>(null); // Detalles de la cotización seleccionada para importación parcial
  let selectedImportItems = $state<Record<string, boolean>>({}); // Renglones seleccionados
  let importItemQuantities = $state<Record<string, number>>({}); // Cantidades a importar para cada renglón

  $effect(() => {
    if (showImportModal && !importBranch && selectedBranch) {
      importBranch = selectedBranch;
    }
  });

  async function openImportModal() {
    const targetBranch = importBranch || selectedBranch;
    if (!targetBranch) {
      toast.error("Seleccione una sucursal primero");
      return;
    }
    showImportModal = true;
    importSearch = "";
    isSearchingQuotes = true;
    importQuotesList = []; // Limpiar antes de buscar

    const formData = new FormData();
    formData.append("branch_id", targetBranch);
    formData.append("search", "");

    try {
      const response = await fetch("?/searchQuotes", {
        method: "POST",
        body: formData,
      });
      const result = deserialize(await response.text());

      if (result.type === "success") {
        const payload = result.data as any;
        importQuotesList = payload?.quotes || [];
      } else {
        const errorMsg =
          (result.data as any)?.message || "Error al buscar cotizaciones";
        toast.error(errorMsg);
      }
    } catch (e: any) {
      console.error("[IMPORT] Error:", e);
    } finally {
      isSearchingQuotes = false;
    }
  }

  async function searchQuotesForImport() {
    const targetBranch = importBranch || selectedBranch;
    if (!targetBranch) {
      toast.error("Seleccione una sucursal primero");
      return;
    }
    isSearchingQuotes = true;
    importQuotesList = []; // Limpiar antes de buscar

    const formData = new FormData();
    formData.append("branch_id", targetBranch);
    formData.append("search", importSearch);

    try {
      const response = await fetch("?/searchQuotes", {
        method: "POST",
        body: formData,
      });
      const result = deserialize(await response.text());

      console.log("🔍 [IMPORT] Resultado búsqueda:", result);

      if (result.type === "success") {
        const payload = result.data as any;
        importQuotesList = payload?.quotes || [];
        if (importQuotesList.length === 0 && importSearch) {
          toast.info("No se encontraron cotizaciones con ese criterio.");
        }
      } else {
        const errorMsg =
          (result.data as any)?.message || "Error al buscar cotizaciones";
        toast.error(errorMsg);
      }
    } catch (e: any) {
      console.error("[IMPORT] Error:", e);
      toast.error("Error de conexión: " + e.message);
    } finally {
      isSearchingQuotes = false;
    }
  }

  async function loadQuoteIntoPedido(doc_num: string) {
    isLoadingQuoteDetail = true;
    const targetBranch = importBranch || selectedBranch;
    const formData = new FormData();
    formData.append("branch_id", targetBranch);
    formData.append("doc_num", doc_num);

    try {
      const response = await fetch("?/getQuoteDetail", {
        method: "POST",
        body: formData,
      });
      const result = deserialize(await response.text());

      if (result.type === "success") {
        const payload = result.data as any;
        const q = payload?.quote;

        if (q) {
          selectedImportQuote = q;
          selectedImportItems = {};
          importItemQuantities = {};

          if (q.renglones && Array.isArray(q.renglones)) {
            q.renglones.forEach((r: any) => {
              const key = String(r.rowguid_doc || r.rowguid).trim();
              selectedImportItems[key] = Number(r.pendiente || 0) > 0;
              importItemQuantities[key] = Number(r.pendiente || 0);
            });
          }
        } else {
          toast.error("No se pudo obtener el detalle de la cotización");
        }
      } else {
        toast.error("Fallo al cargar datos de la cotización");
      }
    } catch (e: any) {
      console.error(e);
      toast.error("Error: " + e.message);
    } finally {
      isLoadingQuoteDetail = false;
    }
  }

  function confirmImportQuote() {
    if (!selectedImportQuote) return;
    const q = selectedImportQuote;

    const selectedLines = (q.renglones || []).filter((r: any) => {
      const key = String(r.rowguid_doc || r.rowguid).trim();
      return (
        selectedImportItems[key] && Number(importItemQuantities[key] || 0) > 0
      );
    });

    if (selectedLines.length === 0) {
      toast.error(
        "Por favor, seleccione al menos un renglón con cantidad válida para importar.",
      );
      return;
    }

    // 1. Cargar Cliente
    selectedClient = {
      co_cli: String(q.co_cli || "").trim(),
      cli_des: String(q.cli_des || "").trim(),
      rif: String(q.rif || q.co_cli || "").trim(),
      direc1: String(q.direc1 || q.dir_ent || "").trim(),
      telefonos: String(q.telefonos || "N/A").trim(),
      email: String(q.email || "N/A").trim(),
      co_zon: String(q.co_zon || "").trim(),
      co_ven: String(q.co_ven || "").trim(),
      cond_pag: String(q.co_cond || "").trim(),
      tipo_per: String(q.tipo_per || "").trim(),
      contrib: Boolean(q.contrib ?? q.contribuyente ?? q.contribu_e),
      contribu_e: isContribuyenteEspecialClient(q),
      contribuyente: Boolean(q.contrib ?? q.contribuyente ?? q.contribu_e),
      porc_esp: getEffectivePorcEsp(q),
    };

    // 2. Cargar Metadata
    showUSD = String(q.co_mone || "")
      .toUpperCase()
      .includes("US");
    const hasNonExemptQuoteLines =
      Array.isArray(selectedLines) &&
      selectedLines.some((r: any) => !isExemptArticle(r));
    quoteTaxRate =
      hasNonExemptQuoteLines && (Number(q.monto_imp) || 0) === 0 ? 0 : 16;
    quoteDescription =
      `Ref: Cotización ${q.doc_num} - ` + String(q.descrip || "").trim();

    // Validar que no se mezclen Flete y Corte solo si el cliente es Contribuyente Especial
    if (isContribuyenteEspecialClient(selectedClient)) {
      const hasFleteInQuote = selectedLines.some((r: any) =>
        isFleteServiceItem(r),
      );
      const hasCorteInQuote = selectedLines.some((r: any) =>
        isCorteOrService09Item(r),
      );
      if (hasFleteInQuote && hasCorteInQuote) {
        toast.error(
          "El cliente es Contribuyente Especial y la cotización contiene servicios de Flete y Corte a la vez. No se pueden mezclar en un mismo pedido debido a la retención de ISLR.",
        );
        return;
      }
    }

    // 3. Cargar Renglones Seleccionados al Carrito con datos de vinculación
    const quoteTasa =
      Number(q.tasa || q.tasa_actual || 1) > 0
        ? Number(q.tasa || q.tasa_actual || 1)
        : 1;
    cart = selectedLines.map((r: any) => {
      const artId = String(r.co_art || "").trim();
      const almaId = String(r.co_alma || "").trim();
      const key = String(r.rowguid_doc || r.rowguid).trim();
      const importQty = Number(importItemQuantities[key]);
      const docVes = Number(r.precio || 0);
      const docUsd =
        Number(r.prec_vta_om || 0) > 0
          ? Number(r.prec_vta_om)
          : quoteTasa > 0
            ? docVes / quoteTasa
            : 0;
      const rawComment = String(r.comentario || "").trim();
      const hasAuthTag = rawComment.toUpperCase().startsWith("PRECIO_AUT:");
      const authBy = hasAuthTag
        ? rawComment.replace(/^PRECIO_AUT:/i, "").trim() || "Autorizado"
        : "";
      const isExplicitCustom = hasAuthTag;
      const catalogUsd = Number(r.precio_actual_om || 0);
      const catalogVes = Number(r.precio_actual_bs || 0);
      const savedUsd =
        !isExplicitCustom && catalogUsd > 0 ? catalogUsd : docUsd;
      const savedVes =
        !isExplicitCustom && catalogUsd > 0
          ? catalogVes > 0
            ? catalogVes
            : savedUsd * quoteTasa
          : docVes;
      const coPrecio = String(r.co_precio || "01").trim();

      // Inicializar estados individuales para que el UI responda correctamente
      quantities[artId] = importQty;
      selectedItemWarehouse[artId] = almaId;
      selectedItemPriceIndex[artId] = 0;

      return {
        co_art: artId,
        art_des: String(r.art_des || r.des_art || "").trim(),
        qty: importQty,
        cantidad: Number(r.cantidad || 0),
        co_uni: String(r.co_uni || "").trim(),
        co_alma_selected: almaId,
        porc_imp: EXEMPT_TAX_CODES.includes(
          String(r.art_tipo_imp || r.tipo_imp || "1").trim(),
        )
          ? 0
          : Number(r.porc_imp ?? 16),
        art_tipo_imp: String(r.art_tipo_imp || "").trim() || undefined,
        tipo_imp: String(r.art_tipo_imp || r.tipo_imp || "1").trim(),
        tipo: String(r.tipo || r.tipo_art || "V").trim().toUpperCase(),
        co_lin: String(r.co_lin || "").trim(),
        co_subl: String(r.co_subl || "").trim(),
        precio_ves: savedVes,
        precio_usd: savedUsd,
        co_precio: coPrecio,
        price_index_selected: isExplicitCustom ? -1 : 0,
        // VINCULACIÓN CON COTIZACIÓN ORIGEN
        tipo_doc: "CCLI",
        num_doc: String(q.doc_num).trim(),
        rowguid_doc: String(r.rowguid_doc || r.rowguid).trim(),
        // Mapear precios
        price_selected: {
          precio: savedUsd,
          precio_ves: savedVes,
          id_precio: coPrecio,
          co_precio: coPrecio,
          des_precio: isExplicitCustom ? "Precio Autorizado" : undefined,
          is_custom: isExplicitCustom,
          authorized_by: authBy || undefined,
        },
        precios: [
          {
            precio: savedUsd,
            precio_ves: savedVes,
            des_tipo: "Precio Cotización",
            id_precio: coPrecio,
          },
        ],
      };
    });

    // Disparar rehidratación para traer existencias reales y precios actuales
    rehydrateCart();

    // Resetear estados y cerrar modal
    showImportModal = false;
    selectedImportQuote = null;
    activeTab = 1; // Ir a artículos para revisar
    toast.success(`Cotización ${q.doc_num} importada con éxito`);
  }

  $effect(() => {
    const q = data.preloadedOrder;
    if (q && q.doc_num !== lastLoadedDoc) {
      if (isInitializing) return;
      isInitializing = true;
      activeTab = 2;
      lastLoadedDoc = q.doc_num;

      // LIMPIEZA AGRESIVA: Si entramos a editar, borrar cualquier borrador previo
      localStorage.removeItem("profit_order_draft");

      console.log("🎁 [INIT] Iniciando precarga prioritaria:", q.doc_num);
      toast.info(`Editando Pedido ${q.doc_num}`);

      try {
        // 1. Estados Globales
        rifInput = String(q.co_cli || "").trim();
        showUSD = String(q.co_mone || "")
          .toUpperCase()
          .includes("US");
        const hasNonExemptOrderLines =
          Array.isArray(q.renglones) &&
          q.renglones.some((r: any) => !isExemptArticle(r));
        quoteTaxRate =
          hasNonExemptOrderLines && (Number(q.monto_imp) || 0) === 0 ? 0 : 16;
        quoteDescription = String(q.descrip || q.comentario || "").trim();

        // 2. Cliente (Campos Críticos)
        selectedClient = {
          co_cli: String(q.co_cli || "").trim(),
          cli_des: String(q.cli_des || "").trim(),
          rif: String(q.rif || q.co_cli || "").trim(),
          direc1: String(q.direc1 || q.dir_ent || "").trim(),
          telefonos: String(q.telefonos || "N/A").trim(),
          email: String(q.email || "N/A").trim(),
          co_zon: String(q.co_zon || "").trim(),
          zon_des: String(q.zon_des || "").trim(),
          tipo_per: String(q.tipo_per || "").trim(),
          contrib: Boolean(q.contrib ?? q.contribuyente ?? q.contribu_e),
          contribu_e: isContribuyenteEspecialClient(q),
          contribuyente: Boolean(q.contrib ?? q.contribuyente ?? q.contribu_e),
          porc_esp: getEffectivePorcEsp(q),
          co_ven: String(q.co_ven || "").trim(),
          ven_des: String(q.ven_des || "").trim(),
          co_mone: String(q.co_mone || "BS").trim(),
        };

        // 3. Renglones
        if (
          q.renglones &&
          Array.isArray(q.renglones) &&
          q.renglones.length > 0
        ) {
          const docTasa =
            Number(q.tasa || q.tasa_actual || 1) > 0
              ? Number(q.tasa || q.tasa_actual || 1)
              : 1;
          const mappedCart = q.renglones.map((r: any) => {
            const artId = String(r.co_art || "").trim();
            const almaId = String(r.co_alma || "").trim();
            const docVes = Number(r.precio || 0);
            const docUsd =
              Number(r.prec_vta_om || 0) > 0
                ? Number(r.prec_vta_om)
                : docTasa > 0
                  ? docVes / docTasa
                  : 0;
            const rawComment = String(r.comentario || "").trim();
            const hasAuthTag = rawComment.toUpperCase().startsWith("PRECIO_AUT:");
            const authBy = hasAuthTag
              ? rawComment.replace(/^PRECIO_AUT:/i, "").trim() || "Autorizado"
              : "";
            const isExplicitCustom = hasAuthTag;
            const catalogUsd = Number(r.precio_actual_om || 0);
            const catalogVes = Number(r.precio_actual_bs || 0);
            const savedUsd =
              !isExplicitCustom && catalogUsd > 0 ? catalogUsd : docUsd;
            const savedVes =
              !isExplicitCustom && catalogUsd > 0
                ? catalogVes > 0
                  ? catalogVes
                  : savedUsd * docTasa
                : docVes;
            const coPrecio = String(r.co_precio || "01").trim();

            // Set individual states
            quantities[artId] = Number(r.cantidad || 1);
            selectedItemWarehouse[artId] = almaId;
            selectedItemPriceIndex[artId] = 0;

            const realAlma = data.context?.warehouses?.find(
              (w: any) => String(w.co_alma || "").trim() === almaId,
            );

            return {
              co_art: artId,
              co_lin: String(r.co_lin || "").trim(),
              co_subl: String(r.co_subl || "").trim(),
              tipo: String(r.tipo || r.tipo_art || "V").trim().toUpperCase(),
              art_tipo_imp: String(r.art_tipo_imp || "").trim() || undefined,
              tipo_imp: String(r.art_tipo_imp || r.tipo_imp || "1").trim(),
              art_des: String(r.art_des || "").trim(),
              qty: Number(r.cantidad || 0),
              precio_ves: savedVes,
              precio_usd: savedUsd,
              porc_imp: EXEMPT_TAX_CODES.includes(
                String(r.art_tipo_imp || r.tipo_imp || "1").trim(),
              )
                ? 0
                : Number(r.porc_imp ?? 16),
              co_alma_selected: almaId,
              co_uni: String(r.co_uni || "").trim(),
              unidad: String(r.unidad || r.co_uni || "UND").trim(),
              price_index_selected: isExplicitCustom ? -1 : 0,
              price_selected: {
                precio: savedUsd,
                precio_ves: savedVes,
                id_precio: coPrecio,
                co_precio: coPrecio,
                des_precio: isExplicitCustom ? "Precio Autorizado" : undefined,
                is_custom: isExplicitCustom,
                authorized_by: authBy || undefined,
              },
              co_precio: coPrecio,
              disponibilidad: [
                {
                  co_alma: almaId,
                  des_alma: String(realAlma?.des_alma || almaId).trim(),
                  stock: Number(r.cantidad || 0),
                },
              ],
              precios: [
                {
                  id_precio: coPrecio,
                  precio: savedUsd,
                  precio_ves: savedVes,
                  moneda: String(q.co_mone || "BS"),
                },
              ],
            };
          });
          cart = mappedCart;
        }

        console.log("âœ… [INIT] Carga completa. Rehidratando...");
        if (browser) rehydrateCart();
      } catch (err: any) {
        console.error("âŒ [INIT] Error mapeando datos:", err);
        toast.error("Error al procesar datos del pedido: " + err.message);
      } finally {
        isInitializing = false;
      }
    }
  });

  // --- Borradores y Persistencia ---
  $effect(() => {
    // Solo intentar cargar borrador si NO estamos inicializando una edición
    if (isInitializing) return;

    untrack(() => {
      const draftStr = localStorage.getItem("profit_order_draft");
      // Solo cargar borrador si NO estamos en una edición y el estado actual está virgen
      if (
        draftStr &&
        !data.preloadedOrder &&
        cart.length === 0 &&
        !selectedClient &&
        lastLoadedDoc === ""
      ) {
        try {
          const parsed = JSON.parse(draftStr);
          if (parsed.cart) cart = parsed.cart;
          if (parsed.selectedClient !== undefined)
            selectedClient = parsed.selectedClient;
          if (parsed.activeTab !== undefined) activeTab = parsed.activeTab;
          if (parsed.rifInput) rifInput = parsed.rifInput;
          console.log("ðŸ“ [DRAFT] Borrador cargado automáticamente");
          if (browser && parsed.cart && Array.isArray(parsed.cart) && parsed.cart.length > 0) {
            rehydrateCart();
          }
        } catch (e) {
          console.error("Error loading draft", e);
        }
      }
    });
  });

  $effect(() => {
    // Este efecto SÃ debe reaccionar a cambios en cart, selectedClient, etc.
    // pero debemos evitar que el autoguardado se dispare durante la inicialización
    if (data.preloadedOrder || isInitializing || lastLoadedDoc !== "") return;

    // Accedemos a las variables para que el efecto sea dependiente de ellas
    const _cart = cart;
    const _client = selectedClient;
    const _tab = activeTab;
    const _rif = rifInput;

    untrack(() => {
      const draft = {
        cart: _cart,
        rifInput: _rif,
      };
      localStorage.setItem("profit_order_draft", JSON.stringify(draft));
    });
  });

  function getOriginalOrderCommittedQty(coArt: string, coAlma: string): number {
    if (
      !data.preloadedOrder ||
      !lastLoadedDoc ||
      !Array.isArray(data.preloadedOrder.renglones)
    ) {
      return 0;
    }
    const targetArt = String(coArt || "").trim().toUpperCase();
    const targetAlma = String(coAlma || "").trim().toUpperCase();
    if (!targetArt || !targetAlma) return 0;

    let total = 0;
    for (const r of data.preloadedOrder.renglones) {
      const rArt = String(r.co_art || "").trim().toUpperCase();
      const rAlma = String(r.co_alma || "").trim().toUpperCase();
      if (rArt === targetArt && rAlma === targetAlma) {
        total += Math.max(0, Number(r.cantidad || 0));
      }
    }
    return total;
  }

  function getAdjustedArticleDisponibilidad(coArt: string, rawDispo: any[]): any[] {
    const baseList = Array.isArray(rawDispo) ? rawDispo : [];
    const seenAlmas = new Set<string>();
    const adjusted = baseList.map((disp: any) => {
      const almaCode = String(disp.co_alma || "").trim().toUpperCase();
      if (almaCode) seenAlmas.add(almaCode);
      const committed = almaCode ? getOriginalOrderCommittedQty(coArt, almaCode) : 0;
      return {
        ...disp,
        stock: Number(disp.stock ?? disp.cant_stock ?? 0) + committed,
      };
    });

    if (
      data.preloadedOrder &&
      lastLoadedDoc &&
      Array.isArray(data.preloadedOrder.renglones)
    ) {
      const targetArt = String(coArt || "").trim().toUpperCase();
      const missingAlmas = new Map<string, number>();
      for (const r of data.preloadedOrder.renglones) {
        const rArt = String(r.co_art || "").trim().toUpperCase();
        const rAlma = String(r.co_alma || "").trim().toUpperCase();
        const qty = Math.max(0, Number(r.cantidad || 0));
        if (rArt === targetArt && rAlma && !seenAlmas.has(rAlma) && qty > 0) {
          missingAlmas.set(rAlma, (missingAlmas.get(rAlma) || 0) + qty);
        }
      }

      for (const [almaCode, committedQty] of missingAlmas.entries()) {
        const ctxAlma = data.context?.warehouses?.find(
          (w: any) => String(w.co_alma || "").trim().toUpperCase() === almaCode,
        );
        adjusted.push({
          co_alma: almaCode,
          des_alma: String(ctxAlma?.des_alma || ctxAlma?.nombre || almaCode).trim(),
          stock: committedQty,
        });
      }
    }

    return adjusted;
  }

  async function rehydrateCart() {
    if (!browser || !cart.length) return;

    console.log("💧 Rehidratando existencias y precios del carrito...");
    const branchId = selectedBranch;

    for (let i = 0; i < cart.length; i++) {
      const item = cart[i];
      try {
        const co = item.co_art.trim();
        const res = await fetch(
          `/api/agent/articles?co_art=${encodeURIComponent(co)}&branch_id=${branchId}`,
        );
        const d = await res.json();

        console.log(`🔍 Rehidratando ${co}...`, d);

        if (d.success && d.data && d.data.length > 0) {
          const fresh =
            d.data.find((a: any) => a.co_art?.trim() === co) || d.data[0];

          // --- FILTRADO DE ALMACENES POR PERMISO Y STOCK DISPONIBLE (> 0 o seleccionado) ---
          const adjustedFreshDispo = getAdjustedArticleDisponibilidad(
            co,
            fresh.disponibilidad || [],
          );
          const allowedIds = (data.context?.warehouses || []).map((w: any) =>
            String(w.co_alma || "")
              .trim()
              .toUpperCase(),
          );
          let validDispo = adjustedFreshDispo.filter(
            (disp: any) =>
              allowedIds.includes(
                String(disp.co_alma || "")
                  .trim()
                  .toUpperCase(),
              ) && Number(disp.stock || 0) > 0,
          );

          const currentAlmaCode = String(item.co_alma_selected || "01")
            .trim()
            .toUpperCase();
          const hasCurrentInDispo = validDispo.some(
            (d: any) =>
              String(d.co_alma || "")
                .trim()
                .toUpperCase() === currentAlmaCode,
          );

          if (!hasCurrentInDispo) {
            const freshSel = adjustedFreshDispo.find(
              (d: any) =>
                String(d.co_alma || "")
                  .trim()
                  .toUpperCase() === currentAlmaCode,
            );
            const contextSel = data.context?.warehouses?.find(
              (w: any) =>
                String(w.co_alma || "")
                  .trim()
                  .toUpperCase() === currentAlmaCode,
            );
            const cartSel = cart[i]?.disponibilidad?.find(
              (d: any) =>
                String(d.co_alma || "")
                  .trim()
                  .toUpperCase() === currentAlmaCode,
            );

            const desAlma = String(
              freshSel?.des_alma ||
                contextSel?.des_alma ||
                contextSel?.nombre ||
                cartSel?.des_alma ||
                item.co_alma_selected ||
                currentAlmaCode,
            ).trim();
            const stockVal =
              freshSel !== undefined
                ? Number(freshSel.stock || 0)
                : getOriginalOrderCommittedQty(co, currentAlmaCode);

            validDispo.unshift({
              co_alma: item.co_alma_selected || currentAlmaCode,
              des_alma: desAlma,
              stock: stockVal,
            });
          }

          // Enriquecer descripciones si sólo viene el código
          validDispo = validDispo.map((disp: any) => {
            const code = String(disp.co_alma || "")
              .trim()
              .toUpperCase();
            const ctxAlma = data.context?.warehouses?.find(
              (w: any) =>
                String(w.co_alma || "")
                  .trim()
                  .toUpperCase() === code,
            );
            const rawDes = String(disp.des_alma || "").trim();
            const finalDes =
              rawDes && rawDes !== code
                ? rawDes
                : String(ctxAlma?.des_alma || ctxAlma?.nombre || code).trim();
            return {
              ...disp,
              des_alma: finalDes,
            };
          });

          if (isServiceArticle(fresh)) {
            for (const w of data.context?.warehouses || []) {
              const wCode = String(w.co_alma || "")
                .trim()
                .toUpperCase();
              const already = validDispo.some(
                (d: any) =>
                  String(d.co_alma || "")
                    .trim()
                    .toUpperCase() === wCode,
              );
              if (!already && wCode) {
                validDispo.push({
                  co_alma: w.co_alma,
                  des_alma: String(w.des_alma || w.nombre || w.co_alma).trim(),
                  stock: 0,
                });
              }
            }
          }

          // --- BUSCAR ÍNDICE DE PRECIO VIGENTE EN CATÁLOGO ---
          // Solo se respeta un precio distinto al catálogo cuando el renglón está autorizado (PRECIO_AUT:)
          let matchedPriceIndex = -1;
          const targetIdPrecio = String(
            cart[i].price_selected?.id_precio ||
              cart[i].price_selected?.co_precio ||
              cart[i].co_precio ||
              "",
          ).trim();
          const targetOM = Number(
            cart[i].price_selected?.precio ?? cart[i].precio_usd ?? 0,
          );
          const targetVES = Number(
            cart[i].price_selected?.precio_ves ?? cart[i].precio_ves ?? 0,
          );
          const explicitCustom = Boolean(
            cart[i].price_selected?.is_custom &&
              cart[i].price_selected?.authorized_by,
          );

          const refFreshPrice = fresh.precios?.[0];
          const freshTasa =
            refFreshPrice?.precio > 0 && refFreshPrice?.precio_ves > 0
              ? refFreshPrice.precio_ves / refFreshPrice.precio
              : Number(
                  fresh.tasa ||
                    data.preloadedOrder?.tasa_actual ||
                    data.preloadedOrder?.tasa ||
                    1,
                );

          if (!explicitCustom && fresh.precios && fresh.precios.length > 0) {
            const normTarget = normalizePriceCode(targetIdPrecio || "01");
            matchedPriceIndex = fresh.precios.findIndex(
              (p: any) =>
                normalizePriceCode(p.id_precio || p.co_precio) === normTarget,
            );
            if (matchedPriceIndex === -1) {
              matchedPriceIndex = 0;
            }
          }

          let finalPriceIndex = matchedPriceIndex;
          let finalPriceSelected =
            matchedPriceIndex >= 0
              ? fresh.precios?.[matchedPriceIndex]
              : cart[i].price_selected;

          if (explicitCustom) {
            finalPriceIndex = -1;
            const customUsd =
              targetOM > 0
                ? Math.round(targetOM * 100) / 100
                : freshTasa > 0
                  ? Math.round((targetVES / freshTasa) * 100) / 100
                  : 0;
            const customVes =
              !showUSD && targetVES > 0
                ? Math.round(targetVES * 100) / 100
                : freshTasa > 0
                  ? Math.round(customUsd * freshTasa * 100) / 100
                  : Math.round(targetVES * 100) / 100;

            finalPriceSelected = {
              id_precio: targetIdPrecio || "01",
              co_precio: targetIdPrecio || "01",
              des_precio:
                cart[i].price_selected?.des_precio || "Precio Autorizado",
              precio: customUsd,
              precio_ves: customVes,
              is_custom: true,
              authorized_by: cart[i].price_selected?.authorized_by,
            };
          } else if (fresh.precios && fresh.precios.length > 0) {
            finalPriceIndex = matchedPriceIndex >= 0 ? matchedPriceIndex : 0;
            finalPriceSelected = fresh.precios[finalPriceIndex];
          } else {
            finalPriceIndex = 0;
            finalPriceSelected = cart[i].price_selected;
          }

          // Actualizar estados reactivos globales (el catálogo usa índice >= 0)
          selectedItemPriceIndex[co] =
            finalPriceIndex >= 0 ? finalPriceIndex : 0;

          const normFreshTipo = String(
            fresh.tipo || cart[i].tipo || "V",
          )
            .trim()
            .toUpperCase();
          const normFreshTipoImp =
            String(fresh.tipo_imp || cart[i].tipo_imp || "1").trim() || "1";

          // Actualizar item en el carrito con RE-ASIGNACIÓN para Svelte kit
          const updatedItem = {
            ...cart[i],
            co_lin: fresh.co_lin || cart[i].co_lin,
            co_subl: fresh.co_subl || cart[i].co_subl,
            tipo: normFreshTipo,
            art_tipo_imp: String(fresh.tipo_imp || "").trim() || cart[i].art_tipo_imp,
            tipo_imp: normFreshTipoImp,
            art_des: fresh.descripcion || fresh.art_des || cart[i].art_des,
            disponibilidad: validDispo,
            precios:
              fresh.precios && fresh.precios.length > 0
                ? fresh.precios
                : cart[i].precios,
            unidad: fresh.unidad || cart[i].unidad,
            porc_imp: EXEMPT_TAX_CODES.includes(normFreshTipoImp) ? 0 : 16,
            precio_usd: Number(
              finalPriceSelected?.precio ?? cart[i].precio_usd ?? 0,
            ),
            precio_ves: Number(
              finalPriceSelected?.precio_ves ?? cart[i].precio_ves ?? 0,
            ),
            co_precio: String(
              finalPriceSelected?.id_precio ||
                finalPriceSelected?.co_precio ||
                cart[i].co_precio ||
                "01",
            ).trim(),
            price_index_selected: finalPriceIndex,
            price_selected: finalPriceSelected,
            co_alma_selected: item.co_alma_selected,
          };

          cart[i] = updatedItem;
          console.log(`✅ Artículo ${co} REHIDRATADO exitosamente.`);
        }
      } catch (e) {
        console.error(`❌ Error rehidratando ${item.co_art}:`, e);
      }
    }
  }

  // Datos para nuevo cliente
  let newClient = $state({
    rif: "",
    descripcion: "",
    cli_des: "",
    email: "",
    telefonos: "",
    direc1: "",
    co_zon: "",
    contribuyente: false,
    contribu_e: false,
    porc_esp: 0,
    tipo_per: "1",
    tip_cli: "",
    id_precio: "01",
  });

  let isNaturalNewClient = $derived(
    isPersonaNaturalClient({
      rif: newClient.rif,
      co_cli: newClient.rif,
      tipo_per: newClient.tipo_per,
    }),
  );

  $effect(() => {
    newClient.cli_des = newClient.descripcion;
  });

  $effect(() => {
    if (newClient.rif) {
      const inferred = inferTipoPerFromRif(newClient.rif, newClient.tipo_per);
      if (inferred !== newClient.tipo_per) {
        newClient.tipo_per = inferred;
      }
    }
  });

  $effect(() => {
    if (isNaturalNewClient && Number(newClient.porc_esp) !== 0) {
      newClient.porc_esp = 0;
    }
    newClient.contribu_e = Boolean(
      newClient.contribuyente &&
        !isNaturalNewClient &&
        Number(newClient.porc_esp) > 0,
    );
  });

  // Estandarizar rifInput reactivamente
  $effect(() => {
    if (rifInput) {
      const standardized = rifInput.toUpperCase().replace(/[-\s]/g, "");
      if (standardized !== rifInput) rifInput = standardized;
    }
  });

  const displayArticles = $derived.by(() => {
    if (!localArticles || localArticles.length === 0) return [];

    return localArticles.filter(
      (a: any, i: number, ar: any[]) =>
        ar.findIndex(
          (b) => (b.co_art || b.codigo) === (a.co_art || a.codigo),
        ) === i,
    );
  });

  // Inicializar estados para nuevos artículos de forma segura
  $effect(() => {
    if (localArticles && localArticles.length > 0) {
      localArticles.forEach((art) => {
        const co = art.co_art || art.codigo;
        if (selectedItemPriceIndex[co] === undefined)
          selectedItemPriceIndex[co] = 0;
        if (
          selectedItemWarehouse[co] === undefined &&
          art.disponibilidad?.length > 0
        ) {
          selectedItemWarehouse[co] = art.disponibilidad[0].co_alma;
        }
        const step = getStep(art);
        if (quantities[co] === undefined || quantities[co] < step)
          quantities[co] = step;
      });
    }
  });

  // --- PERSISTENCIA LOCAL ---
  let localArticles = $state<any[]>(data.articles || []);
  let localPagination = $state(
    data.pagination || { total: 0, page: 1, limit: 12, totalPages: 0 },
  );
  let loadingArticles = $state(false);

  async function fetchArticles(
    branchId: string,
    searchParams: URLSearchParams,
  ) {
    loadingArticles = true;
    try {
      // Usar estrictamente los parámetros recibidos
      const params = new URLSearchParams(searchParams);

      if (branchId) {
        params.set("branch_id", branchId);
      }

      // Asegurar límite de 12 si no viene en los params
      if (!params.has("limit")) {
        params.set("limit", "12");
      }

      const res = await fetch(`/api/agent/articles?${params.toString()}`);
      const d = await res.json();
      if (d.success) {
        localArticles = d.data;
        localPagination = d.pagination;
      }
    } catch (e) {
      console.error("Error fetching articles", e);
    } finally {
      loadingArticles = false;
    }
  }

  // Carga reactiva basada EN LA URL (Solo si estamos en esta página)
  $effect(() => {
    const params = $page.url.searchParams;
    const branch = selectedBranch;
    const currentPath = $page.url.pathname;

    // Solo disparar si estamos en la pestaña de artículos y seguimos en la ruta de cotizaciones
    if (browser && activeTab === 1 && currentPath.includes("/sales/orders")) {
      fetchArticles(branch, params);
    }
  });

  // --- ACCIONES ---
  function nextStep() {
    if (activeTab === 0) {
      if (!selectedClient) {
        toast.error("Seleccione o registre un cliente primero.");
        return;
      }
      // Bloquear la sede maestra al avanzar a artículos
      masterBranchId = selectedBranch;
    }
    if (activeTab < 2) activeTab++;
  }

  function prevStep() {
    if (activeTab > 0) activeTab--;
  }

  function clearQuote(avoidRedirect = false) {
    cart = [];
    selectedClient = null;
    activeTab = 0;
    rifInput = "";
    showRegistrationForm = false;
    quoteDescription = "";
    masterBranchId = "";
    localStorage.removeItem("profit_order_draft");
    lastLoadedDoc = ""; // Resetear rastreador de edición

    if (!avoidRedirect) {
      toast.success("Formulario limpiado");
      // Si estábamos editando, limpiar la URL para que no vuelva a precargar
      if ($page.url.searchParams.has("doc_num")) {
        goto("/dashboard/sales/orders");
      }
    }
  }

  // Detectar salida de edición para resetear estado
  $effect(() => {
    const docNumInUrl = $page.url.searchParams.get("doc_num");
    // Solo limpiar si venimos de haber cargado un documento (lastLoadedDoc) y ahora la URL está limpia (doc_num null)
    if (!docNumInUrl && lastLoadedDoc !== "" && !isInitializing) {
      console.log(
        "🧹 [STATE] Detectada salida de edición. Limpiando para nuevo pedido.",
      );
      clearQuote(true);
      lastLoadedDoc = ""; // Resetear marca de carga
      activeTab = 0;
    }
  });

  function isDecimalAllowed(itemOrArticle: any) {
    const rawConfig = selectedBranchConfig?.allow_decimals_units;
    let allowed: string[] = [];
    if (Array.isArray(rawConfig)) {
      allowed = rawConfig
        .map((u: any) =>
          String(u)
            .replace(/[\[\]"']/g, "")
            .trim()
            .toUpperCase(),
        )
        .filter(Boolean);
    } else {
      const configStr = String(rawConfig || "MTS, MTS2, KG");
      allowed = configStr
        .replace(/[\[\]"']/g, "")
        .split(",")
        .map((s: string) => s.trim().toUpperCase())
        .filter(Boolean);
    }
    if (allowed.length === 0) {
      allowed = ["MTS", "MTS2", "KG"];
    }

    const co_uni = String(itemOrArticle?.co_uni || "")
      .replace(/[\[\]"']/g, "")
      .trim()
      .toUpperCase();
    const unidad = String(itemOrArticle?.unidad || "")
      .replace(/[\[\]"']/g, "")
      .trim()
      .toUpperCase();

    // Coincidencia exacta o coincidencia por inclusión
    return allowed.some(
      (a) =>
        a &&
        (co_uni === a ||
          unidad === a ||
          co_uni.includes(a) ||
          unidad.includes(a)),
    );
  }

  function getStep(itemOrArticle: any) {
    return isDecimalAllowed(itemOrArticle) ? 0.5 : 1;
  }

  function addToCart(article: any) {
    const co_art = article.co_art || article.codigo || article.id;
    const step = getStep(article);
    const qty = quantities[co_art] || step;

    // Identify if it's a service (Profit native tipo === 'S')
    const isService = isServiceArticle(article);

    // Validar que no se mezcle Flete (0901) con Corte (0902) solo para Contribuyentes Especiales
    if (isContribuyenteEspecialClient(selectedClient)) {
      const addingFlete = isFleteServiceItem(article);
      const addingCorte = isCorteOrService09Item(article);

      if (addingFlete && cart.some((i) => isCorteOrService09Item(i))) {
        toast.error(
          "El cliente es Contribuyente Especial: no se puede agregar servicio de Flete porque el pedido ya contiene servicio de Corte. En Profit Plus y en Cobros solo se permite un único concepto de ISLR por documento.",
          { duration: 5000 },
        );
        return;
      }

      if (addingCorte && cart.some((i) => isFleteServiceItem(i))) {
        toast.error(
          "El cliente es Contribuyente Especial: no se puede agregar servicio de Corte porque el pedido ya contiene servicio de Flete. En Profit Plus y en Cobros solo se permite un único concepto de ISLR por documento.",
          { duration: 5000 },
        );
        return;
      }
    }

    const effectiveDispo = getAdjustedArticleDisponibilidad(
      co_art,
      article.disponibilidad || [],
    );

    // Obtener almacén seleccionado
    let almId =
      selectedItemWarehouse[co_art] ||
      (() => {
        // First try the branch default warehouse
        if (isService && selectedBranchConfig?.default_warehouse) {
          return selectedBranchConfig.default_warehouse;
        }

        const disp = effectiveDispo;
        if (!disp.length) {
          // Fallback to the branch default warehouse even if not in disp list for services
          if (isService && selectedBranchConfig?.default_warehouse) {
            return selectedBranchConfig.default_warehouse;
          }
          // Ultimate fallback to first available warehouse
          return data.context?.warehouses?.[0]?.co_alma || null;
        }

        let maxAlm = disp[0];
        for (let a of disp) {
          if (
            (a.stock || a.cant_stock || 0) >
            (maxAlm.stock || maxAlm.cant_stock || 0)
          )
            maxAlm = a;
        }
        return maxAlm.co_alma;
      })();

    // For services, if still no warehouse, force first one available in context
    if (isService && !almId) {
      almId = data.context?.warehouses?.[0]?.co_alma || "01";
    }

    if (!almId) {
      toast.error("Sin disponibilidad en ningún almacén.");
      return;
    }

    const normCoArt = String(co_art || "").trim().toUpperCase();
    const normAlmId = String(almId || "").trim().toUpperCase();
    const availableStock = Number(
      effectiveDispo.find(
        (a: any) => String(a.co_alma || "").trim().toUpperCase() === normAlmId,
      )?.stock || 0,
    );
    const existingIndex = cart.findIndex(
      (i) =>
        String(i.co_art || i.codigo || i.id || "").trim().toUpperCase() === normCoArt &&
        String(i.co_alma_selected || "").trim().toUpperCase() === normAlmId,
    );
    const currentCartQty = cart.reduce((sum, i) => {
      const iArt = String(i.co_art || i.codigo || i.id || "").trim().toUpperCase();
      const iAlm = String(i.co_alma_selected || "").trim().toUpperCase();
      return iArt === normCoArt && iAlm === normAlmId
        ? sum + Number(i.qty || 0)
        : sum;
    }, 0);

    // Skip stock validation for services
    if (!isService && currentCartQty + qty > availableStock) {
      toast.error(
        `Stock insuficiente. Disponible: ${Math.max(0, availableStock - currentCartQty)}`,
      );
      return;
    }

    // Obtener precio seleccionado
    const priceIndex = selectedItemPriceIndex[co_art] || 0;
    const selectedPriceObj =
      article.precios?.[priceIndex] || article.precios?.[0];

    if (!selectedPriceObj) {
      toast.error("Este artículo no tiene precios definidos.");
      return;
    }

    if (existingIndex >= 0) {
      cart[existingIndex].disponibilidad = effectiveDispo;
      cart[existingIndex].qty += qty;
    } else {
      const itemDispo =
        effectiveDispo.length > 0
          ? effectiveDispo
          : (data.context?.warehouses || []).map((w: any) => ({
              co_alma: w.co_alma,
              des_alma: w.des_alma || w.nombre || w.co_alma,
              stock: 0,
            }));
      cart = [
        ...cart,
        {
          ...article,
          tipo: String(article.tipo || "V").trim().toUpperCase(),
          art_tipo_imp: String(article.tipo_imp || "").trim() || undefined,
          tipo_imp: String(article.tipo_imp || "1").trim() || "1",
          disponibilidad: itemDispo,
          qty,
          co_alma_selected: almId,
          price_index_selected: priceIndex,
          price_selected: selectedPriceObj,
        },
      ];
    }

    toast.success(`Agregado: ${article.art_des || article.descripcion}`);
  }

  function removeFromCart(index: number) {
    cart = cart.filter((_, i) => i !== index);
  }

  function updateCartQty(index: number, newQty: number) {
    const item = cart[index];
    const step = getStep(item);

    if (newQty < step || isNaN(newQty)) {
      cart[index].qty = step;
      return;
    }

    // Forzar escalón y evitar imprecisiones de coma flotante
    let roundedQty = Math.round(newQty / step) * step;

    const isService = isServiceArticle(item);

    if (isService) {
      cart[index].qty = roundedQty;
      return;
    }

    const normArt = String(item.co_art || item.codigo || item.id || "")
      .trim()
      .toUpperCase();
    const normAlma = String(item.co_alma_selected || "").trim().toUpperCase();
    const available = Number(
      item.disponibilidad?.find(
        (a: any) => String(a.co_alma || "").trim().toUpperCase() === normAlma,
      )?.stock || 0,
    );
    const otherRowsQty = cart.reduce((sum, other, idx) => {
      if (idx === index) return sum;
      const oArt = String(other.co_art || other.codigo || other.id || "")
        .trim()
        .toUpperCase();
      const oAlma = String(other.co_alma_selected || "").trim().toUpperCase();
      return oArt === normArt && oAlma === normAlma
        ? sum + Number(other.qty || 0)
        : sum;
    }, 0);
    const maxAllowed = Math.max(0, available - otherRowsQty);

    if (roundedQty > maxAllowed) {
      toast.error(`Stock insuficiente en este almacén. Máximo: ${maxAllowed}`);
      cart[index].qty = Math.floor(maxAllowed / step) * step || step;
    } else {
      cart[index].qty = roundedQty;
    }
  }

  function updateCartWarehouse(index: number, co_alma: string) {
    const item = cart[index];
    const normTargetAlma = String(co_alma || "").trim().toUpperCase();
    const newAlm = item.disponibilidad?.find(
      (a: any) => String(a.co_alma || "").trim().toUpperCase() === normTargetAlma,
    );
    if (!newAlm) return;

    item.co_alma_selected = newAlm.co_alma || co_alma;
    const normArt = String(item.co_art || item.codigo || item.id || "")
      .trim()
      .toUpperCase();
    const otherRowsQty = cart.reduce((sum, other, idx) => {
      if (idx === index) return sum;
      const oArt = String(other.co_art || other.codigo || other.id || "")
        .trim()
        .toUpperCase();
      const oAlma = String(other.co_alma_selected || "").trim().toUpperCase();
      return oArt === normArt && oAlma === normTargetAlma
        ? sum + Number(other.qty || 0)
        : sum;
    }, 0);
    const maxAllowed = Math.max(0, Number(newAlm.stock || 0) - otherRowsQty);
    if (!isServiceArticle(item) && item.qty > maxAllowed) {
      toast.warning(`Cantidad ajustada al stock de ${newAlm.des_alma}`);
      item.qty = Math.max(getStep(item), maxAllowed);
    }
    cart[index] = { ...item };
  }

  function updateCartPrice(index: number, priceIndex: number) {
    if (priceIndex < 0) return;
    const item = cart[index];
    const newPrice = item.precios?.[priceIndex];
    if (!newPrice) return;

    item.price_index_selected = priceIndex;
    item.price_selected = newPrice;
    cart[index] = { ...item };
  }

  function openPriceAuthModal(index: number) {
    const item = cart[index];
    if (!item) return;
    const currentVal = showUSD
      ? Number(item.price_selected?.precio ?? item.precios?.[0]?.precio ?? 0)
      : Number(
          item.price_selected?.precio_ves ?? item.precios?.[0]?.precio_ves ?? 0,
        );
    priceAuthModal = {
      open: true,
      cartIndex: index,
      item,
      initialPrice: Math.round(currentVal * 100) / 100,
    };
  }

  function applyAuthorizedPrice(
    newVal: number,
    authorizer: { email: string; full_name: string },
  ) {
    const idx = priceAuthModal.cartIndex;
    const item = cart[idx];
    if (!item) return;

    const refPrice = item.precios?.[0];
    const itemTasa =
      refPrice?.precio > 0 && refPrice?.precio_ves > 0
        ? refPrice.precio_ves / refPrice.precio
        : Number(item.tasa || 1);

    const precioUsd = showUSD
      ? newVal
      : itemTasa > 0
        ? newVal / itemTasa
        : newVal;
    const precioVes = showUSD ? newVal * itemTasa : newVal;

    item.price_index_selected = -1;
    item.price_selected = {
      co_precio: item.price_selected?.co_precio || "01",
      des_precio: "Precio Autorizado",
      precio: Math.round(precioUsd * 100) / 100,
      precio_ves: Math.round(precioVes * 100) / 100,
      is_custom: true,
      authorized_by: authorizer.full_name || authorizer.email,
    };
    cart[idx] = { ...item };
  }

  function toggleCurrency(toUSD: boolean) {
    showUSD = toUSD;
  }

  function handleSearch(e?: Event) {
    if (e) e.preventDefault();
    isSearching = true;
    const url = new URL($page.url);

    if (searchTerm?.trim()) url.searchParams.set("search", searchTerm.trim());
    else url.searchParams.delete("search");

    if (selectedBranch) url.searchParams.set("branch_id", selectedBranch);
    else url.searchParams.delete("branch_id");

    if (selectedWarehouse) url.searchParams.set("co_alma", selectedWarehouse);
    else url.searchParams.delete("co_alma");

    if (selectedLinea) url.searchParams.set("linea", selectedLinea);
    else url.searchParams.delete("linea");

    if (selectedCategoria) url.searchParams.set("categoria", selectedCategoria);
    else url.searchParams.delete("categoria");

    if (sortOption && sortOption !== "relevance")
      url.searchParams.set("sort", sortOption);
    else url.searchParams.delete("sort");

    url.searchParams.set("page", "1");

    // En Svelte 5, goto con los mismos params podría no disparar fetch si no cambiamos el estado
    // pero como dependemos de $page.url.search, debería funcionar si la URL cambia.
    goto(url.toString(), { keepFocus: true, replaceState: true }).finally(
      () => (isSearching = false),
    );
  }

  const hasConflictingServices = $derived(() => {
    if (!isContribuyenteEspecialClient(selectedClient)) return false;
    const hasFlete = cart.some((i) => isFleteServiceItem(i));
    const hasCorte = cart.some((i) => isCorteOrService09Item(i));
    return hasFlete && hasCorte;
  });

  const totals = $derived(() => {
    let subUSD = 0;
    let subBS = 0;
    let ivaUSD = 0;
    let ivaBS = 0;

    let fleteBaseUSD = 0;
    let fleteBaseBS = 0;
    let corteBaseUSD = 0;
    let corteBaseBS = 0;

    cart.forEach((item) => {
      const isFlete = isFleteServiceItem(item);
      const isStrictlyExempt = isExemptArticle(item);

      const rate = isStrictlyExempt ? 0 : quoteTaxRate;

      const pUSD =
        item.price_selected?.precio || item.precios?.[0]?.precio || 0;
      const pBS =
        item.price_selected?.precio_ves || item.precios?.[0]?.precio_ves || 0;

      const baseUSD = item.qty * pUSD;
      const baseBS = item.qty * pBS;

      subUSD += baseUSD;
      subBS += baseBS;
      ivaUSD += baseUSD * (rate / 100);
      ivaBS += baseBS * (rate / 100);

      if (isFlete) {
        fleteBaseUSD += baseUSD;
        fleteBaseBS += baseBS;
      } else if (isCorteOrService09Item(item)) {
        corteBaseUSD += baseUSD;
        corteBaseBS += baseBS;
      }
    });

    const isFiscalOrder = quoteTaxRate > 0;
    const canRetain =
      isFiscalOrder && isContribuyenteEspecialClient(selectedClient);
    const porcEsp = isFiscalOrder ? getEffectivePorcEsp(selectedClient) : 0;
    const retencionUSD = ivaUSD * (porcEsp / 100);
    const retencionBS = ivaBS * (porcEsp / 100);

    const retencionFleteUSD =
      canRetain && fleteBaseUSD > 0 ? fleteBaseUSD * 0.03 : 0;
    const retencionFleteBS =
      canRetain && fleteBaseBS > 0 ? fleteBaseBS * 0.03 : 0;

    const retencionCorteUSD =
      canRetain && corteBaseUSD > 0 ? corteBaseUSD * 0.02 : 0;
    const retencionCorteBS =
      canRetain && corteBaseBS > 0 ? corteBaseBS * 0.02 : 0;

    const retencionIslrUSD = retencionFleteUSD + retencionCorteUSD;
    const retencionIslrBS = retencionFleteBS + retencionCorteBS;

    const totalFacturaUSD = subUSD + ivaUSD;
    const totalFacturaBS = subBS + ivaBS;

    const totalUSD = totalFacturaUSD - retencionUSD - retencionIslrUSD;
    const totalBS = totalFacturaBS - retencionBS - retencionIslrBS;

    return {
      subtotal: showUSD ? subUSD : subBS,
      iva: showUSD ? ivaUSD : ivaBS,
      retencion: showUSD ? retencionUSD : retencionBS,
      retencionIslr: showUSD ? retencionIslrUSD : retencionIslrBS,
      retencionFlete: showUSD ? retencionFleteUSD : retencionFleteBS,
      retencionCorte: showUSD ? retencionCorteUSD : retencionCorteBS,
      fleteBase: showUSD ? fleteBaseUSD : fleteBaseBS,
      corteBase: showUSD ? corteBaseUSD : corteBaseBS,
      porc_esp: porcEsp,
      totalFactura: showUSD ? totalFacturaUSD : totalFacturaBS,
      total: showUSD ? totalUSD : totalBS,
      symbol: showUSD ? "$" : "Bs.",
      raw: {
        usd: {
          sub: subUSD,
          iva: ivaUSD,
          retencion: retencionUSD,
          retencionIslr: retencionIslrUSD,
          retencionFlete: retencionFleteUSD,
          retencionCorte: retencionCorteUSD,
          totalFactura: totalFacturaUSD,
          total: totalUSD,
        },
        bs: {
          sub: subBS,
          iva: ivaBS,
          retencion: retencionBS,
          retencionIslr: retencionIslrBS,
          retencionFlete: retencionFleteBS,
          retencionCorte: retencionCorteBS,
          totalFactura: totalFacturaBS,
          total: totalBS,
        },
      },
    };
  });
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";
  const loadError = $derived((data as { error?: string | null }).error ?? null);
</script>

<div class="flex flex-col gap-8 min-h-svh pb-20" in:fade>
  <!-- Header con botón de Historial -->
  <div
    class="w-full max-w-6xl mx-auto px-4 mt-6 flex flex-col md:flex-row justify-between md:items-center gap-4"
  >
    <div class="flex flex-col gap-2">
      <h1 class="text-4xl font-black tracking-tight flex items-center gap-3">
        <ShoppingCart size={40} class="text-brand-500" />
        {data.preloadedOrder ? `Editar Pedido` : "Nuevo Pedido"}
      </h1>
      <p class="text-text-muted text-lg">
        {data.preloadedOrder
          ? `Documento Nro: ${data.preloadedOrder.doc_num}`
          : "Generar nuevo documento"}
      </p>
      {#if data.preloadedOrder}
        <div class="flex flex-col sm:flex-row sm:items-center gap-2 mt-2">
          <div
            class="flex items-center gap-2 bg-brand-500/10 border border-brand-500/20 px-3 py-1.5 rounded-xl text-xs font-bold text-brand-400"
          >
            <span class="font-black uppercase tracking-wider opacity-60"
              >Creación:</span
            >
            <span
              >{dayjs(
                data.preloadedOrder.fec_reg || data.preloadedOrder.fec_emis,
              ).format("DD/MM/YYYY hh:mm A")}</span
            >
          </div>
          {#if data.preloadedOrder.fec_us_mo}
            <div
              class="flex items-center gap-2 bg-amber-500/10 border border-amber-500/20 px-3 py-1.5 rounded-xl text-xs font-bold text-amber-400"
            >
              <span class="font-black uppercase tracking-wider opacity-60"
                >Última Edición:</span
              >
              <span
                >{dayjs(data.preloadedOrder.fec_us_mo).format(
                  "DD/MM/YYYY hh:mm A",
                )}</span
              >
            </div>
          {:else}
            <div
              class="flex items-center gap-2 bg-white/5 border border-white/10 px-3 py-1.5 rounded-xl text-xs font-bold text-text-muted opacity-60"
            >
              <span class="font-black uppercase tracking-wider opacity-60"
                >Última Edición:</span
              >
              <span>Sin modificar</span>
            </div>
          {/if}
        </div>
      {/if}
    </div>

    <div class="flex flex-col md:flex-row items-center gap-3 w-full md:w-auto">
      {#if !data.preloadedOrder}
        <button
          onclick={openImportModal}
          class="flex items-center justify-center gap-2 px-5 py-3 h-14 rounded-2xl bg-brand-500/10 hover:bg-brand-500/20 text-brand-400 border border-brand-500/30 transition-all font-bold active:scale-95 shadow-sm shrink-0 w-full md:w-auto"
        >
          <FileText size={18} />
          Importar Cotización
        </button>
      {/if}

      <a
        href="/dashboard/sales/orders/history"
        class="flex items-center justify-center gap-2 px-5 py-3 h-14 rounded-2xl bg-surface-soft hover:bg-surface-strong text-text-base border border-border-subtle transition-all font-bold active:scale-95 shadow-sm shrink-0 w-full md:w-auto"
      >
        <Clock size={18} class="text-brand-500" />
        Ver Historial
      </a>
    </div>
  </div>
  {#if loadError}
    <div class="w-full max-w-6xl mx-auto px-4">
      <ConnectionErrorCard error={loadError} />
    </div>
  {:else}
  <!-- Step Progress Indicator -->
  <div class="w-full max-w-4xl mx-auto px-4 mt-2">
    <div class="flex items-center justify-between relative">
      <!-- Line Background -->
      <div
        class="absolute left-0 top-1/2 -translate-y-1/2 w-full h-[2px] bg-surface-soft z-0"
      ></div>
      <div
        class="absolute left-0 top-1/2 -translate-y-1/2 h-[2px] bg-brand-500 transition-all duration-500 z-0"
        style="width: {activeTab === 0
          ? '0%'
          : activeTab === 1
            ? '50%'
            : '100%'}"
      ></div>

      <!-- Step 1: Cliente -->
      <button
        onclick={() => (activeTab = 0)}
        class="relative z-10 flex flex-col items-center gap-2 group"
      >
        <div
          class={`h-12 w-12 rounded-2xl flex items-center justify-center border-2 transition-all duration-300 ${activeTab >= 0 ? "bg-brand-600 border-brand-500 shadow-lg shadow-brand-500/20" : "bg-surface-base border-border-subtle"}`}
        >
          <User
            size={20}
            class={activeTab >= 0 ? "text-white" : "text-text-muted"}
          />
        </div>
        <span
          class={`text-[10px] font-black uppercase tracking-widest ${activeTab === 0 ? "text-brand-400" : "text-text-muted"}`}
          >Cliente</span
        >
      </button>

      <!-- Step 2: Artículos -->
      <button
        onclick={() => selectedClient && (activeTab = 1)}
        disabled={!selectedClient}
        class="relative z-10 flex flex-col items-center gap-2 group disabled:opacity-50"
      >
        <div
          class={`h-12 w-12 rounded-2xl flex items-center justify-center border-2 transition-all duration-300 ${activeTab >= 1 ? "bg-brand-600 border-brand-500 shadow-lg shadow-brand-500/20" : "bg-surface-base border-white/5"}`}
        >
          <Package
            size={20}
            class={activeTab >= 1 ? "text-white" : "text-text-muted"}
          />
        </div>
        <span
          class={`text-[10px] font-black uppercase tracking-widest ${activeTab === 1 ? "text-brand-400" : "text-text-muted"}`}
          >Artículos</span
        >
      </button>

      <!-- Step 3: Confirmación -->
      <button
        onclick={() => selectedClient && cart.length > 0 && (activeTab = 2)}
        disabled={!selectedClient || cart.length === 0}
        class="relative z-10 flex flex-col items-center gap-2 group disabled:opacity-50"
      >
        <div
          class={`h-12 w-12 rounded-2xl flex items-center justify-center border-2 transition-all duration-300 ${activeTab >= 2 ? "bg-brand-600 border-brand-500 shadow-lg shadow-brand-500/20" : "bg-surface-base border-white/5"}`}
        >
          <Check
            size={20}
            class={activeTab >= 2 ? "text-white" : "text-text-muted"}
          />
        </div>
        <span
          class={`text-[10px] font-black uppercase tracking-widest ${activeTab === 2 ? "text-brand-400" : "text-text-muted"}`}
          >Confirmar</span
        >
      </button>
    </div>
  </div>

  <div class="flex-1 w-full max-w-6xl mx-auto px-4 mt-4">
    {#if activeTab === 0}
      <!-- SECTION 1: IDENTIFICACIÓN DE CLIENTE -->
      <div class="space-y-8" in:fade>
        <div class="text-center max-w-2xl mx-auto">
          <h2 class="text-3xl font-black tracking-tight">
            Identificación del Cliente
          </h2>
          <p class="text-text-muted mt-2">
            Ingrese el RIF para buscar o registrar un nuevo cliente.
          </p>
        </div>

        <!-- Search Bar for RIF -->
        <div class="w-full mt-8">
          <div
            class="glass p-4 rounded-3xl border border-white/5 shadow-2xl flex flex-col md:flex-row justify-center gap-4 items-center relative z-10 w-full"
          >
            {#if data.branches && data.branches.length > 1}
              <div class="w-full md:w-[calc(50%-0.5rem)] xl:w-[25%]">
                <Combobox
                  options={(data.branches || []).map((b: any) => ({
                    value: b.id,
                    label: b.name,
                  }))}
                  bind:value={selectedBranch}
                  placeholder="Sucursal de Venta..."
                  icon={Store}
                  class="w-full h-14"
                  onchange={() => handleSearch()}
                />
              </div>
            {/if}

            <div class="w-full md:w-[calc(50%-0.5rem)] xl:w-[25%]">
              <SearchBar
                bind:value={rifInput}
                isSearching={searchingClient}
                placeholder="V12345678"
                className="w-full h-14"
                onsubmit={(e: Event) => {
                  const form = document.querySelector(
                    'form[action="?/searchClient"]',
                  ) as HTMLFormElement;
                  if (form) form.requestSubmit();
                }}
              />
            </div>
          </div>

          <form
            method="POST"
            action="?/searchClient"
            class="hidden"
            use:enhance={() => {
              if (!selectedBranch) {
                toast.error("Por favor seleccione una sucursal");
                return;
              }
              if (!rifInput) {
                toast.error("Por favor ingrese un RIF para buscar");
                return;
              }
              searchingClient = true;
              return async ({ result, update }) => {
                searchingClient = false;
                if (result.type === "success") {
                  const payload = (result as any).data;
                  if (payload.client) {
                    selectedClient = payload.client;
                    showRegistrationForm = false;
                    toast.success(
                      "Cliente encontrado: " +
                        (selectedClient.descripcion || selectedClient.cli_des),
                    );
                  } else if (payload.clients && payload.clients.length > 1) {
                    matchingClients = payload.clients;
                    showClientSelectionModal = true;
                  } else {
                    selectedClient = null;
                    showRegistrationForm = true;
                    newClient.rif = rifInput;
                    toast.info(
                      "Cliente no registrado. Complete los datos para crear.",
                    );
                  }
                } else if (result.type === "failure") {
                  toast.error(
                    (result as any).data?.message || "Error en búsqueda",
                  );
                } else if (result.type === "error") {
                  toast.error(
                    "Error crítico en el servidor. Intente de nuevo.",
                  );
                }
              };
            }}
          >
            <input type="hidden" name="rif" value={rifInput} />
            <input type="hidden" name="branch_id" value={selectedBranch} />
          </form>
        </div>

        {#if selectedClient}
          <!-- Card Cliente Encontrado -->
          <div
            class="w-full animate-in fade-in slide-in-from-bottom-4 duration-500"
            in:scale={{ duration: 400, start: 0.98 }}
          >
            <div
              class="glass p-8 rounded-[40px] border border-brand-500/20 bg-brand-500/5 relative overflow-hidden"
            >
              <div class="absolute top-0 right-0 p-8 opacity-10">
                <User size={120} class="text-brand-400" />
              </div>

              <div class="relative z-10 flex flex-col gap-6">
                <div class="flex justify-between items-start">
                  <div
                    class="px-4 py-1.5 rounded-full bg-brand-500 text-white text-[10px] font-black uppercase tracking-widest mb-2 inline-block"
                  >
                    Cliente Registrado
                  </div>
                  <button
                    onclick={() => {
                      selectedClient = null;
                      rifInput = "";
                    }}
                    class="text-text-muted hover:text-red-500 transition-colors"
                  >
                    <Trash2 size={20} />
                  </button>
                </div>

                <h3 class="text-3xl font-black tracking-tight">
                  {selectedClient.descripcion ||
                    selectedClient.cli_des ||
                    "Sin Nombre"}
                </h3>

                <div
                  class="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6 mt-2"
                >
                  <!-- RIF -->
                  <!-- <div class="flex items-center gap-4 text-text-muted">
                    <div
                      class="h-10 w-10 rounded-xl bg-surface-soft flex items-center justify-center text-brand-400 shrink-0"
                    >
                      <Tag size={18} />
                    </div>
                    <div class="flex flex-col">
                      <span
                        class="text-[10px] uppercase font-black tracking-widest opacity-50"
                        >R.I.F. / Documento</span
                      >
                      <span class="font-bold text-text-base"
                        >{selectedClient.rif || selectedClient.co_cli}</span
                      >
                    </div>
                  </div> -->

                  <!-- Teléfono -->
                  <div class="flex items-center gap-4 text-text-muted">
                    <div
                      class="h-10 w-10 rounded-xl bg-surface-soft flex items-center justify-center text-brand-400 shrink-0"
                    >
                      <Phone size={18} />
                    </div>
                    <div class="flex flex-col">
                      <span
                        class="text-[10px] uppercase font-black tracking-widest opacity-50"
                        >Teléfono</span
                      >
                      <span class="font-bold text-text-base"
                        >{selectedClient.telefonos || "No registrado"}</span
                      >
                    </div>
                  </div>

                  <!-- Email -->
                  <div class="flex items-center gap-4 text-text-muted">
                    <div
                      class="h-10 w-10 rounded-xl bg-surface-soft flex items-center justify-center text-brand-400 shrink-0"
                    >
                      <Mail size={18} />
                    </div>
                    <div class="flex flex-col">
                      <span
                        class="text-[10px] uppercase font-black tracking-widest opacity-50"
                        >Email</span
                      >
                      <span class="font-bold text-text-base lowercase"
                        >{selectedClient.email || "No registrado"}</span
                      >
                    </div>
                  </div>

                  <!-- Zona -->
                  <div class="flex items-center gap-4 text-text-muted">
                    <div
                      class="h-10 w-10 rounded-xl bg-surface-soft flex items-center justify-center text-brand-400 shrink-0"
                    >
                      <Globe size={18} />
                    </div>
                    <div class="flex flex-col">
                      <span
                        class="text-[10px] uppercase font-black tracking-widest opacity-50"
                        >Zona / Región</span
                      >
                      <span class="font-bold text-text-base">
                        {selectedClient.zon_des ||
                          data.context?.zonas?.find(
                            (z: any) =>
                              z.co_zon?.trim() ===
                              selectedClient.co_zon?.trim(),
                          )?.zon_des ||
                          selectedClient.co_zon ||
                          "Sin zona"}
                      </span>
                    </div>
                  </div>

                  <!-- Estatus Fiscal -->
                  <div class="flex items-center gap-4 text-text-muted">
                    <div
                      class="h-10 w-10 rounded-xl bg-surface-soft flex items-center justify-center text-brand-400 shrink-0"
                    >
                      <ShieldCheck size={18} />
                    </div>
                    <div class="flex flex-col">
                      <span
                        class="text-[10px] uppercase font-black tracking-widest opacity-50"
                        >Estatus Fiscal</span
                      >
                      <span class="font-bold text-text-base">
                        {isPersonaNaturalClient(selectedClient)
                          ? "Persona Natural (Sin retención)"
                          : isContribuyenteEspecialClient(selectedClient)
                            ? `Contribuyente Especial (${getEffectivePorcEsp(selectedClient)}%)`
                            : selectedClient.contrib ||
                                selectedClient.contribuyente
                              ? "Contribuyente Ordinario"
                              : "No Contribuyente"}
                      </span>
                    </div>
                  </div>
                  <!-- Dirección -->
                  <div
                    class="flex items-start gap-4 text-text-muted md:col-span-2 pt-2"
                  >
                    <div
                      class="h-10 w-10 rounded-xl bg-surface-soft flex items-center justify-center text-brand-400 shrink-0"
                    >
                      <MapPin size={18} />
                    </div>
                    <div class="flex flex-col">
                      <span
                        class="text-[10px] uppercase font-black tracking-widest opacity-50"
                        >Dirección Fiscal</span
                      >
                      <span class="font-bold text-text-base leading-relaxed"
                        >{selectedClient.direc1 ||
                          "Sin dirección registrada"}</span
                      >
                    </div>
                  </div>
                </div>

                <!-- Registrado Por -->
                <div class="flex items-center gap-4 text-text-muted">
                  <div
                    class="h-10 w-10 rounded-xl bg-surface-soft flex items-center justify-center text-brand-400 shrink-0"
                  >
                    <UserCircle size={18} />
                  </div>
                  <div class="flex flex-col">
                    <span
                      class="text-[10px] uppercase font-black tracking-widest opacity-50"
                      >Registrado Por</span
                    >
                    <span class="font-bold text-text-base"
                      >{selectedClient.ven_des ||
                        selectedClient.co_ven ||
                        "No asignado"}</span
                    >
                  </div>
                </div>

                <div
                  class="pt-6 border-t border-border-subtle flex justify-end"
                >
                  <button
                    onclick={nextStep}
                    class="group bg-brand-600 hover:bg-brand-500 text-white px-8 py-4 rounded-2xl font-black uppercase tracking-widest shadow-xl shadow-brand-500/20 flex items-center gap-3 transition-all active:scale-95"
                  >
                    Continuar a Artículos
                    <ChevronRight
                      size={20}
                      class="group-hover:translate-x-1 transition-transform"
                    />
                  </button>
                </div>
              </div>
            </div>
          </div>
        {:else if showRegistrationForm}
          <!-- Formulario Creación Cliente (Paso 1b) -->
          <div
            class="w-full animate-in fade-in slide-in-from-bottom-4 duration-500"
            in:fade
          >
            <div class="glass p-10 rounded-[40px] border border-border-subtle">
              <div class="flex items-center gap-4 mb-8">
                <div
                  class="h-12 w-12 rounded-2xl bg-brand-500/20 text-brand-500 flex items-center justify-center"
                >
                  <Plus size={24} />
                </div>
                <div>
                  <h3 class="text-2xl font-black">Nuevo Cliente</h3>
                  <p class="text-text-muted text-sm">
                    El RIF ingresado no existe. Complete el registro para
                    proceder.
                  </p>
                </div>
              </div>

              <form
                method="POST"
                action="?/saveCustomer"
                use:enhance={() => {
                  searchingClient = true;
                  return async ({ result }) => {
                    searchingClient = false;
                    if (result.type === "success") {
                      selectedClient = (result as any).data.client;
                      showRegistrationForm = false;
                      toast.success(
                        "Cliente creado y seleccionado: " +
                          selectedClient.cli_des,
                      );
                    } else if (result.type === "failure") {
                      toast.error(
                        (result as any).data?.message ||
                          "Error al crear cliente",
                      );
                    }
                  };
                }}
                class="space-y-6"
              >
                <input type="hidden" name="branch_id" value={selectedBranch} />
                <input type="hidden" name="rif" value={newClient.rif} />
                <input type="hidden" name="co_cli" value={newClient.rif} />
                <input type="hidden" name="tip_cli" value={newClient.tip_cli} />
                <input
                  type="hidden"
                  name="cli_des"
                  value={newClient.descripcion}
                />

                <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <!-- RIF -->
                  <div class="space-y-2">
                    <label
                      for="rif"
                      class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-2"
                      >RIF / IDENTIFICACIÓN</label
                    >
                    <div class="relative">
                      <Tag
                        class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40"
                        size={18}
                      />
                      <input
                        id="rif"
                        type="text"
                        required
                        bind:value={newClient.rif}
                        placeholder="Ej: J123456789"
                        class="w-full h-14 bg-surface-soft border border-border-bold rounded-2xl pl-12 pr-5 outline-none focus:border-brand-500/50 transition-all font-bold"
                      />
                    </div>
                  </div>

                  <!-- Tipo Cliente -->
                  <div class="space-y-2">
                    <label
                      for="tip_cli"
                      class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-2"
                      >TIPO DE CLIENTE</label
                    >
                    <Combobox
                      options={(data.context?.tiposCliente || []).map(
                        (tc: any) => ({
                          value: tc.tip_cli,
                          label: tc.des_tipo,
                        }),
                      )}
                      bind:value={newClient.tip_cli}
                      placeholder="Seleccione tipo de cliente..."
                      allLabel="Sin tipo"
                      icon={Briefcase}
                    />
                  </div>

                  <!-- Razón Social -->
                  <div class="space-y-2 md:col-span-2">
                    <label
                      for="descripcion"
                      class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-2"
                      >RAZÓN SOCIAL / NOMBRE</label
                    >
                    <div class="relative">
                      <Building2
                        class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40"
                        size={18}
                      />
                      <input
                        id="descripcion"
                        name="descripcion"
                        type="text"
                        required
                        bind:value={newClient.descripcion}
                        placeholder="NOMBRE DEL CLIENTE"
                        class="w-full h-14 bg-surface-soft border border-border-bold rounded-2xl pl-12 pr-5 outline-none focus:border-brand-500/50 transition-all font-bold"
                      />
                    </div>
                  </div>

                  <!-- Telefono -->
                  <div class="space-y-2">
                    <label
                      for="telefonos"
                      class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-2"
                      >TELÉFONOS</label
                    >
                    <div class="relative">
                      <Phone
                        class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40"
                        size={18}
                      />
                      <input
                        id="telefonos"
                        type="text"
                        name="telefonos"
                        bind:value={newClient.telefonos}
                        placeholder="+584120000000"
                        class="w-full h-14 bg-surface-soft border border-border-bold rounded-2xl pl-12 pr-5 outline-none focus:border-brand-500/50 transition-all font-bold"
                      />
                    </div>
                  </div>

                  <!-- Email -->
                  <div class="space-y-2">
                    <label
                      for="email"
                      class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-2"
                      >CORREO ELECTRÓNICO</label
                    >
                    <div class="relative">
                      <Mail
                        class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted opacity-40"
                        size={18}
                      />
                      <input
                        id="email"
                        type="email"
                        name="email"
                        bind:value={newClient.email}
                        placeholder="cliente@ejemplo.com"
                        class="w-full h-14 bg-surface-soft border border-border-bold rounded-2xl pl-12 pr-5 outline-none focus:border-brand-500/50 transition-all font-bold"
                      />
                    </div>
                  </div>

                  <!-- Dirección -->
                  <div class="space-y-2 md:col-span-2">
                    <label
                      for="direccion"
                      class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-2"
                      >DIRECCIÓN FISCAL</label
                    >
                    <div class="relative">
                      <MapPin
                        class="absolute left-4 top-4 text-text-muted opacity-40"
                        size={18}
                      />
                      <textarea
                        id="direccion"
                        name="direc1"
                        required
                        bind:value={newClient.direc1}
                        placeholder="Calle, Av, Edificio..."
                        class="w-full h-24 bg-white/5 border border-white/10 rounded-2xl pl-12 pr-5 py-4 outline-none focus:border-brand-500/50 transition-all font-bold resize-none"
                      ></textarea>
                    </div>
                  </div>

                  <!-- Zona (Combobox) -->
                  <div class="space-y-2">
                    <label
                      for="co_zon"
                      class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-2"
                      >ZONA GEOGRÁFICA</label
                    >
                    <input
                      type="hidden"
                      name="co_zon"
                      value={newClient.co_zon}
                    />
                    <Combobox
                      options={(data.context?.zonas || []).map((z: any) => ({
                        value: z.co_zon,
                        label: z.zon_des || z.co_zon || "Sin nombre",
                      }))}
                      bind:value={newClient.co_zon}
                      placeholder="Seleccione una zona..."
                      allLabel="Sin zona"
                      icon={MapPin}
                    />
                  </div>

                  <!-- Contribuyente Toggle -->
                  <div class="space-y-2 flex flex-col justify-end">
                    <div
                      class="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-2xl h-14"
                    >
                      <span class="text-sm font-bold">Contribuyente</span>
                      <label
                        class="relative inline-flex items-center cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          name="contribuyente"
                          value="true"
                          bind:checked={newClient.contribuyente}
                          class="sr-only peer"
                        />
                        <div
                          class="w-11 h-6 bg-border-bold peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-brand-600"
                        ></div>
                      </label>
                    </div>
                  </div>

                  {#if newClient.contribuyente}
                    <div
                      class="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-6 animate-in fade-in slide-in-from-top-2 duration-300"
                    >
                      {#if !isNaturalNewClient && Number(newClient.porc_esp) > 0}
                        <input type="hidden" name="contribu_e" value="true" />
                      {/if}
                      <!-- Tipo Persona -->
                      <div class="space-y-2">
                        <label
                          for="tipo_per"
                          class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-2"
                          >TIPO DE PERSONA</label
                        >
                        <input
                          type="hidden"
                          name="tipo_per"
                          value={newClient.tipo_per}
                        />
                        <Combobox
                          options={[
                            {
                              value: "1",
                              label: "(PNR) Persona Natural Residente",
                            },
                            {
                              value: "2",
                              label: "(PNNR) Persona Natural No Residente",
                            },
                            {
                              value: "3",
                              label: "(PJD) Persona Jurídica Domiciliada",
                            },
                            {
                              value: "4",
                              label: "(PJND) Persona Jurídica No Domiciliada",
                            },
                            { value: "5", label: "Exenta" },
                          ]}
                          bind:value={newClient.tipo_per}
                          placeholder="Tipo de persona..."
                        />
                      </div>

                      <!-- Retencion -->
                      <div class="space-y-2">
                        <label
                          for="porc_esp"
                          class="text-[10px] font-black uppercase tracking-widest text-text-muted ml-2"
                          >PORCENTAJE DE RETENCIÓN</label
                        >
                        <div class="relative">
                          <input
                            id="porc_esp"
                            type="number"
                            name="porc_esp"
                            step="0.01"
                            disabled={isNaturalNewClient}
                            bind:value={newClient.porc_esp}
                            min="0"
                            max="100"
                            class="w-full h-14 bg-surface-soft border border-border-bold rounded-2xl px-5 outline-none focus:border-brand-500/50 font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                          />
                          <span
                            class="absolute right-5 top-1/2 -translate-y-1/2 font-bold text-text-muted"
                            >%</span
                          >
                        </div>
                      </div>
                    </div>
                  {/if}
                </div>

                <div class="pt-6 flex gap-4">
                  <button
                    type="button"
                    onclick={() => (showRegistrationForm = false)}
                    class="flex-1 h-14 border border-border-bold rounded-2xl font-bold hover:bg-surface-soft transition-all"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={searchingClient}
                    class="flex-[2] h-14 bg-brand-600 hover:bg-brand-500 text-white rounded-2xl font-black uppercase tracking-widest shadow-lg shadow-brand-500/20 transition-all active:scale-95 flex items-center justify-center gap-2"
                  >
                    {#if searchingClient}
                      <Loader2 size={24} class="animate-spin" />
                    {:else}
                      Guardar y Continuar
                      <ChevronRight size={20} />
                    {/if}
                  </button>
                </div>
              </form>
            </div>
          </div>
        {/if}
      </div>
    {:else if activeTab === 1}
      <!-- SECTION 2: SELECCIÓN DE ARTÃCULOS -->
      <div in:fade class="space-y-6">
        <div
          class="glass p-4 rounded-3xl border border-border-subtle shadow-2xl grid grid-cols-2 lg:grid-cols-4 gap-4 items-center relative z-10"
        >
          <!-- 0. Sucursal (Nuevo Selector en esta pestaña) -->
          {#if data.branches && data.branches.length > 1}
            <div class="col-span-2 lg:col-span-1">
              <Combobox
                options={(data.branches || []).map((b: any) => ({
                  value: b.id,
                  label: b.name,
                }))}
                bind:value={selectedBranch}
                placeholder="Sucursal..."
                icon={Store}
                onchange={() => handleSearch()}
                class="w-full h-14"
              />
            </div>
          {/if}

          <!-- 1. Buscador + Scanner -->
          <div
            class="flex items-center gap-2 col-span-2 {data.branches?.length > 1
              ? 'lg:col-span-1'
              : 'lg:col-span-2'}"
          >
            <form onsubmit={handleSearch} class="relative group flex-1 h-14">
              <input
                type="text"
                placeholder="Buscar código o descripción..."
                bind:value={searchTerm}
                class="w-full h-full bg-surface-base pl-6 pr-14 rounded-2xl border border-border-subtle focus:border-brand-500/30 outline-none transition-all font-bold text-sm placeholder:font-normal placeholder:text-text-secondary/30"
              />
              <button
                type="submit"
                class="absolute right-1 top-1 bottom-1 w-12 flex items-center justify-center bg-surface-soft hover:bg-surface-strong text-brand-400 rounded-xl transition-all border border-border-subtle active:scale-95"
                title="Buscar Artículos"
              >
                <Search size={18} />
              </button>
            </form>
            <BarcodeScanner
              onScan={(code) => {
                searchTerm = code;
                handleSearch(new Event("submit") as any);
              }}
            />
          </div>

          <!-- 2. Linea -->
          <div class="col-span-1 lg:col-span-1">
            <Combobox
              options={(data.context?.lineas || []).map((l: any) => ({
                value: l.co_lin,
                label: l.lin_des,
              }))}
              bind:value={selectedLinea}
              placeholder="Líneas (Todas)"
              allLabel="Líneas (Todas)"
              onchange={handleSearch}
              class="w-full h-14"
            />
          </div>

          <!-- 3. Categoria -->
          <div class="col-span-1 lg:col-span-1">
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

          <!-- 4. Acciones (Precio + Moneda) -->
          <div
            class="flex items-center gap-2 w-full h-14 col-span-2 lg:col-span-1 justify-end"
          >
            <button
              onclick={() => {
                const u = new URL($page.url);
                const currentSort = u.searchParams.get("sort");
                let nextSort = null;

                if (currentSort === "price_asc") nextSort = "price_desc";
                else if (currentSort === "price_desc") nextSort = null;
                else nextSort = "price_asc";

                if (nextSort) u.searchParams.set("sort", nextSort);
                else u.searchParams.delete("sort");
                sortOption = (nextSort as any) || "relevance";

                u.searchParams.set("page", "1");
                goto(u.toString());
              }}
              class={`h-full px-5 rounded-2xl border flex items-center gap-2 text-[10px] font-black uppercase tracking-widest transition-all ${
                $page.url.searchParams.get("sort")?.startsWith("price")
                  ? "bg-brand-500 border-brand-500 text-white shadow-[0_10px_20px_-5px_rgba(var(--brand-rgb),0.3)]"
                  : "bg-white/5 border-white/5 text-text-muted hover:bg-white/10"
              }`}
            >
              {#if $page.url.searchParams.get("sort") === "price_asc"}
                <ArrowUpAZ size={14} />
                <span>Menor</span>
              {:else if $page.url.searchParams.get("sort") === "price_desc"}
                <ArrowDownAZ size={14} />
                <span>Mayor</span>
              {:else}
                <ArrowDownAZ size={14} class="opacity-50" />
                <span>Precio</span>
              {/if}
            </button>

            <div
              class="flex items-center bg-white/5 border border-white/5 p-1 rounded-xl h-full"
            >
              <button
                onclick={() => toggleCurrency(true)}
                class={`px-3 h-full rounded-lg text-[10px] font-black transition-all ${showUSD ? "bg-brand-500 text-white" : "text-text-muted hover:text-white"}`}
                >USD</button
              >
              <button
                onclick={() => toggleCurrency(false)}
                class={`px-3 h-full rounded-lg text-[10px] font-black transition-all ${!showUSD ? "bg-brand-500 text-white" : "text-text-muted hover:text-white"}`}
                >Bs.</button
              >
            </div>
          </div>
        </div>

        <!-- Grid de Artículos -->
        {#if loadingArticles}
          <div
            class="glass p-20 rounded-[40px] border border-border-subtle text-center space-y-4"
          >
            <div
              class="w-12 h-12 border-4 border-brand-500/20 border-t-brand-500 rounded-full animate-spin mx-auto"
            ></div>
            <p class="text-xl font-bold text-text-muted">
              Cargando catálogo...
            </p>
          </div>
        {:else if localArticles.length === 0}
          <div
            class="glass p-20 rounded-[40px] border border-border-subtle text-center space-y-4"
          >
            <Box size={60} class="text-text-muted/20 mx-auto" />
            <p class="text-xl font-bold text-text-muted">
              No se encontraron artículos.
            </p>
          </div>
        {:else}
          <div
            class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6"
          >
            {#each displayArticles as article}
              {@const artKey = article.co_art || article.codigo}
              {@const pIdx = selectedItemPriceIndex[artKey] || 0}
              {@const selPrice =
                article.precios?.[pIdx] || article.precios?.[0]}
              {@const adjustedDispo = getAdjustedArticleDisponibilidad(
                artKey,
                article.disponibilidad || [],
              )}
              {@const curAlmId = selectedItemWarehouse[artKey]}
              {@const curAlm =
                adjustedDispo.find((a) => a.co_alma === curAlmId) ||
                adjustedDispo[0]}
              {@const curAlmStock = Number(curAlm?.stock || 0)}
              {@const cardWithIva = Boolean(showCardIva[artKey]) && !isExemptArticle(article)}
              {@const baseCardPrice = Number((showUSD ? selPrice?.precio : selPrice?.precio_ves) || 0)}
              {@const displayCardPrice = cardWithIva ? baseCardPrice * 1.16 : baseCardPrice}
              <div
                class="glass p-4 rounded-3xl border border-border-subtle hover:border-brand-500/30 transition-all flex flex-col group relative overflow-hidden"
              >
                <!-- Stock Badge overlay -->
                <div
                  class="absolute top-4 right-4 z-10 flex flex-col items-end gap-1"
                >
                  <span
                    class="px-2 py-1 rounded-md bg-surface-soft backdrop-blur text-[10px] font-black text-brand-400 border border-border-bold uppercase"
                  >
                    {article.co_art || article.codigo}
                  </span>
                </div>

                <div
                  class="h-40 bg-surface-soft rounded-[20px] flex items-center justify-center text-text-muted mb-4 group-hover:bg-brand-500/5 transition-colors overflow-hidden"
                >
                  {#if article.campo7 && article.campo7.trim() !== ""}
                    <img
                      src={resolveArticleImageUrl(article.campo7, { isLocalMode: data?.isLocalMode, supabaseUrl: data?.publicSupabaseUrl })}
                      alt={article.art_des || article.descripcion}
                      class="w-full h-full object-contain p-2 drop-shadow-md group-hover:scale-105 transition-transform duration-500 cursor-pointer"
                      onclick={() => {
                        viewerUrl = resolveArticleImageUrl(article.campo7, { isLocalMode: data?.isLocalMode, supabaseUrl: data?.publicSupabaseUrl });
                        viewerOpen = true;
                      }}
                      onerror={(e) => (e.currentTarget.style.display = "none")}
                    />
                  {:else}
                    <Package
                      size={48}
                      class="opacity-30 group-hover:scale-110 group-hover:text-brand-500 transition-all duration-500"
                    />
                  {/if}
                </div>

                <h3
                  class="font-black text-sm leading-tight group-hover:text-brand-400 transition-colors"
                >
                  {article.art_des || article.descripcion}
                </h3>
                <div
                  class="flex flex-wrap items-center gap-1.5 mt-1.5"
                >
                  <span class="text-[10px] text-brand-400 font-bold uppercase tracking-wider">{article.unidad || "UNID"}</span>
                  {#if !isExemptArticle(article)}
                    <button
                      type="button"
                      onclick={(e) => {
                        e.stopPropagation();
                        showCardIva[artKey] = !showCardIva[artKey];
                      }}
                      title={cardWithIva
                        ? "Clic para ver precio sin IVA"
                        : "Clic para sumar 16% de IVA al precio"}
                      class="px-2 py-0.5 rounded-md border text-[9px] font-black uppercase transition-all cursor-pointer active:scale-95 {cardWithIva
                        ? 'bg-emerald-500 text-white border-emerald-500 shadow-sm shadow-emerald-500/20'
                        : 'bg-surface-soft text-text-muted border-border-bold hover:border-emerald-500/40 hover:text-emerald-600 dark:hover:text-emerald-400'}"
                    >
                      {cardWithIva ? "CON IVA 16%" : "+ IVA 16%"}
                    </button>
                  {/if}
                </div>

                <div class="mt-4 flex flex-col gap-3">
                  <!-- Resaltado de Precio Seleccionado -->
                  <div class="flex flex-col gap-1">
                    <div class="flex justify-between items-end px-1">
                      <span
                        class="text-[9px] font-black uppercase tracking-wider {cardWithIva
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-text-muted'}"
                        >{cardWithIva ? "Precio c/IVA" : "Precio"}</span
                      >
                      <span
                        class="text-base font-black {cardWithIva
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-brand-400'}"
                      >
                        {displayCardPrice.toLocaleString("de-DE", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                        {showUSD ? " $" : " Bs."}
                      </span>
                    </div>

                    <div class="relative group/price">
                      <select
                        bind:value={
                          selectedItemPriceIndex[
                            article.co_art || article.codigo
                          ]
                        }
                        class="w-full h-11 bg-surface-soft hover:bg-surface-strong rounded-xl px-4 text-xs font-black outline-none border border-border-subtle appearance-none transition-all cursor-pointer text-text-muted hover:text-text-base"
                      >
                        {#each article.precios || [] as price, idx}
                          <option
                            value={idx}
                            class="bg-surface-dark text-white text-sm"
                          >
                            {price.des_precio || `Tipo ${idx + 1}`}
                          </option>
                        {/each}
                      </select>
                      <ChevronDown
                        size={14}
                        class="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted opacity-50 pointer-events-none"
                      />
                    </div>
                  </div>
                </div>

                <div class="mt-3 pt-3 border-t border-border-subtle space-y-3">
                  <!-- Selector Almacen Re-estilizado -->
                  <div class="flex flex-col gap-1">
                    <div class="flex justify-between items-end px-1">
                      <span
                        class="text-[9px] font-black text-text-muted uppercase tracking-wider"
                        >Disponibilidad</span
                      >
                      <span
                        class="text-sm font-black {isServiceArticle(article) ||
                        curAlmStock > 0
                          ? 'text-green-400'
                          : 'text-red-400'}"
                      >
                        {isServiceArticle(article)
                          ? "Stock ∞"
                          : curAlmStock}
                      </span>
                    </div>

                    <div class="relative group">
                      <select
                        bind:value={
                          selectedItemWarehouse[
                            article.co_art || article.codigo
                          ]
                        }
                        class="w-full h-11 bg-surface-soft hover:bg-surface-strong rounded-xl px-4 text-xs font-black outline-none border border-border-subtle appearance-none transition-all cursor-pointer text-text-muted hover:text-text-base"
                      >
                        {#each adjustedDispo.length > 0 ? adjustedDispo : isServiceArticle(article) ? data.context?.warehouses || [] : [] as alm}
                          <option
                            value={alm.co_alma}
                            class="bg-surface-dark text-white text-sm"
                          >
                            {alm.des_alma || alm.nombre || alm.co_alma}
                          </option>
                        {/each}
                      </select>
                      <ChevronDown
                        size={14}
                        class="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted opacity-50 pointer-events-none"
                      />
                    </div>
                  </div>

                  <!-- Fila de Acción (FIXED ROW) -->
                  <div class="flex items-center gap-2 mt-4">
                    <!-- Selector Cantidad -->
                    <div
                      class="flex-1 flex items-center bg-surface-soft rounded-xl border border-border-bold h-11 focus-within:border-brand-500/30 transition-all overflow-hidden"
                    >
                      <button
                        onclick={(e) => {
                          e.stopPropagation();
                          const step = getStep(article);
                          quantities[article.co_art] = Math.max(
                            step,
                            (quantities[article.co_art] || step) - step,
                          );
                        }}
                        class="w-10 h-full flex items-center justify-center text-text-muted hover:text-brand-400 transition-colors bg-surface-soft"
                        title="Restar"><Minus size={12} /></button
                      >
                      <input
                        type="number"
                        min={getStep(article)}
                        step={getStep(article)}
                        bind:value={quantities[article.co_art]}
                        onclick={(e) => e.stopPropagation()}
                        oninput={(e) => {
                          const val = parseFloat(
                            (e.target as HTMLInputElement).value,
                          );
                          const step = getStep(article);
                          const stock = curAlm?.stock || 0;

                          if (!isServiceArticle(article) && !isNaN(val) && val > stock) {
                            quantities[article.co_art] =
                              Math.floor(stock / step) * step || step;
                            toast.warning(`Máximo disponible: ${stock}`);
                          }
                        }}
                        onblur={(e) => {
                          let val = parseFloat(
                            (e.target as HTMLInputElement).value,
                          );
                          const step = getStep(article);
                          if (isNaN(val) || val < step) val = step;
                          quantities[article.co_art] =
                            Math.round(val / step) * step;
                        }}
                        class="w-full flex-1 text-center text-base font-black bg-transparent outline-none no-arrows text-brand-400 px-1"
                      />
                      <button
                        onclick={(e) => {
                          e.stopPropagation();
                          const isService = isServiceArticle(article);
                          const stock = curAlm?.stock || 0;
                          const step = getStep(article);
                          const currentQty = quantities[article.co_art] || step;

                          if (isService || currentQty + step <= stock) {
                            quantities[article.co_art] = currentQty + step;
                          } else {
                            toast.error(
                              "Alcanzó el límite de stock disponible",
                            );
                            quantities[article.co_art] =
                              Math.floor(stock / step) * step || step;
                          }
                        }}
                        class="w-10 h-full flex items-center justify-center text-text-muted hover:text-brand-400 transition-colors bg-surface-soft"
                        title="Sumar"><Plus size={12} /></button
                      >
                    </div>

                    {#if masterBranchId && selectedBranch !== masterBranchId}
                      <div
                        class="px-2 py-1 bg-amber-500/10 border border-amber-500/20 rounded-xl flex items-center gap-2 flex-1"
                      >
                        <Info size={14} class="text-amber-400 shrink-0" />
                        <p
                          class="text-[8px] font-bold text-amber-200 leading-tight"
                        >
                          Consulta de stock en {data.branches?.find(
                            (b) => b.id === selectedBranch,
                          )?.name}.
                          <br />Regrese a {data.branches?.find(
                            (b) => b.id === masterBranchId,
                          )?.name} para facturar.
                        </p>
                      </div>
                    {:else}
                      <!-- Botón Agregar -->
                      <button
                        onclick={() => addToCart(article)}
                        class="h-11 w-14 shrink-0 bg-brand-600 hover:bg-brand-500 text-white rounded-xl shadow-lg shadow-brand-500/20 active:scale-95 transition-all flex items-center justify-center"
                        title="Agregar al Carrito"
                      >
                        <ShoppingCart size={20} />
                      </button>
                    {/if}
                  </div>
                </div>
              </div>
            {/each}
          </div>
        {/if}

        <!-- Paginación Footer -->
        {#if localPagination && localPagination.totalPages > 1}
          <div class="flex justify-center gap-4 mt-8 pb-10">
            <button
              disabled={localPagination.page <= 1}
              onclick={() => {
                const u = new URL($page.url);
                u.searchParams.set(
                  "page",
                  (localPagination.page - 1).toString(),
                );
                goto(u.toString());
              }}
              class="h-12 px-6 rounded-2xl bg-surface-soft border border-border-subtle font-bold disabled:opacity-30 transition-all hover:bg-surface-strong"
              >Anterior</button
            >
            <div
              class="h-12 px-6 rounded-2xl bg-brand-500/10 border border-brand-500/20 flex items-center font-black text-brand-400"
            >
              {localPagination.page} / {localPagination.totalPages}
            </div>
            <button
              disabled={localPagination.page >= localPagination.totalPages}
              onclick={() => {
                const u = new URL($page.url);
                u.searchParams.set(
                  "page",
                  (localPagination.page + 1).toString(),
                );
                goto(u.toString());
              }}
              class="h-12 px-6 rounded-2xl bg-surface-soft border border-border-subtle font-bold disabled:opacity-30 transition-all hover:bg-surface-strong"
              >Siguiente</button
            >
          </div>
        {/if}

        <!-- Floating Cart (Mobile Friendly) -->
        {#if cart.length > 0}
          <div
            class="fixed bottom-28 md:bottom-8 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md"
            transition:slide
          >
            <div
              class="p-4 rounded-[32px] border border-brand-400/25 bg-brand-600 shadow-2xl flex items-center justify-between gap-4 text-white"
            >
              <div class="flex items-center gap-4">
                <div
                  class="h-12 w-12 rounded-2xl bg-white/15 text-white flex items-center justify-center relative shadow-sm border border-white/10"
                >
                  <ShoppingCart size={24} />
                  <span
                    class="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] w-6 h-6 rounded-full flex items-center justify-center font-black border-2 border-brand-600"
                    >{cart.length}</span
                  >
                </div>
                <div>
                  <div
                    class="text-[10px] font-black uppercase tracking-widest text-white/70"
                  >
                    Pedido en curso
                  </div>
                  <div class="text-sm font-black text-white">
                    {totals().symbol}
                    {totals().total.toLocaleString("de-DE", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                </div>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onclick={() => {
                    cart = [];
                    toast.success("Carrito vaciado");
                  }}
                  class="h-12 w-12 rounded-2xl bg-white/15 hover:bg-rose-500 text-white flex items-center justify-center border border-white/10 shadow-sm hover:scale-105 active:scale-95 transition-all cursor-pointer"
                  title="Limpiar carrito"
                >
                  <Trash2 size={20} />
                </button>
                <button
                  type="button"
                  onclick={nextStep}
                  class="bg-white text-brand-600 hover:bg-brand-50 h-12 w-12 rounded-2xl flex items-center justify-center shadow-xl hover:scale-105 active:scale-95 transition-all cursor-pointer"
                  title="Confirmar"
                >
                  <Check size={22} strokeWidth={2.5} />
                </button>
              </div>
            </div>
          </div>
        {/if}
      </div>
    {:else if activeTab === 2}
      <!-- SECTION 3: CONFIRMACIÓN Y GUARDADO (VERTICAL FULL WIDTH) -->
      <div in:fade class="max-w-4xl mx-auto space-y-8 pb-32 px-4">
        <div class="text-center">
          <h2
            class="text-3xl font-black tracking-tight text-text-base uppercase italic"
          >
            Cierre de Pedido
          </h2>
          <p class="text-text-muted mt-2 font-medium">
            Revise los detalles finales antes de procesar el documento.
          </p>
        </div>

        <div class="flex flex-col gap-8">
          <!-- Bloque 1: Resumen Cliente (Detailed Card) -->
          <div
            class="glass p-8 rounded-[40px] border border-border-bold space-y-8 relative overflow-hidden group bg-surface-soft/20"
          >
            <div
              class="absolute top-0 right-0 w-64 h-64 bg-brand-500/5 rounded-full blur-[100px] -mr-32 -mt-32"
            ></div>

            <div
              class="flex items-center justify-between border-b border-border-subtle pb-6 relative z-10"
            >
              <div class="flex items-center gap-3">
                <User size={20} class="text-brand-400" />
                <h4
                  class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted"
                >
                  Información del Cliente
                </h4>
              </div>
              <button
                onclick={() => (activeTab = 0)}
                class="px-4 py-2 rounded-xl bg-surface-soft hover:bg-surface-strong text-[10px] font-black uppercase text-brand-400 tracking-widest transition-all border border-border-subtle"
                >Cambiar Cliente</button
              >
            </div>

            <div class="space-y-6 relative z-10 w-full">
              <!-- Info Principal -->
              <div class="space-y-6">
                <div>
                  <div
                    class="text-[10px] font-black uppercase tracking-widest text-brand-400/60 mb-1"
                  >
                    Razón Social
                  </div>
                  <div
                    class="text-3xl font-black text-text-base tracking-tight"
                  >
                    {selectedClient.descripcion || selectedClient.cli_des}
                  </div>
                </div>

                <div
                  class="grid grid-cols-1 md:grid-cols-2 gap-6 border-b border-border-subtle pb-4"
                >
                  <div class="space-y-1">
                    <span
                      class="text-[10px] font-black uppercase tracking-widest text-text-muted block"
                      >R.I.F. / Identificación</span
                    >
                    <span class="font-mono text-sm font-bold text-brand-400"
                      >{selectedClient.rif || selectedClient.co_cli}</span
                    >
                  </div>
                  <div class="space-y-1">
                    <span
                      class="text-[10px] font-black uppercase tracking-widest text-text-muted block"
                      >Teléfono de Contacto</span
                    >
                    <span class="text-sm font-bold text-text-base"
                      >{selectedClient.telefonos || "No reg."}</span
                    >
                  </div>
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                  <div class="space-y-1">
                    <span
                      class="text-[10px] font-black uppercase tracking-widest text-text-muted block"
                      >Correo Electrónico</span
                    >
                    <span class="text-sm font-bold text-text-base lowercase"
                      >{selectedClient.email || "No reg."}</span
                    >
                  </div>
                  <div class="space-y-1">
                    <span
                      class="text-[10px] font-black uppercase tracking-widest text-text-muted block"
                      >Zona / Región</span
                    >
                    <span
                      class="text-sm font-bold text-text-base text-brand-400"
                    >
                      {selectedClient.zon_des ||
                        data.context?.zonas?.find(
                          (z: any) =>
                            z.co_zon?.trim() === selectedClient.co_zon?.trim(),
                        )?.zon_des ||
                        selectedClient.co_zon ||
                        "Sin zona"}
                    </span>
                  </div>
                  <div class="space-y-1">
                    <span
                      class="text-[10px] font-black uppercase tracking-widest text-text-muted block"
                      >Estatus Fiscal</span
                    >
                    <span class="text-sm font-bold text-text-base">
                      {isPersonaNaturalClient(selectedClient)
                        ? "Persona Natural (Sin retención)"
                        : isContribuyenteEspecialClient(selectedClient)
                          ? `Contribuyente Especial (${getEffectivePorcEsp(selectedClient)}%)`
                          : selectedClient.contrib ||
                              selectedClient.contribuyente
                            ? "Contribuyente Ordinario"
                            : "No Contribuyente"}
                    </span>
                  </div>
                  <div class="space-y-1">
                    <span
                      class="text-[10px] font-black uppercase tracking-widest text-text-muted block"
                      >Registrado por</span
                    >
                    <span class="text-sm font-bold text-text-base"
                      >{selectedClient.ven_des ||
                        selectedClient.co_ven ||
                        "No asignado"}</span
                    >
                  </div>
                </div>

                <div class="pt-4 border-t border-border-subtle/30">
                  <span
                    class="text-[10px] font-black uppercase tracking-widest text-text-muted block mb-1"
                    >Dirección Fiscal</span
                  >
                  <p class="text-sm font-medium text-text-base leading-relaxed">
                    {selectedClient.direc1 || "Sin dirección registrada"}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <!-- Bloque 2: Detalle de Renglones (Full Width) -->
          <div
            class="glass rounded-[32px] border border-border-subtle overflow-hidden"
          >
            <div
              class="p-6 md:p-8 border-b border-border-subtle flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 bg-surface-soft/50"
            >
              <!-- Buscador en Renglones (reemplaza texto Renglones) -->
              <div class="relative flex-1 max-w-xl">
                <Search
                  size={16}
                  class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
                />
                <input
                  type="text"
                  bind:value={cartSearchTerm}
                  placeholder={`Buscar artículo en renglones (${cart.length})...`}
                  class="w-full h-12 pl-11 pr-10 rounded-2xl bg-surface-base border border-border-subtle focus:border-brand-500/50 outline-none text-xs font-bold text-text-base transition-all placeholder:text-text-muted"
                />
                {#if cartSearchTerm}
                  <button
                    type="button"
                    onclick={() => (cartSearchTerm = "")}
                    class="absolute right-3.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-white transition-colors cursor-pointer"
                    title="Limpiar búsqueda"
                  >
                    <X size={14} />
                  </button>
                {/if}
              </div>

              <!-- Botón Agregar Artículo -->
              <button
                onclick={() => (activeTab = 1)}
                class="px-5 py-3 rounded-2xl bg-surface-soft hover:bg-surface-strong text-xs font-black uppercase text-brand-400 tracking-wider transition-all border border-border-subtle cursor-pointer shrink-0 flex items-center justify-center gap-2 shadow-sm"
              >
                <Plus size={14} />
                Agregar Artículo
              </button>
            </div>
            <div class="divide-y border-border-subtle">
              {#if cart.length === 0}
                <div class="p-12 text-center text-text-muted text-sm font-bold">
                  No hay artículos en el pedido.
                </div>
              {:else if filteredCart.length === 0}
                <div
                  class="p-12 text-center text-text-muted text-sm font-bold space-y-3"
                >
                  <Search
                    size={32}
                    class="mx-auto text-text-muted opacity-40"
                  />
                  <p>
                    No se encontraron artículos que coincidan con "<span
                      class="text-white font-black">{cartSearchTerm}</span
                    >"
                  </p>
                  <button
                    type="button"
                    onclick={() => (cartSearchTerm = "")}
                    class="text-xs font-bold text-brand-400 hover:underline cursor-pointer"
                  >
                    Limpiar búsqueda
                  </button>
                </div>
              {:else}
                {#each filteredCart as { item, originalIndex: i } (item.article?.co_art + "_" + item.warehouse + "_" + i)}
                  <div
                    class="p-8 flex flex-col lg:flex-row items-start lg:items-center gap-8 transition-all hover:bg-surface-soft group relative border-b border-border-subtle last:border-0"
                  >
                    <!-- Product Identity & Qty -->
                    <div
                      class="flex items-center gap-6 shrink-0 w-full lg:w-auto"
                    >
                      <div
                        class="h-16 w-16 rounded-2xl bg-surface-soft flex items-center justify-center text-brand-400 relative group-hover:scale-110 transition-transform duration-500"
                      >
                        <div
                          class="absolute inset-0 bg-brand-500/10 rounded-2xl blur-lg opacity-0 group-hover:opacity-100 transition-opacity"
                        ></div>
                        <Package size={28} />
                      </div>
                      <div
                        class="flex items-center bg-surface-base/40 rounded-xl border border-border-subtle h-12 overflow-hidden shadow-inner"
                      >
                        <button
                          onclick={() =>
                            updateCartQty(i, item.qty - getStep(item))}
                          class="w-10 h-full flex items-center justify-center text-text-muted hover:text-brand-400 hover:bg-surface-soft transition-all"
                          ><Minus size={14} /></button
                        >
                        <input
                          type="number"
                          min={getStep(item)}
                          step={getStep(item)}
                          value={item.qty}
                          oninput={(e) => {
                            const v = parseFloat(
                              (e.currentTarget as HTMLInputElement).value,
                            );
                            if (!isNaN(v)) updateCartQty(i, v);
                          }}
                          onblur={(e) => {
                            const v = parseFloat(
                              (e.currentTarget as HTMLInputElement).value,
                            );
                            updateCartQty(i, isNaN(v) ? getStep(item) : v);
                          }}
                          class="w-12 text-center text-base font-black bg-transparent outline-none no-arrows text-brand-400"
                        />
                        <button
                          onclick={() =>
                            updateCartQty(i, item.qty + getStep(item))}
                          class="w-10 h-full flex items-center justify-center text-text-muted hover:text-brand-400 hover:bg-surface-soft transition-all"
                          ><Plus size={14} /></button
                        >
                      </div>
                    </div>

                    <!-- Item Details & Configuration -->
                    <div class="flex-1 min-w-0 space-y-4 w-full">
                      <div class="space-y-1">
                        <div
                          class="text-lg font-black text-text-base leading-tight"
                        >
                          {item.art_des || item.descripcion}
                        </div>
                        <div
                          class="flex flex-wrap items-center gap-2.5 text-[11px] font-bold uppercase tracking-[0.15em]"
                        >
                          <span class="text-brand-400 font-mono"
                            >{item.co_art}</span
                          >

                          <span class="h-1 w-1 rounded-full bg-border-subtle"
                          ></span>
                          <span class="text-text-muted"
                            >{item.uni_venta ||
                              item.unidad ||
                              item.co_uni ||
                              "UNID"}</span
                          >
                          {#if isServiceArticle(item)}
                            <span
                              class="px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-500/30 text-[9px] font-black text-violet-600 dark:text-violet-300 tracking-wider"
                              >SERVICIO</span
                            >
                          {/if}
                        </div>
                      </div>
                      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div class="relative group/sel">
                          <select
                            value={item.co_alma_selected}
                            onchange={(e) =>
                              updateCartWarehouse(i, e.currentTarget.value)}
                            class="w-full h-11 bg-surface-soft rounded-xl px-4 text-sm font-black outline-none border border-border-subtle appearance-none cursor-pointer focus:border-brand-500/30 transition-all hover:bg-surface-strong"
                          >
                            {#each item.disponibilidad && item.disponibilidad.length > 0 ? item.disponibilidad : (data.context?.warehouses || []).map( (w) => ({ co_alma: w.co_alma, des_alma: w.des_alma || w.nombre || w.co_alma, stock: 0 }), ) as alm}
                              <option
                                value={alm.co_alma}
                                class="bg-surface-base text-text-base text-sm"
                                >{alm.des_alma} ({isServiceArticle(item) ? "∞" : alm.stock})</option
                              >
                            {/each}
                          </select>
                          <ChevronDown
                            size={14}
                            class="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted group-hover/sel:text-brand-400 transition-colors pointer-events-none"
                          />
                        </div>
                        <div class="space-y-1">
                          <div class="relative group/sel">
                            <select
                              value={item.price_index_selected}
                              onchange={(e) =>
                                updateCartPrice(
                                  i,
                                  parseInt(e.currentTarget.value),
                                )}
                              class="w-full h-11 bg-surface-soft rounded-xl px-4 text-sm font-black outline-none border border-border-subtle appearance-none cursor-pointer focus:border-brand-500/30 transition-all hover:bg-surface-strong"
                            >
                              {#if item.price_selected?.is_custom}
                                <option
                                  value={-1}
                                  class="bg-surface-base text-amber-400 text-sm"
                                  >Precio Autorizado - $ {Number(
                                    item.price_selected.precio || 0,
                                  ).toLocaleString("de-DE", {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}</option
                                >
                              {/if}
                              {#each item.precios || [] as price, idx}
                                <option
                                  value={idx}
                                  class="bg-surface-base text-text-base text-sm"
                                  >{price.des_precio || `Tipo ${idx + 1}`} - $ {price.precio.toLocaleString(
                                    "de-DE",
                                    {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    },
                                  )}</option
                                >
                              {/each}
                            </select>
                            <ChevronDown
                              size={14}
                              class="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted group-hover/sel:text-brand-400 transition-colors pointer-events-none"
                            />
                          </div>
                          {#if item.price_selected?.is_custom && item.price_selected?.authorized_by}
                            <p
                              class="text-[10px] font-bold text-amber-400/90 pl-1"
                            >
                              Autorizado por: {item.price_selected
                                .authorized_by}
                            </p>
                          {/if}
                        </div>
                      </div>
                    </div>

                    <!-- Financial Detail per Row -->
                    <div
                      class="flex flex-row lg:flex-col items-center lg:items-end justify-between lg:justify-center w-full lg:w-48 gap-4 border-t lg:border-t-0 border-border-subtle pt-6 lg:pt-0"
                    >
                      <div class="text-right space-y-1">
                        <div
                          class="text-xl font-black text-brand-400 leading-none"
                        >
                          {totals().symbol}
                          {(
                            (showUSD
                              ? item.price_selected?.precio ||
                                item.precios?.[0]?.precio ||
                                0
                              : item.price_selected?.precio_ves ||
                                item.precios?.[0]?.precio_ves ||
                                0) * item.qty
                          ).toLocaleString("de-DE", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </div>
                        <div
                          class="text-[10px] text-text-muted font-bold uppercase tracking-widest"
                        >
                          Total {totals().symbol}
                        </div>
                      </div>
                      <div class="flex items-center gap-2">
                        {#if allowEditablePrices}
                          <button
                            type="button"
                            onclick={() => openPriceAuthModal(i)}
                            class="h-10 px-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/25 flex items-center gap-1.5 text-xs font-bold transition-all cursor-pointer shrink-0"
                            title="Editar precio unitario (requiere autorización)"
                          >
                            <KeyRound size={16} />
                            <span>Editar</span>
                          </button>
                        {/if}
                        <button
                          onclick={() => removeFromCart(i)}
                          class="h-10 w-10 rounded-xl flex items-center justify-center text-text-muted hover:bg-red-500/10 hover:text-red-500 transition-all border border-border-subtle"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                  </div>
                {/each}
              {/if}
            </div>
          </div>

          <!-- Bloque 3: Resumen Final Consolidado (Full Width) -->
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
            <!-- Col Left: Notas & Comentarios -->
            <div
              class="glass p-8 rounded-[32px] border border-border-subtle space-y-6 flex flex-col h-full bg-surface-soft/20"
            >
              <div
                class="flex items-center gap-3 text-text-muted border-b border-border-subtle pb-4"
              >
                <FileText size={18} class="text-brand-400" />
                <h4 class="text-[10px] font-black uppercase tracking-[0.2em]">
                  Descripción Global / Notas
                </h4>
              </div>
              <textarea
                bind:value={quoteDescription}
                placeholder="Escriba aquí notas para el cliente o comentarios internos del pedido..."
                class="flex-1 w-full min-h-[220px] bg-surface-base/50 rounded-2xl p-6 text-sm text-text-base outline-none border border-border-subtle focus:border-brand-500/40 focus:bg-surface-base transition-all resize-none font-medium leading-relaxed placeholder:text-text-muted/30"
              ></textarea>
            </div>

            <!-- Col Right: Resumen & Acciones -->
            <div
              class="glass p-8 rounded-[32px] border border-border-subtle space-y-8 bg-brand-500/[0.03] backdrop-blur-3xl relative overflow-hidden flex flex-col"
            >
              <div
                class="absolute -top-12 -right-12 w-48 h-48 bg-brand-500/10 rounded-full blur-[80px]"
              ></div>

              <div
                class="flex items-center justify-between border-b border-border-subtle pb-6 relative z-10"
              >
                <h4
                  class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted"
                >
                  Total Documento
                </h4>
                <div
                  class="flex bg-surface-base p-1 rounded-xl border border-border-bold shadow-lg"
                >
                  <button
                    onclick={() => toggleCurrency(true)}
                    class={`px-5 py-2 rounded-lg text-xs font-black transition-all duration-300 ${showUSD ? "bg-brand-600 text-white shadow-lg scale-105" : "text-text-muted hover:text-text-base"}`}
                    >USD</button
                  >
                  <button
                    onclick={() => toggleCurrency(false)}
                    class={`px-5 py-2 rounded-lg text-xs font-black transition-all duration-300 ${!showUSD ? "bg-brand-600 text-white shadow-lg scale-105" : "text-text-muted hover:text-text-base"}`}
                    >BS</button
                  >
                </div>
              </div>

              <div class="space-y-6 relative z-10">
                <div
                  class="flex justify-between items-center text-base font-bold text-text-muted"
                >
                  <span>Sub-Total</span>
                  <span class="font-mono text-text-base"
                    >{totals().symbol}
                    {totals().subtotal.toLocaleString("de-DE", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}</span
                  >
                </div>

                <div
                  class="flex justify-between items-center text-base font-bold"
                >
                  <div class="flex items-center gap-3">
                    <span class="text-text-muted">I.V.A</span>
                    <select
                      bind:value={quoteTaxRate}
                      class="bg-surface-strong border border-border-bold text-[10px] font-black text-brand-400 cursor-pointer outline-none hover:bg-surface-soft rounded-lg px-3 py-1.5 transition-all shadow-sm"
                    >
                      <option
                        value={16}
                        class="bg-surface-base font-sans text-sm"
                        >Cargar 16%</option
                      >
                      <option
                        value={0}
                        class="bg-surface-base font-sans text-sm"
                        >Exento 0%</option
                      >
                    </select>
                  </div>
                  <span class="font-mono text-brand-400"
                    >{totals().symbol}
                    {totals().iva.toLocaleString("de-DE", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}</span
                  >
                </div>

                <div
                  class="flex justify-between items-center text-base font-bold text-text-muted"
                >
                  <span>Total Factura</span>
                  <span class="font-mono text-text-base"
                    >{totals().symbol}
                    {totals().totalFactura.toLocaleString("de-DE", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}</span
                  >
                </div>

                {#if totals().retencion > 0}
                  <div
                    class="flex justify-between items-center text-base font-bold text-amber-500/90"
                    transition:slide
                  >
                    <span
                      >{totals().retencionIslr > 0
                        ? `Retención IVA (${totals().porc_esp}%)`
                        : `Retención (${totals().porc_esp}%)`}</span
                    >
                    <span class="font-mono"
                      >- {totals().symbol}
                      {totals().retencion.toLocaleString("de-DE", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}</span
                    >
                  </div>
                {/if}

                {#if totals().retencionFlete > 0}
                  <div
                    class="flex justify-between items-center text-base font-bold text-amber-500/90"
                    transition:slide
                  >
                    <span>Retención ISLR (3% - Flete)</span>
                    <span class="font-mono"
                      >- {totals().symbol}
                      {totals().retencionFlete.toLocaleString("de-DE", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}</span
                    >
                  </div>
                {/if}

                {#if totals().retencionCorte > 0}
                  <div
                    class="flex justify-between items-center text-base font-bold text-amber-500/90"
                    transition:slide
                  >
                    <span>Retención ISLR (2% - Corte)</span>
                    <span class="font-mono"
                      >- {totals().symbol}
                      {totals().retencionCorte.toLocaleString("de-DE", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}</span
                    >
                  </div>
                {/if}

                <div
                  class="pt-8 border-t border-border-bold flex flex-col gap-2"
                >
                  <div class="flex justify-between items-end">
                    <div>
                      <span
                        class="text-[10px] font-black uppercase tracking-[0.2em] text-brand-400/60 block mb-2"
                        >Total a Pagar</span
                      >
                      <div
                        class="text-5xl font-black text-text-base drop-shadow-[0_4px_12px_rgba(var(--brand-rgb),0.3)] tracking-tight leading-none"
                      >
                        {totals().symbol}
                        {totals().total.toLocaleString("de-DE", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {#if hasConflictingServices()}
                <div
                  class="mt-4 p-4 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-bold flex items-center gap-3 relative z-10"
                  transition:slide
                >
                  <AlertCircle size={22} class="shrink-0 text-red-400" />
                  <div>
                    <p
                      class="font-black uppercase tracking-wider text-[11px] text-red-300"
                    >
                      Conflicto de servicios detectado (Contribuyente Especial)
                    </p>
                    <p class="text-text-muted mt-0.5 leading-relaxed">
                      El cliente es Contribuyente Especial y este pedido
                      contiene servicios de <strong>Flete</strong> y
                      <strong>Corte</strong> juntos. En Profit Plus y en Cobros solo
                      se puede aplicar un único concepto de retención de ISLR por
                      factura. Por favor elimine uno de los dos servicios para poder
                      guardar el pedido.
                    </p>
                  </div>
                </div>
              {/if}

              <div class="pt-6 space-y-4 relative z-10">
                <form
                  method="POST"
                  action="?/saveOrder"
                  use:enhance={() => {
                    isSearching = true;
                    return async ({ result }) => {
                      isSearching = false;
                      if (result.type === "success") {
                        toast.success(
                          (result as any).data?.message ||
                            "¡Pedido generado con éxito!",
                        );
                        clearQuote();
                        goto("/dashboard/sales/orders/history");
                      } else if (result.type === "failure") {
                        const data = (result as any).data;
                        const mainMsg =
                          data?.message || "No se pudo guardar el pedido";
                        const technicalDetails = data?.details
                          ? `\nDetalles: ${data.details}`
                          : "";
                        toast.error(mainMsg + technicalDetails, {
                          duration: 6000,
                        });
                        console.error("Save Quote Error:", data);
                      }
                    };
                  }}
                >
                  <input
                    type="hidden"
                    name="branch_id"
                    value={selectedBranch}
                  />
                  <input
                    type="hidden"
                    name="order_data"
                    value={JSON.stringify({
                      doc_num: data.preloadedOrder?.doc_num,
                      co_cli:
                        selectedClient.co_cli ||
                        selectedClient.rif
                          .replace(/[^a-zA-Z0-9]/g, "")
                          .substring(0, 10),
                      client: selectedClient,
                      is_contribuyente_especial:
                        isContribuyenteEspecialClient(selectedClient),
                      descrip: quoteDescription || "PEDIDO WEB",
                      comentario:
                        quoteDescription || "Pedido registrado vía portal web.",
                      showUSD: showUSD,
                      renglones: cart.map((item) => {
                        const isStrictlyExempt = isExemptArticle(item);
                        const rate = isStrictlyExempt ? 0 : quoteTaxRate;
                        const rawTipoImp = String(
                          item.art_tipo_imp ?? item.tipo_imp ?? "",
                        ).trim();
                        const taxType =
                          rate > 0
                            ? "1"
                            : EXEMPT_TAX_CODES.includes(rawTipoImp)
                              ? rawTipoImp
                              : "5";
                        const itemUsd = Number(
                          item.price_selected?.precio ??
                            item.precios?.[0]?.precio ??
                            0,
                        );
                        const itemVes = Number(
                          item.price_selected?.precio_ves ??
                            item.precios?.[0]?.precio_ves ??
                            0,
                        );
                        return {
                          co_art: item.co_art || item.codigo,
                          art_des: item.art_des || item.descripcion,
                          cantidad: item.qty,
                          precio: showUSD ? itemUsd : itemVes,
                          prec_vta_om: itemUsd,
                          prec_vta: itemVes,
                          co_alma: item.co_alma_selected,
                          co_uni: item.co_uni || item.unidad,
                          co_precio:
                            item.price_selected?.id_precio ||
                            item.price_selected?.co_precio ||
                            item.co_precio ||
                            "01",
                          tipo_imp: taxType,
                          porc_imp: rate,
                          tipo_doc: item.tipo_doc || null,
                          num_doc: item.num_doc || null,
                          rowguid_doc: item.rowguid_doc || null,
                          comentario: item.price_selected?.is_custom
                            ? `PRECIO_AUT:${item.price_selected?.authorized_by || "Autorizado"}`
                            : "",
                        };
                      }),
                    })}
                  />
                  <button
                    type="submit"
                    disabled={isSearching ||
                      cart.length === 0 ||
                      hasConflictingServices()}
                    class="w-full h-20 bg-brand-600 hover:bg-brand-500 text-white rounded-[24px] font-black text-xl uppercase tracking-[0.2em] shadow-[0_20px_40px_-10px_rgba(var(--brand-rgb),0.3)] active:scale-[0.97] transition-all flex items-center justify-center gap-4 disabled:opacity-50 disabled:grayscale group"
                  >
                    {#if isSearching}
                      <Loader2
                        size={32}
                        class="animate-spin text-brand-400/40"
                      />
                      <span class="animate-pulse">Procesando...</span>
                    {:else}
                      <div
                        class="bg-surface-strong/50 p-2.5 rounded-xl group-hover:scale-110 transition-transform"
                      >
                        <Check size={28} />
                      </div>
                      Guardar
                    {/if}
                  </button>
                </form>

                <div class="grid grid-cols-2 gap-4">
                  <button
                    onclick={() => clearQuote(false)}
                    class="h-14 rounded-2xl text-text-muted hover:bg-red-500/10 hover:text-red-400 transition-all text-xs font-black uppercase tracking-widest border border-border-subtle"
                  >
                    Descartar todo
                  </button>
                  <button
                    onclick={() => (activeTab = 1)}
                    class="h-14 rounded-2xl text-brand-400 hover:bg-brand-500/10 transition-all text-xs font-black uppercase tracking-widest border border-brand-500/15"
                  >
                    Volver a edición
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    {/if}
  </div>
  {/if}
</div>

{#if showImportModal}
  <div
    class="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
    in:fade
  >
    <div
      class="w-full max-w-2xl bg-surface-base border border-border-subtle rounded-[32px] shadow-2xl overflow-hidden flex flex-col max-h-[80vh] relative"
      in:scale={{ duration: 200, start: 0.95 }}
    >
      <div
        class="p-8 border-b border-border-subtle flex justify-between items-center bg-surface-soft/50"
      >
        <div>
          {#if selectedImportQuote}
            <div class="flex items-center">
              <button
                type="button"
                onclick={() => (selectedImportQuote = null)}
                class="mr-3 p-2 hover:bg-surface-strong rounded-full transition-colors flex items-center justify-center text-text-muted hover:text-text-base active:scale-90"
              >
                <ChevronLeft size={20} />
              </button>
              <div>
                <h2 class="text-2xl font-black tracking-tight">
                  Cotización {selectedImportQuote.doc_num?.trim()}
                </h2>
                <p class="text-text-muted text-sm truncate max-w-[400px]">
                  {selectedImportQuote.cli_des?.trim() ||
                    selectedImportQuote.co_cli?.trim()}
                </p>
              </div>
            </div>
          {:else}
            <h2 class="text-2xl font-black tracking-tight">
              Importar Cotización
            </h2>
            <p class="text-text-muted text-sm">
              Selecciona una cotización para convertirla en pedido
            </p>
          {/if}
        </div>
        <button
          type="button"
          onclick={() => {
            showImportModal = false;
            selectedImportQuote = null;
          }}
          class="p-2 hover:bg-surface-strong rounded-full transition-colors"
        >
          <Plus size={24} class="rotate-45" />
        </button>
      </div>

      {#if !selectedImportQuote}
        <!-- Contenido Modal -->
        <div
          class="flex-1 overflow-y-auto p-6 space-y-6 no-scrollbar min-h-[300px] custom-scrollbar"
        >
          <!-- Buscador -->
          <div class="relative">
            <Search
              size={18}
              class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted"
            />
            <input
              type="text"
              placeholder="Buscar por nro. cotización o nombre de cliente..."
              bind:value={importSearch}
              oninput={searchQuotesForImport}
              class="w-full bg-surface-soft border border-border-subtle pl-12 pr-4 py-3.5 rounded-2xl text-sm text-text-base placeholder-text-muted/50 focus:border-brand-500/50 focus:ring-0 focus:outline-hidden transition-all font-medium"
            />
            {#if isSearchingQuotes}
              <RefreshCw
                size={16}
                class="animate-spin absolute right-4 top-1/2 -translate-y-1/2 text-brand-500"
              />
            {/if}
          </div>

          <!-- Resultados -->
          <div class="space-y-3">
            {#if isSearchingQuotes}
              <div
                class="flex flex-col items-center justify-center py-20 gap-4"
              >
                <Loader2 size={40} class="animate-spin text-brand-500" />
                <p class="text-text-muted font-bold animate-pulse">
                  Buscando cotizaciones...
                </p>
              </div>
            {:else if importQuotesList.length === 0}
              <div
                class="flex flex-col items-center justify-center py-20 gap-3 text-text-muted opacity-50"
              >
                <FileText size={48} />
                <p class="font-bold">No se encontraron cotizaciones</p>
              </div>
            {:else}
              {#each importQuotesList as q}
                {@const docTasa = Number(q.tasa || 1)}
                {@const rawUsd = Number(q.total_neto) / docTasa}
                {@const formattedUsd = rawUsd.toLocaleString("de-DE", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
                {@const formattedBs = Number(q.total_neto).toLocaleString(
                  "de-DE",
                  { minimumFractionDigits: 2, maximumFractionDigits: 2 },
                )}

                <ImportItemCard
                  docType="COT"
                  docNum={q.doc_num}
                  clientName={q.cli_des || q.co_cli}
                  clientRif={q.co_cli}
                  dateEmis={new Date(q.fec_emis).toLocaleDateString("es-VE")}
                  amountUsd={formattedUsd}
                  amountBs={formattedBs}
                  branchName={q.sede_nombre}
                  onclick={() => loadQuoteIntoPedido(q.doc_num)}
                />
              {/each}
            {/if}
          </div>
        </div>
      {:else}
        <!-- Partial selection screen -->
        <div
          class="flex-1 overflow-y-auto p-6 space-y-4 no-scrollbar min-h-[300px] bg-surface-base"
        >
          {#each selectedImportQuote.renglones || [] as r}
            {@const key = String(r.rowguid_doc || r.rowguid).trim()}
            {@const isAvailable = Number(r.pendiente || 0) > 0}
            <div
              class="p-4 rounded-2xl border border-border-subtle transition-all bg-surface-soft/40 flex flex-col md:flex-row md:items-center justify-between gap-4 {isAvailable
                ? 'hover:border-brand-500/30'
                : 'opacity-60 bg-surface-strong/20'}"
            >
              <!-- Checkbox e Info del Renglón -->
              <div class="flex items-start gap-3 flex-1 min-w-0">
                {#if isAvailable}
                  <label
                    class="relative flex items-center justify-center cursor-pointer mt-1 select-none"
                  >
                    <input
                      type="checkbox"
                      bind:checked={selectedImportItems[key]}
                      class="sr-only peer"
                    />
                    <div
                      class="w-6 h-6 border-2 border-border-bold rounded-lg peer-checked:bg-brand-600 peer-checked:border-brand-600 transition-all flex items-center justify-center text-white"
                    >
                      {#if selectedImportItems[key]}
                        <Check size={14} class="stroke-[3]" />
                      {/if}
                    </div>
                  </label>
                {:else}
                  <div
                    class="w-6 h-6 rounded-lg bg-surface-strong flex items-center justify-center text-text-muted mt-1 border border-border-subtle"
                  >
                    <Plus size={14} class="rotate-45" />
                  </div>
                {/if}
                <div class="flex-1 min-w-0 ml-1">
                  <div class="flex items-center gap-2 flex-wrap">
                    <span
                      class="font-black text-text-base text-sm bg-surface-strong/60 px-2 py-0.5 rounded-lg border border-border-subtle"
                      >{r.co_art?.trim()}</span
                    >
                    {#if !isAvailable}
                      <span
                        class="text-[9px] px-2 py-0.5 rounded-full bg-red-500/10 text-red-400 font-bold uppercase border border-red-500/20"
                        >USADO</span
                      >
                    {:else}
                      <span
                        class="text-[9px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 font-bold uppercase border border-emerald-500/20"
                        >PENDIENTE</span
                      >
                    {/if}
                  </div>
                  <p
                    class="text-sm font-bold text-text-base mt-1.5 truncate leading-tight"
                  >
                    {r.art_des?.trim() ||
                      r.des_art?.trim() ||
                      "Sin descripción"}
                  </p>
                  <p class="text-[11px] text-text-muted font-semibold mt-1">
                    Pendiente: <span class="text-text-base font-bold"
                      >{Number(r.pendiente || 0)}</span
                    >
                    / Cotizado:
                    <span class="text-text-muted"
                      >{Number(r.cantidad || r.total_art || 0)}</span
                    >
                    {r.unidad?.trim() || r.co_uni?.trim()}
                  </p>
                </div>
              </div>

              <!-- Selector Numérico de Cantidad -->
              {#if isAvailable}
                <div class="flex items-center gap-2 shrink-0 justify-end">
                  <span class="text-xs font-semibold text-text-muted mr-1"
                    >Importar:</span
                  >
                  <div
                    class="flex items-center h-10 bg-surface-soft border border-border-subtle rounded-xl overflow-hidden shadow-sm transition-all focus-within:border-brand-500/50"
                  >
                    <button
                      type="button"
                      disabled={!selectedImportItems[key] ||
                        Number(importItemQuantities[key] || 0) <= getStep(r)}
                      onclick={() => {
                        const step = getStep(r);
                        importItemQuantities[key] = Math.max(
                          step,
                          Number(importItemQuantities[key] || 0) - step,
                        );
                      }}
                      class="w-8 h-full hover:bg-surface-strong active:bg-surface-base text-text-muted hover:text-text-base flex items-center justify-center font-black transition-colors disabled:opacity-30 disabled:pointer-events-none"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      disabled={!selectedImportItems[key]}
                      bind:value={importItemQuantities[key]}
                      min={getStep(r)}
                      max={Number(r.pendiente || 0)}
                      step={getStep(r)}
                      oninput={(e) => {
                        let v = parseFloat(
                          (e.currentTarget as HTMLInputElement).value,
                        );
                        if (!isNaN(v)) {
                          const maxVal = Number(r.pendiente || 0);
                          if (v > maxVal) {
                            v = maxVal;
                          }
                          importItemQuantities[key] = v;
                        }
                      }}
                      onblur={() => {
                        const step = getStep(r);
                        let val = Number(importItemQuantities[key] || 0);
                        if (isNaN(val) || val < step) {
                          val = step;
                        } else if (val > Number(r.pendiente || 0)) {
                          val = Number(r.pendiente || 0);
                        }
                        if (step === 1) {
                          val = Math.round(val);
                        } else {
                          val = Math.round(val / step) * step;
                        }
                        importItemQuantities[key] = val;
                      }}
                      class="w-14 h-full bg-transparent text-center font-bold text-sm outline-none text-text-base"
                    />
                    <button
                      type="button"
                      disabled={!selectedImportItems[key] ||
                        Number(importItemQuantities[key] || 0) >=
                          Number(r.pendiente || 0)}
                      onclick={() => {
                        const step = getStep(r);
                        importItemQuantities[key] = Math.min(
                          Number(r.pendiente || 0),
                          Number(importItemQuantities[key] || 0) + step,
                        );
                      }}
                      class="w-8 h-full hover:bg-surface-strong active:bg-surface-base text-text-muted hover:text-text-base flex items-center justify-center font-black transition-colors disabled:opacity-30 disabled:pointer-events-none"
                    >
                      +
                    </button>
                  </div>
                </div>
              {/if}
            </div>
          {:else}
            <div
              class="flex flex-col items-center justify-center py-20 gap-3 text-text-muted opacity-50 bg-surface-base"
            >
              <FileText size={48} />
              <p class="font-bold">No hay renglones en la cotización</p>
            </div>
          {/each}
        </div>

        <!-- Footer de Selección -->
        <div
          class="p-6 border-t border-border-subtle bg-surface-soft/40 flex gap-4 items-center justify-between"
        >
          <button
            type="button"
            onclick={() => (selectedImportQuote = null)}
            class="h-14 px-6 rounded-2xl bg-surface-strong hover:bg-surface-base border border-border-subtle font-bold text-sm tracking-wide transition-all active:scale-[0.97]"
          >
            Volver
          </button>
          <button
            type="button"
            onclick={confirmImportQuote}
            class="h-14 px-8 rounded-2xl bg-brand-600 hover:bg-brand-500 text-white font-bold text-sm tracking-wide transition-all active:scale-[0.97] shadow-lg shadow-brand-500/20"
          >
            Confirmar Importación
          </button>
        </div>
      {/if}

      {#if isLoadingQuoteDetail}
        <div
          class="absolute inset-0 bg-surface-base/80 backdrop-blur-[2px] flex items-center justify-center z-[110]"
          in:fade
        >
          <div class="flex flex-col items-center gap-4">
            <div class="relative">
              <Loader2 size={48} class="animate-spin text-brand-500" />
              <ShoppingCart
                size={20}
                class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-brand-400"
              />
            </div>
            <p class="font-black text-lg tracking-tight">IMPORTANDO DATOS...</p>
          </div>
        </div>
      {/if}
    </div>
  </div>
{/if}

{#if showClientSelectionModal}
  <div
    class="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
    in:fade={{ duration: 200 }}
    out:fade={{ duration: 200 }}
  >
    <div
      class="bg-surface-base w-full max-w-2xl rounded-3xl border border-border-subtle shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
      in:scale={{ duration: 300, start: 0.95 }}
    >
      <div
        class="flex items-center justify-between p-6 border-b border-border-subtle bg-surface-soft"
      >
        <div>
          <h2
            class="text-2xl font-black tracking-tight flex items-center gap-2"
          >
            <Users size={24} class="text-brand-500" />
            Múltiples Clientes Encontrados
          </h2>
          <p class="text-text-muted mt-1 text-sm">
            Seleccione el cliente correcto de la lista ({matchingClients.length}
            resultados)
          </p>
        </div>
        <button
          onclick={() => (showClientSelectionModal = false)}
          class="p-2 hover:bg-white/10 rounded-xl transition-colors text-text-muted hover:text-white"
        >
          <X size={20} />
        </button>
      </div>

      <div class="overflow-y-auto p-4 custom-scrollbar space-y-2 flex-1">
        {#each matchingClients as client}
          <button
            class="w-full text-left p-4 rounded-2xl border border-border-subtle bg-surface-soft hover:bg-surface-strong hover:border-brand-500/50 transition-all flex flex-col gap-1 group relative overflow-hidden"
            onclick={() => {
              selectedClient = client;
              rifInput = client.rif || client.co_cli;
              showRegistrationForm = false;
              showClientSelectionModal = false;
              toast.success(
                "Cliente seleccionado: " +
                  (client.descripcion || client.cli_des),
              );
            }}
          >
            <div
              class="absolute inset-0 bg-brand-500/5 opacity-0 group-hover:opacity-100 transition-opacity"
            ></div>
            <div class="relative z-10 flex items-start justify-between w-full">
              <div>
                <h3 class="font-bold text-lg">
                  {client.descripcion || client.cli_des}
                </h3>
                <div
                  class="flex items-center gap-3 mt-2 text-sm text-text-muted"
                >
                  <span class="flex items-center gap-1">
                    <User size={14} class="text-brand-400" />
                    {client.rif || client.co_cli}
                  </span>
                  {#if client.email}
                    <span class="flex items-center gap-1">
                      <Mail size={14} class="text-brand-400" />
                      {client.email}
                    </span>
                  {/if}
                </div>
              </div>
              <div
                class="h-8 w-8 rounded-full bg-brand-500/20 text-brand-400 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity -translate-x-4 group-hover:translate-x-0"
              >
                <ChevronRight size={18} />
              </div>
            </div>
          </button>
        {/each}
      </div>
    </div>
  </div>
{/if}

{#if activeTab === 1 || activeTab === 2}
  <div
    class="fixed z-[100] touch-none select-none animate-in fade-in slide-in-from-bottom-8 duration-500"
    style="bottom: {dragY}px; right: {dragX}px;"
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={onPointerUp}
    transition:fade
  >
    <div
      class="flex items-center gap-1 bg-surface-raised/95 border border-border-bold p-1.5 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.6)] backdrop-blur-xl cursor-grab active:cursor-grabbing"
    >
      <!-- Grab handle dots on the left -->
      <div class="flex flex-col gap-0.5 px-1.5 opacity-40 shrink-0">
        <div class="flex gap-0.5">
          <span class="w-1 h-1 bg-text-base rounded-full"></span>
          <span class="w-1 h-1 bg-text-base rounded-full"></span>
        </div>
        <div class="flex gap-0.5">
          <span class="w-1 h-1 bg-text-base rounded-full"></span>
          <span class="w-1 h-1 bg-text-base rounded-full"></span>
        </div>
        <div class="flex gap-0.5">
          <span class="w-1 h-1 bg-text-base rounded-full"></span>
          <span class="w-1 h-1 bg-text-base rounded-full"></span>
        </div>
      </div>

      <button
        onclick={() => toggleCurrency(true)}
        class={`h-11 px-5 rounded-xl text-xs font-black tracking-widest transition-all duration-300 flex items-center gap-2 ${
          showUSD
            ? "bg-brand-600 text-white shadow-lg shadow-brand-500/20 scale-105"
            : "text-text-muted hover:text-text-base hover:bg-white/5"
        }`}
      >
        USD
      </button>
      <button
        onclick={() => toggleCurrency(false)}
        class={`h-11 px-5 rounded-xl text-xs font-black tracking-widest transition-all duration-300 flex items-center gap-2 ${
          !showUSD
            ? "bg-brand-600 text-white shadow-lg shadow-brand-500/20 scale-105"
            : "text-text-muted hover:text-text-base hover:bg-white/5"
        }`}
      >
        BS
      </button>
    </div>
  </div>
{/if}

<ImageViewer bind:isOpen={viewerOpen} imageUrl={viewerUrl} />

<AuthorizeEditModal
  bind:open={priceAuthModal.open}
  module="sales_orders"
  branchId={selectedBranch}
  title="Autorizar Edición de Precio"
  description={priceAuthModal.item
    ? `Artículo: ${(priceAuthModal.item.co_art || priceAuthModal.item.codigo || "").trim()} · ${priceAuthModal.item.art_des || priceAuthModal.item.descripcion || ""}`
    : ""}
  fieldLabel={`Nuevo Precio Unitario (${showUSD ? "USD" : "Bs."})`}
  currencySymbol={showUSD ? "$" : "Bs."}
  initialValue={priceAuthModal.initialPrice}
  recordId={(
    priceAuthModal.item?.co_art ||
    priceAuthModal.item?.codigo ||
    ""
  ).trim()}
  currentUserEmail={($page.data as any)?.profile?.email || ""}
  onAuthorized={applyAuthorizedPrice}
/>

<style>
  /* Chrome, Safari, Edge, Opera */
  input::-webkit-outer-spin-button,
  input::-webkit-inner-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }

  /* Firefox */
  input[type="number"] {
    -moz-appearance: textfield;
  }

  .no-scrollbar::-webkit-scrollbar {
    display: none;
  }
  .no-scrollbar {
    -ms-overflow-style: none;
    scrollbar-width: none;
  }
</style>
