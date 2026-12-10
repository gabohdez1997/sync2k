// src/routes/dashboard/cash/credits/+page.server.ts
import { protectLoad } from '$lib/server/permissions';
import { supabaseAdmin } from '$lib/server/supabase';
import { hasPermission } from '$lib/server/auth';
import { getHkaConfig } from '$lib/server/services/hka';
import { checkAgentHealth } from '$lib/server/agent';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = protectLoad('cash_credits', async ({ url, locals, fetch }) => {
    const profile = (locals as any).profile;
    if (!profile) throw new Error('Perfil no cargado.');

    const allowedBranches = profile.allowed_branches || [];
    const permissions = {
        canCreate: hasPermission(profile, 'cash_credits', 'create'),
        canVoid: hasPermission(profile, 'cash_credits', 'void'),
        canDelete: hasPermission(profile, 'cash_credits', 'delete'),
        canUpdate: hasPermission(profile, 'cash_credits', 'update'),
        canSeeOthers: hasPermission(profile, 'cash_credits', 'others')
    };

    const hkaConfig = await getHkaConfig(fetch).catch(() => null);
    const hkaActive = Boolean(hkaConfig?.is_active && hkaConfig?.token_empresa && hkaConfig?.token_clave);
    const hkaEnvironment = hkaConfig?.environment || 'demo';

    if (allowedBranches.length === 0) {
        return {
            title: 'Devoluciones de Ventas',
            branches: [],
            printers: [],
            userProfile: profile,
            selectedBranchId: '',
            permissions,
            hkaActive,
            hkaEnvironment,
            initialTasa: 1,
            initialHistory: null,
            error: 'No tienes sucursales asignadas.'
        };
    }

    const urlBranchId = url.searchParams.get('branch_id');
    const selectedBranch = urlBranchId ? allowedBranches.find((b: any) => b.id === urlBranchId) : allowedBranches[0];

    const branchIds = allowedBranches.map((b: any) => b.id);
    let printers: any[] = [];
    if (branchIds.length > 0) {
        const { data: pData, error: pErr } = await supabaseAdmin
            .from('printers')
            .select('id, name, ip_address, port, is_active, sublines, branch_id')
            .in('branch_id', branchIds)
            .eq('is_active', true);
        
        if (!pErr && pData) {
            printers = pData;
        }
    }

    const agentError = await checkAgentHealth(selectedBranch, profile, fetch);

    let initialTasa = 1;
    let initialHistory: { data: any[]; total_pages: number; total_items: number } | null = null;

    if (!agentError && selectedBranch?.agent_url) {
        const [tasaRes, histRes] = await Promise.all([
            fetch(`/api/agent/tasa?branch_id=${encodeURIComponent(selectedBranch.id)}`)
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null),
            fetch(`/api/agent/credits?branch_id=${encodeURIComponent(selectedBranch.id)}&page=1&limit=15`)
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null)
        ]);

        if (tasaRes?.success && Number(tasaRes.tasa) > 0) {
            initialTasa = Number(tasaRes.tasa);
        }

        if (histRes?.success) {
            const rows = Array.isArray(histRes.data) ? histRes.data : [];
            const totalItems = Number(histRes.pagination?.total ?? histRes.total_items ?? rows.length);
            const totalPages = Math.max(
                1,
                Number(histRes.pagination?.pages ?? histRes.pagination?.totalPages ?? histRes.total_pages ?? 1)
            );
            initialHistory = {
                data: rows,
                total_pages: totalPages,
                total_items: totalItems
            };
        }
    }

    return {
        title: 'Devoluciones de Ventas',
        branches: allowedBranches,
        printers,
        userProfile: profile,
        selectedBranchId: selectedBranch ? selectedBranch.id : '',
        permissions,
        hkaActive,
        hkaEnvironment,
        initialTasa,
        initialHistory,
        error: agentError
    };
});
