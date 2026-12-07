<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { fade } from 'svelte/transition';
  import { toast } from 'svelte-sonner';
  import {
    ArrowLeft,
    Store,
    SlidersHorizontal,
    Users,
    Plus,
    Edit,
    Trash2,
    Wifi,
    Database,
    Search,
    CheckCircle2,
    XCircle,
    Star,
    RefreshCw,
    KeyRound,
    UserPlus,
    X,
    Loader2,
    ShieldCheck,
    Server,
    Palette,
    Sparkles,
    Key,
    Save,
    Lock,
    Printer,
    Plug,
  } from 'lucide-svelte';
  import type { PageData } from './$types';
  import ConnectionErrorCard from '$lib/components/ui/ConnectionErrorCard.svelte';
  import type {
    ClientBranch,
    ClientIntegration,
    ClientPrinter,
    ClientRole,
    ClientSystemSettings,
    ClientUserRow,
  } from '$lib/server/client-admin';
  import type { CompanyWithSubscription } from '$lib/server/saas';
  import {
    PERMISSION_GROUPS,
    createEmptyPermissions,
    createFullPermissions,
    createReadOnlyPermissions,
    normalizePermissions,
    type PermissionFlags,
    type RolePermissionsMap,
  } from '$lib/permissions-catalog';

  let { data }: { data: PageData } = $props();

  let company = $derived(data.company as CompanyWithSubscription | null);
  let branches = $derived((data.branches ?? []) as ClientBranch[]);
  let settings = $derived((data.settings ?? null) as ClientSystemSettings | null);
  let users = $derived((data.users ?? []) as ClientUserRow[]);
  let roles = $derived((data.roles ?? []) as ClientRole[]);
  let printers = $derived((data.printers ?? []) as ClientPrinter[]);
  let integrations = $derived((data.integrations ?? []) as ClientIntegration[]);
  let pgError = $derived(data.pgError);

  let activeTab = $state<'branches' | 'settings' | 'users' | 'roles' | 'printers' | 'integrations'>('branches');
  let submitting = $state(false);
  let testingBranchId = $state<string | null>(null);
  let branchSearch = $state('');
  let userSearch = $state('');

  let filteredBranches = $derived.by(() => {
    const q = branchSearch.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        (b.agent_url ?? '').toLowerCase().includes(q) ||
        (b.profit_server_id ?? '').toLowerCase().includes(q)
    );
  });

  let filteredUsers = $derived.by(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.profit_user ?? '').toLowerCase().includes(q)
    );
  });

  // ── Modal Sucursal ──────────────────────────────────────────────
  let showBranchModal = $state(false);
  let editingBranchId = $state<string | null>(null);
  let bName = $state('');
  let bBusinessName = $state('');
  let bRif = $state('');
  let bAddress = $state('');
  let bPhone = $state('');
  let bLogoUrl = $state('');
  let bAgentUrl = $state('');
  let bAgentToken = $state('');
  let bCodes = $state('01');
  let bServerId = $state('G1');
  let bDnsAlias = $state('');
  let bDefWarehouse = $state('01');
  let bDefSeller = $state('01');
  let bAllowDecimals = $state('MTS, MTS2, KG');
  let bSqlServer = $state('');
  let bSqlDatabase = $state('');
  let bSqlPort = $state(1433);
  let bSqlUser = $state('');
  let bSqlPassword = $state('');
  let bActive = $state(true);
  let bSortOrder = $state(0);

  function openNewBranchModal() {
    editingBranchId = null;
    bName = '';
    bBusinessName = company?.business_name ?? company?.name ?? '';
    bRif = company?.rif ?? '';
    bAddress = company?.address ?? '';
    bPhone = company?.phone ?? '';
    bLogoUrl = company?.logo_url ?? '';
    bAgentUrl = 'http://localhost:3001';
    bAgentToken = '';
    bCodes = '01';
    bServerId = `G${branches.length + 1}`;
    bDnsAlias = '';
    bDefWarehouse = '01';
    bDefSeller = '01';
    bAllowDecimals = 'MTS, MTS2, KG';
    bSqlServer = '';
    bSqlDatabase = '';
    bSqlPort = 1433;
    bSqlUser = '';
    bSqlPassword = '';
    bActive = true;
    bSortOrder = branches.length + 1;
    showBranchModal = true;
  }

  function openEditBranchModal(b: ClientBranch) {
    editingBranchId = b.id;
    bName = b.name;
    bBusinessName = b.business_name ?? '';
    bRif = b.rif ?? '';
    bAddress = b.address ?? '';
    bPhone = b.phone ?? '';
    bLogoUrl = b.logo_url ?? '';
    bAgentUrl = b.agent_url ?? '';
    bAgentToken = b.agent_token ?? '';
    bCodes = (b.profit_branch_codes || []).map((c) => c.code).join(', ') || '01';
    bServerId = b.profit_server_id ?? '';
    bDnsAlias = b.local_dns_alias ?? '';
    bDefWarehouse = b.default_warehouse ?? '01';
    bDefSeller = b.default_seller ?? '01';
    bAllowDecimals = (b.allow_decimals_units || []).join(', ');
    bSqlServer = b.sql_config?.host ?? b.sql_config?.server ?? '';
    bSqlDatabase = b.sql_config?.database ?? '';
    bSqlPort = Number(b.sql_config?.port ?? 1433);
    bSqlUser = b.sql_config?.user ?? '';
    bSqlPassword = '';
    bActive = b.active;
    bSortOrder = b.sort_order;
    showBranchModal = true;
  }

  function generateRandomToken() {
    const arr = new Uint8Array(24);
    crypto.getRandomValues(arr);
    bAgentToken = Array.from(arr, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  // ── Parametrización / Branding ──────────────────────────────────
  let sAppName = $state('');
  let sAppTitle = $state('');
  let sLogoUrl = $state('/logo.png');
  let sLogoWidth = $state(200);
  let sPrimaryColor = $state('#3b82f6');
  let sFooterText = $state('');
  let sPwaEnabled = $state(true);

  $effect(() => {
    if (settings) {
      sAppName = settings.app_name;
      sAppTitle = settings.app_title;
      sLogoUrl = settings.app_logo_url;
      sLogoWidth = settings.app_logo_width;
      sPrimaryColor = settings.primary_color;
      sFooterText = settings.footer_text;
      sPwaEnabled = settings.pwa_enabled;
    }
  });

  // ── Modales de Usuarios ─────────────────────────────────────────
  let showAdminModal = $state(false);
  let newAdmEmail = $state('');
  let newAdmPassword = $state('');
  let newAdmName = $state('');
  let newAdmProfit = $state('PROFIT');

  let resetUser = $state<ClientUserRow | null>(null);
  let resetPasswordVal = $state('');

  // ── Asignación de Roles y Estado de Usuario ─────────────────────
  let editingUserRoles = $state<ClientUserRow | null>(null);
  let userRoleIds = $state<string[]>([]);
  let userActiveFlag = $state(true);

  function openEditUserRoles(u: ClientUserRow) {
    editingUserRoles = u;
    userRoleIds = [...(u.role_ids || [])];
    userActiveFlag = u.active;
  }

  function toggleUserRoleChoice(roleId: string) {
    if (userRoleIds.includes(roleId)) {
      userRoleIds = userRoleIds.filter((id) => id !== roleId);
    } else {
      userRoleIds = [...userRoleIds, roleId];
    }
  }

  // ── Gestión de Roles y Permisos ─────────────────────────────────
  let roleSearch = $state('');
  let selectedRoleId = $state<string | null>(null);
  let roleName = $state('');
  let rolePerms = $state<RolePermissionsMap>(createEmptyPermissions());
  let roleBranchIds = $state<string[]>([]);
  let roleWarehouseInput = $state('');
  let roleInitialized = $state(false);

  let filteredRoles = $derived(
    roles.filter((r) => !roleSearch.trim() || r.name.toLowerCase().includes(roleSearch.trim().toLowerCase()))
  );

  function selectRole(role: ClientRole) {
    selectedRoleId = role.id;
    roleName = role.name;
    rolePerms = normalizePermissions(role.permissions);
    roleBranchIds = [...(role.branch_ids || [])];
    roleWarehouseInput = (role.warehouse_ids || []).join(', ');
  }

  function startNewRole() {
    selectedRoleId = null;
    roleName = '';
    rolePerms = createEmptyPermissions();
    roleBranchIds = [];
    roleWarehouseInput = '';
  }

  $effect(() => {
    if (!roleInitialized && roles.length > 0) {
      selectRole(roles[0]);
      roleInitialized = true;
    } else if (selectedRoleId && !roles.some((r) => r.id === selectedRoleId)) {
      if (roles.length > 0) {
        selectRole(roles[0]);
      } else {
        startNewRole();
      }
    }
  });

  function toggleRoleBranch(branchId: string) {
    if (roleBranchIds.includes(branchId)) {
      roleBranchIds = roleBranchIds.filter((id) => id !== branchId);
    } else {
      roleBranchIds = [...roleBranchIds, branchId];
    }
  }

  function togglePermFlag(optId: string, flag: keyof PermissionFlags) {
    const current = rolePerms[optId] || {};
    const nextVal = !current[flag];
    if (flag === 'read' && !nextVal) {
      rolePerms = {
        ...rolePerms,
        [optId]: {
          read: false,
          create: false,
          update: false,
          delete: false,
          void: false,
          authorize: false,
          others: false,
        },
      };
      return;
    }

    rolePerms = {
      ...rolePerms,
      [optId]: {
        ...current,
        [flag]: nextVal,
        ...(nextVal && flag !== 'read' ? { read: true } : {}),
      },
    };
  }

  function toggleGroupAll(groupId: string, enable: boolean) {
    const group = PERMISSION_GROUPS.find((g) => g.id === groupId);
    if (!group) return;
    const nextPerms = { ...rolePerms };
    for (const opt of group.options) {
      if (!enable) {
        nextPerms[opt.id] = {
          read: false,
          create: false,
          update: false,
          delete: false,
          void: false,
          authorize: false,
          others: false,
        };
      } else if (opt.onlyRead) {
        nextPerms[opt.id] = { read: true };
      } else if (opt.onlyReadAndEdit) {
        nextPerms[opt.id] = { read: true, update: true, others: Boolean(opt.hasOthers) };
      } else {
        nextPerms[opt.id] = {
          read: true,
          create: true,
          update: !opt.excludeUpdate,
          delete: true,
          void: Boolean(opt.hasVoid),
          authorize: Boolean(opt.hasAuthorize),
          others: Boolean(opt.hasOthers),
        };
      }
    }
    rolePerms = nextPerms;
  }

  function countEnabledModules(perms: Record<string, Record<string, boolean>>): number {
    if (!perms || typeof perms !== 'object') return 0;
    return Object.values(perms).filter((flags) => flags && Object.values(flags).some(Boolean)).length;
  }

  // ── Modal Impresora ──────────────────────────────────────────────
  let showPrinterModal = $state(false);
  let editingPrinterId = $state<string | null>(null);
  let pName = $state('');
  let pIpAddress = $state('');
  let pPort = $state(9100);
  let pBranchId = $state('');
  let pSublines = $state('');
  let pIsActive = $state(true);

  function openNewPrinterModal() {
    editingPrinterId = null;
    pName = '';
    pIpAddress = '';
    pPort = 9100;
    pBranchId = branches[0]?.id ?? '';
    pSublines = '';
    pIsActive = true;
    showPrinterModal = true;
  }

  function openEditPrinterModal(p: ClientPrinter) {
    editingPrinterId = p.id;
    pName = p.name;
    pIpAddress = p.ip_address;
    pPort = p.port;
    pBranchId = p.branch_id;
    pSublines = (p.sublines || []).join(', ');
    pIsActive = p.is_active;
    showPrinterModal = true;
  }

  // ── Modal Integración ────────────────────────────────────────────
  let showIntegrationModal = $state(false);
  let editingIntegrationId = $state<string | null>(null);
  let intId = $state('');
  let intProvider = $state('');
  let intCategory = $state('billing');
  let intName = $state('');
  let intDescription = $state('');
  let intEnvironment = $state('production');
  let intBaseUrl = $state('');
  let intIsActive = $state(false);
  let intCredentialsJson = $state('{}');
  let intOptionsJson = $state('{}');

  function openNewIntegrationModal() {
    editingIntegrationId = null;
    intId = '';
    intProvider = '';
    intCategory = 'billing';
    intName = '';
    intDescription = '';
    intEnvironment = 'production';
    intBaseUrl = '';
    intIsActive = false;
    intCredentialsJson = '{}';
    intOptionsJson = '{}';
    showIntegrationModal = true;
  }

  function openEditIntegrationModal(i: ClientIntegration) {
    editingIntegrationId = i.id;
    intId = i.id;
    intProvider = i.provider ?? '';
    intCategory = i.category ?? 'billing';
    intName = i.name ?? i.id;
    intDescription = i.description ?? '';
    intEnvironment = i.environment ?? 'production';
    intBaseUrl = i.base_url ?? '';
    intIsActive = i.is_active;
    intCredentialsJson = JSON.stringify(i.credentials || {}, null, 2);
    intOptionsJson = JSON.stringify(i.options || {}, null, 2);
    showIntegrationModal = true;
  }

  function handleEnhance(onSuccess?: (data?: Record<string, unknown>) => void) {
    return () => {
      submitting = true;
      return async ({ result }: { result: any }) => {
        submitting = false;
        if (result.type === 'success') {
          toast.success(String(result.data?.message || 'Operación guardada correctamente.'));
          await invalidateAll();
          if (onSuccess) onSuccess(result.data);
        } else if (result.type === 'failure') {
          toast.error(String(result.data?.error || 'Error al procesar la operación.'));
        } else if (result.type === 'error') {
          toast.error('Error inesperado en el servidor.');
        }
      };
    };
  }
</script>

<div class="space-y-6" transition:fade>
  <!-- Top Header -->
  <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
    <div class="flex items-center gap-3">
      <a
        href="/dashboard/superadmin/companies"
        class="p-2.5 rounded-2xl border border-border-subtle bg-surface-soft hover:bg-surface-strong text-text-muted hover:text-text-base transition-colors"
        title="Volver a Empresas"
      >
        <ArrowLeft size={20} />
      </a>
      {#if (settings?.app_logo_url && settings.app_logo_url !== '/logo.png') || (company?.dbInspection?.systemSettings?.logo_url && company.dbInspection.systemSettings.logo_url !== '/logo.png') || (company?.logo_url && company.logo_url !== '/logo.png')}
        <img
          src={(settings?.app_logo_url && settings.app_logo_url !== '/logo.png' ? settings.app_logo_url : '') ||
            (company?.dbInspection?.systemSettings?.logo_url && company.dbInspection.systemSettings.logo_url !== '/logo.png'
              ? company.dbInspection.systemSettings.logo_url
              : '') ||
            company?.logo_url || ''}
          alt={settings?.app_name || company?.name || 'Empresa'}
          class="h-11 w-11 rounded-2xl object-contain p-1 border border-border-subtle bg-surface-raised shrink-0"
        />
      {/if}
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-2xl font-bold tracking-tight text-text-base">
            {settings?.app_name || company?.name || 'Empresa'}
          </h1>
          {#if company?.db_name}
            <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/25">
              <Database size={12} />
              {company.db_name}
            </span>
          {/if}
        </div>
        <p class="text-xs text-text-muted mt-0.5">
          {company?.business_name || company?.code} · {company?.rif || 'Sin RIF'} · Plan {company?.summary?.planName ?? 'Sin plan'}
        </p>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <!-- Botón Sincronizar Esquema BD oculto temporalmente
      {#if company?.dbInspection?.reachable}
        <form method="POST" action="?/provisionDatabase" use:enhance={handleEnhance()}>
          <button
            type="submit"
            disabled={submitting}
            class="px-4 py-2.5 rounded-xl border border-border-bold bg-surface-soft hover:bg-surface-strong text-text-base text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            title="Aplica el esquema actualizado (tablas/índices faltantes) a esta empresa"
          >
            {#if submitting}<Loader2 size={14} class="animate-spin" />{:else}<RefreshCw size={14} class="text-brand-500" />{/if}
            Sincronizar Esquema BD
          </button>
        </form>
      {/if}
      -->

      {#if activeTab === 'branches' && company?.dbInspection?.reachable}
        <button type="button" onclick={openNewBranchModal} class="btn-primary text-sm py-2.5 px-5">
          <Plus size={18} />
          Nueva Sucursal
        </button>
      {:else if activeTab === 'users' && company?.dbInspection?.reachable}
        <button
          type="button"
          onclick={() => {
            newAdmEmail = '';
            newAdmPassword = '';
            newAdmName = '';
            newAdmProfit = 'PROFIT';
            showAdminModal = true;
          }}
          class="btn-primary text-sm py-2.5 px-5"
        >
          <UserPlus size={18} />
          Nuevo Administrador
        </button>
      {:else if activeTab === 'printers' && company?.dbInspection?.reachable}
        <button type="button" onclick={openNewPrinterModal} class="btn-primary text-sm py-2.5 px-5">
          <Plus size={18} />
          Nueva Impresora
        </button>
      {:else if activeTab === 'integrations' && company?.dbInspection?.reachable}
        <button type="button" onclick={openNewIntegrationModal} class="btn-primary text-sm py-2.5 px-5">
          <Plus size={18} />
          Nueva Integración
        </button>
      {/if}
    </div>
  </div>

  {#if pgError}
    <ConnectionErrorCard
      error={pgError}
      title="Error de Conexión"
      onRetry={() => invalidateAll()}
    />
  {:else if company && !company.dbInspection?.reachable}
    <div class="glass rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div class="flex items-start gap-3">
        <Database size={24} class="text-amber-500 shrink-0 mt-0.5" />
        <div>
          <h2 class="font-bold text-text-base">Base de datos dedicada aún no aprovisionada</h2>
          <p class="text-xs text-text-muted mt-1">
            Esta empresa tiene asignada la BD <code>{company.db_name || `sync2k_${company.code}`}</code>, pero todavía no está creada o accesible en PostgreSQL.
          </p>
        </div>
      </div>
      <form method="POST" action="?/provisionDatabase" use:enhance={handleEnhance()}>
        <button type="submit" disabled={submitting} class="btn-primary text-xs py-2.5 px-5 shrink-0">
          {#if submitting}<Loader2 size={14} class="animate-spin" />{:else}<RefreshCw size={14} />{/if}
          Aprovisionar BD Ahora
        </button>
      </form>
    </div>
  {:else if company}
    <!-- Tabs -->
    <div class="glass rounded-2xl p-3 border border-border-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onclick={() => (activeTab = 'branches')}
          class="px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 {activeTab === 'branches'
            ? 'bg-brand-600 text-white shadow-sm'
            : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
        >
          <Store size={16} />
          Sucursales y Agentes ({branches.length})
        </button>
        <button
          type="button"
          onclick={() => (activeTab = 'settings')}
          class="px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 {activeTab === 'settings'
            ? 'bg-brand-600 text-white shadow-sm'
            : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
        >
          <SlidersHorizontal size={16} />
          Parametrización (Branding)
        </button>
        <button
          type="button"
          onclick={() => (activeTab = 'users')}
          class="px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 {activeTab === 'users'
            ? 'bg-brand-600 text-white shadow-sm'
            : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
        >
          <Users size={16} />
          Usuarios ({users.length})
        </button>
        <button
          type="button"
          onclick={() => (activeTab = 'roles')}
          class="px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 {activeTab === 'roles'
            ? 'bg-brand-600 text-white shadow-sm'
            : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
        >
          <Key size={16} />
          Roles y Permisos ({roles.length})
        </button>
        <button
          type="button"
          onclick={() => (activeTab = 'printers')}
          class="px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 {activeTab === 'printers'
            ? 'bg-brand-600 text-white shadow-sm'
            : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
        >
          <Printer size={16} />
          Impresoras ({printers.length})
        </button>
        <button
          type="button"
          onclick={() => (activeTab = 'integrations')}
          class="px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 {activeTab === 'integrations'
            ? 'bg-brand-600 text-white shadow-sm'
            : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
        >
          <Plug size={16} />
          Integraciones ({integrations.length})
        </button>
      </div>

      {#if activeTab === 'branches'}
        <div class="relative min-w-[230px]">
          <Search size={15} class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            bind:value={branchSearch}
            placeholder="Buscar sucursal, URL o servidor..."
            class="w-full pl-9 pr-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs outline-none focus:border-brand-500"
          />
        </div>
      {:else if activeTab === 'users'}
        <div class="relative min-w-[230px]">
          <Search size={15} class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            bind:value={userSearch}
            placeholder="Buscar usuario o correo..."
            class="w-full pl-9 pr-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs outline-none focus:border-brand-500"
          />
        </div>
      {/if}
    </div>

    <!-- TAB 1: SUCURSALES Y AGENTES -->
    {#if activeTab === 'branches'}
      {#if filteredBranches.length === 0}
        <div class="glass rounded-2xl p-12 text-center border border-border-subtle space-y-2">
          <Store size={36} class="mx-auto text-text-muted opacity-40" />
          <p class="font-bold text-text-base">No hay sucursales registradas en esta BD</p>
          <p class="text-xs text-text-muted">Crea la primera sucursal y configura la URL del agente Profit.</p>
        </div>
      {:else}
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {#each filteredBranches as branch (branch.id)}
            <div class="glass rounded-3xl p-5 border border-border-subtle flex flex-col justify-between gap-4">
              <div class="space-y-4">
                <div class="flex items-start justify-between gap-3">
                  <div class="flex items-center gap-3 min-w-0">
                    {#if branch.logo_url}
                      <img
                        src={branch.logo_url}
                        alt={branch.name}
                        class="h-11 w-11 rounded-2xl object-cover border border-border-subtle bg-surface-raised shrink-0"
                      />
                    {:else}
                      <div class="h-11 w-11 rounded-2xl bg-brand-500/15 text-brand-500 flex items-center justify-center shrink-0">
                        <Store size={20} />
                      </div>
                    {/if}
                    <div class="min-w-0">
                      <h3 class="font-bold text-base text-text-base truncate">{branch.name}</h3>
                      <p class="text-xs text-text-muted truncate">{branch.rif || branch.business_name || 'Sin RIF'}</p>
                    </div>
                  </div>

                  <div class="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onclick={() => openEditBranchModal(branch)}
                      class="p-2 rounded-xl border border-border-subtle bg-surface-soft hover:bg-surface-strong text-text-base"
                      title="Editar sucursal"
                    >
                      <Edit size={14} />
                    </button>
                    <form
                      method="POST"
                      action="?/deleteBranch"
                      use:enhance={() => {
                        submitting = true;
                        return async ({ result }) => {
                          submitting = false;
                          if (result.type === 'success') {
                            toast.success(String(result.data?.message || 'Sucursal eliminada.'));
                            await invalidateAll();
                          } else if (result.type === 'failure') {
                            toast.error(String(result.data?.error || 'No se pudo eliminar.'));
                          }
                        };
                      }}
                    >
                      <input type="hidden" name="branchId" value={branch.id} />
                      <button
                        type="submit"
                        class="p-2 rounded-xl border border-red-500/25 bg-red-500/10 hover:bg-red-500/20 text-red-500"
                        title="Eliminar sucursal"
                      >
                        <Trash2 size={14} />
                      </button>
                    </form>
                  </div>
                </div>

                <!-- Códigos Profit -->
                <div class="space-y-1.5">
                  <p class="text-[10px] font-bold uppercase tracking-wider text-text-muted">Sucursales Profit Plus</p>
                  <div class="flex flex-wrap items-center gap-1.5">
                    {#each branch.profit_branch_codes as c}
                      <span
                        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-mono font-bold {c.is_default
                          ? 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                          : 'bg-surface-soft text-text-muted border border-border-subtle'}"
                      >
                        {#if c.is_default}<Star size={11} />{/if}
                        {c.code}
                      </span>
                    {/each}
                    {#if branch.profit_server_id}
                      <span class="px-2 py-0.5 rounded-lg text-xs font-mono bg-brand-500/15 text-brand-500 border border-brand-500/25">
                        Srv: {branch.profit_server_id}
                      </span>
                    {/if}
                  </div>
                </div>

                <!-- URL Agente -->
                <div class="p-3 rounded-2xl bg-surface-soft border border-border-subtle space-y-1 text-xs">
                  <div class="flex items-center gap-1.5 text-text-muted font-semibold">
                    <Server size={13} class="text-brand-500 shrink-0" />
                    <span class="truncate font-mono text-text-base">{branch.agent_url || 'Sin URL de agente'}</span>
                  </div>
                  <div class="flex items-center justify-between text-[11px] text-text-muted pt-1">
                    <span>Alm. def: <strong class="text-text-base">{branch.default_warehouse || '01'}</strong></span>
                    <span>Vend. def: <strong class="text-text-base">{branch.default_seller || '01'}</strong></span>
                  </div>
                </div>
              </div>

              <div class="pt-3 border-t border-border-subtle flex items-center justify-between gap-2">
                <span
                  class="inline-flex items-center gap-1 text-[11px] font-bold {branch.active
                    ? 'text-emerald-500'
                    : 'text-red-500'}"
                >
                  <span class="h-2 w-2 rounded-full {branch.active ? 'bg-emerald-500' : 'bg-red-500'}"></span>
                  {branch.active ? 'ACTIVO' : 'INACTIVO'}
                </span>

                <form
                  method="POST"
                  action="?/testConnection"
                  use:enhance={() => {
                    testingBranchId = branch.id;
                    return async ({ result }) => {
                      testingBranchId = null;
                      if (result.type === 'success') {
                        toast.success(String(result.data?.message || 'Conexión exitosa.'));
                      } else if (result.type === 'failure') {
                        toast.error(String(result.data?.error || 'Fallo al conectar con el agente.'));
                      }
                    };
                  }}
                >
                  <input type="hidden" name="branchId" value={branch.id} />
                  <button
                    type="submit"
                    disabled={testingBranchId === branch.id}
                    class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-border-subtle bg-surface-soft hover:bg-surface-strong text-text-base transition-colors"
                  >
                    {#if testingBranchId === branch.id}
                      <Loader2 size={13} class="animate-spin text-brand-500" />
                    {:else}
                      <Wifi size={13} class="text-brand-500" />
                    {/if}
                    Probar Conexión
                  </button>
                </form>
              </div>
            </div>
          {/each}
        </div>
      {/if}

    <!-- TAB 2: PARAMETRIZACIÓN / BRANDING -->
    {:else if activeTab === 'settings'}
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          method="POST"
          action="?/saveSettings"
          enctype="multipart/form-data"
          use:enhance={handleEnhance()}
          class="lg:col-span-8 glass rounded-3xl p-6 border border-border-subtle space-y-5"
        >
          <input type="hidden" name="app_logo_url_current" value={sLogoUrl} />
          <input type="hidden" name="pwa_enabled" value={sPwaEnabled ? 'true' : 'false'} />

          <div class="flex items-center gap-2 border-b border-border-subtle pb-3">
            <Palette size={18} class="text-brand-500" />
            <h2 class="font-bold text-base text-text-base">Identidad de Marca ({company.db_name})</h2>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label for="s-name" class="block text-xs font-bold text-text-muted mb-1">Nombre de la Aplicación *</label>
              <input id="s-name" type="text" name="app_name" bind:value={sAppName} required class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
            </div>
            <div>
              <label for="s-title" class="block text-xs font-bold text-text-muted mb-1">Título del Navegador *</label>
              <input id="s-title" type="text" name="app_title" bind:value={sAppTitle} required class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div>
              <label for="s-logo" class="block text-xs font-bold text-text-muted mb-1">Logotipo Principal (PNG/JPG/WebP)</label>
              <input id="s-logo" type="file" name="app_logo_file" accept="image/png,image/jpeg,image/webp" class="w-full text-xs text-text-muted file:mr-2 file:py-2 file:px-3 file:rounded-xl file:border-0 file:bg-brand-500/15 file:text-brand-500 file:font-semibold" />
            </div>
            <div>
              <label for="s-color" class="block text-xs font-bold text-text-muted mb-1">Color Primario</label>
              <div class="flex items-center gap-3">
                <input id="s-color" type="color" name="primary_color" bind:value={sPrimaryColor} class="h-10 w-14 rounded-xl border border-border-bold bg-transparent cursor-pointer" />
                <span class="font-mono text-xs text-text-muted">{sPrimaryColor}</span>
              </div>
            </div>
          </div>

          <div>
            <label for="s-width" class="block text-xs font-bold text-text-muted mb-1">
              Ancho del Logo en Login ({sLogoWidth} px)
            </label>
            <input id="s-width" type="range" name="app_logo_width" min="80" max="400" step="10" bind:value={sLogoWidth} class="w-full accent-brand-500" />
          </div>

          <div>
            <label for="s-footer" class="block text-xs font-bold text-text-muted mb-1">Texto del Pie de Página</label>
            <input id="s-footer" type="text" name="footer_text" bind:value={sFooterText} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
          </div>

          <label class="flex items-center gap-2.5 text-xs text-text-muted cursor-pointer">
            <input type="checkbox" bind:checked={sPwaEnabled} class="rounded border-border-bold text-brand-500" />
            <span>Habilitar instalación PWA para este cliente</span>
          </label>

          <div class="flex justify-end pt-3 border-t border-border-subtle">
            <button type="submit" disabled={submitting} class="btn-primary text-sm py-2.5 px-6">
              {#if submitting}<Loader2 size={16} class="animate-spin" />{/if}
              Guardar Parametrización
            </button>
          </div>
        </form>

        <!-- Vista Previa -->
        <div class="lg:col-span-4 space-y-4">
          <div class="glass rounded-3xl p-6 border border-border-subtle space-y-4">
            <p class="text-xs font-bold uppercase tracking-wider text-brand-500 flex items-center gap-1.5">
              <Sparkles size={14} /> Vista Previa (Branding)
            </p>
            <div class="rounded-2xl border border-border-subtle bg-surface-soft p-5 space-y-4">
              <div class="flex items-center gap-3">
                {#if sLogoUrl}
                  <img src={sLogoUrl} alt={sAppName} class="h-10 max-w-[140px] object-contain rounded-lg" />
                {/if}
                <span class="font-black text-base text-text-base">{sAppName || 'Sync2K'}</span>
              </div>
              <div class="h-2 rounded-full w-2/3" style="background-color: {sPrimaryColor}"></div>
              <p class="text-[11px] text-text-muted pt-3 border-t border-border-subtle">
                {sFooterText || '© Sync2K'}
              </p>
            </div>
            <p class="text-xs text-text-muted">
              Guardado directamente en la tabla <code class="font-mono text-text-base">system_settings</code> de <code class="font-mono text-emerald-500">{company.db_name}</code>.
            </p>
          </div>
        </div>
      </div>

    <!-- TAB 3: USUARIOS DE LA BD -->
    {:else if activeTab === 'users'}
      <div class="glass rounded-2xl border border-border-subtle overflow-hidden">
        {#if filteredUsers.length === 0}
          <div class="p-12 text-center text-xs text-text-muted">
            No hay usuarios en esta base de datos.
          </div>
        {:else}
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="border-b border-border-subtle bg-surface-soft text-[11px] font-bold uppercase tracking-wider text-text-muted">
                  <th class="py-3.5 px-4">Usuario</th>
                  <th class="py-3.5 px-4">Roles</th>
                  <th class="py-3.5 px-4">Usuario Profit</th>
                  <th class="py-3.5 px-4">Clave Local</th>
                  <th class="py-3.5 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border-subtle text-xs">
                {#each filteredUsers as u (u.id)}
                  <tr class="hover:bg-surface-soft/70">
                    <td class="py-3 px-4">
                      <div class="flex items-center gap-2">
                        <p class="font-bold text-text-base">{u.full_name}</p>
                        {#if !u.active}
                          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-500">
                            Inactivo
                          </span>
                        {/if}
                      </div>
                      <p class="text-text-muted">{u.email}</p>
                    </td>
                    <td class="py-3 px-4">
                      <div class="flex flex-wrap gap-1">
                        {#if u.roles.length === 0}
                          <span class="text-[11px] text-text-muted italic">Sin roles</span>
                        {:else}
                          {#each u.roles as r}
                            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-500/15 text-brand-500">
                              {r}
                            </span>
                          {/each}
                        {/if}
                      </div>
                    </td>
                    <td class="py-3 px-4 font-mono text-text-muted">{u.profit_user || '—'}</td>
                    <td class="py-3 px-4">
                      {#if u.has_password}
                        <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-500">
                          <CheckCircle2 size={11} /> Configurada
                        </span>
                      {:else}
                        <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-500">
                          <XCircle size={11} /> Sin clave local
                        </span>
                      {/if}
                    </td>
                    <td class="py-3 px-4 text-right">
                      <div class="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onclick={() => openEditUserRoles(u)}
                          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-soft hover:bg-surface-strong border border-border-subtle text-text-base font-semibold"
                        >
                          <ShieldCheck size={13} class="text-brand-500" />
                          Roles
                        </button>
                        <button
                          type="button"
                          onclick={() => {
                            resetUser = u;
                            resetPasswordVal = '';
                          }}
                          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-500/10 hover:bg-brand-500/20 text-brand-500 font-semibold"
                        >
                          <KeyRound size={13} />
                          {u.has_password ? 'Cambiar Clave' : 'Asignar Clave'}
                        </button>
                      </div>
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      </div>

    <!-- TAB 4: ROLES Y PERMISOS -->
    {:else if activeTab === 'roles'}
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <!-- Lista de Roles -->
        <div class="lg:col-span-4 space-y-3">
          <div class="glass rounded-2xl p-4 border border-border-subtle space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-sm font-bold text-text-base">Roles ({roles.length})</h2>
              <button
                type="button"
                onclick={startNewRole}
                class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold shadow-sm"
              >
                <Plus size={14} />
                Nuevo Rol
              </button>
            </div>

            <div class="relative">
              <Search size={14} class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                bind:value={roleSearch}
                placeholder="Filtrar roles..."
                class="w-full pl-8 pr-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs outline-none focus:border-brand-500"
              />
            </div>

            <div class="space-y-1.5 max-h-[600px] overflow-y-auto pr-1">
              {#if filteredRoles.length === 0}
                <p class="text-xs text-text-muted text-center py-6">No hay roles que coincidan.</p>
              {:else}
                {#each filteredRoles as r (r.id)}
                  <button
                    type="button"
                    onclick={() => selectRole(r)}
                    class="w-full text-left p-3 rounded-xl border transition-all {selectedRoleId === r.id
                      ? 'bg-brand-500/15 border-brand-500/50 shadow-sm'
                      : 'bg-surface-soft/70 border-border-subtle hover:bg-surface-strong'}"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-xs font-bold text-text-base truncate">{r.name}</span>
                      <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-surface-raised border border-border-subtle text-text-muted">
                        {r.users_count} usr
                      </span>
                    </div>
                    <div class="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
                      <span>{countEnabledModules(r.permissions)} permisos</span>
                      <span>•</span>
                      <span>
                        {r.branch_ids.length === 0 ? 'Todas las sedes' : `${r.branch_ids.length} sede(s)`}
                      </span>
                    </div>
                  </button>
                {/each}
              {/if}
            </div>
          </div>
        </div>

        <!-- Editor de Matriz de Permisos -->
        <div class="lg:col-span-8">
          <form
            method="POST"
            action="?/saveRole"
            use:enhance={handleEnhance((resData) => {
              if (resData?.roleId) {
                const updated = roles.find((r) => r.id === String(resData.roleId));
                if (updated) selectRole(updated);
              }
            })}
            class="glass rounded-2xl p-5 border border-border-subtle space-y-5"
          >
            <input type="hidden" name="role_id" value={selectedRoleId ?? ''} />
            <input type="hidden" name="permissions_json" value={JSON.stringify(rolePerms)} />
            <input type="hidden" name="branch_ids_json" value={JSON.stringify(roleBranchIds)} />

            <!-- Cabecera Rol -->
            <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-border-subtle">
              <div class="flex-1">
                <label for="role-name-input" class="block text-xs font-bold text-text-muted mb-1">
                  {selectedRoleId ? 'Editando Rol *' : 'Creando Nuevo Rol *'}
                </label>
                <input
                  id="role-name-input"
                  type="text"
                  name="name"
                  bind:value={roleName}
                  required
                  placeholder="Ej: Vendedor Mayorista, Cajero, Administrador"
                  class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm font-semibold outline-none focus:border-brand-500"
                />
              </div>

              <div class="flex items-center gap-2">
                {#if selectedRoleId}
                  <button
                    type="submit"
                    formaction="?/deleteRole"
                    onclick={(e) => {
                      if (!confirm(`¿Eliminar el rol "${roleName}"? Se desvinculará de sus usuarios.`)) {
                        e.preventDefault();
                      }
                    }}
                    disabled={submitting}
                    class="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-bold"
                  >
                    <Trash2 size={14} />
                    Eliminar
                  </button>
                {/if}
                <button
                  type="submit"
                  disabled={submitting}
                  class="btn-primary text-xs py-2.5 px-5"
                >
                  {#if submitting}<Loader2 size={14} class="animate-spin" />{:else}<Save size={14} />{/if}
                  {selectedRoleId ? 'Guardar Cambios' : 'Crear Rol'}
                </button>
              </div>
            </div>

            <!-- Alcance de Sucursales y Almacenes -->
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-2xl bg-surface-soft border border-border-subtle">
              <div>
                <p class="text-xs font-bold text-text-base mb-1">Restricción por Sucursales</p>
                <p class="text-[11px] text-text-muted mb-2.5">
                  Si no marcas ninguna, el rol tendrá acceso a todas las sucursales.
                </p>
                {#if branches.length === 0}
                  <p class="text-[11px] text-text-muted italic">Sin sucursales registradas.</p>
                {:else}
                  <div class="flex flex-wrap gap-1.5">
                    {#each branches as b (b.id)}
                      {@const selected = roleBranchIds.includes(b.id)}
                      <button
                        type="button"
                        onclick={() => toggleRoleBranch(b.id)}
                        class="px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all flex items-center gap-1.5 {selected
                          ? 'bg-brand-600 border-brand-600 text-white'
                          : 'bg-surface-raised border-border-subtle text-text-muted hover:text-text-base'}"
                      >
                        <Store size={12} />
                        {b.name}
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>

              <div>
                <label for="role-warehouses" class="block text-xs font-bold text-text-base mb-1">
                  Almacenes Permitidos (Profit)
                </label>
                <p class="text-[11px] text-text-muted mb-2">
                  Códigos separados por coma (ej: 01, 02). Vacío = acceso a todos.
                </p>
                <input
                  id="role-warehouses"
                  type="text"
                  name="warehouse_ids_raw"
                  bind:value={roleWarehouseInput}
                  placeholder="Ej: 01, 02, ALM1"
                  class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono"
                />
              </div>
            </div>

            <!-- Presets rápidos -->
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 text-xs font-bold text-text-base">
                <Lock size={14} class="text-brand-500" />
                Matriz de Permisos por Módulo
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onclick={() => (rolePerms = createFullPermissions())}
                  class="px-2.5 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold"
                >
                  Habilitar Todo
                </button>
                <button
                  type="button"
                  onclick={() => (rolePerms = createReadOnlyPermissions())}
                  class="px-2.5 py-1 rounded-lg bg-brand-500/10 hover:bg-brand-500/20 text-brand-500 text-[11px] font-bold"
                >
                  Solo Lectura
                </button>
                <button
                  type="button"
                  onclick={() => (rolePerms = createEmptyPermissions())}
                  class="px-2.5 py-1 rounded-lg bg-surface-soft hover:bg-surface-strong border border-border-subtle text-text-muted text-[11px] font-bold"
                >
                  Limpiar Todo
                </button>
              </div>
            </div>

            <!-- Módulos -->
            <div class="space-y-4">
              {#each PERMISSION_GROUPS as group (group.id)}
                <div class="rounded-2xl border border-border-subtle overflow-hidden bg-surface-soft/40">
                  <div class="px-4 py-2.5 bg-surface-soft border-b border-border-subtle flex items-center justify-between">
                    <span class="text-xs font-bold uppercase tracking-wider text-text-base">{group.label}</span>
                    <div class="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onclick={() => toggleGroupAll(group.id, true)}
                        class="text-brand-500 hover:underline font-semibold"
                      >
                        Marcar módulo
                      </button>
                      <span class="text-text-muted">/</span>
                      <button
                        type="button"
                        onclick={() => toggleGroupAll(group.id, false)}
                        class="text-text-muted hover:text-text-base font-semibold"
                      >
                        Quitar
                      </button>
                    </div>
                  </div>

                  <div class="overflow-x-auto">
                    <table class="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr class="border-b border-border-subtle text-[10px] font-bold uppercase text-text-muted bg-surface-raised/40">
                          <th class="py-2 px-3 min-w-[170px]">Módulo / Opción</th>
                          <th class="py-2 px-2 text-center">Ver</th>
                          <th class="py-2 px-2 text-center">Crear</th>
                          <th class="py-2 px-2 text-center">Editar</th>
                          <th class="py-2 px-2 text-center">Eliminar</th>
                          <th class="py-2 px-2 text-center">Anular</th>
                          <th class="py-2 px-2 text-center">Autorizar</th>
                          <th class="py-2 px-2 text-center">Otros</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-border-subtle/60">
                        {#each group.options as opt (opt.id)}
                          {@const flags = rolePerms[opt.id] || {}}
                          <tr class="hover:bg-surface-soft/80">
                            <td class="py-2 px-3 font-medium text-text-base">{opt.label}</td>
                            <td class="py-2 px-2 text-center">
                              <input
                                type="checkbox"
                                checked={Boolean(flags.read)}
                                onchange={() => togglePermFlag(opt.id, 'read')}
                                aria-label={`Ver ${opt.label}`}
                                class="rounded border-border-bold accent-brand-600 cursor-pointer"
                              />
                            </td>
                            <td class="py-2 px-2 text-center">
                              {#if !opt.onlyRead && !opt.onlyReadAndEdit}
                                <input
                                  type="checkbox"
                                  checked={Boolean(flags.create)}
                                  onchange={() => togglePermFlag(opt.id, 'create')}
                                  aria-label={`Crear ${opt.label}`}
                                  class="rounded border-border-bold accent-brand-600 cursor-pointer"
                                />
                              {:else}
                                <span class="text-text-muted/40">—</span>
                              {/if}
                            </td>
                            <td class="py-2 px-2 text-center">
                              {#if !opt.onlyRead && !opt.excludeUpdate}
                                <input
                                  type="checkbox"
                                  checked={Boolean(flags.update)}
                                  onchange={() => togglePermFlag(opt.id, 'update')}
                                  aria-label={`Editar ${opt.label}`}
                                  class="rounded border-border-bold accent-brand-600 cursor-pointer"
                                />
                              {:else}
                                <span class="text-text-muted/40">—</span>
                              {/if}
                            </td>
                            <td class="py-2 px-2 text-center">
                              {#if !opt.onlyRead && !opt.onlyReadAndEdit}
                                <input
                                  type="checkbox"
                                  checked={Boolean(flags.delete)}
                                  onchange={() => togglePermFlag(opt.id, 'delete')}
                                  aria-label={`Eliminar ${opt.label}`}
                                  class="rounded border-border-bold accent-brand-600 cursor-pointer"
                                />
                              {:else}
                                <span class="text-text-muted/40">—</span>
                              {/if}
                            </td>
                            <td class="py-2 px-2 text-center">
                              {#if opt.hasVoid}
                                <input
                                  type="checkbox"
                                  checked={Boolean(flags.void)}
                                  onchange={() => togglePermFlag(opt.id, 'void')}
                                  aria-label={`Anular ${opt.label}`}
                                  class="rounded border-border-bold accent-amber-500 cursor-pointer"
                                />
                              {:else}
                                <span class="text-text-muted/40">—</span>
                              {/if}
                            </td>
                            <td class="py-2 px-2 text-center">
                              {#if opt.hasAuthorize}
                                <input
                                  type="checkbox"
                                  checked={Boolean(flags.authorize)}
                                  onchange={() => togglePermFlag(opt.id, 'authorize')}
                                  aria-label={`Autorizar ${opt.label}`}
                                  class="rounded border-border-bold accent-emerald-600 cursor-pointer"
                                />
                              {:else}
                                <span class="text-text-muted/40">—</span>
                              {/if}
                            </td>
                            <td class="py-2 px-2 text-center">
                              {#if opt.hasOthers}
                                <input
                                  type="checkbox"
                                  checked={Boolean(flags.others)}
                                  onchange={() => togglePermFlag(opt.id, 'others')}
                                  aria-label={`Otros ${opt.label}`}
                                  class="rounded border-border-bold accent-brand-600 cursor-pointer"
                                />
                              {:else}
                                <span class="text-text-muted/40">—</span>
                              {/if}
                            </td>
                          </tr>
                        {/each}
                      </tbody>
                    </table>
                  </div>
                </div>
              {/each}
            </div>
          </form>
        </div>
      </div>
    {:else if activeTab === 'printers'}
      {#if printers.length === 0}
        <div class="glass rounded-2xl p-12 text-center border border-border-subtle space-y-2">
          <Printer size={36} class="mx-auto text-text-muted opacity-40" />
          <p class="font-bold text-text-base">No hay impresoras registradas en esta BD</p>
          <p class="text-xs text-text-muted">Agrega impresoras térmicas de red vinculadas a una sucursal y sublíneas.</p>
        </div>
      {:else}
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {#each printers as pr (pr.id)}
            <div class="glass rounded-3xl p-5 border border-border-subtle space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-2">
                    <h3 class="font-bold text-base text-text-base truncate">{pr.name}</h3>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold {pr.is_active ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-slate-500/15 text-text-muted'}">
                      {pr.is_active ? 'Activa' : 'Inactiva'}
                    </span>
                  </div>
                  <p class="text-xs font-mono text-text-muted mt-0.5">{pr.ip_address}:{pr.port}</p>
                  <p class="text-xs text-text-muted mt-0.5">Sucursal: <strong class="text-text-base">{pr.branch_name || pr.branch_id}</strong></p>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onclick={() => openEditPrinterModal(pr)}
                    class="p-2 rounded-xl border border-border-subtle bg-surface-soft hover:bg-surface-strong text-text-base"
                    title="Editar impresora"
                  >
                    <Edit size={14} />
                  </button>
                  <form method="POST" action="?/deletePrinter" use:enhance={handleEnhance()}>
                    <input type="hidden" name="printerId" value={pr.id} />
                    <button
                      type="submit"
                      onclick={(e) => { if (!confirm(`¿Eliminar la impresora "${pr.name}"?`)) e.preventDefault(); }}
                      class="p-2 rounded-xl border border-red-500/25 bg-red-500/10 hover:bg-red-500/20 text-red-500"
                      title="Eliminar impresora"
                    >
                      <Trash2 size={14} />
                    </button>
                  </form>
                </div>
              </div>
              <div class="flex flex-wrap gap-1">
                {#if pr.sublines.length === 0}
                  <span class="text-[11px] text-text-muted italic">Sin sublíneas asignadas</span>
                {:else}
                  {#each pr.sublines as sl}
                    <span class="px-2 py-0.5 rounded-md bg-surface-soft border border-border-subtle text-[11px] font-mono text-text-base">{sl}</span>
                  {/each}
                {/if}
              </div>
            </div>
          {/each}
        </div>
      {/if}
    {:else if activeTab === 'integrations'}
      {#if integrations.length === 0}
        <div class="glass rounded-2xl p-12 text-center border border-border-subtle space-y-2">
          <Plug size={36} class="mx-auto text-text-muted opacity-40" />
          <p class="font-bold text-text-base">No hay integraciones guardadas en esta BD</p>
          <p class="text-xs text-text-muted">Crea configuraciones para HKA, WispHub u otros servicios del cliente.</p>
        </div>
      {:else}
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          {#each integrations as integ (integ.id)}
            <div class="glass rounded-3xl p-5 border border-border-subtle space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-2">
                    <h3 class="font-bold text-base text-text-base truncate">{integ.name || integ.id}</h3>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-surface-soft border border-border-subtle text-text-muted">{integ.id}</span>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold {integ.is_active ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-slate-500/15 text-text-muted'}">
                      {integ.is_active ? 'Habilitada' : 'Deshabilitada'}
                    </span>
                  </div>
                  <p class="text-xs text-text-muted mt-1">
                    Proveedor: <strong class="text-text-base">{integ.provider || '—'}</strong> · Categoría: {integ.category || '—'} · Entorno: {integ.environment || 'production'}
                  </p>
                  {#if integ.base_url}
                    <p class="text-xs font-mono text-text-muted truncate mt-0.5">{integ.base_url}</p>
                  {/if}
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onclick={() => openEditIntegrationModal(integ)}
                    class="p-2 rounded-xl border border-border-subtle bg-surface-soft hover:bg-surface-strong text-text-base"
                    title="Editar integración"
                  >
                    <Edit size={14} />
                  </button>
                  <form method="POST" action="?/deleteIntegration" use:enhance={handleEnhance()}>
                    <input type="hidden" name="id" value={integ.id} />
                    <button
                      type="submit"
                      onclick={(e) => { if (!confirm(`¿Eliminar la integración "${integ.name || integ.id}"?`)) e.preventDefault(); }}
                      class="p-2 rounded-xl border border-red-500/25 bg-red-500/10 hover:bg-red-500/20 text-red-500"
                      title="Eliminar integración"
                    >
                      <Trash2 size={14} />
                    </button>
                  </form>
                </div>
              </div>
            </div>
          {/each}
        </div>
      {/if}
    {/if}
  {/if}
</div>

<!-- MODAL CREAR / EDITAR SUCURSAL -->
{#if showBranchModal}
  <div class="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-3xl bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden my-8">
      <div class="px-6 py-4 border-b border-border-subtle flex items-center justify-between bg-surface-soft">
        <div class="flex items-center gap-2.5">
          <Store size={20} class="text-brand-500" />
          <h2 class="font-bold text-base text-text-base">
            {editingBranchId ? 'Editar Sucursal y Agente' : 'Nueva Sucursal'}
          </h2>
        </div>
        <button type="button" onclick={() => (showBranchModal = false)} class="p-1.5 rounded-xl text-text-muted hover:text-text-base"><X size={18} /></button>
      </div>

      <form
        method="POST"
        action="?/saveBranch"
        enctype="multipart/form-data"
        use:enhance={handleEnhance(() => (showBranchModal = false))}
        class="p-6 space-y-4 max-h-[82vh] overflow-y-auto"
      >
        <input type="hidden" name="branchId" value={editingBranchId ?? ''} />
        <input type="hidden" name="logo_url_current" value={bLogoUrl} />
        <input type="hidden" name="profit_server_id" value={bServerId} />
        <input type="hidden" name="local_dns_alias" value={bDnsAlias} />
        <input type="hidden" name="active" value={bActive ? 'true' : 'false'} />
        <input type="hidden" name="sort_order" value={bSortOrder} />

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div><label for="b-name" class="block text-xs font-bold text-text-muted mb-1">Nombre de la Sede *</label><input id="b-name" type="text" name="name" bind:value={bName} required class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
          <div><label for="b-bname" class="block text-xs font-bold text-text-muted mb-1">Razón Social Fiscal</label><input id="b-bname" type="text" name="business_name" bind:value={bBusinessName} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
          <div><label for="b-rif" class="block text-xs font-bold text-text-muted mb-1">RIF</label><input id="b-rif" type="text" name="rif" bind:value={bRif} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
          <div><label for="b-phone" class="block text-xs font-bold text-text-muted mb-1">Teléfono</label><input id="b-phone" type="text" name="phone" bind:value={bPhone} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
        </div>

        <div><label for="b-addr" class="block text-xs font-bold text-text-muted mb-1">Dirección</label><input id="b-addr" type="text" name="address" bind:value={bAddress} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>

        <!-- Conexión Agente Profit -->
        <div class="p-4 rounded-2xl bg-surface-soft border border-border-subtle space-y-3">
          <p class="text-xs font-bold uppercase tracking-wider text-brand-500">Conexión con Agente Local Profit</p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label for="b-aurl" class="block text-xs font-bold text-text-muted mb-1">URL del Agente</label><input id="b-aurl" type="text" name="agent_url" bind:value={bAgentUrl} placeholder="http://192.168.1.50:3001" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono" /></div>
            <div>
              <label for="b-atok" class="block text-xs font-bold text-text-muted mb-1">Token de Seguridad (API Key)</label>
              <div class="flex gap-1.5">
                <input id="b-atok" type="text" name="agent_token" bind:value={bAgentToken} class="flex-1 px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono" />
                <button
                  type="button"
                  onclick={generateRandomToken}
                  title="Genera una nueva API Key aleatoria (debes actualizarla también en API_KEY del .env del agente)"
                  class="px-2.5 py-2 rounded-xl bg-brand-500/15 text-brand-500 text-xs font-bold hover:bg-brand-500/25 cursor-pointer"
                >
                  Gen
                </button>
              </div>
            </div>
            <div><label for="b-codes" class="block text-xs font-bold text-text-muted mb-1">Códigos Sucursal Profit (sep. coma)</label><input id="b-codes" type="text" name="profit_branch_codes" bind:value={bCodes} placeholder="01, 02" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono" /></div>
            <div><label for="b-wh" class="block text-xs font-bold text-text-muted mb-1">Almacén por Defecto</label><input id="b-wh" type="text" name="default_warehouse" bind:value={bDefWarehouse} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono" /></div>
            <div><label for="b-sel" class="block text-xs font-bold text-text-muted mb-1">Vendedor por Defecto</label><input id="b-sel" type="text" name="default_seller" bind:value={bDefSeller} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono" /></div>
            <div><label for="b-dec" class="block text-xs font-bold text-text-muted mb-1">Unidades con Decimales</label><input id="b-dec" type="text" name="allow_decimals_units" bind:value={bAllowDecimals} placeholder="MTS, MTS2, KG" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs" /></div>
          </div>
        </div>

        <!-- SQL Server Config -->
        <div class="p-4 rounded-2xl bg-surface-soft border border-border-subtle space-y-3">
          <p class="text-xs font-bold uppercase tracking-wider text-text-muted">SQL Server Profit (opcional, si el agente lo lee de BD)</p>
          <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div class="sm:col-span-2"><label for="b-sqls" class="block text-[11px] font-bold text-text-muted mb-1">Host / Instancia</label><input id="b-sqls" type="text" name="sql_server" bind:value={bSqlServer} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono" /></div>
            <div><label for="b-sqld" class="block text-[11px] font-bold text-text-muted mb-1">Base SQL</label><input id="b-sqld" type="text" name="sql_database" bind:value={bSqlDatabase} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono" /></div>
            <div><label for="b-sqlp" class="block text-[11px] font-bold text-text-muted mb-1">Puerto</label><input id="b-sqlp" type="number" name="sql_port" bind:value={bSqlPort} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono" /></div>
            <div><label for="b-sqlu" class="block text-[11px] font-bold text-text-muted mb-1">Usuario SQL</label><input id="b-sqlu" type="text" name="sql_user" bind:value={bSqlUser} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono" /></div>
          </div>
          <div>
            <label for="b-sqlpw" class="block text-[11px] font-bold text-text-muted mb-1">Contraseña SQL (dejar vacío para conservar)</label>
            <input id="b-sqlpw" type="password" name="sql_password" bind:value={bSqlPassword} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs" />
          </div>
        </div>

        <label class="flex items-center gap-2 text-xs text-text-muted cursor-pointer">
          <input type="checkbox" bind:checked={bActive} class="rounded border-border-bold" />
          <span>Sucursal activa</span>
        </label>

        <div class="flex items-center justify-end gap-3 pt-4 border-t border-border-subtle">
          <button type="button" onclick={() => (showBranchModal = false)} class="px-4 py-2.5 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted">Cancelar</button>
          <button type="submit" disabled={submitting} class="btn-primary text-sm py-2.5 px-5">
            {#if submitting}<Loader2 size={16} class="animate-spin" />{/if}
            Guardar Sucursal
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<!-- MODAL CREAR ADMIN EN BD DEL CLIENTE -->
{#if showAdminModal}
  <div class="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-md bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden">
      <div class="px-6 py-4 border-b border-border-subtle bg-surface-soft flex items-center justify-between">
        <h2 class="font-bold text-base text-text-base">Nuevo Administrador en {company?.db_name}</h2>
        <button type="button" onclick={() => (showAdminModal = false)} class="p-1 text-text-muted"><X size={18} /></button>
      </div>
      <form method="POST" action="?/createAdminUser" use:enhance={handleEnhance(() => (showAdminModal = false))} class="p-6 space-y-4">
        <div><label for="ua-email" class="block text-xs font-bold text-text-muted mb-1">Correo *</label><input id="ua-email" type="email" name="email" bind:value={newAdmEmail} required class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
        <div><label for="ua-pass" class="block text-xs font-bold text-text-muted mb-1">Contraseña *</label><input id="ua-pass" type="password" name="password" bind:value={newAdmPassword} required minlength="6" class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
        <div><label for="ua-name" class="block text-xs font-bold text-text-muted mb-1">Nombre Completo</label><input id="ua-name" type="text" name="full_name" bind:value={newAdmName} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
        <div><label for="ua-prof" class="block text-xs font-bold text-text-muted mb-1">Usuario Profit (co_us_in)</label><input id="ua-prof" type="text" name="profit_user" bind:value={newAdmProfit} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm font-mono" /></div>
        <div class="flex justify-end gap-3 pt-2">
          <button type="button" onclick={() => (showAdminModal = false)} class="px-4 py-2 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted">Cancelar</button>
          <button type="submit" disabled={submitting} class="btn-primary text-sm py-2 px-5">
            {#if submitting}<Loader2 size={15} class="animate-spin" />{/if}
            Guardar
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<!-- MODAL CAMBIAR / ASIGNAR CLAVE -->
{#if resetUser}
  <div class="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-md bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden">
      <div class="px-6 py-4 border-b border-border-subtle bg-surface-soft flex items-center justify-between">
        <h2 class="font-bold text-base text-text-base">Clave Local: {resetUser.full_name}</h2>
        <button type="button" onclick={() => (resetUser = null)} class="p-1 text-text-muted"><X size={18} /></button>
      </div>
      <form method="POST" action="?/resetUserPassword" use:enhance={handleEnhance(() => (resetUser = null))} class="p-6 space-y-4">
        <input type="hidden" name="user_id" value={resetUser.id} />
        <p class="text-xs text-text-muted">Correo: <strong class="text-text-base">{resetUser.email}</strong></p>
        <div>
          <label for="ru-pass" class="block text-xs font-bold text-text-muted mb-1">Nueva Contraseña Local *</label>
          <input id="ru-pass" type="password" name="password" bind:value={resetPasswordVal} required minlength="6" placeholder="Mínimo 6 caracteres" class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
        </div>
        <div class="flex justify-end gap-3 pt-2">
          <button type="button" onclick={() => (resetUser = null)} class="px-4 py-2 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted">Cancelar</button>
          <button type="submit" disabled={submitting} class="btn-primary text-sm py-2 px-5">
            {#if submitting}<Loader2 size={15} class="animate-spin" />{/if}
            Guardar Clave
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<!-- MODAL ROLES Y ESTADO DEL USUARIO -->
{#if editingUserRoles}
  <div class="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-lg bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden">
      <div class="px-6 py-4 border-b border-border-subtle bg-surface-soft flex items-center justify-between">
        <div class="flex items-center gap-2">
          <ShieldCheck size={18} class="text-brand-500" />
          <h2 class="font-bold text-base text-text-base">Roles y Estado: {editingUserRoles.full_name}</h2>
        </div>
        <button type="button" onclick={() => (editingUserRoles = null)} class="p-1 text-text-muted hover:text-text-base"><X size={18} /></button>
      </div>

      <form
        method="POST"
        action="?/updateUserRoles"
        use:enhance={handleEnhance(() => (editingUserRoles = null))}
        class="p-6 space-y-4"
      >
        <input type="hidden" name="user_id" value={editingUserRoles.id} />
        <input type="hidden" name="role_ids_json" value={JSON.stringify(userRoleIds)} />

        <p class="text-xs text-text-muted">Correo: <strong class="text-text-base">{editingUserRoles.email}</strong></p>

        <label class="flex items-center gap-2.5 p-3 rounded-xl bg-surface-soft border border-border-subtle cursor-pointer">
          <input
            type="checkbox"
            name="active"
            bind:checked={userActiveFlag}
            class="rounded border-border-bold accent-brand-600"
          />
          <span class="text-xs font-bold text-text-base">Usuario activo en el sistema</span>
        </label>

        <div>
          <p class="text-xs font-bold text-text-muted mb-2">Roles asignados ({userRoleIds.length})</p>
          {#if roles.length === 0}
            <p class="text-xs text-text-muted italic">No hay roles definidos en esta empresa. Crea uno primero en la pestaña Roles y Permisos.</p>
          {:else}
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
              {#each roles as r (r.id)}
                {@const checked = userRoleIds.includes(r.id)}
                <button
                  type="button"
                  onclick={() => toggleUserRoleChoice(r.id)}
                  class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs font-semibold transition-all {checked
                    ? 'bg-brand-500/15 border-brand-500 text-brand-500'
                    : 'bg-surface-soft border-border-subtle text-text-base hover:bg-surface-strong'}"
                >
                  <span class="truncate">{r.name}</span>
                  {#if checked}
                    <CheckCircle2 size={14} class="shrink-0" />
                  {/if}
                </button>
              {/each}
            </div>
          {/if}
        </div>

        <div class="flex justify-end gap-3 pt-2 border-t border-border-subtle">
          <button type="button" onclick={() => (editingUserRoles = null)} class="px-4 py-2 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted">Cancelar</button>
          <button type="submit" disabled={submitting} class="btn-primary text-sm py-2 px-5">
            {#if submitting}<Loader2 size={15} class="animate-spin" />{/if}
            Guardar Cambios
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<!-- MODAL IMPRESORA -->
{#if showPrinterModal}
  <div class="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-lg bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden">
      <div class="px-6 py-4 border-b border-border-subtle bg-surface-soft flex items-center justify-between">
        <div class="flex items-center gap-2">
          <Printer size={18} class="text-brand-500" />
          <h2 class="font-bold text-base text-text-base">{editingPrinterId ? 'Editar Impresora' : 'Nueva Impresora'}</h2>
        </div>
        <button type="button" onclick={() => (showPrinterModal = false)} class="p-1 text-text-muted hover:text-text-base"><X size={18} /></button>
      </div>

      <form method="POST" action="?/savePrinter" use:enhance={handleEnhance(() => (showPrinterModal = false))} class="p-6 space-y-4">
        <input type="hidden" name="printerId" value={editingPrinterId ?? ''} />

        <div>
          <label for="printer-name" class="block text-xs font-bold text-text-muted mb-1">Nombre *</label>
          <input id="printer-name" name="name" type="text" bind:value={pName} required placeholder="Ej: Impresora Galpón 1" class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm outline-none focus:border-brand-500" />
        </div>

        <div class="grid grid-cols-3 gap-3">
          <div class="col-span-2">
            <label for="printer-ip" class="block text-xs font-bold text-text-muted mb-1">Dirección IP *</label>
            <input id="printer-ip" name="ip_address" type="text" bind:value={pIpAddress} required placeholder="192.168.1.50" class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm font-mono outline-none focus:border-brand-500" />
          </div>
          <div>
            <label for="printer-port" class="block text-xs font-bold text-text-muted mb-1">Puerto</label>
            <input id="printer-port" name="port" type="number" bind:value={pPort} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm font-mono outline-none focus:border-brand-500" />
          </div>
        </div>

        <div>
          <label for="printer-branch" class="block text-xs font-bold text-text-muted mb-1">Sucursal *</label>
          <select id="printer-branch" name="branch_id" bind:value={pBranchId} required class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm outline-none focus:border-brand-500">
            {#each branches as b (b.id)}
              <option value={b.id}>{b.name}</option>
            {/each}
          </select>
        </div>

        <div>
          <label for="printer-sublines" class="block text-xs font-bold text-text-muted mb-1">Sublíneas (separadas por coma)</label>
          <input id="printer-sublines" name="sublines" type="text" bind:value={pSublines} placeholder="0101, 0102" class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm font-mono outline-none focus:border-brand-500" />
        </div>

        <label class="flex items-center gap-2.5 p-3 rounded-xl bg-surface-soft border border-border-subtle cursor-pointer">
          <input type="checkbox" name="is_active" bind:checked={pIsActive} class="rounded border-border-bold accent-brand-600" />
          <span class="text-xs font-bold text-text-base">Impresora activa</span>
        </label>

        <div class="flex justify-end gap-3 pt-2 border-t border-border-subtle">
          <button type="button" onclick={() => (showPrinterModal = false)} class="px-4 py-2 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted">Cancelar</button>
          <button type="submit" disabled={submitting} class="btn-primary text-sm py-2 px-5">
            {#if submitting}<Loader2 size={15} class="animate-spin" />{/if}
            Guardar Impresora
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<!-- MODAL INTEGRACIÓN -->
{#if showIntegrationModal}
  <div class="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-2xl bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden my-8">
      <div class="px-6 py-4 border-b border-border-subtle bg-surface-soft flex items-center justify-between">
        <div class="flex items-center gap-2">
          <Plug size={18} class="text-brand-500" />
          <h2 class="font-bold text-base text-text-base">{editingIntegrationId ? `Editar Integración (${editingIntegrationId})` : 'Nueva Integración'}</h2>
        </div>
        <button type="button" onclick={() => (showIntegrationModal = false)} class="p-1 text-text-muted hover:text-text-base"><X size={18} /></button>
      </div>

      <form method="POST" action="?/saveIntegration" use:enhance={handleEnhance(() => (showIntegrationModal = false))} class="p-6 space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label for="int-id" class="block text-xs font-bold text-text-muted mb-1">ID (clave única) *</label>
            <input id="int-id" name="id" type="text" bind:value={intId} readonly={Boolean(editingIntegrationId)} required placeholder="the_factory_hka" class="w-full px-3.5 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm font-mono outline-none focus:border-brand-500" />
          </div>
          <div>
            <label for="int-name" class="block text-xs font-bold text-text-muted mb-1">Nombre</label>
            <input id="int-name" name="name" type="text" bind:value={intName} placeholder="The Factory HKA" class="w-full px-3.5 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm outline-none focus:border-brand-500" />
          </div>
          <div>
            <label for="int-provider" class="block text-xs font-bold text-text-muted mb-1">Proveedor</label>
            <input id="int-provider" name="provider" type="text" bind:value={intProvider} placeholder="hka | wisphub" class="w-full px-3.5 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm outline-none focus:border-brand-500" />
          </div>
          <div>
            <label for="int-category" class="block text-xs font-bold text-text-muted mb-1">Categoría</label>
            <select id="int-category" name="category" bind:value={intCategory} class="w-full px-3.5 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm outline-none focus:border-brand-500">
              <option value="billing">billing</option>
              <option value="isp">isp</option>
              <option value="payment">payment</option>
              <option value="banking">banking</option>
            </select>
          </div>
          <div>
            <label for="int-env" class="block text-xs font-bold text-text-muted mb-1">Entorno</label>
            <select id="int-env" name="environment" bind:value={intEnvironment} class="w-full px-3.5 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm outline-none focus:border-brand-500">
              <option value="production">production</option>
              <option value="sandbox">sandbox</option>
              <option value="demo">demo</option>
            </select>
          </div>
          <div>
            <label for="int-url" class="block text-xs font-bold text-text-muted mb-1">Base URL</label>
            <input id="int-url" name="base_url" type="text" bind:value={intBaseUrl} placeholder="https://..." class="w-full px-3.5 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs font-mono outline-none focus:border-brand-500" />
          </div>
        </div>

        <div>
          <label for="int-desc" class="block text-xs font-bold text-text-muted mb-1">Descripción</label>
          <input id="int-desc" name="description" type="text" bind:value={intDescription} class="w-full px-3.5 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm outline-none focus:border-brand-500" />
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label for="int-creds" class="block text-xs font-bold text-text-muted mb-1">Credentials (JSON)</label>
            <textarea id="int-creds" name="credentials_json" bind:value={intCredentialsJson} rows="5" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs font-mono outline-none focus:border-brand-500"></textarea>
          </div>
          <div>
            <label for="int-opts" class="block text-xs font-bold text-text-muted mb-1">Options (JSON)</label>
            <textarea id="int-opts" name="options_json" bind:value={intOptionsJson} rows="5" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs font-mono outline-none focus:border-brand-500"></textarea>
          </div>
        </div>

        <label class="flex items-center gap-2.5 p-3 rounded-xl bg-surface-soft border border-border-subtle cursor-pointer">
          <input type="checkbox" name="is_active" bind:checked={intIsActive} class="rounded border-border-bold accent-brand-600" />
          <span class="text-xs font-bold text-text-base">Integración habilitada</span>
        </label>

        <div class="flex justify-end gap-3 pt-2 border-t border-border-subtle">
          <button type="button" onclick={() => (showIntegrationModal = false)} class="px-4 py-2 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted">Cancelar</button>
          <button type="submit" disabled={submitting} class="btn-primary text-sm py-2 px-5">
            {#if submitting}<Loader2 size={15} class="animate-spin" />{/if}
            Guardar Integración
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}
