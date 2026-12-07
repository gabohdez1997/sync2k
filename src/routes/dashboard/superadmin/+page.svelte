<script lang="ts">
  import { fade } from 'svelte/transition';
  import {
    Building2,
    CheckCircle2,
    Clock,
    XCircle,
    Receipt,
    DollarSign,
    Database,
    ArrowRight,
  } from 'lucide-svelte';
  import type { PageData } from './$types';
  import type { CompanyWithSubscription, PaymentReport } from '$lib/server/saas';

  let { data }: { data: PageData } = $props();

  let metrics = $derived(data.metrics);
  let attentionCompanies = $derived((metrics.attentionCompanies ?? []) as CompanyWithSubscription[]);
  let recentPendingReports = $derived((metrics.recentPendingReports ?? []) as PaymentReport[]);
  let pgError = $derived(data.pgError);

  function formatDate(iso: string | null) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('es-VE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }
</script>

<div class="space-y-6" transition:fade>
  <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
    <div>
      <h1 class="text-2xl font-bold tracking-tight text-text-base">Resumen de Plataforma</h1>
      <p class="text-sm text-text-muted">
        Estado consolidado de empresas clientes, vigencias y pagos por aprobar.
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <a href="/dashboard/superadmin/companies" class="btn-secondary text-xs py-2.5 px-4">
        Gestionar Empresas
      </a>
      <a href="/dashboard/superadmin/payment-reports" class="btn-primary text-xs py-2.5 px-4">
        Revisar Pagos ({metrics.pendingReportsCount})
      </a>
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

  <!-- KPIs -->
  <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
    <div class="glass rounded-2xl p-4 border border-border-subtle">
      <p class="text-[11px] font-bold uppercase text-text-muted flex items-center gap-1.5">
        <Building2 size={14} class="text-brand-500" /> Empresas
      </p>
      <p class="text-2xl font-black text-text-base mt-2">{metrics.totalCompanies}</p>
    </div>

    <div class="glass rounded-2xl p-4 border border-border-subtle">
      <p class="text-[11px] font-bold uppercase text-text-muted flex items-center gap-1.5">
        <CheckCircle2 size={14} class="text-emerald-500" /> Activas
      </p>
      <p class="text-2xl font-black text-emerald-500 mt-2">{metrics.activeCompanies}</p>
    </div>

    <div class="glass rounded-2xl p-4 border border-border-subtle">
      <p class="text-[11px] font-bold uppercase text-text-muted flex items-center gap-1.5">
        <Clock size={14} class="text-amber-500" /> Por vencer
      </p>
      <p class="text-2xl font-black text-amber-500 mt-2">{metrics.warningCompanies}</p>
    </div>

    <div class="glass rounded-2xl p-4 border border-border-subtle">
      <p class="text-[11px] font-bold uppercase text-text-muted flex items-center gap-1.5">
        <XCircle size={14} class="text-red-500" /> Vencidas / Susp.
      </p>
      <p class="text-2xl font-black text-red-500 mt-2">{metrics.blockedCompanies}</p>
    </div>

    <div class="glass rounded-2xl p-4 border border-border-subtle">
      <p class="text-[11px] font-bold uppercase text-text-muted flex items-center gap-1.5">
        <Receipt size={14} class="text-amber-500" /> Pagos Pend.
      </p>
      <p class="text-2xl font-black text-amber-500 mt-2">{metrics.pendingReportsCount}</p>
    </div>

    <div class="glass rounded-2xl p-4 border border-border-subtle">
      <p class="text-[11px] font-bold uppercase text-text-muted flex items-center gap-1.5">
        <DollarSign size={14} class="text-brand-500" /> Aprobado USD
      </p>
      <p class="text-2xl font-black text-brand-500 mt-2">${metrics.approvedTotalUsd.toFixed(0)}</p>
    </div>
  </div>

  <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
    <!-- Empresas que requieren atención -->
    <div class="glass rounded-2xl border border-border-subtle overflow-hidden">
      <div class="px-5 py-4 border-b border-border-subtle bg-surface-soft flex items-center justify-between">
        <h2 class="font-bold text-sm text-text-base">Empresas por vencer, en gracia o vencidas</h2>
        <a href="/dashboard/superadmin/companies" class="text-xs font-semibold text-brand-500 hover:underline flex items-center gap-1">
          Ver todas <ArrowRight size={13} />
        </a>
      </div>

      {#if attentionCompanies.length === 0}
        <div class="p-8 text-center text-xs text-text-muted">
          Todas las empresas están al día.
        </div>
      {:else}
        <div class="divide-y divide-border-subtle">
          {#each attentionCompanies as c (c.id)}
            <div class="px-5 py-3.5 flex items-center justify-between text-xs">
              <div>
                <p class="font-bold text-text-base">{c.name}</p>
                <p class="text-text-muted">
                  {c.summary.planName ?? 'Sin plan'} · Vence: {formatDate(c.summary.endsAt)}
                </p>
              </div>
              <span class="px-2.5 py-1 rounded-full font-bold bg-amber-500/15 text-amber-500 border border-amber-500/25">
                {c.summary.effectiveStatus}
              </span>
            </div>
          {/each}
        </div>
      {/if}
    </div>

    <!-- Últimos reportes pendientes -->
    <div class="glass rounded-2xl border border-border-subtle overflow-hidden">
      <div class="px-5 py-4 border-b border-border-subtle bg-surface-soft flex items-center justify-between">
        <h2 class="font-bold text-sm text-text-base">Pagos pendientes de validación</h2>
        <a href="/dashboard/superadmin/payment-reports" class="text-xs font-semibold text-brand-500 hover:underline flex items-center gap-1">
          Revisar <ArrowRight size={13} />
        </a>
      </div>

      {#if recentPendingReports.length === 0}
        <div class="p-8 text-center text-xs text-text-muted">
          No hay reportes de pago pendientes por revisar.
        </div>
      {:else}
        <div class="divide-y divide-border-subtle">
          {#each recentPendingReports as rep (rep.id)}
            <div class="px-5 py-3.5 flex items-center justify-between text-xs">
              <div>
                <p class="font-bold text-text-base">{rep.company_name}</p>
                <p class="text-text-muted font-mono">
                  {rep.payment_method} · Ref: {rep.reference_number}
                </p>
              </div>
              <div class="text-right">
                <p class="font-bold text-brand-500">{rep.amount.toFixed(2)} {rep.currency}</p>
                <p class="text-[11px] text-text-muted">+{rep.months_credited} mes(es)</p>
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  </div>
</div>
