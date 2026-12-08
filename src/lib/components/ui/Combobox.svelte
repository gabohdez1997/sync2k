<!-- src/lib/components/ui/Combobox.svelte -->
<script lang="ts">
  import { ChevronDown, Search, X } from "lucide-svelte";
  import { tick } from "svelte";

  interface Option {
    value: string | number;
    label: string;
  }

  interface Props {
    options: Option[];
    value?: string;
    placeholder?: string;
    allLabel?: string;
    icon?: any;
    onchange?: (value: string) => void;
    onopen?: () => void | Promise<void>;
    buttonClass?: string;
    compact?: boolean;
    clearable?: boolean;
    disabled?: boolean;
    searchable?: boolean;
    loading?: boolean;
    direction?: "down" | "up";
    portal?: boolean;
    class?: string;
    id?: string;
    name?: string;
  }

  let {
    options = [],
    value = $bindable(),
    placeholder = "Seleccionar...",
    allLabel = "",
    icon: Icon = null,
    onchange,
    onopen,
    buttonClass = "",
    compact = false,
    clearable = true,
    disabled = false,
    searchable = true,
    loading = false,
    direction = "down",
    portal = true,
    class: extraClass = "",
    id = "",
    name = "",
  }: Props = $props();

  const normalizedButtonClass = $derived(buttonClass.replace(/\bh-14\b/g, "h-12"));
  const hasButtonHeight = $derived(/\bh-/.test(normalizedButtonClass));
  const resolvedButtonHeight = $derived(
    hasButtonHeight ? "" : compact ? "h-10" : "h-12",
  );
  const cleanedExtraClass = $derived(extraClass.replace(/\bh-14\b/g, "h-12"));

  let isOpen = $state(false);
  let searchTerm = $state("");
  let inputEl: HTMLInputElement | null = $state(null);
  let containerEl: HTMLDivElement | null = $state(null);
  let buttonEl: HTMLButtonElement | null = $state(null);
  let typeBuffer = "";
  let typeTimer: ReturnType<typeof setTimeout> | null = null;
  let dropdownEl: HTMLDivElement | null = $state(null);
  let portalStyle = $state("");
  let activeIndex = $state(-1);

  const safeOptions = $derived(
    Array.isArray(options)
      ? options.filter(Boolean).map((o) => ({
          value: String(o?.value ?? ""),
          label: String(o?.label ?? o?.value ?? ""),
        }))
      : [],
  );

  const selectedLabel = $derived(
    safeOptions.find((o) => o.value === String(value ?? ""))?.label ?? "",
  );

  const filtered = $derived(
    searchTerm.trim() === ""
      ? safeOptions
      : safeOptions.filter((o) => {
          const term = searchTerm.toLowerCase().trim();
          const cleanTerm = term.replace(/[\s\-_]/g, "");
          const labelNorm = o.label.toLowerCase();
          const valueNorm = o.value.toLowerCase();
          const cleanLabel = labelNorm.replace(/[\s\-_]/g, "");
          const cleanValue = valueNorm.replace(/[\s\-_]/g, "");
          return (
            labelNorm.includes(term) ||
            valueNorm.includes(term) ||
            (cleanTerm.length > 1 &&
              (cleanLabel.includes(cleanTerm) ||
                cleanValue.includes(cleanTerm)))
          );
        }),
  );

  function updatePortalPosition() {
    if (!portal || !containerEl || typeof window === "undefined") return;
    const rect = containerEl.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 200), window.innerWidth - 16);
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUp = direction === "up" || (spaceBelow < 280 && spaceAbove > spaceBelow);

    if (openUp) {
      portalStyle = `position: fixed; left: ${left}px; width: ${width}px; bottom: ${window.innerHeight - rect.top + 8}px; z-index: 9999;`;
    } else {
      portalStyle = `position: fixed; left: ${left}px; width: ${width}px; top: ${rect.bottom + 8}px; z-index: 9999;`;
    }
  }

  function portalAction(node: HTMLElement) {
    if (!portal || typeof document === "undefined") return {};
    document.body.appendChild(node);
    return {
      destroy() {
        if (node.parentNode) node.parentNode.removeChild(node);
      },
    };
  }

  $effect(() => {
    if (!isOpen || !portal || typeof window === "undefined") return;
    updatePortalPosition();
    const onScrollOrResize = () => updatePortalPosition();
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  });

  async function open() {
    if (disabled) return;
    if (portal) updatePortalPosition();
    isOpen = true;
    onopen?.();
    const selIdx = filtered.findIndex((o) => o.value === String(value ?? ""));
    activeIndex = selIdx >= 0 ? selIdx + (allLabel ? 1 : 0) : allLabel ? 0 : -1;
    await tick();
    if (portal) updatePortalPosition();
    if (searchable) {
      inputEl?.focus();
    }
  }

  function close(refocus = false) {
    isOpen = false;
    searchTerm = "";
    activeIndex = -1;
    if (refocus) tick().then(() => buttonEl?.focus());
  }

  function select(option: { value: string; label: string }) {
    value = option.value;
    onchange?.(option.value);
    close(true);
  }

  // Lista navegable con el control cerrado: ["" (si hay allLabel), ...opciones]
  function navigableValues(): string[] {
    const list = safeOptions.map((o) => o.value);
    return allLabel ? ["", ...list] : list;
  }

  function setValueByKeyboard(next: string) {
    if (String(value ?? "") === next) return;
    value = next;
    onchange?.(next);
  }

  function typeahead(char: string) {
    if (typeTimer) clearTimeout(typeTimer);
    typeBuffer += char.toLowerCase();
    typeTimer = setTimeout(() => (typeBuffer = ""), 700);

    const opts = safeOptions;
    if (opts.length === 0) return;
    const currentIdx = opts.findIndex((o) => o.value === String(value ?? ""));
    const sameChar = typeBuffer.split("").every((c) => c === typeBuffer[0]);
    const term = sameChar ? typeBuffer[0] : typeBuffer;
    const startFrom = sameChar ? currentIdx + 1 : Math.max(currentIdx, 0);
    for (let step = 0; step < opts.length; step++) {
      const idx = (Math.max(startFrom, 0) + step) % opts.length;
      if (opts[idx].label.toLowerCase().startsWith(term)) {
        setValueByKeyboard(opts[idx].value);
        return;
      }
    }
  }

  function handleClosedKeydown(e: KeyboardEvent) {
    if (disabled || loading) return;
    const nav = navigableValues();
    if (nav.length === 0) return;
    const cur = nav.indexOf(String(value ?? ""));

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (e.altKey) {
          open();
          return;
        }
        setValueByKeyboard(nav[Math.min(cur + 1, nav.length - 1)]);
        return;
      case "ArrowUp":
        e.preventDefault();
        if (cur <= 0) {
          if (allLabel) setValueByKeyboard("");
          return;
        }
        setValueByKeyboard(nav[cur - 1]);
        return;
      case "Home":
        e.preventDefault();
        setValueByKeyboard(nav[0]);
        return;
      case "End":
        e.preventDefault();
        setValueByKeyboard(nav[nav.length - 1]);
        return;
      case " ":
        if (typeBuffer) {
          e.preventDefault();
          typeahead(" ");
        }
        return; // sin buffer: el botón abre el desplegable (click nativo)
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          typeahead(e.key);
        }
    }
  }

  function clear(e: MouseEvent) {
    e.stopPropagation();
    value = "";
    onchange?.("");
    close();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (!isOpen) {
      handleClosedKeydown(e);
      return;
    }
    const total = filtered.length + (allLabel ? 1 : 0);
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        activeIndex = Math.min(activeIndex + 1, total - 1);
        scrollActiveIntoView();
        break;
      case "ArrowUp":
        e.preventDefault();
        activeIndex = Math.max(activeIndex - 1, 0);
        scrollActiveIntoView();
        break;
      case "Home":
        if (e.target === buttonEl) {
          e.preventDefault();
          activeIndex = 0;
          scrollActiveIntoView();
        }
        break;
      case "End":
        if (e.target === buttonEl) {
          e.preventDefault();
          activeIndex = total - 1;
          scrollActiveIntoView();
        }
        break;
      case "Enter":
        e.preventDefault();
        if (allLabel && activeIndex === 0) {
          value = "";
          onchange?.("");
          close(true);
        } else {
          const idx = allLabel ? activeIndex - 1 : activeIndex;
          if (idx >= 0 && filtered[idx]) select(filtered[idx]);
        }
        break;
      case "Escape":
        e.preventDefault();
        close(true);
        break;
      case "Tab":
        close();
        break;
    }
  }

  async function scrollActiveIntoView() {
    await tick();
    dropdownEl
      ?.querySelectorAll("ul > li")
      [activeIndex]?.scrollIntoView({ block: "nearest" });
  }

  function handleClickOutside(e: MouseEvent) {
    const target = e.target as Node;
    if (
      containerEl &&
      !containerEl.contains(target) &&
      (!dropdownEl || !dropdownEl.contains(target))
    ) {
      close();
    }
  }
</script>

<svelte:window onclick={handleClickOutside} />

<div bind:this={containerEl} class="relative {cleanedExtraClass}" {id}>
  {#if name}<input type="hidden" {name} value={value ?? ""} />{/if}
  <!-- Trigger button -->
  <button
    type="button"
    bind:this={buttonEl}
    {disabled}
    onkeydown={handleKeydown}
    onclick={() => !disabled && (isOpen ? close() : open())}
    class="w-full bg-surface-raised rounded-2xl border transition-all font-bold text-sm flex items-center gap-0 pr-3.5 text-left {resolvedButtonHeight} {normalizedButtonClass}
      {disabled
      ? 'opacity-60 cursor-not-allowed'
      : 'cursor-pointer hover:bg-surface-soft/50'}
      {isOpen
      ? 'border-brand-500/50 ring-2 ring-brand-500/15'
      : 'border-border-subtle'}
      {value ? 'text-brand-600 dark:text-brand-400' : 'text-text-muted'}"
  >
    {#if Icon}
      <span class="flex-shrink-0 pl-3 pr-2.5 text-brand-500 dark:text-brand-400">
        <Icon size={compact ? 16 : 18} />
      </span>
    {:else}
      <span class="pl-3.5"></span>
    {/if}

    <span class="flex-1 truncate">
      {selectedLabel || value || placeholder}
    </span>

    {#if clearable && value && !disabled}
      <span
        role="button"
        tabindex="0"
        onclick={(e) => clear(e)}
        onkeydown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            clear(e as any);
          }
        }}
        class="flex-shrink-0 p-1 mr-1 text-text-muted hover:text-red-500 rounded-lg hover:bg-red-500/10 transition-colors cursor-pointer"
        title="Limpiar"
      >
        <X size={14} />
      </span>
    {/if}

    <span
      class="flex-shrink-0 text-text-muted transition-transform duration-200 {isOpen
        ? 'rotate-180'
        : ''}"
    >
      <ChevronDown size={16} />
    </span>
  </button>

  <!-- Dropdown panel (position: absolute o fixed en body con portal) -->
  {#if isOpen}
    <div
      bind:this={dropdownEl}
      use:portalAction
      class={portal
        ? "fixed z-[9999] bg-surface-raised border border-border-bold rounded-2xl shadow-2xl shadow-black/20 dark:shadow-black/50 overflow-hidden"
        : `absolute z-[200] ${direction === "up" ? "bottom-full mb-2" : "mt-2"} w-full bg-surface-raised border border-border-bold rounded-2xl shadow-2xl shadow-black/20 dark:shadow-black/50 overflow-hidden`}
      style={portal ? portalStyle : "min-width: 220px;"}
    >
      <!-- Search input -->
      {#if searchable}
        <div class="p-2 border-b border-border-subtle">
          <div class="relative h-10">
            <Search
              size={15}
              class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
            />
            <input
              bind:this={inputEl}
              bind:value={searchTerm}
              type="text"
              placeholder="Buscar..."
              autocomplete="off"
              onkeydown={handleKeydown}
              class="search-input h-full pl-9 pr-8 font-medium"
            />
            {#if searchTerm}
              <button
                type="button"
                onclick={() => {
                  searchTerm = "";
                  inputEl?.focus();
                }}
                aria-label="Limpiar búsqueda"
                class="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-base transition-colors cursor-pointer"
              >
                <X size={13} />
              </button>
            {/if}
          </div>
        </div>
      {/if}

      <!-- Options list -->
      <ul class="max-h-60 overflow-y-auto py-1 custom-scrollbar">
        {#if loading}
          <li
            class="px-4 py-4 text-xs text-brand-500 flex items-center justify-center gap-2"
          >
            <span class="animate-spin">⟳</span>
            <span>Cargando opciones...</span>
          </li>
        {:else}
          {#if allLabel}
            <li>
              <button
                type="button"
                onclick={() => {
                  value = "";
                  onchange?.("");
                  close();
                }}
                onmouseenter={() => (activeIndex = 0)}
                class="w-full text-left px-4 py-2.5 text-sm transition-colors flex items-center gap-2
                  {!value
                  ? 'bg-brand-500/15 text-brand-600 dark:text-brand-400 font-bold'
                  : activeIndex === 0
                    ? 'bg-surface-soft text-text-base'
                    : 'text-text-muted hover:bg-surface-soft hover:text-text-base'}"
              >
                <span
                  class="w-1.5 h-1.5 rounded-full {!value
                    ? 'bg-brand-500'
                    : ''} flex-shrink-0"
                ></span>
                <span class="truncate italic opacity-80">{allLabel}</span>
              </button>
            </li>
          {/if}

          {#if filtered.length === 0}
            <li class="px-4 py-3 text-sm text-text-muted/50 italic text-center">
              Sin resultados para "{searchTerm}"
            </li>
          {:else}
            {#each filtered as option, i}
              {@const rowIndex = allLabel ? i + 1 : i}
              {@const isSelected = String(value ?? "") === option.value}
              <li>
                <button
                  type="button"
                  onclick={() => select(option)}
                  onmouseenter={() => (activeIndex = rowIndex)}
                  class="w-full text-left px-4 py-2.5 text-sm transition-colors flex items-center gap-2
                    {isSelected
                    ? 'bg-brand-500/15 text-brand-600 dark:text-brand-400 font-bold'
                    : activeIndex === rowIndex
                      ? 'bg-surface-soft text-text-base'
                      : 'text-text-muted hover:bg-surface-soft hover:text-text-base'}"
                >
                  <span
                    class="w-1.5 h-1.5 rounded-full {isSelected
                      ? 'bg-brand-500'
                      : ''} flex-shrink-0"
                  ></span>
                  <span class="truncate">{option.label}</span>
                </button>
              </li>
            {/each}
          {/if}
        {/if}
      </ul>

      <!-- Footer -->
      <div
        class="px-4 py-2 border-t border-border-subtle flex items-center justify-between"
      >
        <span class="text-[10px] text-text-muted/50 font-mono">
          {filtered.length} de {options.length} opciones
        </span>
        {#if searchTerm}
          <button
            type="button"
            onclick={() => {
              searchTerm = "";
              inputEl?.focus();
            }}
            class="text-[10px] text-brand-400/70 hover:text-brand-400 transition-colors"
          >
            Limpiar búsqueda
          </button>
        {/if}
      </div>
    </div>
  {/if}
</div>
