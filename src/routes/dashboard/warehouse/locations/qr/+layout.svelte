<script lang="ts">
  let { children }: { children: any } = $props();
</script>

{@render children?.()}

<style>
  :global(body) {
    margin: 0;
    padding: 0;
    background: #f4f4f7;
  }
</style>
