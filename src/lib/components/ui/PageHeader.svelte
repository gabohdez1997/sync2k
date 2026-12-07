<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import { ArrowLeft } from "lucide-svelte";

  interface Props {
    title: string;
    icon?: Component<any> | any;
    backHref?: string;
    backTitle?: string;
    badge?: string | number | null;
    actions?: Snippet;
    extra?: Snippet;
    class?: string;
  }

  let {
    title,
    icon: Icon,
    backHref,
    backTitle = "Volver",
    badge = null,
    actions,
    extra,
    class: className = "",
  }: Props = $props();
</script>

<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 {className}">
  <div class="flex items-center gap-3 min-w-0">
    {#if backHref}
      <a
        href={backHref}
        class="header-btn-icon"
        title={backTitle}
        aria-label={backTitle}
      >
        <ArrowLeft size={18} />
      </a>
    {/if}

    {#if Icon}
      <div
        class="h-10 w-10 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 border border-brand-500/15 flex items-center justify-center shrink-0"
      >
        <Icon size={20} />
      </div>
    {/if}

    <div class="flex flex-wrap items-center gap-2.5 min-w-0">
      <h1
        class="text-2xl sm:text-[1.7rem] font-extrabold tracking-tight text-text-base leading-tight truncate"
      >
        {title}
      </h1>

      {#if badge !== null && badge !== undefined && badge !== "" && badge !== 0}
        <span
          class="text-xs font-extrabold bg-brand-500/10 text-brand-600 dark:text-brand-400 px-2.5 py-0.5 rounded-full border border-brand-500/20 shrink-0"
        >
          {badge}
        </span>
      {/if}

      {#if extra}
        {@render extra()}
      {/if}
    </div>
  </div>

  {#if actions}
    <div class="flex flex-wrap items-center gap-2 sm:justify-end shrink-0">
      {@render actions()}
    </div>
  {/if}
</div>
