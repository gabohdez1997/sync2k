import { protectLoad } from '$lib/server/permissions';
import { AgentClient } from '$lib/server/agent';
import { supabaseAdmin } from '$lib/server/supabase';
import { getBranchById } from '$lib/server/branches';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = protectLoad('cash_payments', async ({ params, url, locals, fetch }) => {
    const { cob_num } = params;
    const branchId = url.searchParams.get('branch_id');

    if (!cob_num) {
        throw error(400, 'Falta el número de documento del cobro.');
    }

    try {
        const allowedBranches = locals.profile?.allowed_branches || [];
        let branch = await getBranchById(branchId, allowedBranches, fetch);

        if (!branch) {
            throw error(404, 'No se encontró la configuración de la sucursal.');
        }

        const agentClient = new AgentClient({ slug: branch.id, ...branch } as any, locals.profile || undefined, fetch);
        const res = await agentClient.request<any>(
            `/cobros/${encodeURIComponent(cob_num)}?sede=${encodeURIComponent(branch.id)}`
        );

        if (!res?.success || !res?.data) {
            throw error(404, res?.message || 'No se pudo obtener el detalle del cobro desde el agente.');
        }

        const rawData = res.data;
        let payment: any = null;
        if (Array.isArray(rawData)) {
            payment =
                rawData.find((item: any) => item && !item.error && (item.cob_num || item.renglones)) ||
                rawData[0];
        } else {
            payment = rawData;
        }

        if (!payment || payment.error) {
            throw error(404, payment?.error || 'No se encontró el cobro solicitado.');
        }

        const docSede = payment?.sede_id || payment?.sede || payment?._branch_id;
        if (docSede && String(docSede).toLowerCase() !== String(branch.id).toLowerCase()) {
            const realBranch = await getBranchById(docSede, allowedBranches, fetch);
            if (realBranch) {
                branch = realBranch;
            }
        }

        if (payment?.co_cli) {
            try {
                const clientRes = await agentClient.request<any>(
                    `/clientes/${encodeURIComponent(String(payment.co_cli).trim())}`
                );
                if (clientRes?.success && clientRes?.data) {
                    const clientData = Array.isArray(clientRes.data) ? clientRes.data[0] : clientRes.data;
                    if (clientData) {
                        payment.cli_dir = clientData.direc1 || clientData.direc2 || payment.cli_dir;
                        payment.cli_tel = clientData.telefonos || payment.cli_tel;
                        payment.rif = clientData.rif || payment.rif;
                        payment.tipo_per = clientData.tipo_per ?? payment.tipo_per;
                        payment.contrib = clientData.contrib ?? payment.contrib;
                        payment.contribu_e = clientData.contribu_e ?? payment.contribu_e;
                        payment.porc_esp = clientData.porc_esp ?? payment.porc_esp;
                    }
                }
            } catch (e) {
                console.warn('[PRINT-PAYMENT] Warning fetching extra client data:', e);
            }
        }

        let settings: any = {};
        try {
            const { data: sysSettings } = await supabaseAdmin.from('system_settings').select('*').single();
            if (sysSettings) settings = sysSettings;
        } catch (e) {
            console.warn('[PRINT-PAYMENT] Warning fetching system_settings:', e);
        }

        return {
            payment,
            branch,
            settings: settings || {},
            title: `Cobro ${cob_num}`
        };
    } catch (err: any) {
        console.error('[PRINT-PAYMENT] Error:', err);
        throw error(err.status || 500, err.message || 'Error interno al generar reporte.');
    }
});
