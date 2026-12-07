<script lang="ts">
  import { browser } from '$app/environment';
  import { AlertCircle, AlertTriangle, RefreshCw } from 'lucide-svelte';
  import { extractErrorMessage, notifyError } from '$lib/utils/errorHandler';

  interface Props {
    error: unknown;
    title?: string;
    retryLabel?: string;
    onRetry?: (() => void | Promise<void>) | null;
    retrying?: boolean;
    showToast?: boolean;
    toastId?: string;
    variant?: 'error' | 'warning';
    compact?: boolean;
    class?: string;
  }

  let {
    error,
    title = 'Conexión Interrumpida',
    retryLabel = 'Reintentar Conexión',
    onRetry,
    retrying = false,
    showToast = true,
    toastId,
    variant = 'error',
    compact = false,
    class: className = ''
  }: Props = $props();

  const normalizedMessage = $derived(extractErrorMessage(error));
  let internalRetrying = $state(false);
  const isBusy = $derived(Boolean(retrying || internalRetrying));
  const isWarning = $derived(variant === 'warning');

  $effect(() => {
    if (!browser || !showToast || !error) {
      return;
    }
    notifyError(normalizedMessage, {
      id: toastId ?? `conn-err:${normalizedMessage}`
    });
  });

  async function handleRetry() {
    if (onRetry === null || isBusy) {
      return;
    }

    if (typeof onRetry === 'function') {
      try {
        internalRetrying = true;
        await onRetry();
      } finally {
        internalRetrying = false;
      }
      return;
    }

    if (browser) {
      window.location.reload();
    }
  }
</script>

{#if compact}
  <div
    class="glass {isWarning
      ? 'border-amber-500/20'
      : 'border-red-500/20'} p-6 rounded-3xl flex flex-col items-center justify-center text-center space-y-3 {className}"
    role="alert"
  >
    <div
      class="h-12 w-12 rounded-full {isWarning
        ? 'bg-amber-500/10 text-amber-500'
        : 'bg-red-500/10 text-red-500'} flex items-center justify-center"
    >
      {#if isWarning}
        <AlertTriangle size={24} />
      {:else}
        <AlertCircle size={24} />
      {/if}
    </div>

    <div class="space-y-1">
      <h3 class="text-base font-bold text-text-base">{title}</h3>
      <p class="text-xs text-text-muted max-w-sm mx-auto">{normalizedMessage}</p>
    </div>

    {#if onRetry !== null}
      <button
        type="button"
        onclick={handleRetry}
        disabled={isBusy}
        class="px-5 py-2 bg-surface-soft hover:bg-surface-strong border border-border-subtle rounded-xl text-xs font-bold text-text-base transition-all cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-60"
      >
        {#if isBusy}
          <RefreshCw size={14} class="animate-spin" />
        {/if}
        <span>{retryLabel}</span>
      </button>
    {/if}
  </div>
{:else}
  <div
    class="glass {isWarning
      ? 'border-amber-500/20'
      : 'border-red-500/20'} p-10 sm:p-12 rounded-[32px] sm:rounded-[40px] flex flex-col items-center justify-center text-center space-y-4 {className}"
    role="alert"
  >
    <div
      class="h-20 w-20 rounded-full {isWarning
        ? 'bg-amber-500/10 text-amber-500'
        : 'bg-red-500/10 text-red-500'} flex items-center justify-center"
    >
      {#if isWarning}
        <AlertTriangle size={40} />
      {:else}
        <AlertCircle size={40} />
      {/if}
    </div>

    <div class="space-y-1">
      <h3 class="text-2xl font-black text-text-base">{title}</h3>
      <p class="text-text-muted max-w-md mx-auto text-sm sm:text-base">
        {normalizedMessage}
      </p>
    </div>

    {#if onRetry !== null}
      <button
        type="button"
        onclick={handleRetry}
        disabled={isBusy}
        class="px-8 py-3 bg-surface-soft hover:bg-surface-strong border border-border-subtle rounded-2xl font-bold text-text-base transition-all cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-60"
      >
        {#if isBusy}
          <RefreshCw size={16} class="animate-spin" />
        {/if}
        <span>{retryLabel}</span>
      </button>
    {/if}
  </div>
{/if}
