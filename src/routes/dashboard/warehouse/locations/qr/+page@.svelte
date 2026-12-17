<script lang="ts">
  import type { PageData } from "./$types";
  import ConnectionErrorCard from "$lib/components/ui/ConnectionErrorCard.svelte";

  let { data }: { data: PageData } = $props();

  function getQRUrl(code: string) {
    return `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(code)}`;
  }
</script>

<svelte:head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Etiquetas QR Ubicaciones - {data.branchName}</title>
</svelte:head>

<div class="print-container">
  {#if data.error}
    <div class="no-print m-4">
      <ConnectionErrorCard error={data.error} title="Error al cargar ubicaciones" />
    </div>
  {:else if !data.locations || data.locations.length === 0}
    <div class="no-print p-20 text-center flex flex-col items-center gap-4 opacity-60">
      <h3 class="text-xl font-bold">Sin ubicaciones</h3>
      <p class="text-sm">No se encontraron ubicaciones para imprimir.</p>
      <button
        onclick={() => window.close()}
        class="mt-4 px-6 py-2 bg-gray-800 text-white rounded-xl font-bold cursor-pointer"
      >
        Cerrar
      </button>
    </div>
  {:else}
    <div class="label-grid">
      {#each data.locations as loc}
        <div class="label-box">
          {#if data.companyLogo}
            <div class="label-watermark">
              <img src={data.companyLogo} alt="" class="watermark-img" />
            </div>
          {/if}
          <div class="label-content">
            <div class="loc-info">
              <div>
                <span class="branch-badge">UBICACIÓN · {data.branchName}</span>
                <div class="code-value">{loc.co_ubicacion}</div>
              </div>
              <h2 class="loc-name">{loc.des_ubicacion}</h2>
            </div>
            <div class="loc-qr">
              <img
                src={getQRUrl(loc.co_ubicacion)}
                alt={`QR ${loc.co_ubicacion}`}
                class="qr-img"
              />
            </div>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>

<div class="no-print fixed bottom-4 md:bottom-8 left-4 right-4 md:left-auto md:right-8 flex flex-col md:flex-row gap-3 md:gap-4 pointer-events-auto z-[9999]">
  <button
    onclick={() => window.print()}
    class="w-full md:w-auto justify-center bg-blue-600 text-white px-5 md:px-8 py-3 md:py-4 rounded-xl md:rounded-2xl font-black shadow-2xl shadow-blue-600/40 hover:bg-blue-500 transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
  >
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      ><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect
        width="12"
        height="8"
        x="6"
        y="14"
        rx="1"
      /><path d="M6 8V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4" /></svg
    >
    IMPRIMIR ETIQUETAS QR
  </button>
  <button
    onclick={() => window.close()}
    class="w-full md:w-auto text-center bg-gray-800/80 backdrop-blur-md text-white px-5 md:px-8 py-3 md:py-4 rounded-xl md:rounded-2xl font-bold shadow-xl hover:bg-gray-700 transition-all active:scale-95 cursor-pointer"
  >
    CERRAR
  </button>
</div>

<style>
  :global(body) {
    background: #f4f4f7 !important;
    margin: 0;
    padding: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  }

  .print-container {
    background: white;
    box-shadow: 0 0 50px rgba(0, 0, 0, 0.1);
    width: 21.59cm;
    min-height: 27.94cm;
    margin: 40px auto;
    padding: 0.5cm;
    box-sizing: border-box;
  }

  .label-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    border-top: 1px solid #000;
    border-left: 1px solid #000;
  }

  .label-box {
    border-right: 1px solid #000;
    border-bottom: 1px solid #000;
    height: 4.5cm;
    padding: 18px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    justify-content: center;
    background: white;
    position: relative;
    overflow: hidden;
  }

  .label-watermark {
    position: absolute;
    top: 50%;
    left: 18px;
    right: calc(105px + 4px + 18px + 15px);
    transform: translateY(-50%);
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    z-index: 0;
  }

  .watermark-img {
    max-height: 90px;
    max-width: 100%;
    width: auto;
    object-fit: contain;
    opacity: 0.12;
  }

  .label-content {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 14px;
    height: 100%;
    position: relative;
    z-index: 1;
  }

  .loc-info {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    height: 100%;
    min-width: 0;
  }

  .branch-badge {
    font-size: 9.5px;
    text-transform: uppercase;
    font-weight: 800;
    display: block;
    color: #555;
    letter-spacing: 0.6px;
    margin-bottom: 2px;
  }

  .code-value {
    font-size: 28px;
    font-weight: 900;
    letter-spacing: 1.5px;
    color: #000;
    font-family: "Courier New", Courier, monospace;
    line-height: 1.05;
  }

  .loc-name {
    font-size: 13px;
    font-weight: 800;
    margin: 0;
    line-height: 1.25;
    text-transform: uppercase;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    color: #111;
  }

  .loc-qr {
    flex-shrink: 0;
    background: #fff;
    padding: 4px;
    border: 1px solid #ddd;
  }

  .qr-img {
    width: 105px;
    height: 105px;
    display: block;
    image-rendering: pixelated;
  }

  @media print {
    :global(body),
    :global(html) {
      background: white !important;
      margin: 0 !important;
      padding: 0 !important;
    }

    .print-container {
      width: 100% !important;
      height: auto !important;
      min-height: unset !important;
      box-shadow: none !important;
      margin: 0 !important;
      padding: 0 !important;
      background: white !important;
      position: static !important;
    }

    .no-print,
    .no-print * {
      display: none !important;
    }

    .label-box {
      page-break-inside: avoid;
      break-inside: avoid;
    }

    @page {
      size: letter;
      margin: 0.5cm;
    }
  }
</style>
