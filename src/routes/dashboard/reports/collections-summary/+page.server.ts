// src/routes/dashboard/reports/collections-summary/+page.server.ts
import { protectLoad } from '$lib/server/permissions';
import { AgentClient } from '$lib/server/agent';
import { supabaseAdmin } from '$lib/server/supabase';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = protectLoad('reports_collections_summary', async ({ url, locals, fetch }) => {
    const profile = (locals as any).profile;
    if (!profile) throw new Error('Perfil no cargado.');

    const today = new Date().toISOString().split('T')[0];
    const legacyFecha = url.searchParams.get('fecha') || '';
    let fechaDesde = (url.searchParams.get('fecha_desde') || legacyFecha || today).trim();
    let fechaHasta = (url.searchParams.get('fecha_hasta') || legacyFecha || fechaDesde).trim();
    if (fechaDesde > fechaHasta) {
        [fechaDesde, fechaHasta] = [fechaHasta, fechaDesde];
    }
    const criterio = url.searchParams.get('criterio') || 'fe_us_in';

    try {
        const allowedBranches = profile.allowed_branches || [];
        if (allowedBranches.length === 0) {
            return {
                report: { data: [], fecha_desde: fechaDesde, fecha_hasta: fechaHasta, tasa_dia: 1 },
                branches: [],
                selectedCriterio: criterio,
                selectedFechaDesde: fechaDesde,
                selectedFechaHasta: fechaHasta,
                error: 'No tienes sucursales asignadas.'
            };
        }

        const urlBranchId = url.searchParams.get('branch_id');
        const selectedBranch = urlBranchId ? allowedBranches.find((b: any) => b.id === urlBranchId) : allowedBranches[0];

        if (!selectedBranch || !selectedBranch.agent_url) {
            return {
                report: { data: [], fecha_desde: fechaDesde, fecha_hasta: fechaHasta, tasa_dia: 1 },
                branches: allowedBranches,
                selectedBranchId: selectedBranch?.id,
                selectedCriterio: criterio,
                selectedFechaDesde: fechaDesde,
                selectedFechaHasta: fechaHasta,
                error: 'La sucursal seleccionada no tiene agente configurado.'
            };
        }

        const agentClient = new AgentClient(
            {
                slug: selectedBranch.id,
                agent_url: selectedBranch.agent_url,
                agent_api_key: selectedBranch.agent_token
            },
            profile,
            fetch
        );

        const query = new URLSearchParams();
        query.set('fecha_desde', fechaDesde);
        query.set('fecha_hasta', fechaHasta);
        query.set('fecha', fechaHasta);
        query.set('criterio', criterio);
        query.set('sede', selectedBranch.id);

        console.log(`[COLLECTIONS SUMMARY REPORT SERVER] Requesting ${fechaDesde}..${fechaHasta} from agent branch ${selectedBranch.name}...`);

        const reportRes = await agentClient.request<any>(`/reportes/resumen-cobros?${query.toString()}`);

        if (!reportRes || !reportRes.success) {
            return {
                report: { data: [], fecha_desde: fechaDesde, fecha_hasta: fechaHasta, tasa_dia: 1 },
                branches: allowedBranches,
                selectedBranchId: selectedBranch.id,
                selectedCriterio: criterio,
                selectedFechaDesde: fechaDesde,
                selectedFechaHasta: fechaHasta,
                error: reportRes?.message || 'Error al obtener reporte del agente local.'
            };
        }

        const { data: profiles, error: pErr } = await supabaseAdmin
            .from('profiles')
            .select('profit_user, full_name');

        if (pErr) {
            console.error('[COLLECTIONS SUMMARY] Error fetching profiles:', pErr);
        }

        const profileMap = new Map<string, string>();
        if (profiles) {
            profiles.forEach((p: any) => {
                if (p.profit_user) {
                    profileMap.set(String(p.profit_user).trim().toUpperCase(), String(p.full_name || ''));
                }
            });
        }

        const enrichedData = (reportRes.data || []).map((row: any) => {
            const userId = row.usuario ? String(row.usuario).trim().toUpperCase() : '';
            return {
                ...row,
                usuario: userId,
                usuario_nombre: profileMap.get(userId) || userId || 'Desconocido',
                operaciones: Number(row.operaciones ?? 0),
                total_bs: Number(row.total_bs ?? 0),
                total_usd: Number(row.total_usd ?? 0)
            };
        });

        const reportPayload = reportRes as any;

        return {
            report: {
                success: true,
                data: enrichedData,
                tasa_dia: reportPayload.tasa_dia || 1,
                fecha_desde: reportPayload.fecha_desde || fechaDesde,
                fecha_hasta: reportPayload.fecha_hasta || fechaHasta
            },
            branches: allowedBranches,
            selectedBranchId: selectedBranch.id,
            selectedCriterio: criterio,
            selectedFechaDesde: fechaDesde,
            selectedFechaHasta: fechaHasta
        };
    } catch (err: any) {
        console.error('[COLLECTIONS SUMMARY REPORT SERVER LOAD ERROR]:', err);
        return {
            report: { data: [], fecha_desde: fechaDesde, fecha_hasta: fechaHasta, tasa_dia: 1 },
            branches: [],
            selectedCriterio: criterio,
            selectedFechaDesde: fechaDesde,
            selectedFechaHasta: fechaHasta,
            error: 'Error de servidor: ' + err.message
        };
    }
});
