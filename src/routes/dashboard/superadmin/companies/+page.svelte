<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { fade } from 'svelte/transition';
  import { toast } from 'svelte-sonner';
  import {
    Building2,
    Plus,
    Edit,
    CreditCard,
    CheckCircle2,
    XCircle,
    Clock,
    Database,
    Layers,
    Users,
    Store,
    Search,
    Trash2,
    PauseCircle,
    PlayCircle,
    Calendar,
    Wallet,
    X,
    Loader2,
    Crown,
    ShieldCheck,
    Server,
    AlertTriangle,
    UserPlus,
    SlidersHorizontal,
  } from 'lucide-svelte';
  import type { PageData } from './$types';
  import type {
    CompanyWithSubscription,
    PaymentMethod,
    SubscriptionPlan,
  } from '$lib/server/saas';

  let { data }: { data: PageData } = $props();

  let companies = $derived((data.companies ?? []) as CompanyWithSubscription[]);
  let plans = $derived((data.plans ?? []) as SubscriptionPlan[]);
  let paymentMethods = $derived((data.paymentMethods ?? []) as PaymentMethod[]);
  let canCreate = $derived(Boolean(data.canCreate));
  let canDelete = $derived(Boolean(data.canDelete));
  let pgError = $derived(data.pgError);

  let activeTab = $state<'companies' | 'plans' | 'methods'>('companies');
  let searchQuery = $state('');
  let statusFilter = $state<'all' | 'active' | 'warning' | 'blocked'>('all');
  let submitting = $state(false);

  let stats = $derived.by(() => {
    const total = companies.length;
    const active = companies.filter((c) => c.summary.effectiveStatus === 'active').length;
    const warning = companies.filter(
      (c) =>
        c.summary.effectiveStatus === 'expiring_soon' ||
        c.summary.effectiveStatus === 'grace' ||
        c.summary.effectiveStatus === 'no_subscription'
    ).length;
    const blocked = companies.filter(
      (c) =>
        c.summary.effectiveStatus === 'expired' ||
        c.summary.effectiveStatus === 'suspended'
    ).length;
    return { total, active, warning, blocked };
  });

  let filteredCompanies = $derived.by(() => {
    const q = searchQuery.trim().toLowerCase();
    return companies.filter((c) => {
      const matchesQuery =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        (c.rif ?? '').toLowerCase().includes(q) ||
        (c.business_name ?? '').toLowerCase().includes(q);

      if (!matchesQuery) return false;

      if (statusFilter === 'active') return c.summary.effectiveStatus === 'active';
      if (statusFilter === 'warning') {
        return (
          c.summary.effectiveStatus === 'expiring_soon' ||
          c.summary.effectiveStatus === 'grace' ||
          c.summary.effectiveStatus === 'no_subscription'
        );
      }
      if (statusFilter === 'blocked') {
        return (
          c.summary.effectiveStatus === 'expired' ||
          c.summary.effectiveStatus === 'suspended'
        );
      }
      return true;
    });
  });

  // Modal Empresa (General + Infraestructura / BD Dedicada)
  let showCompanyModal = $state(false);
  let editingCompanyId = $state<string | null>(null);
  let companyModalTab = $state<'general' | 'infra'>('general');
  let editingCompany = $derived(companies.find((c) => c.id === editingCompanyId) ?? null);
  let companyCode = $state('');
  let companyName = $state('');
  let companyBusinessName = $state('');
  let companyRif = $state('');
  let companyEmail = $state('');
  let companyPhone = $state('');
  let companyAddress = $state('');
  let companyLogoUrl = $state('');
  let companyColor = $state('#3b82f6');
  let companyStatus = $state<'active' | 'trial' | 'suspended' | 'cancelled'>('active');
  let companyIsOwner = $state(false);
  let companyPlanId = $state('');
  let companyBillingCycle = $state<'monthly' | 'yearly'>('monthly');
  let companyEndsAt = $state('');
  let companyDbName = $state('');
  let companyAppDomain = $state('');
  let companyAgentUrl = $state('');
  let companyAgentToken = $state('');
  let autoProvisionDb = $state(true);
  let initAdminEmail = $state('');
  let initAdminPassword = $state('');
  let initAdminName = $state('');
  let initAdminProfitUser = $state('PROFIT');
  let clientAdminEmail = $state('');
  let clientAdminPassword = $state('');
  let clientAdminName = $state('');
  let clientAdminProfitUser = $state('PROFIT');

  // Modal Eliminar Empresa
  let showDeleteModal = $state(false);
  let deletingCompany = $state<CompanyWithSubscription | null>(null);
  let deleteAdminPassword = $state('');

  function openDeleteCompanyModal(c: CompanyWithSubscription) {
    deletingCompany = c;
    deleteAdminPassword = '';
    showDeleteModal = true;
  }

  function closeDeleteCompanyModal() {
    showDeleteModal = false;
    deletingCompany = null;
    deleteAdminPassword = '';
  }

  function openNewCompanyModal() {
    editingCompanyId = null;
    companyModalTab = 'general';
    companyCode = '';
    companyName = '';
    companyBusinessName = '';
    companyRif = '';
    companyEmail = '';
    companyPhone = '';
    companyAddress = '';
    companyLogoUrl = '';
    companyColor = '#3b82f6';
    companyStatus = 'active';
    companyIsOwner = false;
    companyDbName = '';
    companyAppDomain = '';
    companyAgentUrl = 'http://localhost:3001';
    companyAgentToken = '';
    autoProvisionDb = true;
    initAdminEmail = '';
    initAdminPassword = '';
    initAdminName = '';
    initAdminProfitUser = 'PROFIT';
    companyPlanId = plans.find((p) => p.is_active)?.id ?? '';
    companyBillingCycle = 'monthly';
    companyEndsAt = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    showCompanyModal = true;
  }

  function openEditCompanyModal(c: CompanyWithSubscription) {
    editingCompanyId = c.id;
    companyModalTab = 'general';
    companyCode = c.code;
    companyName = c.name;
    companyBusinessName = c.business_name ?? '';
    companyRif = c.rif ?? '';
    companyEmail = c.email ?? '';
    companyPhone = c.phone ?? '';
    companyAddress = c.address ?? '';
    companyLogoUrl = c.logo_url ?? '';
    companyColor = c.primary_color || '#3b82f6';
    companyStatus = c.status;
    companyIsOwner = c.is_platform_owner;
    companyDbName = c.db_name ?? `sync2k_${c.code}`;
    companyAppDomain = c.app_domain ?? '';
    companyAgentUrl = c.agent_url ?? '';
    companyAgentToken = c.agent_token ?? '';
    companyPlanId = c.subscription?.plan_id ?? '';
    companyBillingCycle = c.subscription?.billing_cycle === 'yearly' ? 'yearly' : 'monthly';
    companyEndsAt = c.subscription?.ends_at ? c.subscription.ends_at.slice(0, 10) : '';
    clientAdminEmail = c.email ?? '';
    clientAdminPassword = '';
    clientAdminName = `Admin ${c.name}`;
    clientAdminProfitUser = 'PROFIT';
    showCompanyModal = true;
  }

  // Modal Suscripción
  let showSubModal = $state(false);
  let subCompany = $state<CompanyWithSubscription | null>(null);
  let subPlanId = $state('');
  let subCycle = $state<'monthly' | 'yearly' | 'custom'>('monthly');
  let subStatus = $state<'active' | 'trial' | 'past_due' | 'suspended' | 'cancelled'>('active');
  let subStartsAt = $state('');
  let subEndsAt = $state('');
  let subGraceDays = $state(5);
  let subAutoBlock = $state(true);
  let subCustomPrice = $state('');
  let subNotes = $state('');

  function openSubscriptionModal(c: CompanyWithSubscription) {
    subCompany = c;
    subPlanId = c.subscription?.plan_id ?? plans.find((p) => p.is_active)?.id ?? plans[0]?.id ?? '';
    subCycle = c.subscription?.billing_cycle ?? 'monthly';
    subStatus = c.subscription?.status ?? 'active';
    subStartsAt = c.subscription?.starts_at
      ? c.subscription.starts_at.slice(0, 10)
      : new Date().toISOString().slice(0, 10);
    subEndsAt = c.subscription?.ends_at
      ? c.subscription.ends_at.slice(0, 10)
      : new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    subGraceDays = c.subscription?.grace_days ?? 5;
    subAutoBlock = c.subscription?.auto_block ?? !c.is_platform_owner;
    subCustomPrice =
      c.subscription?.custom_price !== null && c.subscription?.custom_price !== undefined
        ? String(c.subscription.custom_price)
        : '';
    subNotes = c.subscription?.notes ?? '';
    showSubModal = true;
  }

  function addMonthsToSubEnd(months: number) {
    const base = subEndsAt ? new Date(`${subEndsAt}T00:00:00Z`) : new Date();
    const startFrom = base.getTime() > Date.now() ? base : new Date();
    startFrom.setUTCMonth(startFrom.getUTCMonth() + months);
    subEndsAt = startFrom.toISOString().slice(0, 10);
  }

  // Modal Plan
  let showPlanModal = $state(false);
  let editingPlanId = $state<string | null>(null);
  let planCode = $state('');
  let planName = $state('');
  let planDescription = $state('');
  let planMonthly = $state(49);
  let planYearly = $state(490);
  let planCurrency = $state('USD');
  let planMaxBranches = $state(1);
  let planMaxUsers = $state(5);
  let planGraceDays = $state(5);
  let planSortOrder = $state(0);
  let planIsActive = $state(true);
  let planFeaturesText = $state('');

  function openNewPlanModal() {
    editingPlanId = null;
    planCode = '';
    planName = '';
    planDescription = '';
    planMonthly = 49;
    planYearly = 490;
    planCurrency = 'USD';
    planMaxBranches = 1;
    planMaxUsers = 5;
    planGraceDays = 5;
    planSortOrder = plans.length + 1;
    planIsActive = true;
    planFeaturesText = '1 Sucursal\nHasta 5 usuarios';
    showPlanModal = true;
  }

  function openEditPlanModal(p: SubscriptionPlan) {
    editingPlanId = p.id;
    planCode = p.code;
    planName = p.name;
    planDescription = p.description ?? '';
    planMonthly = p.price_monthly;
    planYearly = p.price_yearly;
    planCurrency = p.currency;
    planMaxBranches = p.max_branches;
    planMaxUsers = p.max_users;
    planGraceDays = p.grace_days;
    planSortOrder = p.sort_order;
    planIsActive = p.is_active;
    planFeaturesText = (p.features ?? []).join('\n');
    showPlanModal = true;
  }

  // Modal Método de Pago
  let showMethodModal = $state(false);
  let editingMethodId = $state<string | null>(null);
  let methodCode = $state('');
  let methodLabel = $state('');
  let methodCurrency = $state('USD');
  let methodSortOrder = $state(0);
  let methodIsActive = $state(true);
  let methodBank = $state('');
  let methodHolder = $state('');
  let methodRif = $state('');
  let methodPhone = $state('');
  let methodAccountNumber = $state('');
  let methodEmail = $state('');
  let methodPayId = $state('');
  let methodNetwork = $state('');
  let methodInstructions = $state('');

  function openNewMethodModal() {
    editingMethodId = null;
    methodCode = '';
    methodLabel = '';
    methodCurrency = 'USD';
    methodSortOrder = paymentMethods.length + 1;
    methodIsActive = true;
    methodBank = '';
    methodHolder = '';
    methodRif = '';
    methodPhone = '';
    methodAccountNumber = '';
    methodEmail = '';
    methodPayId = '';
    methodNetwork = '';
    methodInstructions = '';
    showMethodModal = true;
  }

  function openEditMethodModal(m: PaymentMethod) {
    editingMethodId = m.id;
    methodCode = m.code;
    methodLabel = m.label;
    methodCurrency = m.currency;
    methodSortOrder = m.sort_order;
    methodIsActive = m.is_active;
    methodBank = m.details?.bank ?? '';
    methodHolder = m.details?.holder ?? '';
    methodRif = m.details?.rif ?? '';
    methodPhone = m.details?.phone ?? '';
    methodAccountNumber = m.details?.account_number ?? '';
    methodEmail = m.details?.email ?? '';
    methodPayId = m.details?.pay_id ?? '';
    methodNetwork = m.details?.network ?? '';
    methodInstructions = m.details?.instructions ?? '';
    showMethodModal = true;
  }

  function formatDate(iso: string | null) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('es-VE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  function statusBadge(summary: CompanyWithSubscription['summary']) {
    switch (summary.effectiveStatus) {
      case 'active':
        return {
          label: 'Activa',
          cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
        };
      case 'expiring_soon':
        return {
          label: `Por vencer (${summary.daysRemaining ?? 0}d)`,
          cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
        };
      case 'grace':
        return {
          label: `En gracia (${summary.graceDaysLeft}d)`,
          cls: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30',
        };
      case 'expired':
        return {
          label: 'Vencida',
          cls: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30',
        };
      case 'suspended':
        return {
          label: 'Suspendida',
          cls: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30',
        };
      default:
        return {
          label: 'Sin plan',
          cls: 'bg-surface-strong text-text-muted border-border-bold',
        };
    }
  }

  function handleEnhanceResult(onSuccessClose?: () => void) {
    return () => {
      submitting = true;
      return async ({ result }: { result: any }) => {
        submitting = false;
        if (result.type === 'success') {
          toast.success(String(result.data?.message || 'Operación guardada correctamente.'));
          if (onSuccessClose) onSuccessClose();
          await invalidateAll();
        } else if (result.type === 'failure') {
          toast.error(String(result.data?.error || 'Ocurrió un error al guardar.'));
        } else if (result.type === 'error') {
          toast.error('Error inesperado en el servidor.');
        }
      };
    };
  }
</script>

<div class="space-y-6" transition:fade>
  <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
    <div class="flex items-center gap-3">
      <div class="p-2.5 rounded-2xl bg-brand-500/15 text-brand-500 border border-brand-500/20">
        <Building2 size={24} />
      </div>
      <div>
        <h1 class="text-2xl font-bold tracking-tight text-text-base">
          Empresas, Planes y Pagos
        </h1>
        <p class="text-sm text-text-muted">
          Administración multi-empresa, vigencias por plan y cuentas receptoras.
        </p>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      {#if activeTab === 'companies'}
        <!-- Botón Sincronizar Esquemas BD oculto temporalmente
        <form method="POST" action="?/syncAllSchemas" use:enhance={handleEnhanceResult()}>
          <button
            type="submit"
            disabled={submitting}
            class="px-4 py-2.5 rounded-xl border border-border-bold bg-surface-soft hover:bg-surface-strong text-text-base text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            title="Aplica el esquema actualizado (tablas/índices faltantes) a todas las BDs de empresas"
          >
            {#if submitting}<Loader2 size={15} class="animate-spin" />{:else}<Database size={15} class="text-brand-500" />{/if}
            Sincronizar Esquemas BD
          </button>
        </form>
        -->
        {#if canCreate}
          <button onclick={openNewCompanyModal} class="btn-primary text-sm py-2.5 px-5">
            <Plus size={18} />
            Nueva Empresa
          </button>
        {/if}
      {:else if activeTab === 'plans'}
        <button onclick={openNewPlanModal} class="btn-primary text-sm py-2.5 px-5">
          <Plus size={18} />
          Nuevo Plan
        </button>
      {:else if activeTab === 'methods'}
        <button onclick={openNewMethodModal} class="btn-primary text-sm py-2.5 px-5">
          <Plus size={18} />
          Nuevo Método
        </button>
      {/if}
    </div>
  </div>

  {#if pgError}
    <div class="glass rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 flex items-start gap-3">
      <Database size={22} class="text-amber-500 shrink-0 mt-0.5" />
      <div>
        <h2 class="font-bold text-text-base">PostgreSQL local no disponible o sin migrar</h2>
        <p class="text-sm text-text-muted">{pgError.message}</p>
      </div>
    </div>
  {/if}

  <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
    <div class="glass rounded-2xl p-4 border border-border-subtle flex items-center justify-between">
      <div>
        <p class="text-xs font-bold uppercase tracking-wider text-text-muted">Total Empresas</p>
        <p class="text-2xl font-black text-text-base mt-1">{stats.total}</p>
      </div>
      <div class="p-3 rounded-xl bg-brand-500/15 text-brand-500"><Building2 size={20} /></div>
    </div>
    <div class="glass rounded-2xl p-4 border border-border-subtle flex items-center justify-between">
      <div>
        <p class="text-xs font-bold uppercase tracking-wider text-text-muted">Activas</p>
        <p class="text-2xl font-black text-emerald-500 mt-1">{stats.active}</p>
      </div>
      <div class="p-3 rounded-xl bg-emerald-500/15 text-emerald-500"><CheckCircle2 size={20} /></div>
    </div>
    <div class="glass rounded-2xl p-4 border border-border-subtle flex items-center justify-between">
      <div>
        <p class="text-xs font-bold uppercase tracking-wider text-text-muted">Por vencer / Gracia</p>
        <p class="text-2xl font-black text-amber-500 mt-1">{stats.warning}</p>
      </div>
      <div class="p-3 rounded-xl bg-amber-500/15 text-amber-500"><Clock size={20} /></div>
    </div>
    <div class="glass rounded-2xl p-4 border border-border-subtle flex items-center justify-between">
      <div>
        <p class="text-xs font-bold uppercase tracking-wider text-text-muted">Vencidas / Susp.</p>
        <p class="text-2xl font-black text-red-500 mt-1">{stats.blocked}</p>
      </div>
      <div class="p-3 rounded-xl bg-red-500/15 text-red-500"><XCircle size={20} /></div>
    </div>
  </div>

  <!-- Tabs + Filtros -->
  <div class="glass rounded-2xl p-3 border border-border-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-3">
    <div class="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onclick={() => (activeTab = 'companies')}
        class="px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 {activeTab === 'companies'
          ? 'bg-brand-600 text-white shadow-sm'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
      >
        <Building2 size={16} />
        Empresas ({companies.length})
      </button>
      <button
        type="button"
        onclick={() => (activeTab = 'plans')}
        class="px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 {activeTab === 'plans'
          ? 'bg-brand-600 text-white shadow-sm'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
      >
        <Layers size={16} />
        Planes ({plans.length})
      </button>
      <button
        type="button"
        onclick={() => (activeTab = 'methods')}
        class="px-4 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 {activeTab === 'methods'
          ? 'bg-brand-600 text-white shadow-sm'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
      >
        <Wallet size={16} />
        Métodos de Pago ({paymentMethods.length})
      </button>
    </div>

    {#if activeTab === 'companies'}
      <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <select
          bind:value={statusFilter}
          class="px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-semibold outline-none focus:border-brand-500"
        >
          <option value="all">Todos los estados</option>
          <option value="active">Activas</option>
          <option value="warning">Por vencer / Gracia</option>
          <option value="blocked">Vencidas / Suspendidas</option>
        </select>

        <div class="relative min-w-[230px]">
          <Search size={15} class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            bind:value={searchQuery}
            placeholder="Buscar empresa, código o RIF..."
            class="w-full pl-9 pr-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs outline-none focus:border-brand-500"
          />
        </div>
      </div>
    {/if}
  </div>

  {#if activeTab === 'companies'}
    <div class="glass rounded-2xl border border-border-subtle overflow-hidden">
      {#if filteredCompanies.length === 0}
        <div class="p-12 text-center space-y-2">
          <Building2 size={36} class="mx-auto text-text-muted opacity-40" />
          <p class="font-bold text-text-base">No hay empresas registradas con ese filtro</p>
        </div>
      {:else}
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="border-b border-border-subtle bg-surface-soft text-[11px] font-bold uppercase tracking-wider text-text-muted">
                <th class="py-3.5 px-4">Empresa</th>
                <th class="py-3.5 px-4">Plan y Vencimiento</th>
                <th class="py-3.5 px-4">Uso / Límites</th>
                <th class="py-3.5 px-4">Estado</th>
                <th class="py-3.5 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border-subtle text-sm">
              {#each filteredCompanies as comp (comp.id)}
                {@const badge = statusBadge(comp.summary)}
                {@const effectiveName = comp.dbInspection?.systemSettings?.app_name || comp.name}
                {@const rawLogo = comp.dbInspection?.systemSettings?.logo_url || comp.logo_url}
                {@const effectiveLogo = rawLogo && rawLogo !== '/logo.png' ? rawLogo : ''}
                {@const effectiveColor = comp.dbInspection?.systemSettings?.primary_color || comp.primary_color || '#3b82f6'}
                <tr class="hover:bg-surface-soft/70 transition-colors">
                  <td class="py-3.5 px-4">
                    <div class="flex items-center gap-3">
                      {#if effectiveLogo}
                        <img
                          src={effectiveLogo}
                          alt={effectiveName}
                          class="h-10 w-10 rounded-xl object-contain p-1 border border-border-subtle bg-surface-raised shrink-0"
                        />
                      {:else}
                        <div
                          class="h-10 w-10 rounded-xl flex items-center justify-center text-white font-bold shrink-0"
                          style="background-color: {effectiveColor}"
                        >
                          {effectiveName[0]?.toUpperCase() ?? 'E'}
                        </div>
                      {/if}
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5">
                          <a href="/dashboard/superadmin/companies/{comp.id}" class="font-bold text-text-base hover:text-brand-500 transition-colors truncate">
                            {effectiveName}
                          </a>
                          {#if comp.is_platform_owner}
                            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-500/15 text-brand-500 border border-brand-500/25">
                              <Crown size={11} />
                              Propietaria
                            </span>
                          {/if}
                        </div>
                        <p class="text-xs text-text-muted font-mono">{comp.code}</p>
                      </div>
                    </div>
                  </td>

                  <td class="py-3.5 px-4">
                    <div class="flex flex-col">
                      <span class="font-bold text-text-base text-xs">
                        {comp.summary.planName ?? 'Sin plan asignado'}
                      </span>
                      <span class="text-xs text-text-muted flex items-center gap-1 mt-0.5">
                        <Calendar size={12} />
                        Vence: {formatDate(comp.summary.endsAt)}
                      </span>
                    </div>
                  </td>

                  <td class="py-3.5 px-4 text-xs">
                    <div class="space-y-1 text-text-muted">
                      <div class="flex items-center gap-1.5">
                        <Store size={12} class="text-brand-500" />
                        <span>
                          Sedes: <strong class="text-text-base">{comp.summary.usage.branchesCount}</strong>
                          / {comp.summary.limits.maxBranches === 0 || comp.summary.limits.maxBranches === null ? '∞' : comp.summary.limits.maxBranches}
                        </span>
                      </div>
                      <div class="flex items-center gap-1.5">
                        <Users size={12} class="text-brand-500" />
                        <span>
                          Usuarios: <strong class="text-text-base">{comp.summary.usage.usersCount}</strong>
                          / {comp.summary.limits.maxUsers === 0 || comp.summary.limits.maxUsers === null ? '∞' : comp.summary.limits.maxUsers}
                        </span>
                      </div>
                    </div>
                  </td>

                  <td class="py-3.5 px-4">
                    <span class="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold border {badge.cls}">
                      {badge.label}
                    </span>
                  </td>

                  <td class="py-3.5 px-4">
                    <div class="flex items-center justify-end gap-2 whitespace-nowrap">
                      <button
                        type="button"
                        onclick={() => openEditCompanyModal(comp)}
                        class="p-2 text-text-muted hover:text-brand-500 hover:bg-brand-500/10 rounded-xl transition-all cursor-pointer"
                        title="Editar empresa e infraestructura BD"
                      >
                        <Edit size={18} />
                      </button>
                      <a
                        href="/dashboard/superadmin/companies/{comp.id}"
                        class="p-2 text-text-muted hover:text-brand-500 hover:bg-brand-500/10 rounded-xl transition-all cursor-pointer"
                        title="Configurar Sucursales, Agentes y Branding"
                      >
                        <SlidersHorizontal size={18} />
                      </a>
                      <button
                        type="button"
                        onclick={() => openSubscriptionModal(comp)}
                        class="p-2 text-text-muted hover:text-green-500 hover:bg-green-500/10 rounded-xl transition-all cursor-pointer"
                        title="Gestionar suscripción y fechas"
                      >
                        <CreditCard size={18} />
                      </button>
                      {#if !comp.is_platform_owner}
                        <form method="POST" action="?/toggleCompanyStatus" use:enhance={handleEnhanceResult()} class="inline-flex">
                          <input type="hidden" name="company_id" value={comp.id} />
                          <input
                            type="hidden"
                            name="status"
                            value={comp.status === 'suspended' ? 'active' : 'suspended'}
                          />
                          <button
                            type="submit"
                            class="p-2 text-text-muted {comp.status === 'suspended'
                              ? 'hover:text-green-500 hover:bg-green-500/10'
                              : 'hover:text-amber-500 hover:bg-amber-500/10'} rounded-xl transition-all cursor-pointer"
                            title={comp.status === 'suspended' ? 'Reactivar empresa' : 'Suspender empresa'}
                          >
                            {#if comp.status === 'suspended'}
                              <PlayCircle size={18} />
                            {:else}
                              <PauseCircle size={18} />
                            {/if}
                          </button>
                        </form>
                        {#if canDelete}
                          <button
                            type="button"
                            onclick={() => openDeleteCompanyModal(comp)}
                            class="p-2 text-text-muted hover:text-red-500 hover:bg-red-500/10 rounded-xl transition-all cursor-pointer"
                            title="Eliminar empresa y su BD en PostgreSQL"
                          >
                            <Trash2 size={18} />
                          </button>
                        {/if}
                      {/if}
                    </div>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </div>

  {:else if activeTab === 'plans'}
    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
      {#each plans as plan (plan.id)}
        <div
          class="glass rounded-2xl p-6 border flex flex-col justify-between gap-5 {plan.is_active
            ? 'border-border-subtle'
            : 'border-red-500/25 opacity-75'}"
        >
          <div class="space-y-4">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="flex items-center gap-2">
                  <h3 class="text-lg font-bold text-text-base">{plan.name}</h3>
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-mono bg-surface-strong text-text-muted">
                    {plan.code}
                  </span>
                </div>
                <p class="text-xs text-text-muted mt-1">{plan.description || 'Sin descripción'}</p>
              </div>
              <span
                class="px-2.5 py-0.5 rounded-full text-[10px] font-bold border {plan.is_active
                  ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                  : 'bg-red-500/15 text-red-500 border-red-500/30'}"
              >
                {plan.is_active ? 'Activo' : 'Inactivo'}
              </span>
            </div>

            <div class="grid grid-cols-2 gap-3 p-3 rounded-xl bg-surface-soft border border-border-subtle">
              <div>
                <p class="text-[10px] uppercase font-bold text-text-muted">Mensual</p>
                <p class="text-xl font-black text-text-base">
                  {plan.price_monthly.toFixed(2)} <span class="text-xs font-semibold text-text-muted">{plan.currency}</span>
                </p>
              </div>
              <div>
                <p class="text-[10px] uppercase font-bold text-text-muted">Anual</p>
                <p class="text-xl font-black text-brand-500">
                  {plan.price_yearly.toFixed(2)} <span class="text-xs font-semibold text-text-muted">{plan.currency}</span>
                </p>
              </div>
            </div>

            <div class="grid grid-cols-3 gap-2 text-center text-xs">
              <div class="p-2 rounded-xl bg-surface-soft">
                <p class="text-[10px] text-text-muted font-bold">Sucursales</p>
                <p class="font-bold text-text-base">{plan.max_branches === 0 ? 'Ilimitadas' : plan.max_branches}</p>
              </div>
              <div class="p-2 rounded-xl bg-surface-soft">
                <p class="text-[10px] text-text-muted font-bold">Usuarios</p>
                <p class="font-bold text-text-base">{plan.max_users === 0 ? 'Ilimitados' : plan.max_users}</p>
              </div>
              <div class="p-2 rounded-xl bg-surface-soft">
                <p class="text-[10px] text-text-muted font-bold">Gracia</p>
                <p class="font-bold text-text-base">{plan.grace_days} días</p>
              </div>
            </div>

            {#if plan.features.length > 0}
              <ul class="space-y-1.5 text-xs text-text-muted">
                {#each plan.features as feat}
                  <li class="flex items-center gap-2">
                    <ShieldCheck size={13} class="text-emerald-500 shrink-0" />
                    <span>{feat}</span>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>

          <div class="flex items-center gap-2 pt-3 border-t border-border-subtle">
            <button
              type="button"
              onclick={() => openEditPlanModal(plan)}
              class="flex-1 btn-secondary text-xs py-2"
            >
              <Edit size={14} />
              Editar Plan
            </button>
            <form method="POST" action="?/togglePlan" use:enhance={handleEnhanceResult()}>
              <input type="hidden" name="id" value={plan.id} />
              <input type="hidden" name="is_active" value={plan.is_active ? 'false' : 'true'} />
              <button
                type="submit"
                class="px-3 py-2 rounded-xl text-xs font-semibold border border-border-subtle bg-surface-soft hover:bg-surface-strong text-text-base"
              >
                {plan.is_active ? 'Desactivar' : 'Activar'}
              </button>
            </form>
          </div>
        </div>
      {/each}
    </div>

  {:else if activeTab === 'methods'}
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      {#each paymentMethods as method (method.id)}
        <div class="glass rounded-2xl p-5 border border-border-subtle flex flex-col justify-between gap-4">
          <div class="space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="flex items-center gap-2">
                  <h3 class="font-bold text-text-base">{method.label}</h3>
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-500/15 text-brand-500">
                    {method.currency}
                  </span>
                </div>
                <p class="text-xs font-mono text-text-muted">{method.code}</p>
              </div>
              <span
                class="px-2.5 py-0.5 rounded-full text-[10px] font-bold border {method.is_active
                  ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                  : 'bg-red-500/15 text-red-500 border-red-500/30'}"
              >
                {method.is_active ? 'Visible' : 'Oculto'}
              </span>
            </div>

            <div class="grid grid-cols-2 gap-2 text-xs bg-surface-soft p-3 rounded-xl border border-border-subtle">
              {#if method.details?.bank}<div><span class="text-text-muted">Banco:</span> <strong class="text-text-base">{method.details.bank}</strong></div>{/if}
              {#if method.details?.holder}<div><span class="text-text-muted">Titular:</span> <strong class="text-text-base">{method.details.holder}</strong></div>{/if}
              {#if method.details?.rif}<div><span class="text-text-muted">RIF / CI:</span> <strong class="text-text-base">{method.details.rif}</strong></div>{/if}
              {#if method.details?.phone}<div><span class="text-text-muted">Teléfono:</span> <strong class="text-text-base">{method.details.phone}</strong></div>{/if}
              {#if method.details?.account_number}<div class="col-span-2"><span class="text-text-muted">Cuenta:</span> <strong class="text-text-base font-mono">{method.details.account_number}</strong></div>{/if}
              {#if method.details?.email}<div class="col-span-2"><span class="text-text-muted">Correo:</span> <strong class="text-text-base">{method.details.email}</strong></div>{/if}
              {#if method.details?.pay_id}<div><span class="text-text-muted">Pay ID:</span> <strong class="text-text-base font-mono">{method.details.pay_id}</strong></div>{/if}
              {#if method.details?.network}<div><span class="text-text-muted">Red:</span> <strong class="text-text-base">{method.details.network}</strong></div>{/if}
            </div>
          </div>

          <div class="flex items-center justify-end gap-2">
            <button type="button" onclick={() => openEditMethodModal(method)} class="btn-secondary text-xs py-2 px-4">
              <Edit size={14} /> Editar
            </button>
            <form method="POST" action="?/deletePaymentMethod" use:enhance={handleEnhanceResult()}>
              <input type="hidden" name="id" value={method.id} />
              <button
                type="submit"
                class="px-3 py-2 rounded-xl text-xs font-semibold border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-500 flex items-center gap-1"
              >
                <Trash2 size={14} /> Eliminar
              </button>
            </form>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>

{#if showCompanyModal}
  <div class="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-2xl bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden my-8">
      <div class="px-6 py-4 border-b border-border-subtle flex items-center justify-between bg-surface-soft">
        <div class="flex items-center gap-2.5">
          <Building2 size={20} class="text-brand-500" />
          <div>
            <h2 class="font-bold text-lg text-text-base">{editingCompanyId ? 'Editar Empresa' : 'Nueva Empresa Cliente'}</h2>
            {#if editingCompany}
              <p class="text-xs text-text-muted font-mono">{editingCompany.db_name || `sync2k_${editingCompany.code}`}</p>
            {/if}
          </div>
        </div>
        <button type="button" onclick={() => (showCompanyModal = false)} class="p-1.5 rounded-xl text-text-muted hover:text-text-base"><X size={18} /></button>
      </div>

      {#if editingCompanyId && editingCompany}
        <div class="px-6 pt-3 pb-2 border-b border-border-subtle bg-surface-soft/50 flex items-center gap-2">
          <button
            type="button"
            onclick={() => (companyModalTab = 'general')}
            class="px-3.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors {companyModalTab === 'general'
              ? 'bg-brand-600 text-white shadow-sm'
              : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
          >
            <Building2 size={14} />
            Datos de la Empresa
          </button>
          <button
            type="button"
            onclick={() => (companyModalTab = 'infra')}
            class="px-3.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-colors {companyModalTab === 'infra'
              ? 'bg-brand-600 text-white shadow-sm'
              : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
          >
            <Database size={14} />
            Infraestructura y BD
            <span
              class="px-1.5 py-0.5 rounded-full text-[10px] font-bold {companyModalTab === 'infra'
                ? 'bg-white/20 text-white'
                : editingCompany.dbInspection?.reachable
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : 'bg-amber-500/15 text-amber-500'}"
            >
              {editingCompany.dbInspection?.reachable ? 'Conectada' : 'Pendiente'}
            </span>
          </button>
        </div>
      {/if}

      {#if !editingCompanyId || companyModalTab === 'general'}
        <form method="POST" action="?/saveCompany" enctype="multipart/form-data" use:enhance={handleEnhanceResult(() => (showCompanyModal = false))} class="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
        <input type="hidden" name="id" value={editingCompanyId ?? ''} />
        <input type="hidden" name="logo_url_current" value={companyLogoUrl} />
        <input type="hidden" name="primary_color" value={companyColor} />
        <input type="hidden" name="is_platform_owner" value={companyIsOwner ? 'true' : 'false'} />
        {#if editingCompanyId}
          <input type="hidden" name="name" value={companyName} />
        {/if}

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label for="c-code" class="block text-xs font-bold text-text-muted mb-1">Código único *</label>
            <input id="c-code" type="text" name="code" bind:value={companyCode} required class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm font-mono" />
          </div>
          {#if !editingCompanyId}
            <div>
              <label for="c-name" class="block text-xs font-bold text-text-muted mb-1">Nombre comercial *</label>
              <input id="c-name" type="text" name="name" bind:value={companyName} required class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
            </div>
          {:else}
            <div>
              <label for="c-status" class="block text-xs font-bold text-text-muted mb-1">Estado</label>
              <select id="c-status" name="status" bind:value={companyStatus} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm">
                <option value="active">Activa</option>
                <option value="trial">Prueba (Trial)</option>
                <option value="suspended">Suspendida</option>
                <option value="cancelled">Cancelada</option>
              </select>
            </div>
          {/if}
          <div>
            <label for="c-bname" class="block text-xs font-bold text-text-muted mb-1">Razón social</label>
            <input id="c-bname" type="text" name="business_name" bind:value={companyBusinessName} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
          </div>
          <div>
            <label for="c-rif" class="block text-xs font-bold text-text-muted mb-1">RIF / NIT</label>
            <input id="c-rif" type="text" name="rif" bind:value={companyRif} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
          </div>
          <div>
            <label for="c-email" class="block text-xs font-bold text-text-muted mb-1">Correo de contacto</label>
            <input id="c-email" type="email" name="email" bind:value={companyEmail} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
          </div>
          <div>
            <label for="c-phone" class="block text-xs font-bold text-text-muted mb-1">Teléfono</label>
            <input id="c-phone" type="text" name="phone" bind:value={companyPhone} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
          </div>
        </div>

        <div class="grid grid-cols-1 {!editingCompanyId ? 'sm:grid-cols-3' : ''} gap-4">
          <div class={!editingCompanyId ? 'sm:col-span-2' : ''}>
            <label for="c-addr" class="block text-xs font-bold text-text-muted mb-1">Dirección fiscal</label>
            <input id="c-addr" type="text" name="address" bind:value={companyAddress} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
          </div>
          {#if !editingCompanyId}
            <div>
              <label for="c-status" class="block text-xs font-bold text-text-muted mb-1">Estado</label>
              <select id="c-status" name="status" bind:value={companyStatus} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm">
                <option value="active">Activa</option>
                <option value="trial">Prueba (Trial)</option>
                <option value="suspended">Suspendida</option>
                <option value="cancelled">Cancelada</option>
              </select>
            </div>
          {/if}
        </div>

        <div class="p-4 rounded-2xl bg-surface-soft border border-border-subtle space-y-3">
          <p class="text-xs font-bold uppercase tracking-wider text-emerald-500 flex items-center gap-1.5">
            <Server size={14} /> Base de Datos Dedicada y Agente Profit
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label for="c-dbname" class="block text-xs font-bold text-text-muted mb-1">Nombre BD PostgreSQL</label>
              <input id="c-dbname" type="text" name="db_name" bind:value={companyDbName} placeholder="ej: sync2k_galpe (auto si vacío)" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono" />
            </div>
            <div>
              <label for="c-domain" class="block text-xs font-bold text-text-muted mb-1">Dominio / Subdominio</label>
              <input id="c-domain" type="text" name="app_domain" bind:value={companyAppDomain} placeholder="ej: galpe.localhost o galpe.tudominio.com" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs" />
              <p class="text-[10px] text-text-muted mt-1">Enrutamiento interno del servidor local (no afecta Vercel ni DNS).</p>
            </div>
            <div>
              <label for="c-agenturl" class="block text-xs font-bold text-text-muted mb-1">URL Agente Profit Principal</label>
              <input id="c-agenturl" type="text" name="agent_url" bind:value={companyAgentUrl} placeholder="http://192.168.1.50:3001" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono" />
            </div>
            <div>
              <label for="c-agenttok" class="block text-xs font-bold text-text-muted mb-1">Token del Agente (opcional)</label>
              <input id="c-agenttok" type="text" name="agent_token" bind:value={companyAgentToken} placeholder="Se genera si se deja vacío" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono" />
            </div>
          </div>
        </div>

        {#if !editingCompanyId}
          <input type="hidden" name="auto_provision" value={autoProvisionDb ? 'true' : 'false'} />
          <div class="p-4 rounded-2xl bg-surface-soft border border-border-subtle space-y-3">
            <div class="flex items-center justify-between gap-2">
              <p class="text-xs font-bold uppercase tracking-wider text-brand-500">Suscripción y Aprovisionamiento</p>
              <label class="flex items-center gap-2 text-xs text-text-base font-semibold cursor-pointer">
                <input type="checkbox" bind:checked={autoProvisionDb} class="rounded border-border-bold text-brand-500" />
                <span>Crear BD automáticamente</span>
              </label>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label for="c-plan" class="block text-xs font-bold text-text-muted mb-1">Plan</label>
                <select id="c-plan" name="plan_id" bind:value={companyPlanId} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs">
                  <option value="">Sin plan inicial</option>
                  {#each plans.filter((p) => p.is_active) as p}
                    <option value={p.id}>{p.name} ({p.price_monthly} {p.currency}/mes)</option>
                  {/each}
                </select>
              </div>
              <div>
                <label for="c-cycle" class="block text-xs font-bold text-text-muted mb-1">Ciclo</label>
                <select id="c-cycle" name="billing_cycle" bind:value={companyBillingCycle} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs">
                  <option value="monthly">Mensual</option>
                  <option value="yearly">Anual</option>
                </select>
              </div>
              <div>
                <label for="c-ends" class="block text-xs font-bold text-text-muted mb-1">Vence el</label>
                <input id="c-ends" type="date" name="ends_at" bind:value={companyEndsAt} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs" />
              </div>
            </div>

            {#if autoProvisionDb}
              <div class="pt-2 border-t border-border-subtle grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label for="c-ademail" class="block text-xs font-bold text-text-muted mb-1">Admin inicial (correo)</label>
                  <input id="c-ademail" type="email" name="initial_admin_email" bind:value={initAdminEmail} placeholder="admin@cliente.com" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs" />
                </div>
                <div>
                  <label for="c-adpass" class="block text-xs font-bold text-text-muted mb-1">Contraseña inicial</label>
                  <input id="c-adpass" type="password" name="initial_admin_password" bind:value={initAdminPassword} placeholder="Min. 6 caracteres" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs" />
                </div>
                <div>
                  <label for="c-adname" class="block text-xs font-bold text-text-muted mb-1">Nombre / Usuario Profit</label>
                  <input id="c-adname" type="text" name="initial_admin_name" bind:value={initAdminName} placeholder="Nombre Administrador" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs" />
                  <input type="hidden" name="initial_admin_profit_user" value={initAdminProfitUser} />
                </div>
              </div>
            {/if}
          </div>
        {/if}

        <label class="flex items-center gap-2.5 text-xs text-text-muted cursor-pointer">
          <input type="checkbox" bind:checked={companyIsOwner} class="rounded border-border-bold text-brand-500" />
          <span>Empresa propietaria de la plataforma (sin bloqueo automático)</span>
        </label>

        <div class="flex items-center justify-end gap-3 pt-4 border-t border-border-subtle">
          <button type="button" onclick={() => (showCompanyModal = false)} class="px-4 py-2.5 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted">Cancelar</button>
          <button type="submit" disabled={submitting} class="btn-primary text-sm py-2.5 px-5">
            {#if submitting}<Loader2 size={16} class="animate-spin" />{/if}
            Guardar Empresa
          </button>
        </div>
      </form>
      {:else if editingCompany}
        <div class="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          <!-- Estado de la BD -->
          <div class="p-4 rounded-2xl bg-surface-soft border border-border-subtle space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="space-y-0.5">
                <p class="text-xs font-bold uppercase tracking-wider text-text-muted">Base de Datos PostgreSQL</p>
                <div class="flex items-center gap-2">
                  <span class="font-mono text-sm font-bold text-text-base">{editingCompany.db_name || `sync2k_${editingCompany.code}`}</span>
                  {#if editingCompany.dbInspection?.reachable}
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/25">Conectada</span>
                  {:else}
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-500 border border-amber-500/25">Pendiente de aprovisionar</span>
                  {/if}
                </div>
              </div>

              {#if !editingCompany.dbInspection?.exists}
                <form method="POST" action="?/provisionDatabase" use:enhance={handleEnhanceResult()}>
                  <input type="hidden" name="company_id" value={editingCompany.id} />
                  <button type="submit" disabled={submitting} class="btn-secondary text-xs py-2 px-4">
                    {#if submitting}<Loader2 size={14} class="animate-spin" />{:else}<Database size={14} />{/if}
                    Aprovisionar BD
                  </button>
                </form>
              {:else}
                <!-- Botón Sincronizar Esquema oculto temporalmente
                <form method="POST" action="?/provisionDatabase" use:enhance={handleEnhanceResult()}>
                  <input type="hidden" name="company_id" value={editingCompany.id} />
                  <button type="submit" disabled={submitting} class="btn-secondary text-xs py-2 px-4">
                    Sincronizar Esquema
                  </button>
                </form>
                -->
              {/if}
            </div>

            {#if editingCompany.dbInspection?.reachable}
              <div class="grid grid-cols-5 gap-2 pt-2 text-center text-xs">
                <div class="p-2 rounded-xl bg-surface-raised border border-border-subtle">
                  <p class="text-[10px] text-text-muted font-bold">Sedes</p>
                  <p class="font-black text-text-base">{editingCompany.dbInspection.branchesCount}</p>
                </div>
                <div class="p-2 rounded-xl bg-surface-raised border border-border-subtle">
                  <p class="text-[10px] text-text-muted font-bold">Usuarios</p>
                  <p class="font-black text-text-base">{editingCompany.dbInspection.usersCount}</p>
                </div>
                <div class="p-2 rounded-xl bg-surface-raised border border-border-subtle">
                  <p class="text-[10px] text-text-muted font-bold">Roles</p>
                  <p class="font-black text-text-base">{editingCompany.dbInspection.rolesCount}</p>
                </div>
                <div class="p-2 rounded-xl bg-surface-raised border border-border-subtle">
                  <p class="text-[10px] text-text-muted font-bold">Impresoras</p>
                  <p class="font-black text-text-base">{editingCompany.dbInspection.printersCount}</p>
                </div>
                <div class="p-2 rounded-xl bg-surface-raised border border-border-subtle">
                  <p class="text-[10px] text-text-muted font-bold">Integrac.</p>
                  <p class="font-black text-text-base">{editingCompany.dbInspection.integrationsCount}</p>
                </div>
              </div>
            {/if}
          </div>

          <!-- Sedes y Agentes configurados en la BD del cliente -->
          {#if editingCompany.dbInspection?.branches?.length}
            <div class="space-y-2">
              <p class="text-xs font-bold uppercase tracking-wider text-text-muted">
                Sucursales y Agentes Profit en {editingCompany.db_name}
              </p>
              <div class="rounded-2xl border border-border-subtle divide-y divide-border-subtle overflow-hidden">
                {#each editingCompany.dbInspection.branches as b (b.id)}
                  <div class="px-4 py-2.5 bg-surface-soft flex items-center justify-between text-xs gap-3">
                    <div>
                      <p class="font-bold text-text-base">{b.name}</p>
                      <p class="font-mono text-[11px] text-text-muted">{b.agent_url || 'Sin agente configurado'}</p>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                      {#if b.profit_server_id}
                        <span class="px-2 py-0.5 rounded-lg bg-surface-raised border border-border-subtle font-mono text-[11px]">
                          {b.profit_server_id}
                        </span>
                      {/if}
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-bold {b.active ? 'bg-emerald-500/15 text-emerald-500' : 'bg-red-500/15 text-red-500'}">
                        {b.active ? 'Activa' : 'Inactiva'}
                      </span>
                    </div>
                  </div>
                {/each}
              </div>
            </div>
          {/if}

          <!-- Crear / Restablecer Usuario Administrador en esa BD -->
          {#if editingCompany.dbInspection?.reachable}
            <form
              method="POST"
              action="?/createClientAdmin"
              use:enhance={handleEnhanceResult(() => {
                clientAdminPassword = '';
              })}
              class="p-4 rounded-2xl bg-surface-soft border border-border-subtle space-y-3"
            >
              <input type="hidden" name="company_id" value={editingCompany.id} />
              <p class="text-xs font-bold uppercase tracking-wider text-brand-500 flex items-center gap-1.5">
                <UserPlus size={14} /> Crear o Restablecer Usuario Administrador en esta BD
              </p>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label for="adm-email" class="block text-xs font-bold text-text-muted mb-1">Correo *</label>
                  <input id="adm-email" type="email" name="email" bind:value={clientAdminEmail} required placeholder="admin@empresa.com" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs" />
                </div>
                <div>
                  <label for="adm-pass" class="block text-xs font-bold text-text-muted mb-1">Nueva Contraseña *</label>
                  <input id="adm-pass" type="password" name="password" bind:value={clientAdminPassword} required minlength="6" placeholder="Mínimo 6 caracteres" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs" />
                </div>
                <div>
                  <label for="adm-name" class="block text-xs font-bold text-text-muted mb-1">Nombre completo</label>
                  <input id="adm-name" type="text" name="full_name" bind:value={clientAdminName} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs" />
                </div>
                <div>
                  <label for="adm-prof" class="block text-xs font-bold text-text-muted mb-1">Usuario Profit (co_us_in)</label>
                  <input id="adm-prof" type="text" name="profit_user" bind:value={clientAdminProfitUser} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs font-mono" />
                </div>
              </div>
              <div class="flex justify-end">
                <button type="submit" disabled={submitting} class="btn-primary text-xs py-2 px-4">
                  {#if submitting}<Loader2 size={14} class="animate-spin" />{/if}
                  Guardar Administrador en {editingCompany.db_name}
                </button>
              </div>
            </form>
          {/if}

          <div class="flex items-center justify-end pt-3 border-t border-border-subtle">
            <button type="button" onclick={() => (showCompanyModal = false)} class="px-4 py-2 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted hover:text-text-base">
              Cerrar
            </button>
          </div>
        </div>
      {/if}
    </div>
  </div>
{/if}

{#if showSubModal && subCompany}
  <div class="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-xl bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden">
      <div class="px-6 py-4 border-b border-border-subtle flex items-center justify-between bg-surface-soft">
        <div>
          <h2 class="font-bold text-base text-text-base">Suscripción de {subCompany.name}</h2>
          <p class="text-xs text-text-muted font-mono">{subCompany.code}</p>
        </div>
        <button type="button" onclick={() => (showSubModal = false)} class="p-1.5 rounded-xl text-text-muted hover:text-text-base"><X size={18} /></button>
      </div>

      <form method="POST" action="?/assignSubscription" use:enhance={handleEnhanceResult(() => (showSubModal = false))} class="p-6 space-y-4">
        <input type="hidden" name="company_id" value={subCompany.id} />
        <input type="hidden" name="auto_block" value={subAutoBlock ? 'true' : 'false'} />

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label for="s-plan" class="block text-xs font-bold text-text-muted mb-1">Plan *</label>
            <select id="s-plan" name="plan_id" bind:value={subPlanId} required class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm">
              {#each plans as p}
                <option value={p.id}>{p.name} ({p.price_monthly} {p.currency}/mes)</option>
              {/each}
            </select>
          </div>
          <div>
            <label for="s-cycle" class="block text-xs font-bold text-text-muted mb-1">Ciclo</label>
            <select id="s-cycle" name="billing_cycle" bind:value={subCycle} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm">
              <option value="monthly">Mensual</option>
              <option value="yearly">Anual</option>
              <option value="custom">Personalizado</option>
            </select>
          </div>
          <div>
            <label for="s-status" class="block text-xs font-bold text-text-muted mb-1">Estado</label>
            <select id="s-status" name="status" bind:value={subStatus} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm">
              <option value="active">Activa</option>
              <option value="trial">Prueba (Trial)</option>
              <option value="past_due">En mora</option>
              <option value="suspended">Suspendida</option>
              <option value="cancelled">Cancelada</option>
            </select>
          </div>
          <div>
            <label for="s-grace" class="block text-xs font-bold text-text-muted mb-1">Días de gracia</label>
            <input id="s-grace" type="number" name="grace_days" min="0" max="60" bind:value={subGraceDays} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
          </div>
          <div>
            <label for="s-start" class="block text-xs font-bold text-text-muted mb-1">Inicio</label>
            <input id="s-start" type="date" name="starts_at" bind:value={subStartsAt} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
          </div>
          <div>
            <label for="s-end" class="block text-xs font-bold text-text-muted mb-1">Vencimiento *</label>
            <input id="s-end" type="date" name="ends_at" bind:value={subEndsAt} required class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <span class="text-xs text-text-muted font-semibold">Extensión rápida:</span>
          <button type="button" onclick={() => addMonthsToSubEnd(1)} class="px-2.5 py-1 rounded-lg bg-brand-500/10 text-brand-500 text-xs font-bold">+1 mes</button>
          <button type="button" onclick={() => addMonthsToSubEnd(3)} class="px-2.5 py-1 rounded-lg bg-brand-500/10 text-brand-500 text-xs font-bold">+3 meses</button>
          <button type="button" onclick={() => addMonthsToSubEnd(12)} class="px-2.5 py-1 rounded-lg bg-brand-500/10 text-brand-500 text-xs font-bold">+1 año</button>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label for="s-price" class="block text-xs font-bold text-text-muted mb-1">Precio acordado (opcional)</label>
            <input id="s-price" type="number" step="0.01" name="custom_price" bind:value={subCustomPrice} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" />
          </div>
          <div class="flex items-end pb-2">
            <label class="flex items-center gap-2 text-xs text-text-muted cursor-pointer">
              <input type="checkbox" bind:checked={subAutoBlock} class="rounded border-border-bold" />
              <span>Bloquear al agotar gracia</span>
            </label>
          </div>
        </div>

        <div>
          <label for="s-notes" class="block text-xs font-bold text-text-muted mb-1">Notas</label>
          <textarea id="s-notes" name="notes" rows="2" bind:value={subNotes} class="w-full px-3.5 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm"></textarea>
        </div>

        <div class="flex items-center justify-end gap-3 pt-4 border-t border-border-subtle">
          <button type="button" onclick={() => (showSubModal = false)} class="px-4 py-2.5 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted">Cancelar</button>
          <button type="submit" disabled={submitting} class="btn-primary text-sm py-2.5 px-5">
            {#if submitting}<Loader2 size={16} class="animate-spin" />{/if}
            Guardar Suscripción
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

{#if showPlanModal}
  <div class="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-xl bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden">
      <div class="px-6 py-4 border-b border-border-subtle flex items-center justify-between bg-surface-soft">
        <h2 class="font-bold text-base text-text-base">{editingPlanId ? 'Editar Plan' : 'Nuevo Plan'}</h2>
        <button type="button" onclick={() => (showPlanModal = false)} class="p-1.5 rounded-xl text-text-muted"><X size={18} /></button>
      </div>

      <form method="POST" action="?/savePlan" use:enhance={handleEnhanceResult(() => (showPlanModal = false))} class="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
        <input type="hidden" name="id" value={editingPlanId ?? ''} />
        <input type="hidden" name="is_active" value={planIsActive ? 'true' : 'false'} />
        <input type="hidden" name="sort_order" value={planSortOrder} />

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div><label for="p-code" class="block text-xs font-bold text-text-muted mb-1">Código *</label><input id="p-code" type="text" name="code" bind:value={planCode} required class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm font-mono" /></div>
          <div><label for="p-name" class="block text-xs font-bold text-text-muted mb-1">Nombre *</label><input id="p-name" type="text" name="name" bind:value={planName} required class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
          <div><label for="p-m" class="block text-xs font-bold text-text-muted mb-1">Precio Mensual</label><input id="p-m" type="number" step="0.01" name="price_monthly" bind:value={planMonthly} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
          <div><label for="p-y" class="block text-xs font-bold text-text-muted mb-1">Precio Anual</label><input id="p-y" type="number" step="0.01" name="price_yearly" bind:value={planYearly} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
          <div><label for="p-cur" class="block text-xs font-bold text-text-muted mb-1">Moneda</label><select id="p-cur" name="currency" bind:value={planCurrency} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm"><option value="USD">USD</option><option value="VES">VES</option><option value="EUR">EUR</option></select></div>
          <div><label for="p-g" class="block text-xs font-bold text-text-muted mb-1">Días gracia</label><input id="p-g" type="number" name="grace_days" bind:value={planGraceDays} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
          <div><label for="p-b" class="block text-xs font-bold text-text-muted mb-1">Máx. Sucursales (0=∞)</label><input id="p-b" type="number" name="max_branches" bind:value={planMaxBranches} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
          <div><label for="p-u" class="block text-xs font-bold text-text-muted mb-1">Máx. Usuarios (0=∞)</label><input id="p-u" type="number" name="max_users" bind:value={planMaxUsers} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
        </div>

        <div><label for="p-d" class="block text-xs font-bold text-text-muted mb-1">Descripción</label><input id="p-d" type="text" name="description" bind:value={planDescription} class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm" /></div>
        <div><label for="p-f" class="block text-xs font-bold text-text-muted mb-1">Beneficios (uno por línea)</label><textarea id="p-f" name="features" rows="4" bind:value={planFeaturesText} class="w-full px-3.5 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm"></textarea></div>

        <label class="flex items-center gap-2 text-xs text-text-muted cursor-pointer">
          <input type="checkbox" bind:checked={planIsActive} class="rounded border-border-bold" />
          <span>Plan disponible</span>
        </label>

        <div class="flex items-center justify-end gap-3 pt-4 border-t border-border-subtle">
          <button type="button" onclick={() => (showPlanModal = false)} class="px-4 py-2.5 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted">Cancelar</button>
          <button type="submit" disabled={submitting} class="btn-primary text-sm py-2.5 px-5">
            {#if submitting}<Loader2 size={16} class="animate-spin" />{/if}
            Guardar Plan
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

{#if showMethodModal}
  <div class="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-xl bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden">
      <div class="px-6 py-4 border-b border-border-subtle flex items-center justify-between bg-surface-soft">
        <h2 class="font-bold text-base text-text-base">{editingMethodId ? 'Editar Método' : 'Nuevo Método de Pago'}</h2>
        <button type="button" onclick={() => (showMethodModal = false)} class="p-1.5 rounded-xl text-text-muted"><X size={18} /></button>
      </div>

      <form method="POST" action="?/savePaymentMethod" use:enhance={handleEnhanceResult(() => (showMethodModal = false))} class="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
        <input type="hidden" name="id" value={editingMethodId ?? ''} />
        <input type="hidden" name="is_active" value={methodIsActive ? 'true' : 'false'} />
        <input type="hidden" name="sort_order" value={methodSortOrder} />

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div><label for="m-code" class="block text-xs font-bold text-text-muted mb-1">Código *</label><input id="m-code" type="text" name="code" bind:value={methodCode} required class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs font-mono" /></div>
          <div><label for="m-label" class="block text-xs font-bold text-text-muted mb-1">Nombre *</label><input id="m-label" type="text" name="label" bind:value={methodLabel} required class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs" /></div>
          <div><label for="m-cur" class="block text-xs font-bold text-text-muted mb-1">Moneda</label><select id="m-cur" name="currency" bind:value={methodCurrency} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs"><option value="USD">USD</option><option value="VES">VES</option><option value="USDT">USDT</option></select></div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label for="m-bank" class="block text-xs font-bold text-text-muted mb-1">Banco</label><input id="m-bank" type="text" name="detail_bank" bind:value={methodBank} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs" /></div>
          <div><label for="m-hold" class="block text-xs font-bold text-text-muted mb-1">Titular</label><input id="m-hold" type="text" name="detail_holder" bind:value={methodHolder} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs" /></div>
          <div><label for="m-rif" class="block text-xs font-bold text-text-muted mb-1">RIF / Cédula</label><input id="m-rif" type="text" name="detail_rif" bind:value={methodRif} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs" /></div>
          <div><label for="m-ph" class="block text-xs font-bold text-text-muted mb-1">Teléfono</label><input id="m-ph" type="text" name="detail_phone" bind:value={methodPhone} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs" /></div>
          <div class="sm:col-span-2"><label for="m-acc" class="block text-xs font-bold text-text-muted mb-1">Cuenta</label><input id="m-acc" type="text" name="detail_account_number" bind:value={methodAccountNumber} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs font-mono" /></div>
          <div><label for="m-em" class="block text-xs font-bold text-text-muted mb-1">Correo</label><input id="m-em" type="text" name="detail_email" bind:value={methodEmail} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs" /></div>
          <div><label for="m-pid" class="block text-xs font-bold text-text-muted mb-1">Pay ID / Wallet</label><input id="m-pid" type="text" name="detail_pay_id" bind:value={methodPayId} class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs font-mono" /></div>
          <div class="sm:col-span-2">
            <label for="m-net" class="block text-xs font-bold text-text-muted mb-1">Red / Instrucciones</label>
            <input id="m-net" type="text" name="detail_network" bind:value={methodNetwork} placeholder="Red (ej: TRC20)" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs mb-2" />
            <input type="text" name="detail_instructions" bind:value={methodInstructions} placeholder="Instrucciones adicionales" class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs" />
          </div>
        </div>

        <label class="flex items-center gap-2 text-xs text-text-muted cursor-pointer">
          <input type="checkbox" bind:checked={methodIsActive} class="rounded border-border-bold" />
          <span>Visible para clientes</span>
        </label>

        <div class="flex items-center justify-end gap-3 pt-4 border-t border-border-subtle">
          <button type="button" onclick={() => (showMethodModal = false)} class="px-4 py-2.5 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted">Cancelar</button>
          <button type="submit" disabled={submitting} class="btn-primary text-sm py-2.5 px-5">
            {#if submitting}<Loader2 size={16} class="animate-spin" />{/if}
            Guardar Método
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

{#if showDeleteModal && deletingCompany}
  <div class="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-md bg-surface-raised border border-red-500/40 rounded-3xl shadow-2xl overflow-hidden">
      <div class="px-6 py-4 border-b border-red-500/20 flex items-center justify-between bg-red-500/10">
        <div class="flex items-center gap-2.5">
          <AlertTriangle size={20} class="text-red-500" />
          <h2 class="font-bold text-base text-text-base">Eliminar Empresa</h2>
        </div>
        <button type="button" onclick={closeDeleteCompanyModal} class="p-1.5 rounded-xl text-text-muted hover:text-text-base"><X size={18} /></button>
      </div>

      <form method="POST" action="?/deleteCompany" use:enhance={handleEnhanceResult(closeDeleteCompanyModal)} class="p-6 space-y-4">
        <input type="hidden" name="company_id" value={deletingCompany.id} />

        <div class="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 space-y-2 text-xs">
          <p class="font-bold text-red-500 uppercase tracking-wider">Acción permanente e irreversible</p>
          <p class="text-text-base">
            Estás a punto de eliminar la empresa <strong>{deletingCompany.name}</strong>
            (<span class="font-mono">{deletingCompany.code}</span>) y ejecutar <span class="font-mono font-bold">DROP DATABASE</span> sobre su base de datos en PostgreSQL:
          </p>
          <p class="px-3 py-1.5 rounded-xl bg-surface-raised border border-red-500/30 font-mono text-xs font-bold text-red-500">
            {deletingCompany.db_name || `sync2k_${deletingCompany.code}`}
          </p>
          <p class="text-text-muted">
            Se eliminarán permanentemente sus suscripciones, reportes de pago, sucursales, usuarios, roles e historial operativo.
          </p>
        </div>

        <div>
          <label for="del-admin-pass" class="block text-xs font-bold text-text-muted mb-1">
            Tu contraseña actual para confirmar *
          </label>
          <input
            id="del-admin-pass"
            type="password"
            name="admin_password"
            bind:value={deleteAdminPassword}
            required
            autocomplete="current-password"
            placeholder="Ingresa tu contraseña de usuario actual"
            class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm outline-none focus:border-red-500"
          />
        </div>

        <div class="flex items-center justify-end gap-3 pt-3 border-t border-border-subtle">
          <button type="button" onclick={closeDeleteCompanyModal} class="px-4 py-2.5 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted hover:text-text-base">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={submitting || !deleteAdminPassword}
            class="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {#if submitting}<Loader2 size={16} class="animate-spin" />{:else}<Trash2 size={16} />{/if}
            Eliminar Empresa y BD
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}
