export interface PermissionFlags {
  read?: boolean;
  create?: boolean;
  update?: boolean;
  delete?: boolean;
  void?: boolean;
  authorize?: boolean;
  read_authorized_only?: boolean;
  others?: boolean;
}

export interface PermissionOption {
  id: string;
  label: string;
  onlyRead?: boolean;
  onlyReadAndEdit?: boolean;
  excludeUpdate?: boolean;
  hasVoid?: boolean;
  hasOthers?: boolean;
  hasAuthorize?: boolean;
  hasReadAuthorizedOnly?: boolean;
}

export interface PermissionGroup {
  id: string;
  label: string;
  options: PermissionOption[];
}

export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    id: 'general',
    label: 'General',
    options: [{ id: 'dashboard', label: 'Dashboard', onlyRead: true }],
  },
  {
    id: 'sales',
    label: 'Ventas',
    options: [
      { id: 'sales_customers', label: 'Clientes', hasOthers: true },
      { id: 'sales_quotes', label: 'Cotizaciones', hasOthers: true, hasVoid: true, hasAuthorize: true },
      { id: 'sales_orders', label: 'Pedidos', hasOthers: true, hasVoid: true, hasAuthorize: true },
      { id: 'sales_price_checker', label: 'Consultor de Precios', onlyRead: true },
    ],
  },
  {
    id: 'cash',
    label: 'Caja',
    options: [
      { id: 'cash_billing', label: 'Factura de Venta', hasOthers: true, hasVoid: true, excludeUpdate: true },
      { id: 'cash_payments', label: 'Cobros', hasOthers: true, hasVoid: true, hasAuthorize: true },
      { id: 'cash_advances', label: 'Anticipos', hasOthers: true, hasVoid: true },
      { id: 'cash_credits', label: 'Devoluciones', hasOthers: true, hasVoid: true },
      { id: 'cash_exchange', label: 'Tasa Cambiaria' },
    ],
  },
  {
    id: 'warehouse',
    label: 'Almacén',
    options: [
      { id: 'sec_articles', label: 'Ubicaciones' },
      { id: 'sec_article_images', label: 'Imágenes de Artículos' },
      { id: 'inv_transfers', label: 'Traslados entre Sedes', hasOthers: true },
      { id: 'inv_warehouse_transfers', label: 'Traslados entre Almacenes', hasVoid: true, hasOthers: true, hasAuthorize: true },
      { id: 'inv_adjustments', label: 'Ajustes de Inventario', hasVoid: true, hasOthers: true },
      { id: 'inv_receipts', label: 'Notas de Recepción', hasVoid: true, hasOthers: true },
      { id: 'inv_dispatches', label: 'Despachos', hasVoid: true, hasOthers: true },
      { id: 'inv_physical_count', label: 'Toma Física (Conteo)' },
      { id: 'inv_physical_admin', label: 'Toma Física (Admin. y Reportes)', hasOthers: true, hasAuthorize: true },
    ],
  },
  {
    id: 'purchases',
    label: 'Compras',
    options: [
      { id: 'pur_suppliers', label: 'Proveedores' },
      { id: 'pur_articles', label: 'Artículos' },
      { id: 'pur_lines', label: 'Líneas' },
      { id: 'pur_sublines', label: 'Sub-Líneas' },
      { id: 'pur_categories', label: 'Categorías' },
      { id: 'pur_margins', label: 'Márgenes y Precios' },
      { id: 'pur_orders', label: 'Órdenes de Compra', hasVoid: true, hasOthers: true, hasAuthorize: true, hasReadAuthorizedOnly: true },
      { id: 'pur_invoices', label: 'Facturas de Compra', hasOthers: true, hasVoid: true, excludeUpdate: true },
      { id: 'pur_documents', label: 'Documentos de Compra', hasOthers: true, hasVoid: true, excludeUpdate: true },
      { id: 'pur_payments', label: 'Pagos a Proveedores', hasOthers: true, hasVoid: true, hasAuthorize: true },
    ],
  },
  {
    id: 'banks',
    label: 'Bancos',
    options: [
      { id: 'bank_movements', label: 'Movimientos Bancarios', hasOthers: true, hasVoid: true },
      { id: 'bank_reconciliation', label: 'Conciliación Bancaria', hasOthers: true, hasVoid: false },
      { id: 'bank_income_expense', label: 'Cuentas de Ingresos y Egresos', hasOthers: false, hasVoid: false },
    ],
  },
  {
    id: 'reports',
    label: 'Reportes',
    options: [
      { id: 'reports_receivables', label: 'Cuentas por Cobrar', hasOthers: true, hasVoid: false, onlyRead: true },
      { id: 'reports_payables', label: 'Cuentas por Pagar', hasOthers: true, hasVoid: false, onlyReadAndEdit: true },
      { id: 'reports_detailed_account', label: 'Cuenta Detallada', hasOthers: true, hasVoid: false, onlyRead: true },
      { id: 'reports_cashier_month', label: 'Cajero del Mes', hasOthers: false, hasVoid: false, onlyRead: true },
      { id: 'reports_article_prices', label: 'Artículos con Precios', hasOthers: false, hasVoid: false, onlyRead: true },
      { id: 'reports_article_stock', label: 'Stock de Artículos', hasOthers: false, hasVoid: false, onlyRead: true },
      { id: 'reports_article_sales', label: 'Cantidad Real Vendida', hasOthers: false, hasVoid: false, onlyRead: true },
      { id: 'rep_analisis_compras', label: 'Análisis de Compras', hasOthers: false, hasVoid: false, onlyRead: true },
      { id: 'reports_sales_analysis', label: 'Análisis de Ventas', hasOthers: false, hasVoid: false, onlyRead: true },
      { id: 'reports_sales_book', label: 'Libro de Ventas', hasOthers: false, hasVoid: false, onlyRead: true },
      { id: 'reports_purchases_book', label: 'Libro de Compras', hasOthers: false, hasVoid: false, onlyRead: true },
      { id: 'reports_vendor_performance', label: 'Rendimiento de Vendedores', hasOthers: false, hasVoid: false, onlyRead: true },
      { id: 'reports_collections_summary', label: 'Resumen de Cobros', hasOthers: false, hasVoid: false, onlyRead: true },
      { id: 'reports_exchange_diff', label: 'Diferencial Cambiario', hasOthers: false, hasVoid: false, onlyRead: true },
    ],
  },
  {
    id: 'security',
    label: 'Sistema',
    options: [
      { id: 'sec_users', label: 'Usuarios' },
      { id: 'sec_roles', label: 'Roles y Permisos' },
      { id: 'sec_branches', label: 'Sucursales' },
      { id: 'sec_printers', label: 'Impresoras' },
      { id: 'sec_settings', label: 'Parametrización' },
      { id: 'sec_integrations', label: 'Integraciones', hasOthers: true },
      { id: 'saas_subscription', label: 'Mi Suscripción' },
      { id: 'sec_audit', label: 'Auditoría', onlyRead: true },
    ],
  },
];

export type RolePermissionsMap = Record<string, PermissionFlags>;

export function createEmptyPermissions(): RolePermissionsMap {
  const perms: RolePermissionsMap = {};
  for (const group of PERMISSION_GROUPS) {
    for (const opt of group.options) {
      perms[opt.id] = {
        read: false,
        create: false,
        update: false,
        delete: false,
        void: false,
        authorize: false,
        read_authorized_only: false,
        others: false,
      };
    }
  }
  return perms;
}

export function createFullPermissions(): RolePermissionsMap {
  const perms: RolePermissionsMap = {};
  for (const group of PERMISSION_GROUPS) {
    for (const opt of group.options) {
      if (opt.onlyRead) {
        perms[opt.id] = { read: true };
      } else if (opt.onlyReadAndEdit) {
        perms[opt.id] = { read: true, update: true, others: Boolean(opt.hasOthers) };
      } else {
        perms[opt.id] = {
          read: true,
          create: true,
          update: !opt.excludeUpdate,
          delete: true,
          void: Boolean(opt.hasVoid),
          authorize: Boolean(opt.hasAuthorize),
          read_authorized_only: false,
          others: Boolean(opt.hasOthers),
        };
      }
    }
  }
  return perms;
}

export function createReadOnlyPermissions(): RolePermissionsMap {
  const perms: RolePermissionsMap = {};
  for (const group of PERMISSION_GROUPS) {
    for (const opt of group.options) {
      perms[opt.id] = { read: true };
    }
  }
  return perms;
}

export function normalizePermissions(raw: unknown): RolePermissionsMap {
  const base = createEmptyPermissions();
  if (!raw || typeof raw !== 'object') return base;
  const source = raw as Record<string, unknown>;
  for (const [key, val] of Object.entries(source)) {
    if (val && typeof val === 'object') {
      const f = val as Record<string, unknown>;
      base[key] = {
        read: Boolean(f.read),
        create: Boolean(f.create),
        update: Boolean(f.update),
        delete: Boolean(f.delete),
        void: Boolean(f.void),
        authorize: Boolean(f.authorize),
        read_authorized_only: Boolean(f.read_authorized_only),
        others: Boolean(f.others),
      };
    }
  }
  return base;
}
