<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";
  import { Search, X, Loader2 } from "lucide-svelte";

  interface Props {
    value?: string;
    placeholder?: string;
    isSearching?: boolean;
    onsubmit?: (e?: Event) => void;
    oninput?: (e: Event) => void;
    onchange?: (e: Event) => void;
    onkeydown?: (e: KeyboardEvent) => void;
    onclear?: () => void;
    clearable?: boolean;
    compact?: boolean;
    disabled?: boolean;
    id?: string;
    name?: string;
    autocomplete?: HTMLInputAttributes["autocomplete"];
    inputEl?: HTMLInputElement | null;
    className?: string;
    class?: string;
  }

  let {
    value = $bindable(""),
    placeholder = "Buscar...",
    isSearching = false,
    onsubmit,
    oninput,
    onchange,
    onkeydown,
    onclear,
    clearable = true,
    compact = false,
    disabled = false,
    id,
    name,
    autocomplete = "off",
    inputEl = $bindable<HTMLInputElement | null>(null),
    className = "",
    class: extraClass = "",
  }: Props = $props();

  const hasCustomHeight = $derived(/\bh-/.test(`${className} ${extraClass}`));

  function handleKeydown(e: KeyboardEvent) {
    onkeydown?.(e);
    if (!e.defaultPrevented && e.key === "Enter" && onsubmit) {
      e.preventDefault();
      onsubmit(e);
    }
  }

  function handleClear(e: MouseEvent) {
    value = "";
    if (onclear) {
      onclear();
    } else {
      onsubmit?.(e);
    }
    inputEl?.focus();
  }
</script>

<div
  class="relative w-full {hasCustomHeight
    ? ''
    : compact
      ? 'h-10'
      : 'h-12'} {className} {extraClass}"
>
  <span
    class="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none flex items-center"
  >
    {#if isSearching}
      <Loader2
        size={compact ? 15 : 17}
        class="animate-spin text-brand-500"
      />
    {:else}
      <Search size={compact ? 16 : 18} class="text-text-muted" />
    {/if}
  </span>

  <input
    bind:this={inputEl}
    {id}
    {name}
    type="text"
    enterkeyhint="search"
    {placeholder}
    {disabled}
    {autocomplete}
    bind:value
    {oninput}
    {onchange}
    onkeydown={handleKeydown}
    class="search-input h-full {compact ? 'pl-9 pr-8' : 'pl-10 pr-9'}"
  />

  {#if clearable && value && !disabled}
    <button
      type="button"
      onclick={handleClear}
      aria-label="Limpiar búsqueda"
      class="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-base transition-colors cursor-pointer"
    >
      <X size={14} />
    </button>
  {/if}
</div>
