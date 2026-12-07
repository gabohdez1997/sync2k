<!-- src/routes/dashboard/billing/+page.svelte -->
<script lang="ts">
  import { fade, slide, scale } from "svelte/transition";
  import {
    Receipt,
    Search,
    Filter,
    Plus,
    FileText,
    ArrowRight,
    Printer,
    Trash2,
    User,
    Landmark,
    ShoppingBag,
    RefreshCw,
    CheckCircle2,
    AlertTriangle,
    X,
    ShieldAlert,
    CheckSquare,
    Square,
    Store,
    ChevronLeft,
    ChevronDown,
    Check,
    Loader2,
    Clock,
    PackageCheck,
    KeyRound,
  } from "lucide-svelte";
  import { toast } from "svelte-sonner";
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import dayjs from "dayjs";
  import ImportItemCard from "$lib/components/ui/ImportItemCard.svelte";
  import AuthorizeEditModal from "$lib/components/ui/AuthorizeEditModal.svelte";

  let { data } = $props();

  // Active Billing State
  let filterSede = $state(data.selectedBranchId || "");

  let selectedClient = $state<any>(null);
  let billingLines = $state<any[]>([]);
  let saveSuccess = $state(false);
  let generatedDocNum = $state("");
  let hkaEmittedInfo = $state<{
    numeroDocumento: string;
    numeroControl: string;
    urlConsulta?: string;
  } | null>(null);

  function parseBuyerIdentification(
    rifRaw?: string,
    fallbackCode?: string,
  ): {
    tipoIdentificacion: "V" | "J" | "G" | "E" | "P";
    numeroIdentificacion: string;
  } {
    const clean = String(rifRaw || fallbackCode || "")
      .trim()
      .toUpperCase();
    const match = clean.match(/^([VJGEP])[-_.\s]*([0-9]+)/);
    if (match) {
      return {
        tipoIdentificacion: match[1] as "V" | "J" | "G" | "E" | "P",
        numeroIdentificacion: match[2],
      };
    }
    const digits = clean.replace(/[^0-9]/g, "");
    return {
      tipoIdentificacion: "V",
      numeroIdentificacion: digits || "00000000",
    };
  }
  const uniqueOrigins = $derived.by(() => {
    const origins = new Set();
    for (const line of billingLines) {
      if (line.doc_num) {
        origins.add(line.doc_num.trim());
      }
    }
    return Array.from(origins);
  });

  const originOrderNum = $derived(uniqueOrigins.join(", "));
  const hasMultipleOrigins = $derived(uniqueOrigins.length > 1);

  const activeCoVen = $derived.by(() => {
    const firstLine = billingLines.find((l) => l.checked);
    return firstLine ? firstLine.co_ven : selectedClient?.co_ven || null;
  });

  const activeVenDes = $derived.by(() => {
    const firstLine = billingLines.find((l) => l.checked);
    return firstLine ? firstLine.ven_des : selectedClient?.ven_des || null;
  });

  let importedOrdersInfo = $state<Record<string, { descrip: string }>>({});

  // Search/Import Modal State
  let showImportModal = $state(false);
  let importSearchQuery = $state("");
  let isSearchingOrders = $state(false);
  let foundOrders = $state<any[]>([]);

  let isLoadingOrderDetail = $state(false);

  let isSavingInvoice = $state(false);
  let showUSD = $state(true);
  let activeTasa = $state(1);
  let enableIgtf = $state(false);
  let igtfMontoDivisa = $state<number | null>(null);

  // Branch Confirmation Modal State for Service items
  let showServiceSucuModal = $state(false);
  let pendingSaveResolve = $state<((value: string | null) => void) | null>(
    null,
  );

  const selectedBranchConfig = $derived(
    data.branches?.find(
      (b: any) =>
        String(b.id).toLowerCase() === String(filterSede).toLowerCase(),
    ),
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
    lineIndex: number;
    line: any;
    initialPrice: number;
  }>({
    open: false,
    lineIndex: -1,
    line: null,
    initialPrice: 0,
  });

  function openBillingPriceAuthModal(index: number) {
    const line = billingLines[index];
    if (!line) return;
    const tasa = Number(activeTasa || 1) > 0 ? Number(activeTasa || 1) : 1;
    const currentVal = showUSD
      ? Number(line.precio || 0)
      : Number(line.precio || 0) * tasa;
    priceAuthModal = {
      open: true,
      lineIndex: index,
      line,
      initialPrice: Math.round(currentVal * 100) / 100,
    };
  }

  function applyAuthorizedBillingPrice(
    newVal: number,
    authorizer: { email: string; full_name: string },
  ) {
    const idx = priceAuthModal.lineIndex;
    const line = billingLines[idx];
    if (!line) return;
    const tasa = Number(activeTasa || 1) > 0 ? Number(activeTasa || 1) : 1;
    const usdVal = showUSD ? newVal : newVal / tasa;
    billingLines[idx] = {
      ...line,
      precio: Math.round(usdVal * 10000) / 10000,
      is_custom_price: true,
      authorized_by: authorizer.full_name || authorizer.email,
    };
  }

  const profitBranchCodes = $derived.by(() => {
    if (!selectedBranchConfig?.profit_branch_codes) return [];
    let codes = selectedBranchConfig.profit_branch_codes;
    if (typeof codes === "string") {
      try {
        codes = JSON.parse(codes);
      } catch (e) {
        return [];
      }
    }
    return Array.isArray(codes) ? codes : [];
  });

  const defaultBranchCode = $derived.by(() => {
    const found = profitBranchCodes.find(
      (c: any) =>
        c.is_default === true ||
        String(c.is_default) === "true" ||
        c.default === true,
    );
    return found ? found.code : "";
  });

  const nonDefaultBranchCode = $derived.by(() => {
    const found = profitBranchCodes.find(
      (c: any) =>
        c.is_default === false ||
        String(c.is_default) === "false" ||
        !c.is_default,
    );
    return found ? found.code : "";
  });

  async function askServiceSucuConfirmation(): Promise<string | null> {
    return new Promise((resolve) => {
      showServiceSucuModal = true;
      pendingSaveResolve = resolve;
    });
  }

  $effect(() => {
    console.log("🏢 [BILLING] filterSede:", filterSede);
    console.log("🏢 [BILLING] selectedBranchConfig:", selectedBranchConfig);
    console.log("🏢 [BILLING] defaultBranchCode:", defaultBranchCode);
    console.log("🏢 [BILLING] nonDefaultBranchCode:", nonDefaultBranchCode);
  });

  function toggleCurrency(val: boolean) {
    showUSD = val;
  }

  const activeTotals = $derived.by(() => {
    const multiplier = showUSD ? 1 : activeTasa;
    const symbol = showUSD ? "$" : "Bs";

    return {
      symbol,
      subtotal: invoiceTotals.subtotal * multiplier,
      tax: invoiceTotals.tax * multiplier,
      retencion: invoiceTotals.retencion * multiplier,
      porc_esp: invoiceTotals.porc_esp,
      totalFactura: invoiceTotals.totalFactura * multiplier,
      igtfUsd: invoiceTotals.igtfUsd * multiplier,
      total: invoiceTotals.total * multiplier,
    };
  });

  const EXEMPT_TAX_CODES = ["0", "4", "5", "6", "7"];
  function isLineExempt(line: any): boolean {
    const ti = String(line?.tipo_imp ?? "").trim();
    return EXEMPT_TAX_CODES.includes(ti) || Number(line?.porc_imp ?? 16) === 0;
  }
  function isServiceLine(line: any): boolean {
    const t = String(line?.tipo_art || line?.tipo || "")
      .trim()
      .toUpperCase();
    return t === "S";
  }

  // Totals calculations based on active lines
  const invoiceTotals = $derived.by(() => {
    let subtotal = 0;
    let tax = 0;
    for (const line of billingLines) {
      if (line.checked) {
        const qty = Number(line.cantidad || 0);
        const price = Number(line.precio || 0);
        const pImp = isLineExempt(line) ? 0 : Number(line.porc_imp) || 16;

        const lineTotal = qty * price;
        const lineTax = (lineTotal * pImp) / 100;

        subtotal += lineTotal;
        tax += lineTax;
      }
    }
    const porcEsp = selectedClient?.porc_esp
      ? Number(selectedClient.porc_esp)
      : 0;
    const retencion = tax * (porcEsp / 100);
    const totalFactura = subtotal + tax;

    const currentIgtfUsd =
      enableIgtf && Number(igtfMontoDivisa || 0) > 0
        ? Number(igtfMontoDivisa) * 0.03
        : 0;
    const total = totalFactura - retencion + currentIgtfUsd;

    return {
      subtotal,
      tax,
      retencion,
      porc_esp: porcEsp,
      totalFactura,
      total,
      igtfUsd: currentIgtfUsd,
    };
  });

  function handleBranchChange() {
    const params = new URLSearchParams($page.url.searchParams);
    if (filterSede) params.set("branch_id", filterSede);
    else params.delete("branch_id");
    goto(`?${params.toString()}`);
  }

  // --- SEARCH ORDERS FLOW ---
  async function openImportModal() {
    if (!filterSede) {
      toast.error("Seleccione una sucursal primero");
      return;
    }
    showImportModal = true;
    importSearchQuery = "";
    isSearchingOrders = true;
    foundOrders = [];

    try {
      const response = await fetch(
        `/api/agent/orders?branch_id=${filterSede}&search=`,
      );
      const result = await response.json();

      if (result.success) {
        foundOrders = result.data || [];
      } else {
        toast.error(result.message || "Error al buscar pedidos.");
      }
    } catch (err: any) {
      toast.error("Error de red: " + err.message);
    } finally {
      isSearchingOrders = false;
    }
  }

  async function searchOrders() {
    if (!filterSede) {
      toast.error("Selecciona una sucursal primero");
      return;
    }
    isSearchingOrders = true;
    foundOrders = [];

    try {
      const response = await fetch(
        `/api/agent/orders?branch_id=${filterSede}&search=${encodeURIComponent(importSearchQuery)}`,
      );
      const result = await response.json();

      if (result.success) {
        foundOrders = result.data || [];
        if (foundOrders.length === 0) {
          toast.warning("No se encontraron pedidos con esos criterios.");
        }
      } else {
        toast.error(result.message || "Error al buscar pedidos.");
      }
    } catch (err: any) {
      toast.error("Error de red: " + err.message);
    } finally {
      isSearchingOrders = false;
    }
  }

  async function loadOrderDetailAndImport(order: any) {
    isLoadingOrderDetail = true;

    try {
      const response = await fetch(
        `/api/agent/orders/${order.doc_num}?branch_id=${filterSede}`,
      );
      const result = await response.json();

      if (result.success && result.data && result.data.length > 0) {
        const orderDetails = result.data[0];

        // Evitar importar el mismo pedido más de una vez
        const orderDocNum = orderDetails.doc_num.trim();
        if (uniqueOrigins.includes(orderDocNum)) {
          toast.error(`El pedido ${orderDocNum} ya se encuentra cargado.`);
          showImportModal = false;
          importSearchQuery = "";
          foundOrders = [];
          return;
        }

        const lines = orderDetails.renglones || [];
        const docTasa = Number(orderDetails.tasa || 1);
        const tasa =
          docTasa > 1 ? docTasa : Number(orderDetails.tasa_actual || 1);

        // Detectar pedidos editados en Profit Desktop cuya cabecera quedó en BS pero los renglones en USD sin prec_vta_om
        const headerBruto = Number(orderDetails.total_bruto || 0);
        const sumRengNeto = lines.reduce(
          (acc: number, l: any) => acc + Number(l.total_renglon || 0),
          0,
        );
        const allMissingOm =
          lines.length > 0 &&
          lines.every((l: any) => !(Number(l.prec_vta_om || 0) > 0));
        const linesStoredInUsd =
          tasa > 10 &&
          headerBruto > 0 &&
          allMissingOm &&
          sumRengNeto > 0 &&
          Math.abs(headerBruto / sumRengNeto - tasa) / tasa < 0.05;

        const newLines = lines
          .filter((l: any) => Number(l.pendiente ?? l.cantidad) > 0)
          .map((l: any) => {
            const itemQty = Number(l.pendiente ?? l.cantidad);
            const docUsdPrice =
              Number(l.prec_vta_om || 0) > 0
                ? Number(l.prec_vta_om)
                : linesStoredInUsd
                  ? Number(l.precio || 0)
                  : Number(l.precio || 0) / tasa;
            const rawComment = String(l.comentario || "").trim();
            const hasAuthTag = rawComment.toUpperCase().startsWith("PRECIO_AUT:");
            const authBy = hasAuthTag
              ? rawComment.replace(/^PRECIO_AUT:/i, "").trim() || "Autorizado"
              : "";
            const latestCatalogUsd = Number(l.precio_actual_om || 0);
            const usdPrice = hasAuthTag
              ? docUsdPrice
              : latestCatalogUsd > 0
                ? latestCatalogUsd
                : docUsdPrice;
            const normTipoImp =
              String(l.tipo_imp || l.art_tipo_imp || "1").trim() || "1";
            const normPorcImp = EXEMPT_TAX_CODES.includes(normTipoImp)
              ? 0
              : Number(l.porc_imp ?? 16);
            return {
              ...l,
              tipo_art: String(l.tipo_art || l.tipo || "V")
                .trim()
                .toUpperCase(),
              tipo_imp: normTipoImp,
              porc_imp: normPorcImp,
              doc_num: orderDetails.doc_num,
              cantidad: itemQty,
              precio: usdPrice,
              checked: true,
              co_ven: orderDetails.co_ven,
              ven_des: orderDetails.ven_des,
              is_custom_price: hasAuthTag,
              authorized_by: authBy || null,
            };
          });

        if (newLines.length === 0) {
          toast.error("El pedido no tiene artículos pendientes por facturar.");
          return;
        }

        // Check if there is already an order loaded
        if (
          selectedClient &&
          selectedClient.co_cli.trim() !== orderDetails.co_cli.trim()
        ) {
          // Different client: Replace everything
          selectedClient = {
            co_cli: orderDetails.co_cli,
            cli_des: orderDetails.cli_des,
            rif: orderDetails.rif,
            direc1: orderDetails.direc1,
            telefonos: orderDetails.telefonos,
            email: orderDetails.email,
            co_cond: orderDetails.co_cond,
            co_ven: orderDetails.co_ven,
            ven_des: orderDetails.ven_des,
            porc_esp: Number(orderDetails.porc_esp) || 0,
            contribu_e: orderDetails.contribu_e,
            contribuyente: !!orderDetails.contribu_e,
          };
          const orderDesc =
            (orderDetails.descrip || "").trim() ||
            (orderDetails.comentario || "").trim() ||
            "Sin descripción";

          billingLines = newLines;
          activeTasa = tasa;
          importedOrdersInfo = {
            [orderDetails.doc_num.trim()]: {
              descrip: orderDesc,
            },
          };
          toast.success(
            `Pedido ${orderDetails.doc_num} importado (sustituyó pedido anterior por cambio de cliente)`,
          );
        } else {
          // Same client or first import
          if (!selectedClient) {
            selectedClient = {
              co_cli: orderDetails.co_cli,
              cli_des: orderDetails.cli_des,
              rif: orderDetails.rif,
              direc1: orderDetails.direc1,
              telefonos: orderDetails.telefonos,
              email: orderDetails.email,
              co_cond: orderDetails.co_cond,
              co_ven: orderDetails.co_ven,
              ven_des: orderDetails.ven_des,
              porc_esp: Number(orderDetails.porc_esp) || 0,
              contribu_e: orderDetails.contribu_e,
              contribuyente: !!orderDetails.contribu_e,
            };
            activeTasa = tasa;
            billingLines = newLines;
            const orderDesc =
              (orderDetails.descrip || "").trim() ||
              (orderDetails.comentario || "").trim() ||
              "Sin descripción";
            importedOrdersInfo = {
              [orderDetails.doc_num.trim()]: {
                descrip: orderDesc,
              },
            };
            toast.success(
              `Pedido ${orderDetails.doc_num} importado (${newLines.length} artículos)`,
            );
          } else {
            // Append lines
            billingLines = [...billingLines, ...newLines];
            const orderDesc =
              (orderDetails.descrip || "").trim() ||
              (orderDetails.comentario || "").trim() ||
              "Sin descripción";
            importedOrdersInfo = {
              ...importedOrdersInfo,
              [orderDetails.doc_num.trim()]: {
                descrip: orderDesc,
              },
            };
            toast.success(
              `Pedido ${orderDetails.doc_num} agregado (${newLines.length} artículos)`,
            );
          }
        }

        showImportModal = false;
        importSearchQuery = "";
        foundOrders = [];
      } else {
        toast.error(
          result.message || "No se pudo cargar el detalle del pedido.",
        );
      }
    } catch (err: any) {
      toast.error("Error al cargar e importar el pedido: " + err.message);
    } finally {
      isLoadingOrderDetail = false;
    }
  }

  // --- BILLING SCREEN ACTIONS ---
  function toggleBillingLine(index: number) {
    billingLines[index].checked = !billingLines[index].checked;
  }

  function removeBillingLine(index: number) {
    billingLines = billingLines.filter((_, idx) => idx !== index);
    if (billingLines.length === 0) {
      selectedClient = null;
      activeTasa = 1;
      importedOrdersInfo = {};
    }
  }

  function removeOrder(docNum: string) {
    billingLines = billingLines.filter(
      (l) => l.doc_num?.trim() !== docNum.trim(),
    );

    // Eliminar descripción de cache
    const cleanDoc = docNum.trim();
    const newInfo = { ...importedOrdersInfo };
    delete newInfo[cleanDoc];
    importedOrdersInfo = newInfo;

    if (billingLines.length === 0) {
      selectedClient = null;
      activeTasa = 1;
      importedOrdersInfo = {};
    }
  }

  function clearBillingForm() {
    selectedClient = null;
    billingLines = [];
    activeTasa = 1;
    importedOrdersInfo = {};
    enableIgtf = false;
    igtfMontoDivisa = null;
    hkaEmittedInfo = null;
    toast.success("Factura descartada");
  }

  // Modal de Previsualización y Envío a Impresoras
  let showPreviewModal = $state(false);
  let isPrintingNote = $state(false);
  let previewFormat = $state<"thermal" | "matrix">("thermal");
  let selectedPrinterId = $state<string>("");
  let previewDocData = $state<any>(null);

  // Impresoras activas para la sede actual (filterSede)
  const branchPrinters = $derived.by(() => {
    return (data.printers || []).filter(
      (p: any) => String(p.branch_id) === String(filterSede) && p.is_active,
    );
  });

  // Impresora fiscal activa disponible en la sede actual
  const fiscalPrinter = $derived.by(() => {
    return branchPrinters.find((p: any) => {
      const subs = (p.sublines || []).map((s: any) =>
        String(s).trim().toUpperCase(),
      );
      return (
        subs.includes("TYPE:FISCAL") ||
        subs.includes("DOC:FACTURA_FISCAL") ||
        String(p.port || "") === "8088"
      );
    });
  });

  // Impresora térmica para emisión de Nota de Entrega (Factura sin IVA)
  const thermalNotePrinter = $derived.by(() => {
    return (
      branchPrinters.find((p: any) => {
        const subs = (p.sublines || []).map((s: any) =>
          String(s).trim().toUpperCase(),
        );
        const isThermal =
          subs.includes("TYPE:THERMAL") || String(p.port || "") === "9100";
        const isNote = subs.includes("DOC:NOTA_ENTREGA");
        return isThermal && isNote;
      }) ||
      branchPrinters.find((p: any) => {
        const subs = (p.sublines || []).map((s: any) =>
          String(s).trim().toUpperCase(),
        );
        const isNote = subs.includes("DOC:NOTA_ENTREGA");
        const isNotOther =
          !subs.includes("TYPE:MATRIX_NETWORK") &&
          !subs.includes("TYPE:FISCAL") &&
          String(p.port || "") !== "445" &&
          String(p.port || "") !== "8088";
        return isNote && isNotOther;
      }) ||
      branchPrinters.find((p: any) => {
        const subs = (p.sublines || []).map((s: any) =>
          String(s).trim().toUpperCase(),
        );
        const isThermal =
          subs.includes("TYPE:THERMAL") || String(p.port || "") === "9100";
        const isExcluded =
          subs.includes("DOC:PRE_DESPACHO") ||
          subs.includes("DOC:FACTURA_FISCAL") ||
          subs.includes("TYPE:MATRIX_NETWORK") ||
          subs.includes("TYPE:FISCAL");
        return isThermal && !isExcluded;
      })
    );
  });

  // Impresoras térmicas de pre-despacho para almacén
  const preDespachoPrinters = $derived.by(() => {
    return branchPrinters.filter((p: any) => {
      const subs = (p.sublines || []).map((s: any) =>
        String(s).trim().toUpperCase(),
      );
      const isThermal =
        subs.includes("TYPE:THERMAL") ||
        (!subs.some((s: string) => s.startsWith("TYPE:")) &&
          String(p.port || "") === "9100");
      const isPreDespacho =
        subs.includes("DOC:PRE_DESPACHO") ||
        (!subs.some((s: string) => s.startsWith("DOC:")) &&
          !subs.some(
            (s: string) => s.includes("NOTA_ENTREGA") || s.includes("FISCAL"),
          ));
      const isExcluded =
        subs.includes("DOC:NOTA_ENTREGA") ||
        subs.includes("DOC:FACTURA_FISCAL") ||
        subs.includes("TYPE:MATRIX_NETWORK") ||
        subs.includes("TYPE:FISCAL");

      return isThermal && isPreDespacho && !isExcluded;
    });
  });

  function openPreviewModal() {
    const activeLines = billingLines.filter((l) => l.checked);
    if (activeLines.length === 0) {
      toast.error(
        "Debes tener al menos un artículo seleccionado para previsualizar.",
      );
      return;
    }
    if (!selectedClient) {
      toast.error("Debe seleccionar un cliente antes de continuar.");
      return;
    }

    const branchObj = data.branches?.find(
      (b: any) => String(b.id) === String(filterSede),
    );
    const isParaparal = branchObj?.name?.toLowerCase().includes("paraparal");
    const branchPrefix = isParaparal ? "G4" : "G3";

    let rawDoc = originOrderNum || "9";
    let formattedDocNum = rawDoc;
    if (!rawDoc.toUpperCase().startsWith("G")) {
      const numOnly = rawDoc.replace(/\D/g, "") || "9";
      formattedDocNum = `${branchPrefix}${numOnly.padStart(8, "0")}`;
    }

    let branchAddr = branchObj?.address;
    if (!branchAddr) {
      if (isParaparal) {
        branchAddr =
          "CTRA NACIONAL LOS GUAYOS-GUACARA CRUCE CON CALLE 940-A Y CALLE PARAPARAL LOCAL GALPON NRO 20-21 SECTOR LOS GUAYOS LOS GUAYOS CARABOBO;";
      } else {
        branchAddr =
          "Av. 92 Pedro melean (via La Isabelica), Valencia, Carabobo";
      }
    }

    const multiplier = showUSD ? 1 : Number(activeTasa || 1);
    const totalBruto = activeLines.reduce(
      (sum, l) => sum + Number(l.cantidad) * (Number(l.precio) * multiplier),
      0,
    );
    const montoImp = activeLines.reduce((sum, l) => {
      const isExento = isLineExempt(l);
      return (
        sum +
        (isExento
          ? 0
          : Number(l.cantidad) *
            (Number(l.precio) * multiplier) *
            (Number(l.porc_imp || 16) / 100))
      );
    }, 0);
    const totalNeto = totalBruto + montoImp;

    previewDocData = {
      doc_num: formattedDocNum,
      pedido_num: originOrderNum || "0000015724",
      fecha: dayjs().format("DD/MM/YYYY"),
      fecha_hora: dayjs().format("DD/MM/YYYY hh:mm A"),
      fecha_emision: dayjs().format("DD/MM/YYYY"),
      branch_id: filterSede,
      branch_name:
        branchObj?.business_name ||
        branchObj?.name ||
        "inversiones Galpe 2021 C.A.",
      branch_rif: branchObj?.rif || "J-401750354",
      branch_desc:
        branchObj?.name || (isParaparal ? "Paraparal" : "Boca de Rio"),
      branch_address: branchAddr,
      cli_des: selectedClient.cli_des,
      rif: selectedClient.rif,
      telefonos: selectedClient.telefonos || "---",
      direc1: selectedClient.direc1 || "---",
      dir_entrega:
        selectedClient.dir_ent || selectedClient.direc1 || "CARABOBO",
      transporte: "INTERNO",
      vendedor: activeVenDes || activeCoVen || "FRANKLIN GONZALEZ",
      cajero:
        data.userProfile?.full_name ||
        data.userProfile?.name ||
        "DARIANNA GUEVARA",
      co_cond: selectedClient.co_cond || "CONTADO",
      cond_des: selectedClient.cond_des || "CONTADO",
      renglones: activeLines.map((l: any) => {
        const itemPrice = Number(l.precio) * multiplier;
        return {
          co_art: l.co_art,
          art_des: l.art_des,
          cantidad: Number(l.cantidad),
          co_uni: l.co_uni || "UND",
          precio: itemPrice,
          total: Number(l.cantidad) * itemPrice,
          porc_imp: Number(l.porc_imp),
          tipo_imp: l.tipo_imp,
          co_subl: l.co_subl,
          co_lin: l.co_lin,
        };
      }),
      total_bruto: totalBruto,
      monto_imp: montoImp,
      total_neto: totalNeto,
      is_usd: showUSD,
      tasa: activeTasa,
      is_fiscal: montoImp > 0,
      comentario: originOrderNum ? `ORIGEN: PEDIDO N° ${originOrderNum}` : "",
    };

    showPreviewModal = true;
  }

  async function saveAndPrintSimulatedInvoice() {
    const activeLines = billingLines.filter((l) => l.checked);
    if (activeLines.length === 0) {
      toast.error(
        "Debes tener al menos un artículo seleccionado para facturar.",
      );
      return;
    }
    if (!selectedClient) {
      toast.error("Debe seleccionar un cliente antes de continuar.");
      return;
    }

    // --- CHECK SINGLE SERVICE FORCE BRANCH ---
    let forceSucu: string | null = null;
    const isSingleService =
      activeLines.length === 1 && isServiceLine(activeLines[0]);

    if (isSingleService) {
      const choice = await askServiceSucuConfirmation();
      if (choice === null) {
        // User cancelled the operation
        return;
      }
      forceSucu = choice;
    }

    isSavingInvoice = true;
    hkaEmittedInfo = null;

    const tasa = activeTasa;

    // Construir la factura en USD según requerimiento
    const invoiceData = {
      co_cli: selectedClient.co_cli,
      co_ven: activeCoVen,
      co_cond: selectedClient.co_cond,
      descrip: `FACTURA WEB - PEDIDO: ${originOrderNum}`,
      comentario: `Importado de pedidos: ${originOrderNum}`,
      tasa: tasa,
      igtf_monto_divisa: enableIgtf ? Number(igtfMontoDivisa || 0) : 0,
      force_sucu: forceSucu,
      renglones: activeLines.map((line: any) => ({
        co_art: line.co_art,
        art_des: line.art_des,
        cantidad: Number(line.cantidad),
        co_uni: line.co_uni,
        co_alma: line.co_alma,
        co_precio: line.co_precio,
        precio: Number(line.precio), // precio ya está en USD en el estado de Svelte
        porc_imp: Number(line.porc_imp),
        tipo_imp: line.tipo_imp || "1",
        tipo_doc: "PCLI",
        num_doc: line.doc_num,
        rowguid_doc: line.rowguid,
        co_subl: line.co_subl,
        co_lin: line.co_lin,
        comentario: line.is_custom_price
          ? `PRECIO_AUT:${line.authorized_by || "Autorizado"}`
          : "",
      })),
    };

    try {
      // 1. Guardar factura real en la base de datos SQL
      const saveResponse = await fetch(`/api/agent/facturas`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branch_id: filterSede,
          invoice: invoiceData,
        }),
      });
      const saveResult = await saveResponse.json();

      if (!saveResult.success) {
        throw new Error(
          saveResult.message ||
            "Error al guardar la factura en la base de datos.",
        );
      }

      const realDocNum = saveResult.doc_num || saveResult.results?.[0]?.doc_num;
      if (!realDocNum) {
        throw new Error(
          "No se recibió el número de documento correlativo generado.",
        );
      }

      toast.success(
        `Factura Nro. ${realDocNum} guardada exitosamente en la base de datos.`,
      );

      const resolvedRengs =
        saveResult.resolved_renglones ||
        saveResult.results?.[0]?.resolved_renglones;
      const finalActiveLines =
        Array.isArray(resolvedRengs) &&
        resolvedRengs.length === activeLines.length
          ? activeLines.map((line: any, idx: number) => {
              const resolvedUsd = Number(resolvedRengs[idx]?.precio_usd || 0);
              return resolvedUsd > 0 ? { ...line, precio: resolvedUsd } : line;
            })
          : activeLines;
      const finalInvoiceData = {
        ...invoiceData,
        renglones: finalActiveLines.map((line: any, idx: number) => ({
          ...invoiceData.renglones[idx],
          precio: Number(line.precio),
        })),
      };

      const multiplier = showUSD ? 1 : Number(activeTasa || 1);
      const totalBruto = finalActiveLines.reduce(
        (sum, l) => sum + Number(l.cantidad) * (Number(l.precio) * multiplier),
        0,
      );
      const montoImp = finalActiveLines.reduce((sum, l) => {
        const isExento = isLineExempt(l);
        return (
          sum +
          (isExento
            ? 0
            : Number(l.cantidad) *
              (Number(l.precio) * multiplier) *
              (Number(l.porc_imp || 16) / 100))
        );
      }, 0);
      const totalNeto = totalBruto + montoImp;

      // DETERMINAR SI LA FACTURA ES FISCAL (IVA > 0 o forzada como fiscal)
      const isFiscalInvoice =
        montoImp > 0 ||
        (forceSucu !== null &&
          defaultBranchCode !== null &&
          forceSucu === defaultBranchCode);
      const clientCondForHka = String(selectedClient?.co_cond || "")
        .trim()
        .toUpperCase();
      const isContadoForHka =
        clientCondForHka === "01" || clientCondForHka === "CONTADO";

      if (isFiscalInvoice) {
        // =========================================================================
        // === FACTURA FISCAL ===
        // Se manda a The Factory HKA (si está activa) y/o por la impresora fiscal
        // disponible en la sede (no enviar a Nota de Entrega).
        // =========================================================================
        if (data.hkaActive) {
          toast.info("Emitiendo Factura Electrónica en The Factory HKA...");
          try {
            const buyerId = parseBuyerIdentification(
              selectedClient.rif,
              selectedClient.co_cli,
            );
            const rateBs = Number(activeTasa || 1);
            const hkaItems = finalActiveLines.map((line: any) => {
              const isExento = isLineExempt(line);
              return {
                codigo: (line.co_art || "ART").trim(),
                descripcion: (line.art_des || "ARTICULO").trim(),
                cantidad: Number(line.cantidad || 1),
                precioUnitario: Number(
                  (Number(line.precio || 0) * rateBs).toFixed(2),
                ),
                tasaIVA: isExento ? 0 : Number(line.porc_imp || 16),
                codigoImpuesto: (isExento ? "E" : "G") as "E" | "G",
                unidadMedida: (line.co_uni || "UND").trim(),
              };
            });

            const hkaRes = await fetch("/api/integrations/hka/emit", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                require_active: true,
                profit_doc_num: String(realDocNum).trim(),
                branch_id: filterSede,
                monto_usd: Number(invoiceTotals.totalFactura || 0),
                input: {
                  tipoDocumento: "01",
                  comprador: {
                    tipoIdentificacion: buyerId.tipoIdentificacion,
                    numeroIdentificacion: buyerId.numeroIdentificacion,
                    razonSocial:
                      selectedClient.cli_des || selectedClient.co_cli,
                    direccion:
                      selectedClient.direc1 || "VALENCIA, EDO. CARABOBO",
                    telefono: selectedClient.telefonos || "",
                    correo: selectedClient.email || "",
                  },
                  items: hkaItems,
                  moneda: "VES",
                  tipoDePago: isContadoForHka ? "01" : "02",
                  formaDePagoDescripcion: isContadoForHka
                    ? "CONTADO"
                    : "CREDITO",
                  observacion: invoiceData.descrip,
                },
              }),
            });

            const hkaJson = await hkaRes.json();
            if (hkaJson.success && hkaJson.hkaResult) {
              hkaEmittedInfo = {
                numeroDocumento: hkaJson.hkaResult.numeroDocumento,
                numeroControl: hkaJson.hkaResult.numeroControl,
                urlConsulta: hkaJson.hkaResult.urlConsulta,
              };
              toast.success(
                `Factura Electrónica HKA #${hkaEmittedInfo.numeroDocumento} emitida (Control: ${hkaEmittedInfo.numeroControl}).`,
              );
            } else if (!hkaJson.skipped) {
              toast.warning(
                `Factura guardada en Profit (#${realDocNum}), pero The Factory HKA reportó: ${hkaJson.message || "Error al emitir"}`,
              );
            }
          } catch (hkaErr: any) {
            console.error("Error al emitir factura en HKA:", hkaErr);
            toast.warning(
              `Factura guardada en Profit (#${realDocNum}), pero no se pudo conectar con The Factory HKA: ${hkaErr.message}`,
            );
          }
        }

        if (fiscalPrinter) {
          toast.info(
            `Imprimiendo Factura Fiscal en [${fiscalPrinter.name}]...`,
          );
          try {
            const fiscalRes = await fetch("/api/agent/printers/print-fiscal", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                branch_id: filterSede,
                printer_id: fiscalPrinter.id,
                invoice: {
                  ...finalInvoiceData,
                  doc_num: realDocNum,
                  invoice_num: realDocNum,
                  cli_des: selectedClient.cli_des,
                  rif: selectedClient.rif,
                  direc1: selectedClient.direc1,
                  telefonos: selectedClient.telefonos,
                  vendedor: activeVenDes || activeCoVen || "---",
                  total_bruto: totalBruto,
                  monto_imp: montoImp,
                  total_neto: totalNeto,
                  tasa: activeTasa,
                },
              }),
            });
            const fiscalResult = await fiscalRes.json();
            if (fiscalResult.success) {
              toast.success(
                fiscalResult.message ||
                  `Factura fiscal impresa en [${fiscalPrinter.name}].`,
              );
            } else {
              toast.warning(
                `Factura guardada, pero ocurrió un aviso en impresora fiscal: ${fiscalResult.message}`,
              );
            }
          } catch (fiscalErr: any) {
            console.error("Error al imprimir en impresora fiscal:", fiscalErr);
            toast.warning(
              `Factura guardada pero no se pudo conectar con la impresora fiscal: ${fiscalErr.message}`,
            );
          }
        } else if (!data.hkaActive) {
          toast.warning(
            "Factura fiscal registrada, pero no hay impresora fiscal activa configurada en esta sede.",
          );
        }
      } else {
        // =========================================================================
        // === NOTA DE ENTREGA (FACTURA SIN IVA) ===
        // Emisión por impresora térmica de Notas de Entrega y tickets de pre-despacho
        // =========================================================================
        // 2. Imprimir Nota de Entrega en formato térmico 80mm si hay impresora térmica activa
        if (thermalNotePrinter) {
          toast.info(
            `Imprimiendo Nota de Entrega en ${thermalNotePrinter.name}...`,
          );
          try {
            const branchObj = data.branches?.find(
              (b: any) => String(b.id) === String(filterSede),
            );
            const isParaparal = branchObj?.name
              ?.toLowerCase()
              .includes("paraparal");
            const branchPrefix = isParaparal ? "G4" : "G3";

            let formattedDocNum = String(realDocNum || "").trim();
            if (
              formattedDocNum &&
              !formattedDocNum.toUpperCase().startsWith("G")
            ) {
              const numOnly =
                formattedDocNum.replace(/\D/g, "") || formattedDocNum;
              formattedDocNum = `${branchPrefix}${numOnly.padStart(8, "0")}`;
            }

            let branchAddr = branchObj?.address;
            if (!branchAddr) {
              if (isParaparal) {
                branchAddr =
                  "CTRA NACIONAL LOS GUAYOS-GUACARA CRUCE CON CALLE 940-A Y CALLE PARAPARAL LOCAL GALPON NRO 20-21 SECTOR LOS GUAYOS LOS GUAYOS CARABOBO;";
              } else {
                branchAddr =
                  "Av. 92 Pedro melean (via La Isabelica), Valencia, Carabobo";
              }
            }

            const noteDocData = {
              doc_num: formattedDocNum,
              factura_num: realDocNum,
              pedido_num: originOrderNum || realDocNum,
              fecha: dayjs().format("DD/MM/YYYY"),
              fecha_hora: dayjs().format("DD/MM/YYYY hh:mm A"),
              fecha_emision: dayjs().format("DD/MM/YYYY"),
              branch_id: filterSede,
              branch_name:
                branchObj?.business_name ||
                branchObj?.name ||
                "inversiones Galpe 2021 C.A.",
              branch_rif: branchObj?.rif || "J-401750354",
              branch_desc:
                branchObj?.name || (isParaparal ? "Paraparal" : "Boca de Rio"),
              branch_address: branchAddr,
              cli_des: selectedClient.cli_des,
              rif: selectedClient.rif,
              telefonos: selectedClient.telefonos || "---",
              direc1: selectedClient.direc1 || "---",
              dir_entrega:
                selectedClient.dir_ent || selectedClient.direc1 || "CARABOBO",
              transporte: "INTERNO",
              vendedor: activeVenDes || activeCoVen || "---",
              cajero:
                data.userProfile?.full_name || data.userProfile?.name || "---",
              co_cond: selectedClient.co_cond || "CONTADO",
              cond_des: selectedClient.cond_des || "CONTADO",
              renglones: finalActiveLines.map((l: any) => {
                const itemPrice = Number(l.precio) * multiplier;
                return {
                  co_art: l.co_art,
                  art_des: l.art_des,
                  cantidad: Number(l.cantidad),
                  co_uni: l.co_uni || "UND",
                  precio: itemPrice,
                  total: Number(l.cantidad) * itemPrice,
                  porc_imp: Number(l.porc_imp),
                  tipo_imp: l.tipo_imp,
                };
              }),
              total_bruto: totalBruto,
              monto_imp: montoImp,
              total_neto: totalNeto,
              is_usd: showUSD,
              tasa: activeTasa,
              comentario: originOrderNum
                ? `ORIGEN: PEDIDO N° ${originOrderNum}`
                : "",
            };

            const noteRes = await fetch("/api/agent/printers/print-note", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                branch_id: filterSede,
                format: "thermal",
                printer_id: thermalNotePrinter.id,
                doc: noteDocData,
              }),
            });
            const noteResult = await noteRes.json();
            if (noteResult.success) {
              toast.success(
                noteResult.message ||
                  `Nota de Entrega impresa en [${thermalNotePrinter.name}].`,
              );
            } else {
              toast.warning(
                `La factura se guardó pero falló la Nota de Entrega: ${noteResult.message}`,
              );
            }
          } catch (noteErr: any) {
            console.error("Error al imprimir Nota de Entrega:", noteErr);
            toast.warning(
              `La factura se guardó pero ocurrió un error en Nota de Entrega: ${noteErr.message}`,
            );
          }
        } else {
          toast.info(
            "No hay impresora térmica configurada para Notas de Entrega en esta sede.",
          );
        }
      }

      // =========================================================================
      // 2. IMPRESIÓN DE PRE-DESPACHO DE ALMACÉN:
      // Se debe enviar SIEMPRE (tanto para facturas fiscales como para notas de entrega),
      // para que el personal de almacén/patio prepare y despache los artículos.
      // =========================================================================
      if (preDespachoPrinters.length > 0) {
        toast.info("Enviando ticket de predespacho a almacén...");
        try {
          const printResponse = await fetch(`/api/agent/billing/print`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              branch_id: filterSede,
              invoice: {
                ...finalInvoiceData,
                invoice_num: realDocNum, // Usado para imprimir origen FACTURA Nro. XXX
                doc_num: realDocNum, // Usado para el código grande al pie del ticket
                cli_des: selectedClient.cli_des,
                rif: selectedClient.rif,
                telefonos: selectedClient.telefonos,
                direc1: selectedClient.direc1,
                vendedor: activeVenDes || activeCoVen || "---",
              },
            }),
          });
          const printResult = await printResponse.json();
          if (printResult.success) {
            toast.success(
              printResult.message || "Ticket de predespacho enviado.",
            );
          } else {
            toast.warning(`Pre-despacho no impreso: ${printResult.message}`);
          }
        } catch (printErr: any) {
          console.error("Error al imprimir ticket:", printErr);
          toast.warning(
            `La factura se guardó pero ocurrió un error al imprimir pre-despacho: ${printErr.message}`,
          );
        }
      }

      const clientCond = String(selectedClient?.co_cond || "")
        .trim()
        .toUpperCase();
      const isContado = clientCond === "01" || clientCond === "CONTADO";

      if (isContado) {
        // Reset billing form en caso de éxito
        selectedClient = null;
        billingLines = [];
        activeTasa = 1;
        importedOrdersInfo = {};
        enableIgtf = false;
        igtfMontoDivisa = null;

        // Redirigir al creador de Cobros precargando la factura generada
        goto(
          `/dashboard/cash/payments?branch_id=${filterSede}&import_invoice=${realDocNum}`,
        );
      } else {
        // Factura a Crédito: Mostrar pantalla de éxito
        generatedDocNum = realDocNum;
        saveSuccess = true;
      }
    } catch (err: any) {
      toast.error(err.message || "Error al procesar la factura.");
    } finally {
      isSavingInvoice = false;
    }
  }

  async function handlePrintFromModal(forcedFormat?: "thermal" | "matrix") {
    if (!previewDocData) return;
    isPrintingNote = true;
    const formatToUse = forcedFormat || previewFormat;
    try {
      const res = await fetch("/api/agent/printers/print-note", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branch_id: filterSede,
          format: formatToUse,
          printer_id: selectedPrinterId || undefined,
          doc: previewDocData,
        }),
      });
      const result = await res.json();
      if (result.success) {
        const typeLabel = formatToUse === "thermal" ? "térmica" : "matricial";
        const printerName = result.printer_used?.name
          ? ` [${result.printer_used.name}]`
          : "";
        toast.success(
          result.message ||
            `Nota de Entrega enviada a la impresora ${typeLabel}${printerName}.`,
        );
      } else {
        toast.error(result.message || "Error al enviar a la impresora.");
      }
    } catch (err: any) {
      toast.error("Error al imprimir: " + err.message);
    } finally {
      isPrintingNote = false;
    }
  }

  async function handlePrintFiscalFromModal() {
    if (!previewDocData) return;
    if (!fiscalPrinter) {
      toast.warning("No hay impresora fiscal activa configurada en esta sede.");
      return;
    }
    isPrintingNote = true;
    try {
      const res = await fetch("/api/agent/printers/print-fiscal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branch_id: filterSede,
          printer_id: fiscalPrinter.id,
          invoice: previewDocData,
        }),
      });
      const result = await res.json();
      if (result.success) {
        toast.success(
          result.message || `Factura fiscal enviada a [${fiscalPrinter.name}].`,
        );
      } else {
        toast.error(result.message || "Error al enviar a la impresora fiscal.");
      }
    } catch (err: any) {
      toast.error("Error al imprimir fiscal: " + err.message);
    } finally {
      isPrintingNote = false;
    }
  }

  async function handlePrintPreDespachoFromModal() {
    if (!previewDocData) return;
    if (preDespachoPrinters.length === 0) {
      toast.warning(
        "No hay impresoras térmicas de pre-despacho configuradas en esta sede.",
      );
      return;
    }
    isPrintingNote = true;
    try {
      const res = await fetch("/api/agent/billing/print", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branch_id: filterSede,
          invoice: {
            ...previewDocData,
            invoice_num: previewDocData.factura_num || previewDocData.doc_num,
            doc_num: previewDocData.doc_num,
            cli_des: previewDocData.cli_des,
            rif: previewDocData.rif,
            telefonos: previewDocData.telefonos,
            direc1: previewDocData.direc1,
            vendedor: previewDocData.vendedor || "---",
          },
        }),
      });
      const result = await res.json();
      if (result.success) {
        toast.success(
          result.message || "Ticket de predespacho enviado a almacén.",
        );
      } else {
        toast.warning(`Pre-despacho no impreso: ${result.message}`);
      }
    } catch (err: any) {
      toast.error("Error al imprimir pre-despacho: " + err.message);
    } finally {
      isPrintingNote = false;
    }
  }

  function handleBrowserPrint() {
    window.print();
  }

  function getBranchName(id: string) {
    const b = data.branches?.find((br: any) => br.id === id);
    return b ? b.name : "Desconocida";
  }
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";
</script>

{#if saveSuccess}
  <div
    class="glass p-12 rounded-[40px] border border-green-500/20 max-w-xl mx-auto flex flex-col items-center justify-center text-center space-y-6 mt-12"
    in:fade
  >
    <div
      class="h-20 w-20 rounded-3xl bg-green-500/10 flex items-center justify-center text-green-400 shadow-lg shadow-green-500/10"
    >
      <Check size={48} />
    </div>
    <div class="space-y-2">
      <h2 class="text-3xl font-black text-text-base">¡Factura Registrada!</h2>
      <p class="text-text-muted">
        La factura a crédito ha sido guardada exitosamente en Profit Plus.
      </p>
    </div>
    <div class="bg-white/5 px-6 py-4 rounded-2xl border border-white/5 w-full">
      <span
        class="text-xs text-text-muted/60 uppercase font-bold tracking-wider"
        >Factura Generada</span
      >
      <div class="text-2xl font-black text-brand-500 mt-1 font-mono">
        {generatedDocNum}
      </div>
    </div>
    {#if hkaEmittedInfo}
      <div
        class="w-full bg-emerald-500/10 border border-emerald-500/20 px-6 py-4 rounded-2xl space-y-1.5 text-center"
      >
        <span
          class="text-[10px] font-black uppercase tracking-widest text-emerald-400 block"
        >
          Factura Electrónica The Factory HKA
        </span>
        <div
          class="flex flex-wrap items-center justify-center gap-4 text-sm font-mono"
        >
          <span class="font-black text-text-base">
            Doc: <span class="text-emerald-400"
              >{hkaEmittedInfo.numeroDocumento}</span
            >
          </span>
          <span class="font-black text-text-base">
            Control: <span class="text-emerald-400"
              >{hkaEmittedInfo.numeroControl}</span
            >
          </span>
        </div>
        {#if hkaEmittedInfo.urlConsulta}
          <a
            href={hkaEmittedInfo.urlConsulta}
            target="_blank"
            rel="noopener noreferrer"
            class="inline-block text-xs font-bold text-emerald-300 hover:underline mt-1"
          >
            Ver comprobante digital HKA →
          </a>
        {/if}
      </div>
    {/if}
    <div class="flex gap-4 w-full">
      <a
        href="/dashboard/billing/history?branch_id={filterSede}"
        class="flex-1 text-center bg-white/5 hover:bg-white/10 text-text-base px-6 py-3.5 rounded-2xl font-bold transition-all text-sm flex items-center justify-center border border-white/10"
      >
        Ver Historial
      </a>
      <button
        onclick={() => {
          saveSuccess = false;
          // reset form variables
          selectedClient = null;
          billingLines = [];
          activeTasa = 1;
          importedOrdersInfo = {};
          enableIgtf = false;
          igtfMontoDivisa = null;
          hkaEmittedInfo = null;
        }}
        class="flex-1 bg-brand-600 hover:bg-brand-500 text-white px-6 py-3.5 rounded-2xl font-bold transition-all shadow-lg shadow-brand-500/20 text-sm"
      >
        Facturar Otro Pedido
      </button>
    </div>
  </div>
{:else}
  <div class="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
    <!-- TOP HEADER -->
    <div
      class="flex flex-col md:flex-row md:items-center justify-between gap-4"
    >
      <div>
        <h1 class="text-4xl font-black tracking-tight flex items-center gap-3">
          <Receipt size={40} class="text-brand-500" />
          Factura de Venta
        </h1>
        <p class="text-text-muted mt-2 text-lg">
          Importación de pedidos y facturación.
        </p>
      </div>

      <div
        class="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto"
      >
        <!-- Sede Selector -->
        {#if data.branches && data.branches.length > 1}
          <div class="w-full sm:w-56 relative group">
            <Store
              size={16}
              class="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted group-focus-within:text-brand-500 transition-colors pointer-events-none"
            />
            <select
              bind:value={filterSede}
              onchange={handleBranchChange}
              class="w-full h-14 pl-10 pr-10 bg-surface-soft border border-border-subtle rounded-2xl focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 outline-none transition-all font-medium text-sm appearance-none cursor-pointer text-text-base"
            >
              {#each data.branches as b}
                <option value={b.id}>{b.name}</option>
              {/each}
            </select>
            <ChevronDown
              size={16}
              class="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
            />
          </div>
        {/if}

        <button
          onclick={openImportModal}
          class="flex items-center justify-center gap-2 px-6 h-14 rounded-2xl bg-brand-500/10 hover:bg-brand-500/20 text-brand-400 border border-brand-500/30 transition-all font-bold active:scale-95 shadow-sm shrink-0 cursor-pointer w-full sm:w-auto"
        >
          <ShoppingBag size={18} />
          Importar Pedido
        </button>

        <button
          onclick={() => {
            const params = new URLSearchParams();
            if (filterSede) params.set("branch_id", filterSede);
            goto(`/dashboard/billing/history?${params.toString()}`);
          }}
          class="flex items-center justify-center gap-2 px-6 h-14 rounded-2xl bg-surface-strong hover:bg-surface-base text-text-base border border-border-subtle transition-all font-bold active:scale-95 shadow-sm shrink-0 cursor-pointer w-full sm:w-auto"
        >
          <Clock size={18} class="text-brand-400" />
          Ver Historial
        </button>
      </div>
    </div>

    {#if data.error}
      <ConnectionErrorCard error={data.error} />
    {:else}
    <div class="grid grid-cols-1 xl:grid-cols-3 gap-8">
      <!-- LEFT/CENTER: INVOICE FORM & LINES -->
      <div class="xl:col-span-2 space-y-6">
        <!-- CLIENT INFO BOX -->
        <div
          class="glass p-6 rounded-3xl border border-border-subtle shadow-xl space-y-4"
        >
          <h3
            class="text-sm font-black uppercase tracking-widest text-text-muted flex items-center gap-2"
          >
            <User size={16} />
            Datos del Cliente
          </h3>

          {#if !selectedClient}
            <div
              class="p-8 border border-dashed border-border-subtle rounded-2xl flex flex-col items-center justify-center text-center gap-2"
            >
              <User size={32} class="text-text-muted/30" />
              <p class="text-xs text-text-muted font-bold">
                No hay ningún cliente cargado. Haz clic en "Importar Pedido"
                para iniciar.
              </p>
            </div>
          {:else}
            <div class="grid grid-cols-1 md:grid-cols-3 gap-4" in:slide>
              <div class="md:col-span-2 space-y-1">
                <span
                  class="text-[9px] font-black uppercase tracking-widest text-text-muted"
                  >Nombre / Razón Social</span
                >
                <p class="text-base font-black text-text-base">
                  {selectedClient.cli_des}
                </p>
              </div>
              <div class="space-y-1">
                <span
                  class="text-[9px] font-black uppercase tracking-widest text-text-muted"
                  >RIF / CI</span
                >
                <p class="text-base font-bold font-mono text-text-base">
                  {selectedClient.rif || "---"}
                </p>
              </div>
              <div class="md:col-span-2 space-y-1">
                <span
                  class="text-[9px] font-black uppercase tracking-widest text-text-muted"
                  >Dirección</span
                >
                <p class="text-xs text-text-muted font-bold leading-relaxed">
                  {selectedClient.direc1 || "---"}
                </p>
              </div>
              <div class="space-y-1">
                <span
                  class="text-[9px] font-black uppercase tracking-widest text-text-muted"
                  >Teléfono</span
                >
                <p class="text-xs text-text-muted font-bold font-mono">
                  {selectedClient.telefonos || "---"}
                </p>
              </div>
              <div
                class="md:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-border-subtle/30"
              >
                <div class="space-y-1">
                  <span
                    class="text-[9px] font-black uppercase tracking-widest text-text-muted"
                    >Estatus Fiscal</span
                  >
                  <p class="text-xs font-bold text-brand-400">
                    {selectedClient.porc_esp > 0
                      ? `Contribuyente Especial (${selectedClient.porc_esp}%)`
                      : selectedClient.contribuyente
                        ? "Contribuyente Especial"
                        : "No Contribuyente"}
                  </p>
                </div>
                <div class="space-y-1">
                  <span
                    class="text-[9px] font-black uppercase tracking-widest text-text-muted"
                    >Vendedor del Pedido</span
                  >
                  <p class="text-xs font-bold text-text-base">
                    {activeVenDes || activeCoVen || "Sin asignar"}
                  </p>
                </div>
              </div>
            </div>
          {/if}
        </div>

        <!-- INVOICE RENG-LINES TABLE -->
        <div
          class="glass border border-border-subtle rounded-3xl shadow-xl overflow-hidden"
        >
          <div
            class="p-6 border-b border-border-subtle bg-surface-soft/40 flex items-center justify-between"
          >
            <h3
              class="text-sm font-black uppercase tracking-widest text-text-muted flex items-center gap-2"
            >
              <ShoppingBag size={16} />
              Artículos a Facturar
            </h3>
            {#if uniqueOrigins.length > 0}
              <div
                class="flex flex-wrap items-center gap-2 justify-end max-w-xl"
              >
                {#each uniqueOrigins as origin}
                  <div
                    class="flex items-center gap-2.5 px-4 py-2 bg-brand-500/10 border border-brand-500/20 text-xs md:text-sm font-bold text-text-base rounded-2xl transition-all shadow-sm hover:border-brand-500/30"
                  >
                    <div
                      class="flex items-center gap-1.5 truncate max-w-[280px] md:max-w-md"
                    >
                      <span class="font-black text-brand-400 font-mono"
                        >{origin}</span
                      >
                      {#if importedOrdersInfo[origin]?.descrip}
                        <span class="text-text-muted">: </span>
                        <span
                          class="text-text-secondary truncate font-medium text-xs md:text-sm"
                          title={importedOrdersInfo[origin].descrip}
                        >
                          {importedOrdersInfo[origin].descrip}
                        </span>
                      {/if}
                    </div>
                    <button
                      onclick={() => removeOrder(origin)}
                      class="p-1 hover:bg-brand-500/20 text-brand-400 hover:text-brand-300 rounded-lg transition-colors cursor-pointer flex items-center justify-center border-none bg-transparent shrink-0"
                      title={`Quitar pedido ${origin}`}
                    >
                      <X size={14} class="stroke-[3]" />
                    </button>
                  </div>
                {/each}
              </div>
            {/if}
          </div>

          {#if billingLines.length === 0}
            <div
              class="p-20 text-center flex flex-col items-center justify-center gap-3"
            >
              <ShoppingBag size={48} class="text-text-muted/30 animate-pulse" />
              <h4 class="text-lg font-bold text-text-muted">Factura vacía</h4>
              <p class="text-xs text-text-muted/50 max-w-xs">
                Los artículos importados del pedido seleccionado aparecerán
                aquí.
              </p>
            </div>
          {:else}
            <div class="overflow-x-auto" in:slide>
              <table class="w-full text-left border-collapse">
                <thead>
                  <tr
                    class="bg-surface-strong border-b border-border-subtle text-xs font-black uppercase tracking-wider text-text-muted"
                  >
                    <th class="px-6 py-4 w-12 text-center">Item</th>
                    <th class="px-6 py-4">Artículo</th>
                    <th class="px-6 py-4 text-center">Cantidad</th>
                    <th class="px-6 py-4 text-center">Tipo Precio</th>
                    <th class="px-6 py-4 text-right"
                      >Precio {showUSD ? "USD" : "Bs"}</th
                    >
                    <th class="px-6 py-4 text-right"
                      >Total {showUSD ? "USD" : "Bs"}</th
                    >
                  </tr>
                </thead>
                <tbody class="divide-y divide-border-subtle text-xs">
                  {#each billingLines as line, idx (line.co_art + idx)}
                    <tr class="hover:bg-surface-soft/60 transition-colors">
                      <td
                        class="px-6 py-4 text-center font-mono text-text-muted"
                      >
                        {line.reng_num || idx + 1}
                      </td>

                      <td class="px-6 py-4 min-w-[220px]">
                        <div class="flex flex-col gap-1">
                          <span
                            class="font-black text-text-base leading-snug break-words"
                          >
                            {line.art_des}
                          </span>
                          <div class="flex flex-wrap items-center gap-1.5">
                            <span
                              class="text-[9px] text-text-muted font-mono font-bold"
                              >{line.co_art.trim()}</span
                            >
                            {#if isServiceLine(line)}
                              <span
                                class="px-1.5 py-0.5 rounded bg-violet-500/15 border border-violet-500/30 text-[8px] font-black text-violet-300 uppercase"
                                >SERVICIO</span
                              >
                            {/if}
                            {#if isLineExempt(line)}
                              <span
                                class="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[8px] font-black text-amber-400 uppercase"
                                >EXENTO 0%</span
                              >
                            {:else}
                              <span
                                class="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[8px] font-black text-emerald-400 uppercase"
                                >IVA {Number(line.porc_imp || 16)}%</span
                              >
                            {/if}
                          </div>
                        </div>
                      </td>

                      <td
                        class="px-6 py-4 text-center font-black text-text-base"
                      >
                        {Number(line.cantidad).toFixed(2)}
                        {line.unidad?.trim() || line.co_uni?.trim()}
                      </td>

                      <td
                        class="px-6 py-4 text-center font-bold text-text-muted font-mono"
                      >
                        {#if line.is_custom_price}
                          <div
                            class="inline-flex flex-col items-center gap-0.5"
                          >
                            <span
                              class="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[10px] font-black uppercase"
                            >
                              Precio Autorizado
                            </span>
                            {#if line.authorized_by}
                              <span
                                class="text-[9px] text-amber-400/80 font-semibold"
                              >
                                Aut: {line.authorized_by}
                              </span>
                            {/if}
                          </div>
                        {:else}
                          {line.co_precio
                            ? `Precio ${parseInt(line.co_precio, 10) || line.co_precio.trim()}`
                            : "---"}
                        {/if}
                      </td>

                      <td
                        class="px-6 py-4 text-right font-bold text-text-muted"
                      >
                        <div
                          class="inline-flex items-center justify-end gap-1.5"
                        >
                          <span>
                            {activeTotals.symbol}
                            {(
                              Number(line.precio) *
                              (showUSD ? 1 : Number(activeTasa || 1))
                            ).toLocaleString("de-DE", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                          {#if allowEditablePrices}
                            <button
                              type="button"
                              onclick={() => openBillingPriceAuthModal(idx)}
                              class="p-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/25 transition-colors cursor-pointer"
                              title="Editar precio unitario (requiere autorización)"
                            >
                              <KeyRound size={12} />
                            </button>
                          {/if}
                        </div>
                      </td>

                      <td
                        class="px-6 py-4 text-right font-black text-brand-500"
                      >
                        {activeTotals.symbol}
                        {(
                          Number(line.cantidad) *
                          Number(line.precio) *
                          (showUSD ? 1 : Number(activeTasa || 1))
                        ).toLocaleString("de-DE", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>
      </div>

      <!-- RIGHT COLUMN: TOTALS & PRINT SETTINGS -->
      <div class="xl:col-span-1">
        <div
          class="glass p-8 rounded-[32px] border border-border-subtle space-y-8 bg-brand-500/[0.03] backdrop-blur-3xl relative overflow-hidden flex flex-col sticky top-24 shadow-xl"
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
                >{activeTotals.symbol}
                {activeTotals.subtotal.toLocaleString("de-DE", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}</span
              >
            </div>

            <div
              class="flex justify-between items-center text-base font-bold text-text-muted"
            >
              <span>I.V.A</span>
              <span class="font-mono text-brand-400"
                >{activeTotals.symbol}
                {activeTotals.tax.toLocaleString("de-DE", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}</span
              >
            </div>

            <div
              class="flex justify-between items-center text-base font-bold text-text-muted border-t border-border-subtle/50 pt-4"
            >
              <span>Total Factura</span>
              <span class="font-mono text-text-base"
                >{activeTotals.symbol}
                {activeTotals.totalFactura.toLocaleString("de-DE", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}</span
              >
            </div>

            {#if activeTotals.retencion > 0}
              <div
                class="flex justify-between items-center text-base font-bold text-amber-500/90"
                transition:slide
              >
                <span>Retención ({activeTotals.porc_esp}%)</span>
                <span class="font-mono"
                  >- {activeTotals.symbol}
                  {activeTotals.retencion.toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}</span
                >
              </div>
            {/if}

            <!-- IGTF Switch and Amount input -->
            <div class="border-t border-border-subtle/50 pt-4 space-y-4">
              <div class="flex items-center justify-between">
                <span
                  class="text-sm font-bold text-text-muted flex items-center gap-2"
                >
                  <Landmark size={16} class="text-brand-500" />
                  Aplicar IGTF (3%)
                </span>
                <button
                  type="button"
                  onclick={() => {
                    enableIgtf = !enableIgtf;
                    if (!enableIgtf) igtfMontoDivisa = null;
                  }}
                  class={`w-12 h-6 flex items-center rounded-full p-1 cursor-pointer transition-all duration-300 ${
                    enableIgtf ? "bg-brand-600" : "bg-surface-strong"
                  }`}
                >
                  <div
                    class={`bg-white w-4 h-4 rounded-full shadow-md transform transition-all duration-300 ${
                      enableIgtf ? "translate-x-6" : "translate-x-0"
                    }`}
                  ></div>
                </button>
              </div>

              {#if enableIgtf}
                <div class="space-y-2" transition:slide>
                  <div
                    class="flex items-center justify-between text-xs text-text-muted"
                  >
                    <span>Monto en divisa a cancelar:</span>
                  </div>
                  <div class="relative">
                    <span
                      class="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-text-muted"
                      >$</span
                    >
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Monto en USD..."
                      bind:value={igtfMontoDivisa}
                      class="w-full bg-surface-soft border border-border-subtle pl-7 pr-4 py-2.5 rounded-xl text-xs text-text-base placeholder-text-muted/50 focus:border-brand-500/50 focus:ring-0 focus:outline-hidden transition-all font-mono"
                    />
                  </div>
                  {#if activeTotals.igtfUsd > 0}
                    <div
                      class="flex justify-between items-center text-xs font-bold text-brand-400 mt-2 font-mono"
                      transition:fade
                    >
                      <span>Impuesto IGTF (3%):</span>
                      <span
                        >{activeTotals.symbol}
                        {activeTotals.igtfUsd.toLocaleString("de-DE", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}</span
                      >
                    </div>
                  {/if}
                </div>
              {/if}
            </div>

            <div class="pt-8 border-t border-border-bold flex flex-col gap-2">
              <div class="flex justify-between items-end">
                <div>
                  <span
                    class="text-[10px] font-black uppercase tracking-[0.2em] text-brand-400/60 block mb-2"
                    >Total a Cobrar</span
                  >
                  <div
                    class="text-5xl font-black text-text-base drop-shadow-[0_4px_12px_rgba(var(--brand-rgb),0.3)] tracking-tight leading-none text-brand-400"
                  >
                    {activeTotals.symbol}
                    {activeTotals.total.toLocaleString("de-DE", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {#if hasMultipleOrigins}
            <div
              class="p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-2xl text-xs flex gap-2 items-start relative z-10"
            >
              <AlertTriangle size={16} class="shrink-0 mt-0.5" />
              <div>
                <p class="font-bold">Múltiples Pedidos Cargados</p>
                <p
                  class="text-[10px] text-red-500/70 mt-1 font-medium leading-relaxed font-mono"
                >
                  Esta factura contiene artículos de múltiples pedidos ({originOrderNum}).
                  Solo se permite sumar montos para visualización; la
                  facturación está inhabilitada.
                </p>
              </div>
            </div>
          {/if}

          <!-- ACTION BUTTONS: SAVE & SECONDARY (DESCARTAR / PREVISUALIZAR) -->
          <div class="pt-6 space-y-4 relative z-10">
            <!-- SAVE BUTTON -->
            <button
              type="button"
              onclick={saveAndPrintSimulatedInvoice}
              disabled={billingLines.length === 0 ||
                isSavingInvoice ||
                hasMultipleOrigins}
              class="w-full h-20 bg-brand-600 hover:bg-brand-500 text-white rounded-[24px] font-black text-xl uppercase tracking-[0.2em] shadow-[0_20px_40px_-10px_rgba(var(--brand-rgb),0.3)] active:scale-[0.97] transition-all flex items-center justify-center gap-4 disabled:opacity-50 disabled:grayscale group cursor-pointer border-none"
            >
              {#if isSavingInvoice}
                <RefreshCw size={28} class="animate-spin text-brand-400/40" />
                <span class="animate-pulse">Guardando Factura...</span>
              {:else}
                <div
                  class="bg-surface-strong/50 p-2.5 rounded-xl group-hover:scale-110 transition-transform"
                >
                  <Check size={28} />
                </div>
                <span>Guardar Factura</span>
              {/if}
            </button>

            <!-- SECONDARY BUTTONS: DESCARTAR TODO & PREVISUALIZAR -->
            <div class="grid grid-cols-2 gap-4">
              <button
                type="button"
                onclick={clearBillingForm}
                disabled={billingLines.length === 0 && !selectedClient}
                class="h-14 rounded-2xl text-text-muted hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/20 transition-all text-xs font-black uppercase tracking-widest border border-border-subtle cursor-pointer disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center active:scale-[0.98]"
              >
                Descartar Todo
              </button>
              <button
                type="button"
                onclick={openPreviewModal}
                disabled={billingLines.length === 0 || isSavingInvoice}
                class="h-14 rounded-2xl text-brand-400 hover:bg-brand-500/10 transition-all text-xs font-black uppercase tracking-widest border border-brand-500/15 cursor-pointer disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center active:scale-[0.98]"
              >
                Previsualizar
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
    {/if}
  </div>
{/if}

{#if showImportModal}
  <div
    class="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
    in:fade
  >
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="fixed inset-0"
      onclick={() => {
        showImportModal = false;
      }}
    ></div>

    <div
      class="w-full max-w-2xl bg-surface-base border border-border-subtle rounded-[32px] shadow-2xl overflow-hidden flex flex-col max-h-[80vh] relative z-10"
      in:scale={{ duration: 200, start: 0.95 }}
    >
      <!-- Modal Header -->
      <div
        class="p-8 border-b border-border-subtle flex justify-between items-center bg-surface-soft/50"
      >
        <div>
          <h2 class="text-2xl font-black tracking-tight">Importar Pedido</h2>
          <p class="text-text-muted text-sm">
            Selecciona un pedido para cargarlo en la factura
          </p>
        </div>
        <button
          type="button"
          onclick={() => {
            showImportModal = false;
          }}
          class="p-2 hover:bg-surface-strong rounded-full transition-colors cursor-pointer"
        >
          <X size={24} />
        </button>
      </div>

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
            placeholder="Buscar por nro. pedido, RIF o nombre de cliente..."
            bind:value={importSearchQuery}
            oninput={searchOrders}
            class="w-full bg-surface-soft border border-border-subtle pl-12 pr-4 py-3.5 rounded-2xl text-sm text-text-base placeholder-text-muted/50 focus:border-brand-500/50 focus:ring-0 focus:outline-hidden transition-all font-medium"
          />
          {#if isSearchingOrders}
            <RefreshCw
              size={16}
              class="animate-spin absolute right-4 top-1/2 -translate-y-1/2 text-brand-500"
            />
          {/if}
        </div>

        <!-- Resultados -->
        <div class="space-y-3">
          {#if isSearchingOrders}
            <div class="flex flex-col items-center justify-center py-20 gap-4">
              <Loader2 size={40} class="animate-spin text-brand-500" />
              <p class="text-text-muted font-bold animate-pulse">
                Buscando pedidos...
              </p>
            </div>
          {:else if foundOrders.length === 0}
            <div
              class="flex flex-col items-center justify-center py-20 gap-3 text-text-muted opacity-50 bg-surface-base"
            >
              <FileText size={48} />
              <p class="font-bold">No se encontraron pedidos pendientes</p>
            </div>
          {:else}
            {#each foundOrders as order (order.doc_num + order.sede_id)}
              {@const isParcial = String(order.status).trim() === "1"}
              {@const docTasa =
                Number(order.tasa || 1) > 1
                  ? Number(order.tasa)
                  : Number(order.tasa_actual || 1)}
              {@const rawUsd = Number(order.total_neto) / docTasa}
              {@const formattedUsd = rawUsd.toLocaleString("de-DE", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
              {@const formattedBs = Number(order.total_neto).toLocaleString(
                "de-DE",
                { minimumFractionDigits: 2, maximumFractionDigits: 2 },
              )}

              <ImportItemCard
                docType="PED"
                docNum={order.doc_num}
                statusLabel={isParcial ? "Parcial" : "Sin Procesar"}
                statusClass={isParcial
                  ? "bg-amber-500/10 text-amber-400 border-amber-500/20"
                  : "bg-brand-500/10 text-brand-400 border-brand-500/20"}
                clientName={order.cli_des || order.co_cli}
                clientRif={order.co_cli}
                dateEmis={dayjs(order.fec_emis).format("DD/MM/YYYY")}
                amountUsd={formattedUsd}
                amountBs={formattedBs}
                branchName={getBranchName(order.sede_id) || "N/A"}
                onclick={() => loadOrderDetailAndImport(order)}
              />
            {/each}
          {/if}
        </div>
      </div>
    </div>

    {#if isLoadingOrderDetail}
      <div
        class="absolute inset-0 bg-surface-base/80 backdrop-blur-[2px] flex items-center justify-center z-[110]"
        in:fade
      >
        <div class="flex flex-col items-center gap-4">
          <div class="relative">
            <Loader2 size={48} class="animate-spin text-brand-500" />
            <ShoppingBag
              size={20}
              class="absolute top-1/2 left-1/2 -translate-y-1/2 -translate-x-1/2 text-brand-400"
            />
          </div>
          <p class="font-black text-lg tracking-tight">
            IMPORTANDO ARTÍCULOS...
          </p>
        </div>
      </div>
    {/if}
  </div>
{/if}

{#if showServiceSucuModal}
  <div
    class="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
    in:fade
  >
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="fixed inset-0"
      onclick={() => {
        showServiceSucuModal = false;
        if (pendingSaveResolve) pendingSaveResolve(null);
      }}
    ></div>

    <div
      class="w-full max-w-md bg-surface-base border border-border-subtle rounded-[32px] shadow-2xl p-8 space-y-6 text-center relative z-[130]"
      in:scale={{ duration: 200, start: 0.95 }}
    >
      <div
        class="h-16 w-16 rounded-2xl bg-brand-500/10 flex items-center justify-center text-brand-400 mx-auto"
      >
        <Receipt size={32} />
      </div>

      <div class="space-y-2">
        <h3 class="text-xl font-black text-text-base">Emisión de Documento</h3>
        <p class="text-xs text-text-muted leading-relaxed">
          El pedido contiene únicamente un renglón de servicio (exento). ¿Desea
          emitir el documento como Fiscal?
        </p>
        {#if selectedBranchConfig}
          <p class="text-[10px] text-text-muted/60 font-mono">
            Sede: {selectedBranchConfig.name} | Fiscal ({defaultBranchCode ||
              "N/A"}) - Nota ({nonDefaultBranchCode || "N/A"})
          </p>
        {/if}
      </div>

      <div class="flex flex-col gap-3">
        <button
          onclick={() => {
            showServiceSucuModal = false;
            if (pendingSaveResolve) pendingSaveResolve(defaultBranchCode);
          }}
          class="w-full h-12 bg-brand-600 hover:bg-brand-500 text-white rounded-xl font-bold transition-all text-sm flex items-center justify-center gap-2 cursor-pointer border-none"
        >
          SÍ (Fiscal - {defaultBranchCode})
        </button>
        <button
          onclick={() => {
            showServiceSucuModal = false;
            if (pendingSaveResolve)
              pendingSaveResolve(nonDefaultBranchCode || defaultBranchCode);
          }}
          class="w-full h-12 bg-surface-strong hover:bg-surface-base text-text-base border border-border-subtle rounded-xl font-bold transition-all text-sm flex items-center justify-center gap-2 cursor-pointer"
        >
          NO (Nota de Entrega - {nonDefaultBranchCode || defaultBranchCode})
        </button>
        <button
          onclick={() => {
            showServiceSucuModal = false;
            if (pendingSaveResolve) pendingSaveResolve(null);
          }}
          class="w-full h-12 bg-transparent hover:bg-white/5 text-text-muted rounded-xl font-bold transition-all text-sm cursor-pointer border-none"
        >
          Cancelar
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- MODAL PREVISUALIZACION NOTA DE ENTREGA / FORMATO TERMICO Y MEDIA PAGINA -->
{#if showPreviewModal && previewDocData}
  <div
    class="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto"
    in:fade
  >
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="fixed inset-0" onclick={() => (showPreviewModal = false)}></div>

    <div
      class="w-full max-w-3xl bg-surface-base border border-border-subtle rounded-[32px] shadow-2xl overflow-hidden flex flex-col max-h-[90vh] relative z-10"
      in:scale={{ duration: 200, start: 0.95 }}
    >
      <!-- MODAL HEADER CON TABS DE FORMATO -->
      <div
        class="p-6 md:p-7 border-b border-border-subtle flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-surface-soft/60"
      >
        <div class="flex items-center gap-3">
          <div class="p-3 bg-brand-500/10 text-brand-400 rounded-2xl">
            {#if previewFormat === "thermal"}
              <Receipt size={24} />
            {:else}
              <FileText size={24} />
            {/if}
          </div>
          <div>
            <h2 class="text-2xl font-black tracking-tight text-text-base">
              Previsualización de Documento
            </h2>
            <p class="text-text-muted text-xs font-medium">
              {previewDocData.is_fiscal
                ? "Factura Fiscal N°"
                : "Nota de Entrega N°"}
              <span class="font-bold text-text-base"
                >{previewDocData.doc_num}</span
              >
            </p>
          </div>
        </div>

        <div
          class="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end"
        >
          <!-- SELECTOR DE FORMATO (TÉRMICA 80MM VS MATRICIAL) -->
          <div
            class="flex items-center bg-surface-base p-1 rounded-2xl border border-border-subtle shadow-inner"
          >
            <button
              type="button"
              onclick={() => (previewFormat = "thermal")}
              class="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer {previewFormat ===
              'thermal'
                ? 'bg-brand-600 text-white shadow-md'
                : 'text-text-muted hover:text-text-base'}"
            >
              <Receipt size={14} />
              <span>Térmica 80mm</span>
            </button>
            <button
              type="button"
              onclick={() => (previewFormat = "matrix")}
              class="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer {previewFormat ===
              'matrix'
                ? 'bg-brand-600 text-white shadow-md'
                : 'text-text-muted hover:text-text-base'}"
            >
              <FileText size={14} />
              <span>Matricial 5.5"</span>
            </button>
          </div>

          <button
            type="button"
            onclick={() => (showPreviewModal = false)}
            class="p-2.5 hover:bg-surface-strong text-text-muted hover:text-text-base rounded-full transition-colors cursor-pointer"
          >
            <X size={22} />
          </button>
        </div>
      </div>

      <!-- PREVIEW BODY -->
      <div
        class="flex-1 overflow-y-auto p-6 bg-surface-soft/30 flex justify-center items-start custom-scrollbar select-none"
      >
        {#if previewFormat === "thermal"}
          <!-- TICKET TÉRMICO 80MM (RÉPLICA EXACTA PROFIT ESCRITORIO) -->
          <div
            id="thermal-receipt-printable"
            class="w-full max-w-[340px] bg-white text-black p-5 rounded-sm shadow-2xl font-mono text-[11px] leading-tight border border-slate-300 relative select-text"
          >
            <!-- 1. ENCABEZADO CENTRADO: LOGO/EMPRESA + RIF + DIRECCIÓN FISCAL DE LA SEDE -->
            <div class="text-center space-y-1 mb-4">
              <div class="font-black text-sm tracking-tight">
                {previewDocData.branch_name || "inversiones Galpe 2021 C.A."}
              </div>
              <div class="text-[10.5px] font-bold">
                {previewDocData.branch_rif || "J-401750354"}
              </div>
              <div
                class="text-[9px] uppercase font-medium leading-tight text-slate-800 pt-1 px-1"
              >
                {previewDocData.branch_address}
              </div>
            </div>

            <!-- 2. DATOS DE CLIENTE Y DOCUMENTO -->
            <div
              class="space-y-1 text-[10.5px] border-b border-black/10 pb-3 mb-3"
            >
              <div>
                <span class="font-bold">Cliente :</span>
                <span class="font-bold uppercase pl-1"
                  >{previewDocData.cli_des}</span
                >
              </div>

              <!-- Fila C.I./RIF a la izq | FECHA a la der -->
              <div class="flex justify-between items-baseline">
                <div>
                  <span class="font-bold">C.I./ RIF:</span>
                  <span class="pl-1 uppercase">{previewDocData.rif}</span>
                </div>
                <div class="text-right">
                  <span class="font-bold">FECHA:</span>
                </div>
              </div>

              <!-- Fila Fecha valor a la derecha -->
              <div class="flex justify-end">
                <span class="text-[10px]">{previewDocData.fecha_emision}</span>
              </div>

              <!-- Fila Teléfonos a la izq | NOTA DE ENTREGA a la der -->
              <div class="flex justify-between items-baseline">
                <div>
                  <span class="font-bold">Teléfonos:</span>
                  <span class="pl-1">{previewDocData.telefonos || "---"}</span>
                </div>
                <div class="text-right">
                  <span class="font-black text-[11px] tracking-tight"
                    >NOTA DE ENTREGA</span
                  >
                </div>
              </div>

              <!-- Fila Número de Documento a la derecha -->
              <div class="flex justify-end">
                <span class="font-black text-xs tracking-wider"
                  >{previewDocData.doc_num}</span
                >
              </div>

              <!-- Dirección del Cliente -->
              <div class="pt-0.5">
                <span class="font-bold">Dirección:</span>
                <span class="pl-1 uppercase text-[10px]"
                  >{previewDocData.direc1 || "---"}</span
                >
              </div>

              <!-- Vendedor -->
              <div>
                <span class="font-bold">Vendedor:</span>
                <span class="pl-1 uppercase">{previewDocData.vendedor}</span>
              </div>

              <!-- Cajero -->
              <div>
                <span class="font-bold">Cajero:</span>
                <span class="pl-1 uppercase">{previewDocData.cajero}</span>
              </div>
            </div>

            <!-- 3. TABLA DE ARTÍCULOS: Descripción | Cant. | Precio | Total -->
            <div class="mb-3">
              <div
                class="flex justify-between font-bold text-[10.5px] border-b border-black/20 pb-1 mb-2 px-0.5"
              >
                <span class="w-[42%] text-left">Descripción</span>
                <span class="w-[16%] text-right">Cant.</span>
                <span class="w-[20%] text-right">Precio</span>
                <span class="w-[22%] text-right">Total</span>
              </div>

              <div class="space-y-2 text-[10px]">
                {#each previewDocData.renglones as r}
                  <div class="space-y-0.5">
                    <!-- Código de artículo -->
                    <div
                      class="pl-1 text-[9.5px] font-mono text-slate-700 font-bold"
                    >
                      {r.co_art}
                    </div>

                    <!-- Fila con Descripción, Cantidad, Precio y Total -->
                    <div class="flex justify-between items-baseline">
                      <span class="w-[42%] uppercase font-medium truncate"
                        >{r.art_des.slice(0, 18)}</span
                      >
                      <span class="w-[16%] text-right font-medium"
                        >{r.cantidad.toFixed(2).replace(".", ",")}</span
                      >
                      <span class="w-[20%] text-right font-medium"
                        >{r.precio.toLocaleString("de-DE", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}</span
                      >
                      <span class="w-[22%] text-right font-bold"
                        >{r.total.toLocaleString("de-DE", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}</span
                      >
                    </div>

                    <!-- Si el nombre excede 18 car, envolver identado abajo -->
                    {#if r.art_des.length > 18}
                      <div
                        class="pl-1 text-[9px] uppercase text-slate-600 leading-tight"
                      >
                        {r.art_des.slice(18)}
                      </div>
                    {/if}
                  </div>
                {/each}
              </div>
            </div>

            <!-- 4. TOTAL -->
            <div
              class="border-t border-black/20 pt-2 flex justify-between items-baseline font-bold text-xs mt-3 px-1"
            >
              <div class="text-[11px] font-black tracking-tight text-slate-700">
                Galpe
              </div>
              <div class="flex items-baseline gap-4">
                <span class="text-xs font-bold">Total</span>
                <span class="text-sm font-black tracking-tight"
                  >{previewDocData.total_neto.toLocaleString("de-DE", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}</span
                >
              </div>
            </div>

            <!-- 5. PIE LEGAL CENTRADO -->
            <div
              class="text-center font-bold text-[10px] tracking-tight mt-5 pt-1 uppercase border-t border-dashed border-slate-300"
            >
              {#if previewDocData.is_fiscal}
                DOCUMENTO FISCAL (IVA REF: {previewDocData.monto_imp.toLocaleString(
                  "de-DE",
                  { minimumFractionDigits: 2, maximumFractionDigits: 2 },
                )})
              {:else}
                SIN DERECHO A CREDITO FISCAL
              {/if}
            </div>

            <!-- BORDE DENTADO DE PAPEL TÉRMICO -->
            <div
              class="mt-4 pt-2 border-t-2 border-dotted border-slate-300 flex justify-center text-[9px] text-slate-400"
            >
              - - - - CORTE DE PAPEL - - - -
            </div>
          </div>
        {:else}
          <!-- FORMATO MATRICIAL CONTINUO MEDIA PÁGINA (5.5" ESC/P) -->
          <div
            class="w-full max-w-2xl bg-white text-black p-6 rounded-md shadow-2xl font-mono text-[11px] leading-tight border border-slate-300 relative select-text"
          >
            <!-- TRACTOR FEED HOLES (LEFT & RIGHT) -->
            <div
              class="absolute left-1.5 top-0 bottom-0 flex flex-col justify-between py-4 pointer-events-none opacity-25 text-[8px] text-slate-400"
            >
              {#each Array(14) as _}
                <div
                  class="w-2.5 h-2.5 rounded-full border border-slate-400 bg-slate-200"
                ></div>
              {/each}
            </div>
            <div
              class="absolute right-1.5 top-0 bottom-0 flex flex-col justify-between py-4 pointer-events-none opacity-25 text-[8px] text-slate-400"
            >
              {#each Array(14) as _}
                <div
                  class="w-2.5 h-2.5 rounded-full border border-slate-400 bg-slate-200"
                ></div>
              {/each}
            </div>

            <!-- PAPER INNER CONTENT -->
            <div class="px-3 space-y-2">
              <!-- TOP ENCLOSED BOX -->
              <div class="border border-black rounded-sm p-2.5 space-y-1.5">
                <div
                  class="flex justify-between items-baseline font-bold text-xs"
                >
                  <span class="text-sm font-black tracking-tight"
                    >{previewDocData.branch_name ||
                      "inversiones Galpe 2021 C.A."}</span
                  >
                  <span class="text-[11px]"
                    >R.I.F.: {previewDocData.branch_rif || "J-401750354"}</span
                  >
                  <span class="text-[11px]"
                    >PEDIDO: {previewDocData.origin_doc ||
                      previewDocData.doc_num}</span
                  >
                </div>

                <div class="text-[8.5px] text-slate-700 leading-tight">
                  {previewDocData.branch_address}
                </div>

                <div
                  class="grid grid-cols-12 gap-2 pt-1.5 border-t border-black"
                >
                  <div class="col-span-7 space-y-1 text-[10px]">
                    <div class="flex">
                      <span class="w-20 font-bold shrink-0">Cliente :</span>
                      <span class="font-bold uppercase truncate"
                        >{previewDocData.cli_des}</span
                      >
                    </div>
                    <div class="flex">
                      <span class="w-20 font-bold shrink-0">R.I.F.:</span>
                      <span class="uppercase">{previewDocData.rif}</span>
                    </div>
                    <div class="flex">
                      <span class="w-20 font-bold shrink-0">Teléfonos:</span>
                      <span>{previewDocData.telefonos || "---"}</span>
                    </div>
                    <div class="flex">
                      <span class="w-20 font-bold shrink-0">Dirección:</span>
                      <span class="line-clamp-2 uppercase text-[9.5px]"
                        >{previewDocData.direc1 || "---"}</span
                      >
                    </div>
                    <div class="flex">
                      <span class="w-20 font-bold shrink-0">Dir. Ent.:</span>
                      <span class="uppercase"
                        >{previewDocData.dir_entrega || "CARABOBO"}</span
                      >
                    </div>
                    <div class="flex">
                      <span class="w-20 font-bold shrink-0">Transporte:</span>
                      <span class="uppercase"
                        >{previewDocData.transporte || "INTERNO"}</span
                      >
                    </div>
                  </div>

                  <div
                    class="col-span-5 text-right space-y-0.5 text-[10px] pl-2 border-l border-slate-300"
                  >
                    <div class="text-sm font-black tracking-wider text-black">
                      NOTA DE ENTREGA
                    </div>
                    <div
                      class="text-base font-black tracking-widest text-black"
                    >
                      {previewDocData.doc_num}
                    </div>
                    <div class="font-bold uppercase text-[10.5px]">
                      {previewDocData.cond_des || "CONTADO"}
                    </div>
                    <div class="text-[9.5px] text-slate-800">
                      Fecha Emisión: {previewDocData.fecha}
                    </div>
                    <div class="text-[9.5px] text-slate-800 truncate">
                      Vendedor: {previewDocData.vendedor}
                    </div>
                    <div class="text-[9.5px] font-bold">
                      Moneda: {previewDocData.is_usd ? "DOLAR" : "BOLIVARES"}
                    </div>
                  </div>
                </div>
              </div>

              <!-- ITEMS TABLE -->
              <div class="border border-black rounded-sm overflow-hidden">
                <table class="w-full text-left text-[10px] border-collapse">
                  <thead
                    class="bg-slate-100 border-b border-black text-black font-bold"
                  >
                    <tr>
                      <th class="p-1.5 w-24 border-r border-slate-300"
                        >Código</th
                      >
                      <th class="p-1.5 border-r border-slate-300"
                        >Descripción</th
                      >
                      <th
                        class="p-1.5 text-right w-16 border-r border-slate-300"
                        >Cantidad</th
                      >
                      <th
                        class="p-1.5 text-right w-20 border-r border-slate-300"
                        >Precio</th
                      >
                      <th class="p-1.5 text-right w-20">Neto</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-200 text-black">
                    {#each previewDocData.renglones as r}
                      <tr class="hover:bg-slate-50">
                        <td class="p-1.5 font-mono border-r border-slate-300"
                          >{r.co_art}</td
                        >
                        <td
                          class="p-1.5 font-medium uppercase border-r border-slate-300"
                          >{r.art_des}</td
                        >
                        <td
                          class="p-1.5 text-right font-bold border-r border-slate-300"
                          >{r.cantidad.toFixed(2).replace(".", ",")}</td
                        >
                        <td class="p-1.5 text-right border-r border-slate-300">
                          {r.precio.toLocaleString("de-DE", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td class="p-1.5 text-right font-bold">
                          {r.total.toLocaleString("de-DE", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>

              <!-- FOOTER BOX -->
              <div
                class="border border-black rounded-sm p-2 flex justify-between items-end text-[10px]"
              >
                <div class="space-y-1">
                  <div class="font-bold text-black uppercase">
                    {String(previewDocData.cond_des || "")
                      .toUpperCase()
                      .includes("CREDITO")
                      ? "NOTA A CREDITO"
                      : "NOTA A CONTADO"}
                  </div>
                  <div class="text-[9px] text-slate-600">Página 1 de 1</div>
                </div>

                <div class="text-right space-y-0.5">
                  <div
                    class="flex justify-end gap-3 text-sm font-black text-black"
                  >
                    <span>Neto:</span>
                    <span class="w-24 text-right">
                      {previewDocData.total_neto.toLocaleString("de-DE", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  <div
                    class="text-[9.5px] font-bold text-black uppercase tracking-tight"
                  >
                    {#if previewDocData.is_fiscal}
                      DOCUMENTO FISCAL (IVA REF: {previewDocData.monto_imp.toLocaleString(
                        "de-DE",
                        { minimumFractionDigits: 2, maximumFractionDigits: 2 },
                      )})
                    {:else}
                      SIN DERECHO A CREDITO FISCAL
                    {/if}
                  </div>
                </div>
              </div>
            </div>
          </div>
        {/if}
      </div>

      <!-- MODAL FOOTER ACTIONS -->
      <div
        class="p-6 border-t border-border-subtle bg-surface-soft/60 flex items-center justify-end gap-3"
      >
        <!-- BOTÓN IMPRESIÓN DIRECTA NAVEGADOR -->
        <button
          type="button"
          onclick={handleBrowserPrint}
          class="px-5 py-3 rounded-2xl bg-surface-base hover:bg-surface-strong text-text-base font-bold text-sm transition-all cursor-pointer border border-border-subtle flex items-center gap-2 shadow-sm"
        >
          <Printer size={16} class="text-brand-500" />
          <span>Navegador (Local)</span>
        </button>

        <!-- BOTÓN IMPRESIÓN POR RED AGENTE O FISCAL -->
        {#if previewDocData.is_fiscal && fiscalPrinter}
          <button
            type="button"
            onclick={handlePrintFiscalFromModal}
            disabled={isPrintingNote}
            class="px-6 py-3 rounded-2xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-cyan-500/20 transition-all cursor-pointer border-none active:scale-[0.98]"
          >
            {#if isPrintingNote}
              <RefreshCw size={18} class="animate-spin" />
              <span>Imprimiendo Fiscal...</span>
            {:else}
              <Printer size={18} />
              <span>Enviar a Impresora Fiscal</span>
            {/if}
          </button>
        {:else}
          <button
            type="button"
            onclick={() => handlePrintFromModal()}
            disabled={isPrintingNote}
            class="px-7 py-3 rounded-2xl bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-brand-500/20 transition-all cursor-pointer border-none active:scale-[0.98]"
          >
            {#if isPrintingNote}
              <RefreshCw size={18} class="animate-spin" />
              <span>Imprimiendo...</span>
            {:else}
              <Printer size={18} />
              <span>
                {#if previewFormat === "thermal"}
                  Enviar a Térmica Red
                {:else}
                  Enviar a Matricial (LX-350)
                {/if}
              </span>
            {/if}
          </button>
        {/if}

        <!-- BOTÓN REENVIAR TICKET PRE-DESPACHO ALMACÉN -->
        {#if preDespachoPrinters.length > 0}
          <button
            type="button"
            onclick={handlePrintPreDespachoFromModal}
            disabled={isPrintingNote}
            class="px-5 py-3 rounded-2xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 transition-all cursor-pointer border-none active:scale-[0.98]"
          >
            {#if isPrintingNote}
              <RefreshCw size={18} class="animate-spin" />
              <span>Enviando...</span>
            {:else}
              <PackageCheck size={18} />
              <span>Ticket Pre-Despacho</span>
            {/if}
          </button>
        {/if}
      </div>
    </div>
  </div>
{/if}

<AuthorizeEditModal
  bind:open={priceAuthModal.open}
  module="sales_orders"
  branchId={filterSede}
  title="Autorizar Edición de Precio"
  description={priceAuthModal.line
    ? `${priceAuthModal.line.co_art?.trim() || ""} — ${priceAuthModal.line.art_des?.trim() || ""}`
    : ""}
  fieldLabel={`Nuevo Precio Unitario (${showUSD ? "USD" : "Bs."})`}
  currencySymbol={showUSD ? "$" : "Bs."}
  initialValue={priceAuthModal.initialPrice}
  recordId={priceAuthModal.line?.co_art?.trim() || ""}
  currentUserEmail={($page.data as any)?.profile?.email || ""}
  onAuthorized={applyAuthorizedBillingPrice}
/>

<style>
  @media print {
    :global(body) {
      background: white !important;
      color: black !important;
      margin: 0 !important;
      padding: 0 !important;
    }
    :global(body *) {
      visibility: hidden;
    }
    :global(#thermal-receipt-printable),
    :global(#thermal-receipt-printable *) {
      visibility: visible;
    }
    :global(#thermal-receipt-printable) {
      position: absolute;
      left: 0;
      top: 0;
      width: 76mm !important;
      max-width: 76mm !important;
      margin: 0 !important;
      padding: 2mm !important;
      box-shadow: none !important;
      border: none !important;
    }
  }
</style>
