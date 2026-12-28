import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import * as XLSX from 'xlsx';
import { hasPermission } from '$lib/server/auth';
import { getSupabaseAdmin } from '$lib/server/supabase';
import {
	loadSessionReconciliation,
	filterReconciliationArticles
} from '$lib/server/physical-inventory';

const STATUS_LABELS: Record<string, string> = {
	EXACTO: 'Exacto',
	EXPLICADO_POR_DES: 'Explicado por DES',
	SOBRANTE: 'Sobrante',
	FALTANTE: 'Faltante',
	NO_CONTADO: 'No Contado',
	PENDIENTE_C3: 'Pendiente 3er Conteo'
};

export const GET: RequestHandler = async ({ url, locals, fetch }) => {
	const profile = (locals as any).profile;
	if (!profile || !hasPermission(profile, 'inv_physical_admin', 'read')) {
		throw error(403, 'No tienes permiso para exportar reportes de toma física.');
	}

	const sessionId = (url.searchParams.get('session_id') || '').trim();
	const reportMode = (url.searchParams.get('report') || 'full').trim();
	const filterMode = (url.searchParams.get('filter') || 'all').trim();
	const search = (url.searchParams.get('search') || '').trim();
	const linea = (url.searchParams.get('linea') || '').trim();
	const sublinea = (url.searchParams.get('sublinea') || '').trim();
	const categoria = (url.searchParams.get('categoria') || '').trim();
	const ubicacion = (url.searchParams.get('ubicacion') || '').trim();
	const groupId = (url.searchParams.get('group_id') || '').trim();

	if (!sessionId) {
		throw error(400, 'Debe especificar el ID de la jornada (session_id).');
	}

	const supabaseAdmin = getSupabaseAdmin(fetch);
	const { data: session, error: sessErr } = await supabaseAdmin
		.from('inventory_sessions')
		.select('*')
		.eq('id', sessionId)
		.single();

	if (sessErr || !session) {
		throw error(404, 'Jornada de inventario no encontrada.');
	}

	const { sites, report } = await loadSessionReconciliation(supabaseAdmin, sessionId, false);
	const siteCodeById = new Map<string, string>();
	for (const s of sites || []) {
		const code = String((s as any)?.code || '').trim().toUpperCase();
		if (code) siteCodeById.set((s as any).id, code);
	}
	const filteredRows = filterReconciliationArticles(report.articles, filterMode, reportMode, search, {
		linea,
		sublinea,
		categoria,
		ubicacion,
		groupId,
		siteCodeById
	});
	const diffOnlyRows = report.articles.filter((a) => a.status !== 'EXACTO');

	const wb = XLSX.utils.book_new();

	// Hoja 1: Resumen + Tabla Principal según el tipo de reporte seleccionado
	const mainSheetData = filteredRows.map((row) => {
		const base: Record<string, any> = {
			Codigo: row.co_art,
			Descripcion: row.art_des,
			Modelo: row.modelo,
			Referencia: row.ref,
			Unidad: row.des_uni || row.co_uni,
			Linea: row.lin_des,
			Categoria: row.cat_des,
			'Stock Actual (ACT)': Number(row.stock_act.toFixed(4)),
			'Por Despachar (DES)': Number(row.stock_des.toFixed(4)),
			'Teorico (ACT + DES)': Number(row.stock_teorico.toFixed(4))
		};

		if (reportMode === 'r1_vs_sys') {
			base['1er Conteo (Todos Sitios)'] = row.c1_total ?? 0;
			base['Dif. C1 vs ACT'] = Number(row.diff_r1_vs_act.toFixed(4));
			base['Dif. C1 vs (ACT+DES)'] = Number(row.diff_r1_vs_total.toFixed(4));
		} else if (reportMode === 'r1_r2_vs_sys') {
			base['1er Conteo'] = row.c1_total ?? 0;
			base['2do Conteo'] = row.c2_total ?? 0;
			base['Dif. C1 vs C2'] = Number(row.diff_c1_c2.toFixed(4));
			base['Requiere 3er Conteo'] = row.needs_round3 ? 'SI' : 'NO';
			base['Dif. C1 vs ACT'] = Number(row.diff_r1_vs_act.toFixed(4));
			base['Dif. C1 vs (ACT+DES)'] = Number(row.diff_r1_vs_total.toFixed(4));
		} else {
			base['1er Conteo'] = row.c1_total ?? 0;
			base['2do Conteo'] = row.c2_total ?? 0;
			base['3er Conteo'] = row.c3_total !== null ? row.c3_total : '';
			base['Cantidad Real Final'] = row.final_qty !== null ? row.final_qty : 'PENDIENTE C3';
			base['Dif. Real vs ACT'] = row.diff_final_vs_act !== null ? Number(row.diff_final_vs_act.toFixed(4)) : '';
			base['Dif. Real vs (ACT+DES)'] = row.diff_final_vs_total !== null ? Number(row.diff_final_vs_total.toFixed(4)) : '';
		}

		base['Estado'] = STATUS_LABELS[row.status] || row.status;
		base['Ubicaciones Profit Actuales'] = row.current_profit_locations.join(', ');
		base['Ubicaciones Reportadas en Conteo'] = row.proposed_locations
			.map((p) => `${p.code} (${p.count})`)
			.join(', ');
		base['Detalle por Sitio'] = row.site_breakdown
			.map((s) => `${s.site_name}: C1=${s.c1_qty ?? 0} | C2=${s.c2_qty ?? 0}${s.c3_qty !== null ? ` | C3=${s.c3_qty}` : ''}`)
			.join(' ; ');

		return base;
	});

	const wsMain = XLSX.utils.json_to_sheet(
		mainSheetData.length > 0 ? mainSheetData : [{ Mensaje: 'Sin registros para el filtro aplicado' }]
	);
	XLSX.utils.book_append_sheet(
		wb,
		wsMain,
		reportMode === 'r1_vs_sys'
			? 'C1 vs Sistema'
			: reportMode === 'r1_r2_vs_sys'
				? 'C1 y C2 vs Sistema'
				: 'Consolidado'
	);

	// Hoja 2: Solo Diferencias
	const diffData = diffOnlyRows.map((row) => ({
		Codigo: row.co_art,
		Descripcion: row.art_des,
		Unidad: row.des_uni || row.co_uni,
		'Stock ACT': Number(row.stock_act.toFixed(4)),
		'Por Despachar (DES)': Number(row.stock_des.toFixed(4)),
		'Teorico (ACT+DES)': Number(row.stock_teorico.toFixed(4)),
		'1er Conteo': row.c1_total ?? 0,
		'2do Conteo': row.c2_total ?? 0,
		'3er Conteo': row.c3_total !== null ? row.c3_total : '',
		'Cantidad Real': row.final_qty !== null ? row.final_qty : 'PENDIENTE C3',
		'Dif. vs ACT': row.diff_final_vs_act !== null ? Number(row.diff_final_vs_act.toFixed(4)) : '',
		'Dif. vs (ACT+DES)': row.diff_final_vs_total !== null ? Number(row.diff_final_vs_total.toFixed(4)) : '',
		Estado: STATUS_LABELS[row.status] || row.status
	}));
	const wsDiff = XLSX.utils.json_to_sheet(
		diffData.length > 0 ? diffData : [{ Mensaje: 'Sin diferencias detectadas' }]
	);
	XLSX.utils.book_append_sheet(wb, wsDiff, 'Solo Diferencias');

	// Hoja 3: Detalle por Artículo, Sitio, Grupo y Usuario
	const detailData = report.detail_rows.map((d) => ({
		Ronda: `Conteo ${d.round_number}`,
		Sitio: d.site_name,
		Grupo: d.group_name,
		Usuario: d.user_name,
		Codigo: d.co_art,
		Articulo: d.art_des,
		Modelo: d.modelo,
		Referencia: d.ref,
		Cantidad: Number(d.qty.toFixed(4)),
		Unidad: d.des_uni || d.co_uni,
		'Ubicacion Profit': d.co_ubicacion_profit,
		'Desc. Ubicacion': d.des_ubicacion_profit,
		Estado: d.status,
		Fecha: d.created_at
	}));
	const wsDetail = XLSX.utils.json_to_sheet(
		detailData.length > 0 ? detailData : [{ Mensaje: 'Sin registros de conteo todavía' }]
	);
	XLSX.utils.book_append_sheet(wb, wsDetail, 'Detalle Sitio y Grupo');

	// Hoja 4: Ubicaciones Propuestas vs Profit Actual
	const locData = report.location_proposals.map((row) => ({
		Codigo: row.co_art,
		Descripcion: row.art_des,
		'Ubicacion 1 Profit': row.current_profit_locations[0] || '',
		'Ubicacion 2 Profit': row.current_profit_locations[1] || '',
		'Ubicacion 3 Profit': row.current_profit_locations[2] || '',
		'Total Reportadas': row.proposed_locations.length,
		'Ubicaciones Reportadas en Conteo': row.proposed_locations
			.map((p) => `${p.code} - ${p.desc} (${p.count}x: ${p.sites.join('/')})`)
			.join(' | ')
	}));
	const wsLocs = XLSX.utils.json_to_sheet(
		locData.length > 0 ? locData : [{ Mensaje: 'Sin propuestas de ubicaciones nuevas' }]
	);
	XLSX.utils.book_append_sheet(wb, wsLocs, 'Ubicaciones Propuestas');

	const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
	const safeName = String(session.name || 'toma_fisica')
		.replace(/[^a-zA-Z0-9_-]/g, '_')
		.slice(0, 40);
	const filename = `inventario_${safeName}_${reportMode}.xlsx`;

	return new Response(new Uint8Array(buf), {
		headers: {
			'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
			'Content-Disposition': `attachment; filename="${filename}"`
		}
	});
};

