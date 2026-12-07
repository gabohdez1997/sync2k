<script lang="ts">
	import '../app.css';
	import { Toaster } from 'svelte-sonner';
	import { initTheme } from '$lib/theme.svelte';
	import { installGlobalErrorHandlers } from '$lib/utils/errorHandler';
	import { onMount } from 'svelte';

	import { isSupabaseConfigured, supabase } from '$lib/supabase';

	let { data, children } = $props();

	onMount(() => {
		initTheme();

		// Auto-renovación silenciosa del token de Supabase en segundo plano (solo en modo cloud)
		const authListener = isSupabaseConfigured
			? supabase.auth.onAuthStateChange((event: string) => {
					if (event === 'TOKEN_REFRESHED') {
						console.log('🔄 [AUTH] Token de sesión renovado automáticamente.');
					}
				}).data
			: null;

		const cleanupGlobalErrors = installGlobalErrorHandlers();

		return () => {
			authListener?.subscription?.unsubscribe();
			cleanupGlobalErrors();
		};
	});
</script>

<svelte:head>
	<title>{data.systemSettings?.app_title || 'GalpeApp'}</title>
	{#if data.systemSettings?.app_logo_url}
		<link rel="icon" href={data.systemSettings.app_logo_url} />
		<link rel="apple-touch-icon" href={data.systemSettings.app_logo_url} />
	{/if}
</svelte:head>

<Toaster richColors position="top-right" />

{@render children()}
