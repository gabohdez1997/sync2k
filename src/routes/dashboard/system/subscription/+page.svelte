<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { fade } from 'svelte/transition';
  import { toast } from 'svelte-sonner';
  import {
    CreditCard,
    CheckCircle2,
    Clock,
    AlertTriangle,
    XCircle,
    Database,
    Wallet,
    Copy,
    Check,
    Send,
    Upload,
    Eye,
    X,
    Loader2,
    Store,
    Users,
    Calendar,
    FileText,
  } from 'lucide-svelte';
  import type { PageData } from './$types';
  import type {
    CompanyWithSubscription,
    PaymentMethod,
    PaymentReport,
    SubscriptionPlan,
  } from '$lib/server/saas';

  let { data }: { data: PageData } = $props();

  let company = $derived(data.company as CompanyWithSubscription | null);
  let plans = $derived((data.plans ?? []) as SubscriptionPlan[]);
  let paymentMethods = $derived((data.paymentMethods ?? []) as PaymentMethod[]);
  let reports = $derived((data.reports ?? []) as PaymentReport[]);
  let pgError = $derived(data.pgError);

  let submitting = $state(false);
  let copiedId = $state<string | null>(null);
  let previewReceiptUrl = $state<string | null>(null);

  // Formulario de reporte de pago
  let selectedPlanId = $state(company?.subscription?.plan_id ?? plans[0]?.id ?? '');
  let billingCycle = $state<'monthly' | 'yearly'>('monthly');
  let monthsCredited = $state(1);
  let selectedMethodId = $state(paymentMethods[0]?.id ?? '');
  let currency = $state(paymentMethods[0]?.currency ?? 'USD');
  let amount = $state<number>(0);
  let exchangeRate = $state<string>('');
  let referenceNumber = $state('');
  let paymentDate = $state(new Date().toISOString().slice(0, 10));
  let notes = $state('');

  $effect(() => {
    if (!selectedPlanId && (company?.subscription?.plan_id || plans[0]?.id)) {
      selectedPlanId = company?.subscription?.plan_id ?? plans[0]?.id ?? '';
    }
    if (!selectedMethodId && paymentMethods[0]?.id) {
      selectedMethodId = paymentMethods[0].id;
      currency = paymentMethods[0].currency;
    }
  });

  let selectedMethod = $derived(
    paymentMethods.find((m) => m.id === selectedMethodId) ?? null
  );

  let selectedPlan = $derived(
    plans.find((p) => p.id === selectedPlanId) ?? null
  );

  let suggestedUsd = $derived.by(() => {
    if (!selectedPlan) return 0;
    if (billingCycle === 'yearly') return selectedPlan.price_yearly;
    return Number((selectedPlan.price_monthly * Math.max(1, monthsCredited)).toFixed(2));
  });

  let computedUsd = $derived.by(() => {
    if (!amount || amount <= 0) return null;
    if (currency !== 'VES') return Number(amount.toFixed(2));
    const rate = Number(exchangeRate);
    if (rate > 0) return Number((amount / rate).toFixed(2));
    return null;
  });

  function onMethodChange(id: string) {
    selectedMethodId = id;
    const m = paymentMethods.find((item) => item.id === id);
    if (m) {
      currency = m.currency;
    }
  }

  function onCycleChange(cycle: 'monthly' | 'yearly') {
    billingCycle = cycle;
    monthsCredited = cycle === 'yearly' ? 12 : 1;
  }

  async function copyDetails(method: PaymentMethod) {
    const lines = Object.entries(method.details || {})
      .filter(([, v]) => Boolean(v))
      .map(([k, v]) => `${k}: ${v}`);
    try {
      await navigator.clipboard.writeText(`${method.label}\n${lines.join('\n')}`);
      copiedId = method.id;
      toast.success('Datos de pago copiados al portapapeles.');
      setTimeout(() => {
        if (copiedId === method.id) copiedId = null;
      }, 2000);
    } catch {
      toast.error('No se pudo copiar al portapapeles.');
    }
  }

  function formatDate(iso: string | null) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('es-VE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  function getStatusVisual(status: string) {
    switch (status) {
      case 'active':
        return {
          label: 'Suscripción Activa',
          cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
          icon: CheckCircle2,
        };
      case 'expiring_soon':
        return {
          label: 'Próxima a vencer',
          cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
          icon: Clock,
        };
      case 'grace':
        return {
          label: 'Período de gracia',
          cls: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30',
          icon: AlertTriangle,
        };
      case 'expired':
      case 'suspended':
        return {
          label: status === 'suspended' ? 'Suspendida' : 'Suscripción Vencida',
          cls: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30',
          icon: XCircle,
        };
      default:
        return {
          label: 'Sin suscripción activa',
          cls: 'bg-surface-strong text-text-muted border-border-bold',
          icon: CreditCard,
        };
    }
  }
</script>

<div class="space-y-6" transition:fade>
  <!-- Header -->
  <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
    <div class="flex items-center gap-3">
      <div class="p-2.5 rounded-2xl bg-brand-500/15 text-brand-500 border border-brand-500/20">
        <CreditCard size={24} />
      </div>
      <div>
        <h1 class="text-2xl font-bold tracking-tight text-text-base">
          Mi Suscripción y Pagos
        </h1>
        <p class="text-sm text-text-muted">
          Consulta el estado de tu licencia, límites habilitados y reporta pagos de renovación.
        </p>
      </div>
    </div>
  </div>

  {#if pgError}
    <div class="glass rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 flex items-start gap-3">
      <Database size={22} class="text-amber-500 shrink-0 mt-0.5" />
      <div class="space-y-1">
        <h2 class="font-bold text-text-base">PostgreSQL local no disponible o sin migrar</h2>
        <p class="text-sm text-text-muted">{pgError.message}</p>
      </div>
    </div>
  {/if}

  {#if company}
    {@const visual = getStatusVisual(company.summary.effectiveStatus)}
    {@const StatusIcon = visual.icon}
    <!-- Resumen de Suscripción Actual -->
    <div class="glass rounded-3xl p-6 border border-border-subtle grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div class="lg:col-span-2 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p class="text-xs uppercase font-bold tracking-wider text-text-muted">Empresa</p>
            <h2 class="text-xl font-black text-text-base">{company.name}</h2>
            <p class="text-xs text-text-muted">{company.rif || company.code}</p>
          </div>
          <span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border {visual.cls}">
            <StatusIcon size={15} />
            {visual.label}
          </span>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div class="p-3.5 rounded-2xl bg-surface-soft border border-border-subtle">
            <p class="text-[10px] uppercase font-bold text-text-muted">Plan actual</p>
            <p class="text-sm font-bold text-text-base mt-1">{company.summary.planName ?? 'Sin plan'}</p>
          </div>
          <div class="p-3.5 rounded-2xl bg-surface-soft border border-border-subtle">
            <p class="text-[10px] uppercase font-bold text-text-muted">Ciclo</p>
            <p class="text-sm font-bold text-text-base mt-1">
              {company.summary.billingCycle === 'yearly'
                ? 'Anual'
                : company.summary.billingCycle === 'monthly'
                  ? 'Mensual'
                  : 'Personalizado'}
            </p>
          </div>
          <div class="p-3.5 rounded-2xl bg-surface-soft border border-border-subtle">
            <p class="text-[10px] uppercase font-bold text-text-muted">Vencimiento</p>
            <p class="text-sm font-bold text-text-base mt-1 flex items-center gap-1">
              <Calendar size={13} class="text-brand-500" />
              {formatDate(company.summary.endsAt)}
            </p>
          </div>
          <div class="p-3.5 rounded-2xl bg-surface-soft border border-border-subtle">
            <p class="text-[10px] uppercase font-bold text-text-muted">Tiempo restante</p>
            <p class="text-sm font-bold mt-1 {company.summary.daysRemaining !== null && company.summary.daysRemaining <= 7 ? 'text-amber-500' : 'text-emerald-500'}">
              {#if company.summary.effectiveStatus === 'grace'}
                {company.summary.graceDaysLeft} días de gracia
              {:else if company.summary.daysRemaining !== null && company.summary.daysRemaining >= 0}
                {company.summary.daysRemaining} días
              {:else if company.summary.daysRemaining !== null}
                Vencida hace {Math.abs(company.summary.daysRemaining)}d
              {:else}
                —
              {/if}
            </p>
          </div>
        </div>
      </div>

      <!-- Uso y límites -->
      <div class="p-4 rounded-2xl bg-surface-soft border border-border-subtle space-y-4 flex flex-col justify-center">
        <p class="text-xs font-bold uppercase tracking-wider text-text-muted">Consumo del Plan</p>
        <div class="space-y-3">
          <div>
            <div class="flex items-center justify-between text-xs mb-1">
              <span class="flex items-center gap-1.5 text-text-muted font-medium">
                <Store size={14} class="text-brand-500" /> Sucursales
              </span>
              <span class="font-bold text-text-base">
                {company.summary.usage.branchesCount} / {company.summary.limits.maxBranches === 0 || company.summary.limits.maxBranches === null ? 'Ilimitadas' : company.summary.limits.maxBranches}
              </span>
            </div>
            <div class="h-2 rounded-full bg-surface-strong overflow-hidden">
              <div
                class="h-full bg-brand-500 rounded-full"
                style="width: {company.summary.limits.maxBranches ? Math.min(100, (company.summary.usage.branchesCount / company.summary.limits.maxBranches) * 100) : 20}%"
              ></div>
            </div>
          </div>

          <div>
            <div class="flex items-center justify-between text-xs mb-1">
              <span class="flex items-center gap-1.5 text-text-muted font-medium">
                <Users size={14} class="text-brand-500" /> Usuarios
              </span>
              <span class="font-bold text-text-base">
                {company.summary.usage.usersCount} / {company.summary.limits.maxUsers === 0 || company.summary.limits.maxUsers === null ? 'Ilimitados' : company.summary.limits.maxUsers}
              </span>
            </div>
            <div class="h-2 rounded-full bg-surface-strong overflow-hidden">
              <div
                class="h-full bg-emerald-500 rounded-full"
                style="width: {company.summary.limits.maxUsers ? Math.min(100, (company.summary.usage.usersCount / company.summary.limits.maxUsers) * 100) : 20}%"
              ></div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Métodos de Pago + Formulario de Reporte -->
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <!-- Cuentas disponibles -->
      <div class="lg:col-span-5 space-y-4">
        <div class="glass rounded-2xl p-5 border border-border-subtle space-y-4">
          <div class="flex items-center gap-2">
            <Wallet size={18} class="text-brand-500" />
            <h2 class="font-bold text-base text-text-base">Cuentas para Realizar el Pago</h2>
          </div>

          {#if paymentMethods.length === 0}
            <p class="text-xs text-text-muted">No hay métodos de pago configurados todavía.</p>
          {:else}
            <div class="space-y-3">
              {#each paymentMethods as m (m.id)}
                <div class="p-3.5 rounded-2xl bg-surface-soft border border-border-subtle space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                      <span class="font-bold text-sm text-text-base">{m.label}</span>
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-500/15 text-brand-500">
                        {m.currency}
                      </span>
                    </div>
                    <button
                      type="button"
                      onclick={() => copyDetails(m)}
                      class="p-1.5 rounded-lg text-text-muted hover:text-text-base hover:bg-surface-strong transition-colors"
                      title="Copiar datos"
                    >
                      {#if copiedId === m.id}
                        <Check size={14} class="text-emerald-500" />
                      {:else}
                        <Copy size={14} />
                      {/if}
                    </button>
                  </div>

                  <div class="text-xs text-text-muted space-y-0.5">
                    {#if m.details?.bank}<p>Banco: <strong class="text-text-base">{m.details.bank}</strong></p>{/if}
                    {#if m.details?.holder}<p>Titular: <strong class="text-text-base">{m.details.holder}</strong></p>{/if}
                    {#if m.details?.rif}<p>RIF / CI: <strong class="text-text-base">{m.details.rif}</strong></p>{/if}
                    {#if m.details?.phone}<p>Teléfono: <strong class="text-text-base font-mono">{m.details.phone}</strong></p>{/if}
                    {#if m.details?.account_number}<p>Cuenta: <strong class="text-text-base font-mono">{m.details.account_number}</strong></p>{/if}
                    {#if m.details?.email}<p>Correo: <strong class="text-text-base">{m.details.email}</strong></p>{/if}
                    {#if m.details?.pay_id}<p>Pay ID: <strong class="text-text-base font-mono">{m.details.pay_id}</strong></p>{/if}
                    {#if m.details?.network}<p>Red: <strong class="text-text-base">{m.details.network}</strong></p>{/if}
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>

      <!-- Formulario de Reporte -->
      <div class="lg:col-span-7">
        <div class="glass rounded-2xl p-6 border border-border-subtle space-y-5">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <Send size={18} class="text-brand-500" />
              <h2 class="font-bold text-base text-text-base">Reportar Pago de Suscripción</h2>
            </div>
            {#if suggestedUsd > 0}
              <span class="text-xs font-bold px-3 py-1 rounded-full bg-brand-500/15 text-brand-500">
                Referencia plan: ${suggestedUsd.toFixed(2)} USD
              </span>
            {/if}
          </div>

          {#if !data.canCreateReport}
            <div class="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-600 dark:text-amber-400">
              Tu rol actual solo tiene permiso de lectura. Solicita el permiso de creación en <strong>Mi Suscripción</strong> para reportar pagos.
            </div>
          {:else}
            <form
              method="POST"
              action="?/reportPayment"
              enctype="multipart/form-data"
              use:enhance={() => {
                submitting = true;
                return async ({ result }) => {
                  submitting = false;
                  if (result.type === 'success') {
                    toast.success(String(result.data?.message || 'Pago reportado correctamente.'));
                    referenceNumber = '';
                    notes = '';
                    await invalidateAll();
                  } else if (result.type === 'failure') {
                    toast.error(String(result.data?.error || 'No se pudo enviar el reporte.'));
                  } else {
                    toast.error('Error inesperado al enviar el reporte.');
                  }
                };
              }}
              class="space-y-4"
            >
              <input type="hidden" name="payment_method" value={selectedMethod?.label ?? 'Transferencia'} />

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label class="block text-xs font-bold text-text-muted mb-1">Plan a renovar</label>
                  <select
                    name="plan_id"
                    bind:value={selectedPlanId}
                    class="w-full px-3 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs"
                  >
                    {#each plans as p}
                      <option value={p.id}>{p.name} (${p.price_monthly}/mes)</option>
                    {/each}
                  </select>
                </div>

                <div>
                  <label class="block text-xs font-bold text-text-muted mb-1">Modalidad</label>
                  <select
                    name="billing_cycle"
                    value={billingCycle}
                    onchange={(e) => onCycleChange((e.currentTarget.value as 'monthly' | 'yearly'))}
                    class="w-full px-3 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs"
                  >
                    <option value="monthly">Mensual</option>
                    <option value="yearly">Anual (12 meses)</option>
                  </select>
                </div>

                <div>
                  <label class="block text-xs font-bold text-text-muted mb-1">Meses a acreditar</label>
                  <input
                    type="number"
                    name="months_credited"
                    min="1"
                    max="36"
                    bind:value={monthsCredited}
                    class="w-full px-3 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs"
                  />
                </div>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label class="block text-xs font-bold text-text-muted mb-1">Método de pago *</label>
                  <select
                    name="payment_method_id"
                    value={selectedMethodId}
                    onchange={(e) => onMethodChange(e.currentTarget.value)}
                    required
                    class="w-full px-3 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs"
                  >
                    {#each paymentMethods as m}
                      <option value={m.id}>{m.label}</option>
                    {/each}
                  </select>
                </div>

                <div>
                  <label class="block text-xs font-bold text-text-muted mb-1">Moneda *</label>
                  <select
                    name="currency"
                    bind:value={currency}
                    class="w-full px-3 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs"
                  >
                    <option value="USD">USD</option>
                    <option value="VES">VES (Bs.)</option>
                    <option value="USDT">USDT</option>
                  </select>
                </div>

                <div>
                  <label class="block text-xs font-bold text-text-muted mb-1">Monto pagado *</label>
                  <input
                    type="number"
                    name="amount"
                    step="0.01"
                    min="0.01"
                    bind:value={amount}
                    required
                    placeholder={suggestedUsd > 0 ? String(suggestedUsd) : '0.00'}
                    class="w-full px-3 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs"
                  />
                </div>
              </div>

              {#if currency === 'VES'}
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-surface-soft border border-border-subtle">
                  <div>
                    <label class="block text-xs font-bold text-text-muted mb-1">Tasa aplicada (Bs/USD)</label>
                    <input
                      type="number"
                      name="exchange_rate"
                      step="0.0001"
                      min="0.01"
                      bind:value={exchangeRate}
                      placeholder="Ej: 928.55"
                      class="w-full px-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs"
                    />
                  </div>
                  <div class="flex flex-col justify-center">
                    <span class="text-[10px] uppercase font-bold text-text-muted">Equivalente estimado</span>
                    <span class="text-sm font-black text-brand-500">
                      {computedUsd !== null ? `$${computedUsd.toFixed(2)} USD` : 'Ingresa monto y tasa'}
                    </span>
                  </div>
                </div>
              {/if}

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label class="block text-xs font-bold text-text-muted mb-1">Número de referencia *</label>
                  <input
                    type="text"
                    name="reference_number"
                    bind:value={referenceNumber}
                    required
                    placeholder="Últimos dígitos o hash"
                    class="w-full px-3 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs font-mono"
                  />
                </div>
                <div>
                  <label class="block text-xs font-bold text-text-muted mb-1">Fecha de pago *</label>
                  <input
                    type="date"
                    name="payment_date"
                    bind:value={paymentDate}
                    required
                    class="w-full px-3 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs"
                  />
                </div>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label class="block text-xs font-bold text-text-muted mb-1">Comprobante (PNG, JPG, WebP o PDF)</label>
                  <input
                    type="file"
                    name="receipt_file"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    class="w-full text-xs text-text-muted file:mr-2 file:py-2 file:px-3 file:rounded-xl file:border-0 file:bg-brand-500/15 file:text-brand-500 file:font-semibold"
                  />
                </div>
                <div>
                  <label class="block text-xs font-bold text-text-muted mb-1">Observaciones</label>
                  <input
                    type="text"
                    name="notes"
                    bind:value={notes}
                    placeholder="Detalle opcional"
                    class="w-full px-3 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-xs"
                  />
                </div>
              </div>

              <div class="flex justify-end pt-2">
                <button type="submit" disabled={submitting} class="btn-primary text-sm py-2.5 px-6">
                  {#if submitting}<Loader2 size={16} class="animate-spin" />{/if}
                  <Upload size={16} />
                  Enviar Reporte de Pago
                </button>
              </div>
            </form>
          {/if}
        </div>
      </div>
    </div>

    <!-- Historial de Reportes de la Empresa -->
    <div class="glass rounded-2xl border border-border-subtle overflow-hidden">
      <div class="px-6 py-4 border-b border-border-subtle flex items-center justify-between bg-surface-soft">
        <div class="flex items-center gap-2">
          <FileText size={18} class="text-brand-500" />
          <h2 class="font-bold text-base text-text-base">Historial de Pagos Reportados</h2>
        </div>
        <span class="text-xs font-semibold text-text-muted">{reports.length} registros</span>
      </div>

      {#if reports.length === 0}
        <div class="p-10 text-center text-xs text-text-muted">
          Aún no se han reportado pagos para esta empresa.
        </div>
      {:else}
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="border-b border-border-subtle bg-surface-soft text-[11px] font-bold uppercase tracking-wider text-text-muted">
                <th class="py-3 px-4">Fecha Pago</th>
                <th class="py-3 px-4">Plan / Meses</th>
                <th class="py-3 px-4">Método / Referencia</th>
                <th class="py-3 px-4">Monto</th>
                <th class="py-3 px-4">Estado</th>
                <th class="py-3 px-4 text-right">Comprobante</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border-subtle text-xs">
              {#each reports as rep (rep.id)}
                <tr class="hover:bg-surface-soft/70">
                  <td class="py-3 px-4">
                    <p class="font-semibold text-text-base">{formatDate(rep.payment_date)}</p>
                    <p class="text-[11px] text-text-muted">{rep.reported_by_email ?? ''}</p>
                  </td>
                  <td class="py-3 px-4">
                    <p class="font-semibold text-text-base">{rep.plan_name ?? 'Renovación'}</p>
                    <p class="text-[11px] text-text-muted">{rep.months_credited} mes(es)</p>
                  </td>
                  <td class="py-3 px-4">
                    <p class="font-semibold text-text-base">{rep.payment_method}</p>
                    <p class="font-mono text-[11px] text-text-muted">Ref: {rep.reference_number}</p>
                  </td>
                  <td class="py-3 px-4">
                    <p class="font-bold text-text-base">{rep.amount.toFixed(2)} {rep.currency}</p>
                    {#if rep.amount_usd !== null && rep.currency === 'VES'}
                      <p class="text-[11px] text-text-muted">≈ ${rep.amount_usd.toFixed(2)} USD</p>
                    {/if}
                  </td>
                  <td class="py-3 px-4">
                    {#if rep.status === 'approved'}
                      <span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                        Aprobado
                      </span>
                    {:else if rep.status === 'rejected'}
                      <div class="space-y-0.5">
                        <span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-500/15 text-red-500 border border-red-500/30">
                          Rechazado
                        </span>
                        {#if rep.rejection_reason}
                          <p class="text-[11px] text-red-400">{rep.rejection_reason}</p>
                        {/if}
                      </div>
                    {:else}
                      <span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-500 border border-amber-500/30">
                        Pendiente
                      </span>
                    {/if}
                  </td>
                  <td class="py-3 px-4 text-right">
                    {#if rep.receipt_url}
                      <button
                        type="button"
                        onclick={() => (previewReceiptUrl = rep.receipt_url)}
                        class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-brand-500/10 text-brand-500 hover:bg-brand-500/20 font-semibold"
                      >
                        <Eye size={13} />
                        Ver
                      </button>
                    {:else}
                      <span class="text-text-muted">Sin adjunto</span>
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </div>
  {/if}
</div>

<!-- MODAL VISOR DE COMPROBANTE -->
{#if previewReceiptUrl}
  <div
    class="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    transition:fade={{ duration: 150 }}
  >
    <div class="w-full max-w-3xl bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden">
      <div class="px-5 py-3.5 border-b border-border-subtle flex items-center justify-between bg-surface-soft">
        <span class="font-bold text-sm text-text-base">Comprobante de Pago</span>
        <div class="flex items-center gap-2">
          <a
            href={previewReceiptUrl}
            target="_blank"
            rel="noopener noreferrer"
            class="text-xs font-semibold text-brand-500 hover:underline px-2"
          >
            Abrir en pestaña nueva
          </a>
          <button
            type="button"
            onclick={() => (previewReceiptUrl = null)}
            class="p-1.5 rounded-xl text-text-muted hover:text-text-base hover:bg-surface-strong"
          >
            <X size={18} />
          </button>
        </div>
      </div>
      <div class="p-4 bg-surface-base flex items-center justify-center max-h-[78vh] overflow-auto">
        {#if previewReceiptUrl.toLowerCase().endsWith('.pdf')}
          <iframe src={previewReceiptUrl} title="Comprobante PDF" class="w-full h-[65vh] rounded-xl border border-border-subtle"></iframe>
        {:else}
          <img src={previewReceiptUrl} alt="Comprobante de pago" class="max-h-[70vh] rounded-xl object-contain" />
        {/if}
      </div>
    </div>
  </div>
{/if}
