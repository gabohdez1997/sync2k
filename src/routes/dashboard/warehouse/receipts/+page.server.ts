import { protectLoad, protectAction } from '$lib/server/permissions';
import { AgentClient, getAgentError } from '$lib/server/agent';
import { hasPermission } from '$lib/server/auth';
import { logAction } from '$lib/server/audit';
import { supabaseAdmin } from '$lib/server/supabase';
import { assertWarehousesAllowed, filterAllowedWarehouses } from '$lib/server/warehousePermissions';
import { fail, redirect, type Actions } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = protectLoad('inv_receipts', async ({ url, locals, fetch }) => {
    const profile = (locals as any).profile;
    if (!profile) throw new Error('Perfil no cargado.');

    const allowedBranches = profile.allowed_branches || [];
    if (allowedBranches.length === 0) {
        return {
            branches: [],
            selectedBranchId: '',
            defaultWarehouse: '01',
            tasa: 1,
            error: 'No tienes sucursales asignadas.'
        };
    }

    const urlBranchId = url.searchParams.get('branch_id');
    const selectedBranch = urlBranchId ? allowedBranches.find((b: any) => b.id === urlBranchId) : allowedBranches[0];

    if (!selectedBranch || !selectedBranch.agent_url) {
        return {
            branches: allowedBranches,
            selectedBranchId: selectedBranch ? selectedBranch.id : '',
            defaultWarehouse: '01',
            tasa: 1,
            error: 'Sucursal no configurada con URL de agente.'
        };
    }

    const agentClient = new AgentClient({
        slug: selectedBranch.id,
        agent_url: selectedBranch.agent_url,
        agent_api_key: selectedBranch.agent_token
    }, profile, fetch);

    // Obtener almacenes y tasa de cambio
    let defaultWarehouse = (selectedBranch.default_warehouse || '').trim();
    let warehouses: any[] = [];
    let currentTasa = 1;
    let loadError: string | null = null;

    try {
        const [almaRes, tasaRes] = await Promise.all([
            agentClient.request<any>(`/catalogos/almacenes?sede=${selectedBranch.id}`).catch((err: any) => ({ success: false, message: err?.message, data: [] })),
            agentClient.getExchangeRate().catch((err: any) => ({ success: false, message: err?.message, tasa: 1 }))
        ]);

        loadError = getAgentError(almaRes) || getAgentError(tasaRes);

        const rawWarehouses = (almaRes as any).data || (almaRes as any).items || (Array.isArray(almaRes) ? almaRes : []);
        warehouses = filterAllowedWarehouses(profile, rawWarehouses);

        const starCode = (selectedBranch.profit_branch_codes || []).find((c: any) => c.is_default)?.code?.trim();
        const candidate = defaultWarehouse || starCode || '01';

        const foundDefault = warehouses.find((w: any) => w.co_alma?.trim() === candidate)
            || warehouses.find((w: any) => w.co_alma?.trim() === starCode)
            || warehouses.find((w: any) => w.campo1 === 'DEFAULT' || w.default === true)
            || warehouses[0];

        if (foundDefault) {
            defaultWarehouse = foundDefault.co_alma.trim();
        } else if (!defaultWarehouse) {
            defaultWarehouse = starCode || '01';
        }

        const tasaData = (tasaRes as any)?.data;
        const rawTasa = Array.isArray(tasaData)
            ? tasaData[0]?.tasa
            : (tasaData?.tasa ?? (tasaRes as any)?.tasa);
        currentTasa = Number(rawTasa) || 1;
    } catch (e: any) {
        console.warn('[RECEIPTS LOAD] Advertencia cargando catálogos:', e);
        loadError = e?.message || 'No se pudo conectar con el agente de la sucursal.';
    }

    const docNum = url.searchParams.get('doc_num');
    let preloadedReceipt = null;
    if (docNum) {
        try {
            const res = await agentClient.getReceivingNote(docNum, selectedBranch.id);
            preloadedReceipt = res?.data || null;
            if (preloadedReceipt) {
                const canSeeOthers = hasPermission(profile, 'inv_receipts', 'others');
                if (!canSeeOthers) {
                    const userCode = (profile.profit_user || '').trim().toUpperCase();
                    const receiptUser = (preloadedReceipt.co_us_in || '').trim().toUpperCase();
                    if (!userCode || (receiptUser && receiptUser !== userCode)) {
                        throw redirect(303, '/dashboard/warehouse/receipts/history');
                    }
                }
            }
        } catch (e: any) {
            if (e?.status === 303) throw e;
            console.error('[RECEIPTS LOAD] Error precargando nota de recepción:', e);
        }
    }

    const canCreate = hasPermission(profile, 'inv_receipts', 'create');
    const canUpdate = hasPermission(profile, 'inv_receipts', 'update');
    const canVoid = hasPermission(profile, 'inv_receipts', 'void');

    const canAccess = docNum ? canUpdate : canCreate;
    if (!canAccess) {
        throw redirect(303, '/dashboard/warehouse/receipts/history');
    }

    const buyersMap: Record<string, string> = {};
    try {
        const { data: profs } = await supabaseAdmin
            .from('profiles')
            .select('profit_user, full_name');
        (profs || []).forEach((p: any) => {
            if (p.profit_user && p.full_name) {
                buyersMap[p.profit_user.trim().toUpperCase()] = p.full_name.trim();
            }
        });
    } catch (e) {
        console.warn('[RECEIPTS LOAD] Advertencia cargando perfiles de compradores:', e);
    }

    return {
        title: 'Nota de Recepción de Almacén',
        branches: allowedBranches,
        selectedBranchId: selectedBranch.id,
        selectedBranch,
        warehouses,
        defaultWarehouse,
        tasa: currentTasa,
        preloadedReceipt,
        buyersMap,
        canCreate,
        canUpdate,
        canVoid,
        error: loadError
    };
});

export const actions: Actions = {
    searchPendingOrders: protectAction('inv_receipts', async ({ request, locals, fetch }) => {
        const profile = (locals as any).profile;
        const formData = await request.formData();
        const branchId = formData.get('branch_id') as string;
        const searchQuery = (formData.get('search') as string || '').trim();
        const coProv = (formData.get('co_prov') as string || '').trim();
        const coUsIn = (formData.get('co_us_in') as string || '').trim();

        const branch = (profile.allowed_branches || []).find((b: any) => b.id === branchId);
        if (!branch || !branch.agent_url) {
            return fail(400, { message: 'Sucursal no válida o sin agente configurado.' });
        }

        const agentClient = new AgentClient({
            slug: branch.id,
            agent_url: branch.agent_url,
            agent_api_key: branch.agent_token
        }, profile, fetch);

        try {
            const filters: Record<string, string> = {};
            if (searchQuery) filters.search = searchQuery;
            if (coProv) {
                filters.co_prov = coProv;
                filters.exact = 'true';
            }
            if (coUsIn) filters.co_us_in = coUsIn;

            const res = await agentClient.getPendingPurchaseOrders(filters, branch.id);
            const expectedBranchId = String(branch.id || '').trim().toLowerCase();
            const filteredOrders = (res?.data || []).filter((o: any) => {
                if (!o?.sede_id) return true;
                return String(o.sede_id).trim().toLowerCase() === expectedBranchId;
            });
            return {
                success: true,
                orders: filteredOrders
            };
        } catch (err: any) {
            console.error('[RECEIPTS ACTION] Error buscando órdenes pendientes:', err);
            return fail(500, { message: err.message || 'Error al consultar órdenes de compra.' });
        }
    }),

    getOrderDetail: protectAction('inv_receipts', async ({ request, locals, fetch }) => {
        const profile = (locals as any).profile;
        const formData = await request.formData();
        const branchId = formData.get('branch_id') as string;
        const docNum = (formData.get('doc_num') as string || '').trim();

        const branch = (profile.allowed_branches || []).find((b: any) => b.id === branchId);
        if (!branch || !branch.agent_url) {
            return fail(400, { message: 'Sucursal no válida o sin agente configurado.' });
        }

        const agentClient = new AgentClient({
            slug: branch.id,
            agent_url: branch.agent_url,
            agent_api_key: branch.agent_token
        }, profile, fetch);

        try {
            const res = await agentClient.getPendingPurchaseOrderDetail(docNum, branch.id);
            if (!res?.success || !res?.data) {
                return fail(400, {
                    message: res?.message || `La orden de compra ${docNum} no pertenece a la sede "${branch.name || branch.id}" o no existe.`
                });
            }
            if (
                res.data.sede_id &&
                String(res.data.sede_id).trim().toLowerCase() !== String(branch.id).trim().toLowerCase()
            ) {
                return fail(400, {
                    message: `La orden de compra ${docNum} pertenece a otra sede (${res.data.sede_nombre || res.data.sede_id}) y no puede importarse en "${branch.name || branch.id}".`
                });
            }
            return {
                success: true,
                order: res.data
            };
        } catch (err: any) {
            console.error('[RECEIPTS ACTION] Error cargando detalle de orden:', err);
            return fail(500, { message: err.message || 'Error al consultar detalle de orden de compra.' });
        }
    }),

    saveReceipt: protectAction('inv_receipts', async ({ request, locals, fetch }) => {
        const profile = (locals as any).profile;
        const formData = await request.formData();
        const branchId = formData.get('branch_id') as string;
        const payloadJson = formData.get('payload') as string;

        if (!payloadJson) {
            return fail(400, { message: 'No se enviaron datos de recepción.' });
        }

        let payload: any;
        try {
            payload = JSON.parse(payloadJson);
        } catch (e) {
            return fail(400, { message: 'Formato de datos inválido.' });
        }

        const isEditing = !!(payload.isEditing || payload.doc_num);
        if (isEditing && !hasPermission(profile, 'inv_receipts', 'update')) {
            return fail(403, { message: 'No tienes permiso para EDITAR notas de recepción.' });
        }
        if (!isEditing && !hasPermission(profile, 'inv_receipts', 'create')) {
            return fail(403, { message: 'No tienes permiso para CREAR notas de recepción.' });
        }

        const branch = (profile.allowed_branches || []).find((b: any) => b.id === branchId);
        if (!branch || !branch.agent_url) {
            return fail(400, { message: 'Sucursal no válida o sin agente configurado.' });
        }

        const warehouseCodes = [
            payload.co_alma_defecto,
            payload.co_alma,
            ...(Array.isArray(payload.renglones) ? payload.renglones.map((r: any) => r?.co_alma) : [])
        ];
        const warehouseErr = assertWarehousesAllowed(profile, warehouseCodes);
        if (warehouseErr) {
            return fail(403, { message: warehouseErr });
        }

        const agentClient = new AgentClient({
            slug: branch.id,
            agent_url: branch.agent_url,
            agent_api_key: branch.agent_token
        }, profile, fetch);

        const expectedBranchId = String(branch.id || '').trim().toLowerCase();
        if (payload.sede_id && String(payload.sede_id).trim().toLowerCase() !== expectedBranchId) {
            return fail(400, { message: 'No se permite recepcionar órdenes de compra de otra sede.' });
        }
        if (Array.isArray(payload.renglones)) {
            const foreignLine = payload.renglones.find(
                (r: any) => r?.sede_id && String(r.sede_id).trim().toLowerCase() !== expectedBranchId
            );
            if (foreignLine) {
                return fail(400, { message: 'No se permite recepcionar órdenes de compra de otra sede.' });
            }
        }

        try {
            const saveRes = await agentClient.saveReceivingNote(payload, branch.id);

            if (!saveRes.success) {
                return fail(400, { message: saveRes.message || 'Error al procesar la nota de recepción en el servidor.' });
            }

            const docNum = (
                saveRes.data?.doc_num
                || saveRes.doc_num
                || saveRes.results?.[0]?.data?.doc_num
                || saveRes.results?.[0]?.doc_num
                || (Array.isArray(saveRes.results) ? saveRes.results.find((r: any) => r.success && r.data?.doc_num)?.data?.doc_num : null)
                || (payload.doc_num || '')
            ).toString().trim();

            // Registrar log de auditoría
            const ocDisplay = Array.isArray(payload.doc_num_oc)
                ? payload.doc_num_oc.filter(Boolean).join(', ')
                : String(payload.doc_num_oc || '---');

            await logAction({
                profile_id: profile.id,
                module: 'inv_receipts',
                action: 'CREATE',
                description: `Nota de Recepción N° ${docNum} creada para proveedor ${payload.co_prov} (OC: ${ocDisplay})`,
                branch_id: branch.id,
                details: {
                    doc_num: docNum,
                    co_prov: payload.co_prov,
                    doc_num_oc: ocDisplay,
                    total_neto: saveRes.data?.total_neto || saveRes.results?.[0]?.data?.total_neto,
                    total_art: saveRes.data?.total_art || saveRes.results?.[0]?.data?.total_art,
                    almacen_ingreso: saveRes.data?.almacen_ingreso || saveRes.results?.[0]?.data?.almacen_ingreso
                }
            });

            return {
                success: true,
                doc_num: docNum,
                branch_id: branch.id,
                message: `Nota de Recepción ${docNum} procesada exitosamente.`
            };
        } catch (err: any) {
            console.error('[RECEIPTS ACTION] Error guardando nota de recepción:', err);
            return fail(500, { message: err.message || 'Error interno procesando nota de recepción.' });
        }
    }, 'create')
};
