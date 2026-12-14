// src/routes/dashboard/reports/article-stock/+page.server.ts
import { protectLoad } from '$lib/server/permissions';
import { AgentClient, getAgentError } from '$lib/server/agent';
import { filterAllowedWarehouses, getAllowedWarehouses } from '$lib/server/warehousePermissions';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = protectLoad('reports_article_stock', async ({ url, locals, fetch }) => {
    const profile = (locals as any).profile;
    if (!profile) throw new Error('Perfil no cargado.');

    try {
        const allowedBranches = profile.allowed_branches || [];
        if (allowedBranches.length === 0) {
            return { 
                report: { data: [] }, 
                branches: [], 
                catalogs: { lineas: [], sublineas: [], categorias: [] },
                error: 'No tienes sucursales asignadas.' 
            };
        }

        // Agrupar agentes únicos para consultar todas las sedes disponibles
        const agentMap = new Map<string, any>();
        for (const b of allowedBranches) {
            if (b.agent_url) {
                const normalized = b.agent_url.replace(/\/+$/, '');
                if (!agentMap.has(normalized)) {
                    agentMap.set(normalized, b);
                }
            }
        }

        const distinctAgents = Array.from(agentMap.values());
        if (distinctAgents.length === 0) {
            return { 
                report: { data: [] }, 
                branches: allowedBranches, 
                catalogs: { lineas: [], sublineas: [], categorias: [] },
                error: 'Ninguna sucursal asignada tiene agente configurado.' 
            };
        }

        const primaryBranch = distinctAgents[0];
        const primaryClient = new AgentClient({
            slug: primaryBranch.id, 
            agent_url: primaryBranch.agent_url, 
            agent_api_key: primaryBranch.agent_token
        }, profile, fetch);

        const search = url.searchParams.get('search') || '';
        const co_lin = url.searchParams.get('linea') || '';
        const co_subl = url.searchParams.get('sublinea') || '';
        const co_cat = url.searchParams.get('categoria') || '';
        const estatus = url.searchParams.get('estatus') || '';
        const stock_status = url.searchParams.get('stock') || '';

        const query = new URLSearchParams();
        if (search) query.set('search', search);
        if (co_lin && co_lin !== 'all') query.set('co_lin', co_lin);
        if (co_subl && co_subl !== 'all') query.set('co_subl', co_subl);
        if (co_cat && co_cat !== 'all') query.set('co_cat', co_cat);
        if (estatus && estatus !== 'all') query.set('estatus', estatus);
        if (stock_status && stock_status !== 'all') query.set('stock_status', stock_status);
        query.set('sede', 'all');

        console.log(`[ARTICLE STOCK REPORT SERVER] Consultando reporte consolidado de todas las sedes...`);
        
        // Catálogos desde el agente principal
        const [linRes, sublRes, catRes] = await Promise.all([
            primaryClient.request<any>('/catalogos/lineas').catch(() => ({ data: [] })),
            primaryClient.request<any>('/catalogos/sublineas').catch(() => ({ data: [] })),
            primaryClient.request<any>('/catalogos/categorias').catch(() => ({ data: [] }))
        ]);

        const lineas = (linRes as any).data || (linRes as any).items || (Array.isArray(linRes) ? linRes : []);
        const sublineas = (sublRes as any).data || (sublRes as any).items || (Array.isArray(sublRes) ? sublRes : []);
        const categorias = (catRes as any).data || (catRes as any).items || (Array.isArray(catRes) ? catRes : []);

        // Consultar agentes para todas las sedes
        const reportPromises = distinctAgents.map(async (branch) => {
            const client = new AgentClient({
                slug: branch.id,
                agent_url: branch.agent_url,
                agent_api_key: branch.agent_token
            }, profile, fetch);
            const res = await client.request<any>(`/reportes/articulos-stock?${query.toString()}`);
            return { branch, res };
        });

        const reportResponses = await Promise.allSettled(reportPromises);

        // Consolidación de artículos en caso de existir agentes distribuidos
        const mergedArticles = new Map<string, any>();
        let successCount = 0;
        let firstError: string | null = null;

        for (const itemResult of reportResponses) {
            if (itemResult.status === 'fulfilled' && itemResult.value) {
                const { branch, res } = itemResult.value;
                const resErr = getAgentError(res);
                if (resErr) {
                    if (!firstError) firstError = resErr;
                } else {
                    successCount++;
                }
                if (res && res.success && Array.isArray(res.data)) {
                    const hasWarehouseRestriction = getAllowedWarehouses(profile) !== null;
                    for (const item of res.data) {
                        const sName = (item.sede_nombre || branch.name || '').trim();
                        item.sede_nombre = sName;
                        item.sede_id = item.sede_id || branch.id;

                        const rawAlms = (item.almacenes || []).map((alm: any) => ({
                            ...alm,
                            sede_id: alm.sede_id || item.sede_id || branch.id,
                            sede_nombre: (alm.sede_nombre && alm.sede_nombre !== 'General' ? alm.sede_nombre : sName).trim()
                        }));
                        const itemAlms = hasWarehouseRestriction
                            ? filterAllowedWarehouses(profile, rawAlms)
                            : rawAlms;

                        if (hasWarehouseRestriction && itemAlms.length === 0) {
                            continue;
                        }

                        const itemAct = hasWarehouseRestriction
                            ? itemAlms.reduce((acc: number, a: any) => acc + (Number(a.stock_act) || 0), 0)
                            : (Number(item.stock_total_act) || 0);
                        const itemCom = hasWarehouseRestriction
                            ? itemAlms.reduce((acc: number, a: any) => acc + (Number(a.stock_com) || 0), 0)
                            : (Number(item.stock_total_com) || 0);
                        const itemDisp = hasWarehouseRestriction
                            ? itemAlms.reduce((acc: number, a: any) => acc + (Number(a.stock_disp ?? a.stock_act) || 0), 0)
                            : (Number(item.stock_total) || 0);

                        if (!mergedArticles.has(item.co_art)) {
                            mergedArticles.set(item.co_art, {
                                ...item,
                                stock_total_act: itemAct,
                                stock_total_com: itemCom,
                                stock_total: itemDisp,
                                sede_nombre: sName,
                                sedes: {
                                    [sName]: {
                                        sede_id: item.sede_id,
                                        sede_nombre: sName,
                                        stock_act: itemAct,
                                        stock_com: itemCom,
                                        stock_disp: itemDisp
                                    },
                                    ...(hasWarehouseRestriction ? {} : (item.sedes || {}))
                                },
                                almacenes: itemAlms
                            });
                        } else {
                            const existing = mergedArticles.get(item.co_art);
                            if (item.sedes && !hasWarehouseRestriction) {
                                existing.sedes = { ...existing.sedes, ...item.sedes };
                            } else {
                                existing.sedes[sName] = {
                                    sede_id: item.sede_id,
                                    sede_nombre: sName,
                                    stock_act: itemAct,
                                    stock_com: itemCom,
                                    stock_disp: itemDisp
                                };
                            }
                            if (itemAlms.length > 0) {
                                existing.almacenes.push(...itemAlms);
                            }
                            existing.stock_total_act = (existing.stock_total_act || 0) + itemAct;
                            existing.stock_total_com = (existing.stock_total_com || 0) + itemCom;
                            existing.stock_total = (existing.stock_total || 0) + itemDisp;
                        }
                    }
                }
            } else if (itemResult.status === 'rejected') {
                if (!firstError) {
                    firstError = (itemResult.reason as any)?.message || 'No se pudo conectar con el agente de la sucursal.';
                }
            }
        }

        const finalData = Array.from(mergedArticles.values());

        // Asegurar catálogos: si vinieron vacíos del agente, extraerlos directamente de los artículos cargados
        if (lineas.length === 0) {
            const linMap = new Map<string, any>();
            for (const art of finalData) {
                const code = (art.co_lin || '').trim();
                if (code && !linMap.has(code)) {
                    linMap.set(code, {
                        co_lin: code,
                        lin_des: (art.des_lin || art.lin_des || code).trim()
                    });
                }
            }
            lineas.push(...Array.from(linMap.values()).sort((a: any, b: any) => (a.lin_des || '').localeCompare(b.lin_des || '')));
        }

        if (sublineas.length === 0) {
            const sublMap = new Map<string, any>();
            for (const art of finalData) {
                const code = (art.co_subl || '').trim();
                if (code && !sublMap.has(code)) {
                    sublMap.set(code, {
                        co_subl: code,
                        subl_des: (art.des_subl || art.subl_des || code).trim(),
                        co_lin: (art.co_lin || '').trim()
                    });
                }
            }
            sublineas.push(...Array.from(sublMap.values()).sort((a: any, b: any) => (a.subl_des || '').localeCompare(b.subl_des || '')));
        }

        if (categorias.length === 0) {
            const catMap = new Map<string, any>();
            for (const art of finalData) {
                const code = (art.co_cat || '').trim();
                if (code && !catMap.has(code)) {
                    catMap.set(code, {
                        co_cat: code,
                        cat_des: (art.des_cat || art.cat_des || code).trim(),
                        co_lin: (art.co_lin || '').trim(),
                        co_subl: (art.co_subl || '').trim()
                    });
                }
            }
            categorias.push(...Array.from(catMap.values()).sort((a: any, b: any) => (a.cat_des || '').localeCompare(b.cat_des || '')));
        }

        return {
            report: {
                success: successCount > 0,
                count: finalData.length,
                data: finalData
            },
            branches: allowedBranches,
            catalogs: { lineas, sublineas, categorias },
            error: successCount === 0 ? (firstError || 'No se pudo conectar con el agente de la sucursal.') : null
        };

    } catch (err: any) {
        console.error("[ARTICLE STOCK REPORT SERVER LOAD ERROR]:", err);
        return { 
            report: { data: [] }, 
            branches: [], 
            catalogs: { lineas: [], sublineas: [], categorias: [] },
            error: 'Error de servidor: ' + err.message 
        };
    }
});
