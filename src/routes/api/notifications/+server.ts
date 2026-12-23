import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getUserNotifications,
	markNotificationRead,
	deleteUserNotifications
} from '$lib/server/notifications';

export const GET: RequestHandler = async ({ locals, url }) => {
	const profile = (locals as any).profile;
	if (!profile?.id) {
		return json({ notifications: [], unreadCount: 0 }, { status: 401 });
	}
	const limitParam = Number(url.searchParams.get('limit') || 25);
	const limit = Number.isFinite(limitParam) ? Math.min(Math.max(1, limitParam), 50) : 25;
	const data = await getUserNotifications(profile.id, limit);
	return json(data);
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
	const profile = (locals as any).profile;
	if (!profile?.id) {
		return json({ success: false, message: 'No autenticado.' }, { status: 401 });
	}
	try {
		const body = await request.json().catch(() => ({}));
		await markNotificationRead(profile.id, body?.id, Boolean(body?.markAll));
		const updated = await getUserNotifications(profile.id, 25);
		return json({ success: true, ...updated });
	} catch (err: any) {
		return json({ success: false, message: err?.message || 'Error al actualizar notificación.' }, { status: 500 });
	}
};

export const DELETE: RequestHandler = async ({ locals, request }) => {
	const profile = (locals as any).profile;
	if (!profile?.id) {
		return json({ success: false, message: 'No autenticado.' }, { status: 401 });
	}
	try {
		const body = await request.json().catch(() => ({}));
		await deleteUserNotifications(profile.id, body?.id, Boolean(body?.deleteAll));
		const updated = await getUserNotifications(profile.id, 25);
		return json({ success: true, ...updated });
	} catch (err: any) {
		return json({ success: false, message: err?.message || 'Error al eliminar notificación.' }, { status: 500 });
	}
};
