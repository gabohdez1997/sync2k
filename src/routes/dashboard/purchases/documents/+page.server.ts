import { protectLoad } from '$lib/server/permissions';
import { AgentClient, getAgentError } from '$lib/server/agent';
import { hasPermission } from '$lib/server/auth';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = protectLoad('pur_documents', async ({ url, locals, fetch }) => {
    const profile = (locals as any).profile;
    if (!profile) throw new Error('Perfil no cargado.');

    const editTipo = url.searchParams.get('edit_tipo')?.trim() || '';
    const editNro = url.searchParams.get('edit_nro')?.trim() || '';
    const isEditMode = Boolean(editTipo && editNro);

    const canCreate = hasPermission(profile, 'pur_documents', 'create');
    const canEdit = hasPermission(profile, 'pur_documents', 'update') || canCreate;

    if ((!isEditMode && !canCreate) || (isEditMode && !canEdit)) {
        throw redirect(303, '/dashboard/purchases/documents/history');
    }

    const allowedBranches = profile.allowed_branches || [];
    if (allowedBranches.length === 0) {
        return {
            title: 'Documentos de Compra',
            branches: [],
            selectedBranchId: '',
            activeRate: 1,
            paymentConditions: [],
            expenseAccounts: [],
            docTypes: [],
            bankAccounts: [],
            bankDefaults: { cta_ingr_egr_egreso: '02' },
            editDocument: null,
            editError: null,
            error: 'No tienes sucursales asignadas.'
        };
    }

    const urlBranchId = url.searchParams.get('branch_id');
    const selectedBranch = urlBranchId 
        ? allowedBranches.find((b: any) => b.id === urlBranchId) 
        : allowedBranches[0];

    const canSeeOthers = hasPermission(profile, 'pur_documents', 'others');

    let activeRate = 1;
    let paymentConditions: any[] = [];
    let expenseAccounts: any[] = [];
    let docTypes: any[] = [];
    let bankAccounts: any[] = [];
    let bankDefaults: any = { cta_ingr_egr_egreso: '02' };
    let editDocument: any = null;
    let editError: string | null = null;
    let loadError: string | null = !selectedBranch?.agent_url
        ? 'La sucursal seleccionada no tiene un agente configurado.'
        : null;

    if (selectedBranch && selectedBranch.agent_url) {
        try {
            const agentClient = new AgentClient({
                slug: selectedBranch.id,
                agent_url: selectedBranch.agent_url,
                agent_api_key: selectedBranch.agent_token
            }, profile, fetch);

            const requests: Promise<any>[] = [
                agentClient.request<any>('/catalogos/tasa').catch((err: any) => ({ success: false, message: err?.message })),
                agentClient.request<any>('/catalogos/condiciones-pago').catch((err: any) => ({ success: false, message: err?.message })),
                agentClient.request<any>('/documentos-compra/cuentas').catch((err: any) => ({ success: false, message: err?.message })),
                agentClient.request<any>('/documentos-compra/tipos').catch((err: any) => ({ success: false, message: err?.message })),
                agentClient.request<any>('/bancos/catalogos').catch((err: any) => ({ success: false, message: err?.message }))
            ];

            if (isEditMode) {
                requests.push(
                    agentClient.request<any>(
                        `/documentos-compra/${encodeURIComponent(editTipo)}/${encodeURIComponent(editNro)}?sede=${encodeURIComponent(selectedBranch.id)}`
                    ).catch((err: any) => ({ success: false, message: err.message }))
                );
            }

            const [tasaRes, condRes, ctasRes, tiposRes, bancosRes, docRes] = await Promise.all(requests);

            loadError =
                getAgentError(tasaRes) ||
                getAgentError(condRes) ||
                getAgentError(ctasRes) ||
                getAgentError(tiposRes) ||
                getAgentError(bancosRes);

            const tasaData = (tasaRes as any)?.data || (Array.isArray(tasaRes) ? tasaRes : []);
            if (tasaData.length > 0 && Number(tasaData[0].tasa) > 0) {
                activeRate = Number(tasaData[0].tasa);
            }

            paymentConditions = (condRes as any)?.data || (Array.isArray(condRes) ? condRes : []);
            expenseAccounts = (ctasRes as any)?.data || [];
            docTypes = (tiposRes as any)?.data || [];
            bankAccounts = (bancosRes as any)?.cuentas_bancarias || [];
            if ((bancosRes as any)?.defaults) {
                bankDefaults = (bancosRes as any).defaults;
            }

            if (isEditMode) {
                if (docRes?.success && docRes?.data) {
                    editDocument = docRes.data;
                } else {
                    editError = docRes?.message || `No se pudo cargar el documento ${editTipo} ${editNro} para editar.`;
                }
            }
        } catch (e: any) {
            console.warn('[DOCS COMPRA LOAD] Error al cargar catálogos:', e.message);
            loadError = e?.message || 'No se pudo conectar con el agente de la sucursal.';
        }
    }

    return {
        title: isEditMode ? `Editar Documento ${editTipo} ${editNro}` : 'Documentos de Compra',
        branches: allowedBranches,
        selectedBranchId: selectedBranch ? selectedBranch.id : '',
        activeRate,
        paymentConditions,
        expenseAccounts,
        docTypes,
        bankAccounts,
        bankDefaults,
        editDocument,
        editError,
        error: loadError,
        canCreate,
        canEdit,
        canSeeOthers
    };
});

