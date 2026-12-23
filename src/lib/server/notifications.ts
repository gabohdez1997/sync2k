import { supabaseAdmin } from '$lib/server/supabase';
import { isLocalMode, queryLocalDb } from '$lib/server/local-db';

export type UserNotification = {
	id: string;
	user_id: string;
	type: string;
	title: string;
	message: string;
	link: string | null;
	entity_type: string | null;
	entity_id: string | null;
	branch_id: string | null;
	is_read: boolean;
	created_at: string;
	read_at: string | null;
};

type RecipientCandidate = {
	id: string;
	active?: boolean;
	profit_user?: string | null;
	permissions?: Record<string, any> | null;
	allowed_branches?: any[] | null;
};

function hasBranchAccess(candidate: RecipientCandidate, branchId?: string | null): boolean {
	if (!branchId) return true;
	const branches = candidate.allowed_branches;
	if (!Array.isArray(branches) || branches.length === 0) return true;
	const target = String(branchId).trim().toLowerCase();
	return branches.some((b: any) => {
		const id = typeof b === 'string' ? b : b?.id;
		return id && String(id).trim().toLowerCase() === target;
	});
}

async function fetchActiveProfiles(): Promise<RecipientCandidate[]> {
	try {
		if (isLocalMode()) {
			const res = await queryLocalDb(
				`SELECT id, active, profit_user, permissions, allowed_branches FROM profile_complete WHERE active = true`
			);
			return (res.rows || []) as RecipientCandidate[];
		}

		const { data, error } = await supabaseAdmin
			.from('profile_complete')
			.select('id, active, profit_user, permissions, allowed_branches')
			.eq('active', true);

		if (error) {
			console.warn('[NOTIFICATIONS] Error loading profiles:', error.message);
			return [];
		}
		return (data || []) as RecipientCandidate[];
	} catch (err: any) {
		console.warn('[NOTIFICATIONS] Exception loading profiles:', err?.message);
		return [];
	}
}

export async function createNotificationsForUsers(
	userIds: string[],
	payload: {
		type: string;
		title: string;
		message: string;
		link?: string | null;
		entity_type?: string | null;
		entity_id?: string | null;
		branch_id?: string | null;
	}
): Promise<number> {
	const uniqueIds = [...new Set(userIds.map((id) => String(id || '').trim()).filter(Boolean))];
	if (uniqueIds.length === 0) return 0;

	const rows = uniqueIds.map((user_id) => ({
		user_id,
		type: payload.type,
		title: payload.title,
		message: payload.message,
		link: payload.link || null,
		entity_type: payload.entity_type || null,
		entity_id: payload.entity_id || null,
		branch_id: payload.branch_id || null,
		is_read: false
	}));

	try {
		if (isLocalMode()) {
			for (const r of rows) {
				await queryLocalDb(
					`INSERT INTO user_notifications (user_id, type, title, message, link, entity_type, entity_id, branch_id, is_read)
					 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false)`,
					[r.user_id, r.type, r.title, r.message, r.link, r.entity_type, r.entity_id, r.branch_id]
				);
			}
			return rows.length;
		}

		const { error } = await supabaseAdmin.from('user_notifications').insert(rows);
		if (error) {
			console.warn('[NOTIFICATIONS] Error inserting notifications:', error.message);
			return 0;
		}
		return rows.length;
	} catch (err: any) {
		console.warn('[NOTIFICATIONS] Exception inserting notifications (¿falta migración 023?):', err?.message);
		return 0;
	}
}

export async function clearNotificationsForEntity(opts: {
	entityType: string;
	entityId: string;
	types?: string[];
	branchId?: string | null;
}): Promise<void> {
	const entityType = String(opts.entityType || '').trim();
	const entityId = String(opts.entityId || '').trim();
	if (!entityType || !entityId) return;

	try {
		if (isLocalMode()) {
			const params: any[] = [entityType, entityId];
			let sqlText = `DELETE FROM user_notifications WHERE entity_type = $1 AND entity_id = $2`;
			if (opts.branchId) {
				params.push(String(opts.branchId).trim());
				sqlText += ` AND branch_id = $${params.length}`;
			}
			if (Array.isArray(opts.types) && opts.types.length > 0) {
				params.push(opts.types);
				sqlText += ` AND type = ANY($${params.length}::text[])`;
			}
			await queryLocalDb(sqlText, params);
			return;
		}

		let query = supabaseAdmin
			.from('user_notifications')
			.delete()
			.eq('entity_type', entityType)
			.eq('entity_id', entityId);

		if (opts.branchId) {
			query = query.eq('branch_id', String(opts.branchId).trim());
		}
		if (Array.isArray(opts.types) && opts.types.length > 0) {
			query = query.in('type', opts.types);
		}
		const { error } = await query;
		if (error) {
			console.warn('[NOTIFICATIONS] Error clearing entity notifications:', error.message);
		}
	} catch (err: any) {
		console.warn('[NOTIFICATIONS] Exception clearing entity notifications:', err?.message);
	}
}

export async function deleteUserNotifications(
	userId: string,
	id?: string,
	deleteAll = false
): Promise<void> {
	if (!userId) return;
	try {
		if (isLocalMode()) {
			if (deleteAll) {
				await queryLocalDb(`DELETE FROM user_notifications WHERE user_id = $1`, [userId]);
			} else if (id) {
				await queryLocalDb(`DELETE FROM user_notifications WHERE id = $1 AND user_id = $2`, [id, userId]);
			}
			return;
		}

		if (deleteAll) {
			const { error } = await supabaseAdmin.from('user_notifications').delete().eq('user_id', userId);
			if (error) console.warn('[NOTIFICATIONS] Error deleting all notifications:', error.message);
		} else if (id) {
			const { error } = await supabaseAdmin
				.from('user_notifications')
				.delete()
				.eq('id', id)
				.eq('user_id', userId);
			if (error) console.warn('[NOTIFICATIONS] Error deleting notification:', error.message);
		}
	} catch (err: any) {
		console.warn('[NOTIFICATIONS] Exception deleting notifications:', err?.message);
	}
}

export async function notifyPurchaseOrderPendingAuthorization(opts: {
	docNum: string;
	branchId: string;
	providerName?: string;
	creatorName?: string;
	creatorUserId?: string;
	isEdit?: boolean;
}) {
	try {
		// Evitar notificaciones duplicadas si el creador edita la OC varias veces antes de autorizar
		await clearNotificationsForEntity({
			entityType: 'purchase_order',
			entityId: opts.docNum,
			types: ['po_pending_auth'],
			branchId: opts.branchId
		});

		const profiles = await fetchActiveProfiles();
		const targetIds = profiles
			.filter((p) => {
				if (!p.id) return false;
				if (opts.creatorUserId && p.id === opts.creatorUserId) return false;
				if (!hasBranchAccess(p, opts.branchId)) return false;
				return p.permissions?.pur_orders?.authorize === true;
			})
			.map((p) => p.id);

		const actionLabel = opts.isEdit ? 'editada y requiere re-autorización' : 'creada y espera autorización';
		const provPart = opts.providerName ? ` (${opts.providerName})` : '';
		const byPart = opts.creatorName ? ` por ${opts.creatorName}` : '';

		await createNotificationsForUsers(targetIds, {
			type: 'po_pending_auth',
			title: opts.isEdit
				? `OC ${opts.docNum} requiere re-autorización`
				: `OC ${opts.docNum} pendiente por autorizar`,
			message: `La Orden de Compra ${opts.docNum}${provPart} fue ${actionLabel}${byPart}.`,
			link: `/dashboard/purchases/orders/history?branch_id=${encodeURIComponent(opts.branchId)}&search=${encodeURIComponent(opts.docNum)}`,
			entity_type: 'purchase_order',
			entity_id: opts.docNum,
			branch_id: opts.branchId
		});
	} catch (err: any) {
		console.warn('[NOTIFICATIONS] notifyPurchaseOrderPendingAuthorization failed:', err?.message);
	}
}

export async function notifyPurchaseOrderAuthorized(opts: {
	docNum: string;
	branchId: string;
	providerName?: string;
	authorizerName?: string;
	authorizerUserId?: string;
	creatorProfitUser?: string | null;
	autoAuthorized?: boolean;
}) {
	try {
		// Al autorizar la OC, eliminar automáticamente las notificaciones de pendiente para todos los supervisores
		await clearNotificationsForEntity({
			entityType: 'purchase_order',
			entityId: opts.docNum,
			types: ['po_pending_auth'],
			branchId: opts.branchId
		});

		const profiles = await fetchActiveProfiles();
		const creatorCode = String(opts.creatorProfitUser || '').trim().toUpperCase();
		const provPart = opts.providerName ? ` (${opts.providerName})` : '';
		const link = `/dashboard/purchases/orders/history?branch_id=${encodeURIComponent(opts.branchId)}&search=${encodeURIComponent(opts.docNum)}`;

		// 1. Notificar al creador (si existe y no es quien autorizó)
		if (creatorCode && !opts.autoAuthorized) {
			const creatorIds = profiles
				.filter((p) => {
					if (!p.id) return false;
					if (opts.authorizerUserId && p.id === opts.authorizerUserId) return false;
					return String(p.profit_user || '').trim().toUpperCase() === creatorCode;
				})
				.map((p) => p.id);

			if (creatorIds.length > 0) {
				await createNotificationsForUsers(creatorIds, {
					type: 'po_authorized_creator',
					title: `OC ${opts.docNum} autorizada`,
					message: `Tu Orden de Compra ${opts.docNum}${provPart} fue autorizada${opts.authorizerName ? ` por ${opts.authorizerName}` : ''}.`,
					link,
					entity_type: 'purchase_order',
					entity_id: opts.docNum,
					branch_id: opts.branchId
				});
			}
		}

		// 2. Notificar a quienes tienen "Solo Autorizados" (y no son autorizadores ni el mismo creador)
		const viewerIds = profiles
			.filter((p) => {
				if (!p.id) return false;
				if (opts.authorizerUserId && p.id === opts.authorizerUserId) return false;
				if (creatorCode && String(p.profit_user || '').trim().toUpperCase() === creatorCode) return false;
				if (!hasBranchAccess(p, opts.branchId)) return false;
				const perms = p.permissions?.pur_orders;
				return perms?.read_authorized_only === true && perms?.authorize !== true;
			})
			.map((p) => p.id);

		if (viewerIds.length > 0) {
			await createNotificationsForUsers(viewerIds, {
				type: 'po_new_authorized',
				title: `Nueva OC autorizada: ${opts.docNum}`,
				message: `La Orden de Compra ${opts.docNum}${provPart} ya está autorizada y disponible para consulta/recepción.`,
				link,
				entity_type: 'purchase_order',
				entity_id: opts.docNum,
				branch_id: opts.branchId
			});
		}
	} catch (err: any) {
		console.warn('[NOTIFICATIONS] notifyPurchaseOrderAuthorized failed:', err?.message);
	}
}

export async function getUserNotifications(userId: string, limit = 25): Promise<{ notifications: UserNotification[]; unreadCount: number }> {
	if (!userId) return { notifications: [], unreadCount: 0 };
	try {
		if (isLocalMode()) {
			const [listRes, countRes] = await Promise.all([
				queryLocalDb(
					`SELECT id, user_id, type, title, message, link, entity_type, entity_id, branch_id, is_read, created_at, read_at
					 FROM user_notifications
					 WHERE user_id = $1
					 ORDER BY created_at DESC
					 LIMIT $2`,
					[userId, limit]
				),
				queryLocalDb(
					`SELECT COUNT(*)::int AS cnt FROM user_notifications WHERE user_id = $1 AND is_read = false`,
					[userId]
				)
			]);
			return {
				notifications: (listRes.rows || []) as UserNotification[],
				unreadCount: Number(countRes.rows?.[0]?.cnt || 0)
			};
		}

		const [listRes, countRes] = await Promise.all([
			supabaseAdmin
				.from('user_notifications')
				.select('id, user_id, type, title, message, link, entity_type, entity_id, branch_id, is_read, created_at, read_at')
				.eq('user_id', userId)
				.order('created_at', { ascending: false })
				.limit(limit),
			supabaseAdmin
				.from('user_notifications')
				.select('id', { count: 'exact', head: true })
				.eq('user_id', userId)
				.eq('is_read', false)
		]);

		if (listRes.error) {
			console.warn('[NOTIFICATIONS] Error reading notifications:', listRes.error.message);
			return { notifications: [], unreadCount: 0 };
		}

		return {
			notifications: (listRes.data || []) as UserNotification[],
			unreadCount: Number(countRes.count || 0)
		};
	} catch (err: any) {
		console.warn('[NOTIFICATIONS] Exception reading notifications:', err?.message);
		return { notifications: [], unreadCount: 0 };
	}
}

export async function markNotificationRead(userId: string, id?: string, markAll = false): Promise<void> {
	if (!userId) return;
	const nowIso = new Date().toISOString();
	try {
		if (isLocalMode()) {
			if (markAll) {
				await queryLocalDb(
					`UPDATE user_notifications SET is_read = true, read_at = $2 WHERE user_id = $1 AND is_read = false`,
					[userId, nowIso]
				);
			} else if (id) {
				await queryLocalDb(
					`UPDATE user_notifications SET is_read = true, read_at = $3 WHERE id = $1 AND user_id = $2`,
					[id, userId, nowIso]
				);
			}
			return;
		}

		if (markAll) {
			await supabaseAdmin
				.from('user_notifications')
				.update({ is_read: true, read_at: nowIso })
				.eq('user_id', userId)
				.eq('is_read', false);
		} else if (id) {
			await supabaseAdmin
				.from('user_notifications')
				.update({ is_read: true, read_at: nowIso })
				.eq('id', id)
				.eq('user_id', userId);
		}
	} catch (err: any) {
		console.warn('[NOTIFICATIONS] Exception marking read:', err?.message);
	}
}
