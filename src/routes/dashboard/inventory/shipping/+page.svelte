<!-- src/routes/dashboard/inventory/shipping/+page.svelte -->
<script lang="ts">
  import { Truck, Search, Filter, Plus } from 'lucide-svelte';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  let { data } = $props();
</script>

<div class="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
  <PageHeader title={data.title} icon={Truck} />

  <div class="glass p-12 rounded-[40px] border border-white/5 flex flex-col items-center justify-center text-center space-y-4 min-h-[400px]">
    <div class="h-20 w-20 rounded-3xl bg-white/5 flex items-center justify-center text-text-muted/20">
      <Truck size={48} />
    </div>
    <h2 class="text-2xl font-bold text-text-muted">No hay despachos pendientes</h2>
    <p class="text-text-muted/60 max-w-sm">Los pedidos aprobados aparecerán aquí para su gestión logística.</p>
  </div>
</div>
