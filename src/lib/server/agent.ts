// src/lib/server/agent.ts
import { env } from '$env/dynamic/private';

export interface AgentResponse<T> {
	success: boolean;
	message?: string;
	data?: T;
	count?: number;
	details?: any;
	pagination?: {
		total: number;
		pages: number;
		currentPage: number;
		limit: number;
	};
}

/**
 * Cliente para interactuar con los Agentes Sync2k instalados en los servidores locales.
 */
export class AgentClient {
	private customFetch: typeof fetch | null = null;
	private baseUrl: string;
	private apiKey: string;
	private sqlAuth: string | null = null;
	private branchId: string | null = null;
	private profitUser: string | null = null;

	constructor(
		company: { slug: string; agent_url?: string; agent_api_key?: string; agent_token?: string }, 
		sqlCreds?: { profit_user?: string | null, profit_pass?: string | null },
		fetchFn?: typeof fetch
	) {
		this.customFetch = fetchFn || null;
		this.branchId = company.slug || null;
		// Priorizar la URL y API Key configuradas en la empresa, 
		// con fallback al subdominio estándar y la clave privada de .env
		let rawUrl = company.agent_url || `https://${company.slug}.sync2k.com`;
		rawUrl = rawUrl.replace(/\/+$/, ''); // Remove any trailing slashes safely

		this.baseUrl = rawUrl.endsWith('/api/v1') 
			? rawUrl 
			: `${rawUrl}/api/v1`;
			
		this.apiKey = company.agent_api_key || company.agent_token || env.PRIVATE_AGENT_API_KEY || '';

		if (sqlCreds?.profit_user && sqlCreds?.profit_pass) {
			this.sqlAuth = Buffer.from(`${sqlCreds.profit_user}:${sqlCreds.profit_pass}`).toString('base64');
		}

		// Guardar el código de usuario Profit para el header de auditoría
		this.profitUser = sqlCreds?.profit_user || null;
	}

	public async request<T>(endpoint: string, options: RequestInit = {}): Promise<AgentResponse<T>> {
		const url = `${this.baseUrl}${endpoint}`;
		const headers = new Headers(options.headers || {});
		if (!headers.has('Content-Type')) {
			headers.set('Content-Type', 'application/json');
		}
		headers.set('x-api-key', this.apiKey);

		if (this.branchId) {
			headers.set('x-branch-id', this.branchId);
		}
		if (this.sqlAuth) {
			headers.set('x-sql-auth', this.sqlAuth);
		}
		if (this.profitUser) {
			headers.set('x-profit-user', this.profitUser);
		}

		const maxRetries = 2;
		let lastError: any = null;

		for (let attempt = 1; attempt <= maxRetries; attempt++) {
			try {
				const fetchToUse = this.customFetch || fetch;
				if (!fetchToUse) throw new Error("Fetch method not available");

				const controller = new AbortController();
				const timeoutMs = (options as any)?.timeout || 45000;
				const timeoutId = setTimeout(() => controller.abort(new Error(`Timeout tras ${timeoutMs}ms`)), timeoutMs);

				if (options.signal) {
					options.signal.addEventListener('abort', () => controller.abort());
				}

				console.log(`[AgentClient] -> ${options.method || 'GET'} ${url}`);
				let response: Response;
				try {
					response = await fetchToUse(url, { 
						cache: 'no-store',
						...options, 
						headers,
						signal: controller.signal
					});
				} finally {
					clearTimeout(timeoutId);
				}
				console.log(`[AgentClient] <- ${response.status} ${response.statusText}`);
				
				if (!response.ok) {
					const errorData = await response.json().catch(() => ({}));
					return {
						success: false,
						message: errorData.message || `Error del Agente: ${response.statusText}`,
						details: errorData.results || errorData.error
					};
				}
				
				const data = await response.json();

				// Mapear campos de paginación si existen en el top-level
				if (data.total_items !== undefined) {
					data.pagination = {
						total: data.total_items,
						pages: data.total_pages,
						currentPage: data.page,
						limit: data.limit
					};
				}
				
				return data;
			} catch (error: any) {
				lastError = error;
				console.warn(`[AgentClient] Intento ${attempt}/${maxRetries} fallido en ${url}:`, error.message);
				
				if (attempt < maxRetries) {
					// Pequeña espera antes de reintentar (500ms)
					await new Promise(resolve => setTimeout(resolve, 500));
				}
			}
		}

		// Si el endpoint remoto falló por red/DNS (ej: dominio Tailscale inaccesible localmente),
		// intentar con el agente local en http://127.0.0.1:3001
		if (!url.includes('localhost') && !url.includes('127.0.0.1')) {
			try {
				const localUrl = url.replace(/^https?:\/\/[^/]+/, 'http://127.0.0.1:3001');
				console.warn(`[AgentClient] Probando fallback a agente local: ${localUrl}`);
				const fetchToUse = this.customFetch || fetch;
				const fallbackController = new AbortController();
				const fallbackTimeoutId = setTimeout(() => fallbackController.abort(new Error('Timeout fallback local 6s')), 6000);
				let localRes: Response;
				try {
					localRes = await fetchToUse(localUrl, {
						cache: 'no-store',
						...options,
						headers,
						signal: fallbackController.signal
					});
				} finally {
					clearTimeout(fallbackTimeoutId);
				}
				if (localRes.ok) {
					console.log(`[AgentClient] <- Fallback local respondió OK (${localRes.status})`);
					const data = await localRes.json();
					if (data.total_items !== undefined) {
						data.pagination = {
							total: data.total_items,
							pages: data.total_pages,
							currentPage: data.page,
							limit: data.limit
						};
					}
					return data;
				} else {
					const errorData = await localRes.json().catch(() => ({}));
					return {
						success: false,
						message: errorData.message || `Error del Agente: ${localRes.statusText}`,
						details: errorData.results || errorData.error
					};
				}
			} catch (fallbackErr: any) {
				console.warn(`[AgentClient] Fallback local también falló:`, fallbackErr.message);
			}
		}

		console.error(`[AgentClient] Error fatal tras ${maxRetries} intentos en ${url}:`, lastError);
		return {
			success: false,
			message: `No se pudo conectar con el Agente en ${this.baseUrl} tras varios intentos. Verifique que el servidor local de la empresa esté en línea.`
		};
	}

	/**
	 * Obtiene el listado de clientes
	 */
	async getCustomers(page = 1, limit = 50) {
		return this.request<any[]>(`/clientes?page=${page}&limit=${limit}`);
	}

	/**
	 * Busca clientes con filtros
	 */
	async searchCustomers(filters: Record<string, string>, page = 1, limit = 50) {
		const params = new URLSearchParams(filters);
		return this.request<any[]>(`/clientes/search?${params.toString()}&page=${page}&limit=${limit}`);
	}

	/**
	 * Crea o actualiza un cliente
	 */
	/**
	 * Crea o actualiza un cliente (por defecto broadcast a todas las sedes)
	 */
	async saveCustomer(customer: any, isNew: boolean = true, sedeId: string = '') {
		const sedeParam = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		const endpoint = isNew
			? `/clientes${sedeParam}`
			: `/clientes/${encodeURIComponent(customer.co_cli)}${sedeParam}`;
		return this.request<any>(endpoint, {
			method: isNew ? 'POST' : 'PUT',
			body: JSON.stringify(customer)
		});
	}

	/**
	 * Elimina (inactiva) un cliente
	 */
	async deleteCustomer(co_cli: string) {
		return this.request<any>(`/clientes/${co_cli}`, {
			method: 'DELETE'
		});
	}

	/**
	 * Obtiene el detalle de un cliente específico
	 */
	async getCustomer(co_cli: string) {
		return this.request<any>(`/clientes/${co_cli}`);
	}

	/**
	 * Módulo de configuración de servidores (Dashboard -> Sucursales)
	 */
	async getDatabaseConfig() {
		return this.request<any>('/config/database');
	}

	/**
	 * Prueba la conexión SQL a una sede específica
	 */
	async testConnection(serverId: string) {
		return this.request<any>(`/config/test-connection/${encodeURIComponent(serverId)}`);
	}

	/**
	 * Obtiene la tasa cambiaria (BCV) vigente desde el agente
	 */
	async getExchangeRate() {
		return this.request<any>('/catalogos/tasa');
	}

	/**
	 * Actualiza la tasa cambiaria (BCV) en el sistema local
	 */
	async updateTasa(tasa: number) {
		return this.request<any>('/catalogos/tasa', {
			method: 'POST',
			body: JSON.stringify({ tasa })
		});
	}

	/**
	 * Obtiene el catálogo de zonas
	 */
	async getZonas() {
		return this.request<any>('/catalogos/zonas');
	}

	/**
	 * Obtiene el catálogo de tipos de cliente
	 */
	async getTiposCliente() {
		return this.request<any>('/catalogos/tipos_cliente');
	}

	/**
	 * Obtiene el listado de proveedores
	 */
	async getSuppliers(page = 1, limit = 50) {
		return this.request<any[]>(`/proveedores?page=${page}&limit=${limit}`);
	}

	/**
	 * Busca proveedores con filtros
	 */
	async searchSuppliers(filters: Record<string, string>, page = 1, limit = 50) {
		const params = new URLSearchParams(filters);
		return this.request<any[]>(`/proveedores/search?${params.toString()}&page=${page}&limit=${limit}`);
	}

	/**
	 * Crea o actualiza un proveedor (por defecto broadcast a todas las sedes)
	 */
	async saveSupplier(supplier: any, isNew: boolean = true, sedeId: string = '') {
		const sedeParam = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		const endpoint = isNew
			? `/proveedores${sedeParam}`
			: `/proveedores/${encodeURIComponent(supplier.co_prov)}${sedeParam}`;
		return this.request<any>(endpoint, {
			method: isNew ? 'POST' : 'PUT',
			body: JSON.stringify(supplier)
		});
	}

	/**
	 * Elimina (inactiva) un proveedor
	 */
	async deleteSupplier(co_prov: string) {
		return this.request<any>(`/proveedores/${encodeURIComponent(co_prov)}`, {
			method: 'DELETE'
		});
	}

	/**
	 * Obtiene el detalle de un proveedor específico
	 */
	async getSupplier(co_prov: string) {
		return this.request<any>(`/proveedores/${encodeURIComponent(co_prov)}`);
	}

	/**
	 * Obtiene el catálogo de tipos de proveedor
	 */
	async getTiposProveedor() {
		return this.request<any>('/catalogos/tipos_proveedor');
	}

	/**
	 * Obtiene el catálogo de condiciones de pago
	 */
	async getCondicionesPago(sedeId?: string) {
		const query = sedeId ? `?sede_id=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/catalogos/condiciones_pago${query}`);
	}

	/**
	 * Obtiene estadísticas de conteo por sede (artículos, clientes, proveedores)
	 */
	async getBranchStats(sedeId?: string) {
		const query = sedeId ? `?sede_id=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/catalogos/stats${query}`);
	}

	/**
	 * Sincroniza proveedores entre sucursales validando consistencia referencial
	 */
	async syncSuppliers() {
		return this.request<any>('/proveedores/sync', {
			method: 'POST'
		});
	}

	/**
	 * Sincroniza clientes entre sucursales validando consistencia referencial
	 */
	async syncCustomers() {
		return this.request<any>('/clientes/sync', {
			method: 'POST'
		});
	}

	/**
	 * Sincroniza artículos entre sucursales validando consistencia referencial
	 */
	async syncArticles() {
		return this.request<any>('/articulos/sync', {
			method: 'POST'
		});
	}

	/**
	 * Exporta todos los registros de una entidad desde la sede conectada
	 */
	async exportAll(endpoint: string, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/${endpoint}/export-all${query}`, {
			method: 'GET'
		});
	}

	/**
	 * Importa un lote de registros faltantes hacia la sede conectada
	 */
	async importBatch(endpoint: string, items: any[], sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/${endpoint}/import-batch${query}`, {
			method: 'POST',
			body: JSON.stringify({ items })
		});
	}

	/**
	 * Obtiene el listado de órdenes de compra
	 */
	async getPurchaseOrders(filters: Record<string, string> = {}, page = 1, limit = 12) {
		const params = new URLSearchParams({ ...filters, page: String(page), limit: String(limit) });
		return this.request<any>(`/ordenes-compras?${params.toString()}`);
	}

	/**
	 * Obtiene el detalle de una orden de compra
	 */
	async getPurchaseOrder(doc_num: string, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/ordenes-compras/${encodeURIComponent(doc_num)}${query}`);
	}

	/**
	 * Guarda o actualiza una orden de compra en la sede destino
	 */
	async savePurchaseOrder(orderData: any, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/ordenes-compras${query}`, {
			method: 'POST',
			body: JSON.stringify(orderData)
		});
	}

	/**
	 * Autoriza una orden de compra pendiente en Profit Plus
	 */
	async authorizePurchaseOrder(
		doc_num: string,
		payload: { auth_by: string; auth_at: string },
		sedeId?: string
	) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/ordenes-compras/${encodeURIComponent(doc_num)}/authorize${query}`, {
			method: 'POST',
			body: JSON.stringify(payload)
		});
	}

	/**
	 * Elimina una orden de compra
	 */
	async deletePurchaseOrder(doc_num: string, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/ordenes-compras/${encodeURIComponent(doc_num)}${query}`, {
			method: 'DELETE'
		});
	}

	/**
	 * Anula una orden de compra
	 */
	async anularPurchaseOrder(doc_num: string, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/ordenes-compras/${encodeURIComponent(doc_num)}/anular${query}`, {
			method: 'POST'
		});
	}

	/**
	 * Anula órdenes de compra sin procesar y procesa las parcialmente procesadas según filtros activos (todas las páginas)
	 */
	async anularAllPurchaseOrders(filters: Record<string, string> = {}, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/ordenes-compras/anular-todos${query}`, {
			method: 'POST',
			body: JSON.stringify(filters)
		});
	}

	/**
	 * Obtiene el listado de notas de recepción
	 */
	async getReceivingNotes(filters: Record<string, string> = {}, page = 1, limit = 12) {
		const params = new URLSearchParams({ ...filters, page: String(page), limit: String(limit) });
		return this.request<any>(`/notas-recepcion?${params.toString()}`);
	}

	/**
	 * Obtiene el detalle de una nota de recepción
	 */
	async getReceivingNote(doc_num: string, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/notas-recepcion/${encodeURIComponent(doc_num)}${query}`);
	}

	/**
	 * Consulta órdenes de compra pendientes para recepcionar
	 */
	async getPendingPurchaseOrders(filters: Record<string, string> = {}, sedeId?: string) {
		const params = new URLSearchParams(filters);
		if (sedeId) params.set('sede', sedeId);
		return this.request<any>(`/notas-recepcion/ordenes-pendientes?${params.toString()}`);
	}

	/**
	 * Consulta el detalle de renglones y pendientes de una orden de compra
	 */
	async getPendingPurchaseOrderDetail(doc_num: string, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/notas-recepcion/ordenes-pendientes/${encodeURIComponent(doc_num)}${query}`);
	}

	/**
	 * Guarda / procesa una nota de recepción
	 */
	async saveReceivingNote(payload: any, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/notas-recepcion${query}`, {
			method: 'POST',
			body: JSON.stringify(payload)
		});
	}

	/**
	 * Anula una nota de recepción
	 */
	async voidReceivingNote(doc_num: string, reason?: string, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/notas-recepcion/${encodeURIComponent(doc_num)}/anular${query}`, {
			method: 'POST',
			body: JSON.stringify({ motivo: reason })
		});
	}

	/**
	 * Elimina físicamente una nota de recepción
	 */
	async deleteReceivingNote(doc_num: string, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/notas-recepcion/${encodeURIComponent(doc_num)}${query}`, {
			method: 'DELETE'
		});
	}

	// ==========================================
	// DESPACHOS DE ALMACÉN (saNotaDespachoVenta)
	// ==========================================

	/**
	 * Obtiene el historial paginado de notas de despacho
	 */
	async getDispatches(filters: Record<string, string> = {}, page = 1, limit = 12) {
		const params = new URLSearchParams({ ...filters, page: String(page), limit: String(limit) });
		return this.request<any>(`/notas-despacho?${params.toString()}`);
	}

	/**
	 * Obtiene el detalle de una nota de despacho
	 */
	async getDispatch(doc_num: string, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/notas-despacho/${encodeURIComponent(doc_num)}${query}`);
	}

	/**
	 * Consulta facturas de venta pendientes para despacho
	 */
	async getPendingSalesInvoices(filters: Record<string, string> = {}, sedeId?: string) {
		const params = new URLSearchParams(filters);
		if (sedeId) params.set('sede', sedeId);
		return this.request<any>(`/notas-despacho/facturas-pendientes?${params.toString()}`);
	}

	/**
	 * Consulta el detalle de renglones y pendientes de una factura de venta
	 */
	async getPendingSalesInvoiceDetail(doc_num: string, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/notas-despacho/facturas-pendientes/${encodeURIComponent(doc_num)}${query}`);
	}

	/**
	 * Guarda / procesa una nota de despacho
	 */
	async saveDispatch(payload: any, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/notas-despacho${query}`, {
			method: 'POST',
			body: JSON.stringify(payload)
		});
	}

	/**
	 * Anula una nota de despacho
	 */
	async voidDispatch(doc_num: string, reason?: string, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/notas-despacho/${encodeURIComponent(doc_num)}/anular${query}`, {
			method: 'POST',
			body: JSON.stringify({ motivo: reason })
		});
	}

	/**
	 * Elimina físicamente una nota de despacho y revierte inventario
	 */
	async deleteDispatch(doc_num: string, sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/notas-despacho/${encodeURIComponent(doc_num)}${query}`, {
			method: 'DELETE'
		});
	}

	/**
	 * Sincroniza usuarios y mapas de MasterProfitPro entre sedes
	 */
	async syncMasterUsers() {
		return this.request<any>('/usuarios/sync', {
			method: 'POST'
		});
	}

	/**
	 * Exporta usuarios, mapas y perfiles de MasterProfitPro de una sede
	 */
	async exportMasterUsers(sedeId?: string) {
		const query = sedeId ? `?sede=${encodeURIComponent(sedeId)}` : '';
		return this.request<any>(`/usuarios/sync/export-master${query}`);
	}

	/**
	 * Importa lote de usuarios, mapas y perfiles en MasterProfitPro de una sede
	 */
	async importMasterUsers(data: any, sedeId?: string) {
		return this.request<any>('/usuarios/sync/import-master', {
			method: 'POST',
			body: JSON.stringify({ sede: sedeId, data })
		});
	}
}

/**
 * Extrae el mensaje de error si una respuesta de AgentClient falló o es nula.
 */
export function getAgentError(
	res: any,
	fallback = 'No se pudo conectar con el agente de la sucursal.'
): string | null {
	if (!res) return fallback;
	if (res.success === false) {
		return res.message || res.error || fallback;
	}
	return null;
}

/**
 * Verifica conectividad y API Key contra el agente de una sucursal en carga inicial.
 */
export async function checkAgentHealth(
	branch: { id: string; agent_url?: string | null; agent_token?: string | null } | null | undefined,
	profile?: any,
	fetchFn?: typeof fetch
): Promise<string | null> {
	if (!branch?.agent_url) {
		return 'La sucursal seleccionada no tiene un agente configurado.';
	}

	try {
		const agent = new AgentClient(
			{
				slug: branch.id,
				agent_url: branch.agent_url,
				agent_api_key: branch.agent_token ?? undefined
			},
			profile,
			fetchFn
		);
		const res = await agent.request<any>('/catalogos/tasa', { timeout: 8000 } as any);
		return getAgentError(res);
	} catch (err: any) {
		return err?.message || 'No se pudo conectar con el agente de la sucursal.';
	}
}

