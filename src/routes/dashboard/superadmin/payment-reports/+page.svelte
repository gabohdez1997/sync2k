<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { fade } from 'svelte/transition';
  import { toast } from 'svelte-sonner';
  import {
    Receipt,
    CheckCircle2,
    XCircle,
    Clock,
    DollarSign,
    Database,
    Search,
    Eye,
    Check,
    X,
    Loader2,
  } from 'lucide-svelte';
  import type { PageData } from './$types';
  import type { PaymentReport, PaymentReportStatus } from '$lib/server/saas';

  let { data }: { data: PageData } = $props();

  let reports = $derived((data.reports ?? []) as PaymentReport[]);
  let pgError = $derived(data.pgError);

  let statusTab = $state<'all' | PaymentReportStatus>('pending');
  let searchQuery = $state('');
  let submitting = $state(false);

  let approveModalReport = $state<PaymentReport | null>(null);
  let rejectModalReport = $state<PaymentReport | null>(null);
  let rejectionReason = $state('');
  let previewReceiptUrl = $state<string | null>(null);

  let stats = $derived.by(() => {
    const pending = reports.filter((r) => r.status === 'pending').length;
    const approved = reports.filter((r) => r.status === 'approved').length;
    const rejected = reports.filter((r) => r.status === 'rejected').length;
    const approvedUsd = reports
      .filter((r) => r.status === 'approved')
      .reduce((acc, r) => acc + (r.amount_usd ?? (r.currency === 'VES' ? 0 : r.amount)), 0);
    return { pending, approved, rejected, approvedUsd };
  });

  let filteredReports = $derived.by(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      const matchesStatus = statusTab === 'all' || r.status === statusTab;
      if (!matchesStatus) return false;
      if (!q) return true;
      return (
        (r.company_name ?? '').toLowerCase().includes(q) ||
        (r.company_code ?? '').toLowerCase().includes(q) ||
        r.reference_number.toLowerCase().includes(q) ||
        (r.reported_by_email ?? '').toLowerCase().includes(q)
      );
    });
  });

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
    <div class="flex items-center gap-3">
      <div class="p-2.5 rounded-2xl bg-brand-500/15 text-brand-500 border border-brand-500/20">
        <Receipt size={24} />
      </div>
      <div>
        <h1 class="text-2xl font-bold tracking-tight text-text-base">
          Reportes de Pago SaaS
        </h1>
        <p class="text-sm text-text-muted">
          Revisión, validación de comprobantes y activación automática de vigencias.
        </p>
      </div>
    </div>

    <a href="/dashboard/superadmin/companies" class="btn-secondary text-sm py-2.5 px-4">
      Ir a Empresas y Planes
    </a>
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
        <p class="text-xs font-bold uppercase tracking-wider text-text-muted">Pendientes</p>
        <p class="text-2xl font-black text-amber-500 mt-1">{stats.pending}</p>
      </div>
      <div class="p-3 rounded-xl bg-amber-500/15 text-amber-500"><Clock size={20} /></div>
    </div>
    <div class="glass rounded-2xl p-4 border border-border-subtle flex items-center justify-between">
      <div>
        <p class="text-xs font-bold uppercase tracking-wider text-text-muted">Aprobados</p>
        <p class="text-2xl font-black text-emerald-500 mt-1">{stats.approved}</p>
      </div>
      <div class="p-3 rounded-xl bg-emerald-500/15 text-emerald-500"><CheckCircle2 size={20} /></div>
    </div>
    <div class="glass rounded-2xl p-4 border border-border-subtle flex items-center justify-between">
      <div>
        <p class="text-xs font-bold uppercase tracking-wider text-text-muted">Rechazados</p>
        <p class="text-2xl font-black text-red-500 mt-1">{stats.rejected}</p>
      </div>
      <div class="p-3 rounded-xl bg-red-500/15 text-red-500"><XCircle size={20} /></div>
    </div>
    <div class="glass rounded-2xl p-4 border border-border-subtle flex items-center justify-between">
      <div>
        <p class="text-xs font-bold uppercase tracking-wider text-text-muted">Total Aprobado</p>
        <p class="text-2xl font-black text-brand-500 mt-1">${stats.approvedUsd.toFixed(2)}</p>
      </div>
      <div class="p-3 rounded-xl bg-brand-500/15 text-brand-500"><DollarSign size={20} /></div>
    </div>
  </div>

  <div class="glass rounded-2xl p-3 border border-border-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-3">
    <div class="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onclick={() => (statusTab = 'pending')}
        class="px-4 py-2 rounded-xl text-sm font-semibold transition-all {statusTab === 'pending'
          ? 'bg-brand-600 text-white shadow-sm'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
      >
        Pendientes ({stats.pending})
      </button>
      <button
        type="button"
        onclick={() => (statusTab = 'approved')}
        class="px-4 py-2 rounded-xl text-sm font-semibold transition-all {statusTab === 'approved'
          ? 'bg-brand-600 text-white shadow-sm'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
      >
        Aprobados ({stats.approved})
      </button>
      <button
        type="button"
        onclick={() => (statusTab = 'rejected')}
        class="px-4 py-2 rounded-xl text-sm font-semibold transition-all {statusTab === 'rejected'
          ? 'bg-brand-600 text-white shadow-sm'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
      >
        Rechazados ({stats.rejected})
      </button>
      <button
        type="button"
        onclick={() => (statusTab = 'all')}
        class="px-4 py-2 rounded-xl text-sm font-semibold transition-all {statusTab === 'all'
          ? 'bg-brand-600 text-white shadow-sm'
          : 'text-text-muted hover:text-text-base hover:bg-surface-strong'}"
      >
        Todos ({reports.length})
      </button>
    </div>

    <div class="relative min-w-[240px]">
      <Search size={15} class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
      <input
        type="text"
        bind:value={searchQuery}
        placeholder="Buscar empresa, referencia o correo..."
        class="w-full pl-9 pr-3 py-2 rounded-xl border border-border-bold bg-surface-raised text-text-base text-xs outline-none focus:border-brand-500"
      />
    </div>
  </div>

  <div class="glass rounded-2xl border border-border-subtle overflow-hidden">
    {#if filteredReports.length === 0}
      <div class="p-12 text-center space-y-2">
        <Receipt size={36} class="mx-auto text-text-muted opacity-40" />
        <p class="font-bold text-text-base">No hay reportes en esta vista</p>
      </div>
    {:else}
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="border-b border-border-subtle bg-surface-soft text-[11px] font-bold uppercase tracking-wider text-text-muted">
              <th class="py-3.5 px-4">Empresa</th>
              <th class="py-3.5 px-4">Plan / Meses</th>
              <th class="py-3.5 px-4">Método / Referencia</th>
              <th class="py-3.5 px-4">Monto</th>
              <th class="py-3.5 px-4">Fecha Pago</th>
              <th class="py-3.5 px-4">Estado</th>
              <th class="py-3.5 px-4 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border-subtle text-xs">
            {#each filteredReports as rep (rep.id)}
              <tr class="hover:bg-surface-soft/70 transition-colors">
                <td class="py-3.5 px-4">
                  <p class="font-bold text-text-base">{rep.company_name ?? 'Empresa'}</p>
                  <p class="text-[11px] text-text-muted">{rep.reported_by_email ?? rep.company_code ?? ''}</p>
                </td>
                <td class="py-3.5 px-4">
                  <p class="font-semibold text-text-base">{rep.plan_name ?? 'Suscripción'}</p>
                  <p class="text-[11px] text-text-muted">+{rep.months_credited} mes(es)</p>
                </td>
                <td class="py-3.5 px-4">
                  <p class="font-semibold text-text-base">{rep.payment_method}</p>
                  <p class="font-mono text-[11px] text-text-muted">Ref: {rep.reference_number}</p>
                </td>
                <td class="py-3.5 px-4">
                  <p class="font-bold text-text-base">{rep.amount.toFixed(2)} {rep.currency}</p>
                  {#if rep.amount_usd !== null && rep.currency === 'VES'}
                    <p class="text-[11px] text-text-muted">≈ ${rep.amount_usd.toFixed(2)} USD</p>
                  {/if}
                </td>
                <td class="py-3.5 px-4 text-text-muted">{formatDate(rep.payment_date)}</td>
                <td class="py-3.5 px-4">
                  {#if rep.status === 'approved'}
                    <span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">Aprobado</span>
                  {:else if rep.status === 'rejected'}
                    <div>
                      <span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-500/15 text-red-500 border border-red-500/30">Rechazado</span>
                      {#if rep.rejection_reason}
                        <p class="text-[11px] text-red-400 mt-0.5 max-w-[180px] truncate" title={rep.rejection_reason}>{rep.rejection_reason}</p>
                      {/if}
                    </div>
                  {:else}
                    <span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-500 border border-amber-500/30">Pendiente</span>
                  {/if}
                </td>
                <td class="py-3.5 px-4">
                  <div class="flex items-center justify-end gap-1.5">
                    {#if rep.receipt_url}
                      <button
                        type="button"
                        onclick={() => (previewReceiptUrl = rep.receipt_url)}
                        class="p-2 rounded-xl border border-border-subtle bg-surface-soft hover:bg-surface-strong text-text-base"
                        title="Ver comprobante"
                      >
                        <Eye size={14} />
                      </button>
                    {/if}
                    {#if rep.status === 'pending'}
                      <button
                        type="button"
                        onclick={() => (approveModalReport = rep)}
                        class="p-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-500"
                        title="Aprobar pago"
                      >
                        <Check size={14} />
                      </button>
                      <button
                        type="button"
                        onclick={() => {
                          rejectModalReport = rep;
                          rejectionReason = '';
                        }}
                        class="p-2 rounded-xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-500"
                        title="Rechazar reporte"
                      >
                        <X size={14} />
                      </button>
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
</div>

{#if approveModalReport}
  <div class="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-md bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden">
      <div class="px-6 py-4 border-b border-border-subtle bg-surface-soft flex items-center justify-between">
        <h2 class="font-bold text-base text-text-base">Aprobar Reporte de Pago</h2>
        <button type="button" onclick={() => (approveModalReport = null)} class="p-1 text-text-muted"><X size={18} /></button>
      </div>
      <form
        method="POST"
        action="?/approveReport"
        use:enhance={() => {
          submitting = true;
          return async ({ result }) => {
            submitting = false;
            if (result.type === 'success') {
              toast.success(String(result.data?.message || 'Pago aprobado.'));
              approveModalReport = null;
              await invalidateAll();
            } else if (result.type === 'failure') {
              toast.error(String(result.data?.error || 'No se pudo aprobar.'));
            }
          };
        }}
        class="p-6 space-y-4"
      >
        <input type="hidden" name="report_id" value={approveModalReport.id} />
        <div class="p-4 rounded-2xl bg-surface-soft border border-border-subtle text-xs space-y-1.5">
          <p><span class="text-text-muted">Empresa:</span> <strong class="text-text-base">{approveModalReport.company_name}</strong></p>
          <p><span class="text-text-muted">Monto:</span> <strong class="text-text-base">{approveModalReport.amount.toFixed(2)} {approveModalReport.currency}</strong></p>
          <p><span class="text-text-muted">Referencia:</span> <strong class="font-mono text-text-base">{approveModalReport.reference_number}</strong></p>
          <p><span class="text-text-muted">Acreditación:</span> <strong class="text-emerald-500">+{approveModalReport.months_credited} mes(es)</strong></p>
        </div>

        <div class="flex items-center justify-end gap-3 pt-2">
          <button type="button" onclick={() => (approveModalReport = null)} class="px-4 py-2 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted">Cancelar</button>
          <button type="submit" disabled={submitting} class="btn-primary text-sm py-2 px-5">
            {#if submitting}<Loader2 size={15} class="animate-spin" />{/if}
            Confirmar Aprobación
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

{#if rejectModalReport}
  <div class="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-md bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden">
      <div class="px-6 py-4 border-b border-border-subtle bg-surface-soft flex items-center justify-between">
        <h2 class="font-bold text-base text-text-base">Rechazar Reporte de Pago</h2>
        <button type="button" onclick={() => (rejectModalReport = null)} class="p-1 text-text-muted"><X size={18} /></button>
      </div>
      <form
        method="POST"
        action="?/rejectReport"
        use:enhance={() => {
          submitting = true;
          return async ({ result }) => {
            submitting = false;
            if (result.type === 'success') {
              toast.success(String(result.data?.message || 'Pago rechazado.'));
              rejectModalReport = null;
              await invalidateAll();
            } else if (result.type === 'failure') {
              toast.error(String(result.data?.error || 'No se pudo rechazar.'));
            }
          };
        }}
        class="p-6 space-y-4"
      >
        <input type="hidden" name="report_id" value={rejectModalReport.id} />
        <p class="text-xs text-text-muted">
          Indica el motivo del rechazo para <strong>{rejectModalReport.company_name}</strong> (Ref. {rejectModalReport.reference_number}).
        </p>
        <textarea
          name="rejection_reason"
          rows="3"
          required
          bind:value={rejectionReason}
          placeholder="Ej: Referencia no encontrada / monto incompleto"
          class="w-full px-3.5 py-2.5 rounded-xl border border-border-bold bg-surface-soft text-text-base text-sm outline-none focus:border-red-500"
        ></textarea>

        <div class="flex items-center justify-end gap-3 pt-2">
          <button type="button" onclick={() => (rejectModalReport = null)} class="px-4 py-2 rounded-xl border border-border-subtle text-sm font-semibold text-text-muted">Cancelar</button>
          <button type="submit" disabled={submitting} class="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold flex items-center gap-2">
            {#if submitting}<Loader2 size={15} class="animate-spin" />{/if}
            Rechazar Pago
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

{#if previewReceiptUrl}
  <div class="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" transition:fade={{ duration: 150 }}>
    <div class="w-full max-w-3xl bg-surface-raised border border-border-bold rounded-3xl shadow-2xl overflow-hidden">
      <div class="px-5 py-3.5 border-b border-border-subtle flex items-center justify-between bg-surface-soft">
        <span class="font-bold text-sm text-text-base">Comprobante de Pago</span>
        <div class="flex items-center gap-2">
          <a href={previewReceiptUrl} target="_blank" rel="noopener noreferrer" class="text-xs font-semibold text-brand-500 hover:underline px-2">
            Abrir en pestaña nueva
          </a>
          <button type="button" onclick={() => (previewReceiptUrl = null)} class="p-1.5 rounded-xl text-text-muted hover:text-text-base"><X size={18} /></button>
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
