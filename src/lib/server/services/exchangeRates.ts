// src/lib/server/services/exchangeRates.ts
// Servicio de consulta de tasas históricas directamente desde saTasa (Profit Plus vía Sync2k Agent)
import { AgentClient } from '$lib/server/agent';
import { getActiveBranches } from '$lib/server/branches';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

export interface ExchangeRateRecord {
  id?: string;
  rate: number;
  currency: string;
  source: string;
  rate_date: string; // YYYY-MM-DD
  notes?: string;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ExchangeRateLookupResult {
  rate: number;
  rate_date: string;
  source: string;
  is_exact: boolean;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const RATES_FILE = path.join(DATA_DIR, 'exchange_rates.json');

const INITIAL_FALLBACK_RATES: ExchangeRateRecord[] = [
  {
    rate: 52.4500,
    currency: 'USD',
    source: 'Respaldo BCV Local',
    rate_date: '2026-11-01',
    notes: 'Respaldo cuando el agente Profit Plus no está disponible'
  }
];

const RATE_CACHE_TTL_MS = 2 * 60 * 1000;
const saTasaCache = new Map<string, { expiresAt: number; data: ExchangeRateRecord[] }>();

function readLocalRates(): ExchangeRateRecord[] {
  try {
    if (fs.existsSync(RATES_FILE)) {
      const raw = fs.readFileSync(RATES_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.warn('[EXCHANGE RATES] Error leyendo fallback local:', err);
  }
  return [...INITIAL_FALLBACK_RATES];
}

function saveLocalRates(rates: ExchangeRateRecord[]) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(RATES_FILE, JSON.stringify(rates, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[EXCHANGE RATES] Error guardando fallback local:', err);
  }
}

function normalizeCurrencyCode(raw: unknown): string {
  const c = String(raw || 'USD').trim().toUpperCase();
  if (['USD', 'US$', 'DOL', '$', 'US'].includes(c)) return 'USD';
  return c || 'USD';
}

function normalizeIsoDate(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  return s.includes('T') ? s.split('T')[0].slice(0, 10) : s.slice(0, 10);
}

async function resolveAgentBranch(branchId?: string, fetchFn?: typeof fetch) {
  const branches = await getActiveBranches(fetchFn);
  const withAgent = branches.filter((b) => Boolean(b?.agent_url));
  if (withAgent.length === 0) return null;

  if (branchId) {
    const exact = withAgent.find((b) => b.id === branchId);
    if (exact) return exact;
  }

  return withAgent.find((b) => b.is_default) || withAgent[0];
}

/**
 * Consulta las tasas históricas directamente desde Profit Plus (saTasa) vía Agente,
 * con caché en memoria (2 min) y respaldo local si el agente no responde.
 */
export async function getExchangeRates(params: {
  currency?: string;
  limit?: number;
  branchId?: string;
  fetchFn?: typeof fetch;
} = {}): Promise<ExchangeRateRecord[]> {
  const currency = normalizeCurrencyCode(params.currency || 'USD');
  const limit = params.limit || 365;
  const cacheKey = `${params.branchId || 'default'}|${currency}|${limit}`;

  const cached = saTasaCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const branch = await resolveAgentBranch(params.branchId, params.fetchFn);
    if (branch && branch.agent_url) {
      const agentClient = new AgentClient(
        {
          slug: branch.id,
          agent_url: branch.agent_url,
          agent_api_key: branch.agent_token
        },
        undefined,
        params.fetchFn
      );

      const res = await agentClient.request<any[]>(
        `/catalogos/tasa/history?limit=${encodeURIComponent(String(limit))}`
      );
      const rawRows = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];

      const byDate = new Map<string, ExchangeRateRecord>();
      for (const row of rawRows) {
        const rate = Number(row?.tasa ?? row?.tasa_v ?? 0);
        const rateDate = normalizeIsoDate(row?.fecha_str || row?.fecha);
        const rowCurrency = normalizeCurrencyCode(row?.co_mone || currency);
        if (!Number.isFinite(rate) || rate <= 0 || !rateDate) continue;
        if (rowCurrency !== currency) continue;
        if (byDate.has(rateDate)) continue;

        byDate.set(rateDate, {
          id: `${row?.sede_id || branch.id}:${rateDate}:${rowCurrency}`,
          rate,
          currency: rowCurrency,
          source: `Profit Plus (saTasa${row?.sede_nombre ? ` - ${row.sede_nombre}` : ''})`,
          rate_date: rateDate,
          is_active: true,
          updated_at: row?.fecha || rateDate
        });
      }

      const normalized = [...byDate.values()].sort((a, b) =>
        b.rate_date.localeCompare(a.rate_date)
      );

      if (normalized.length > 0) {
        saTasaCache.set(cacheKey, {
          expiresAt: Date.now() + RATE_CACHE_TTL_MS,
          data: normalized
        });
        return normalized;
      }
    }
  } catch (err: any) {
    console.warn('[EXCHANGE RATES] No se pudo consultar saTasa vía agente:', err?.message || err);
  }

  const local = readLocalRates();
  return local
    .filter((r) => normalizeCurrencyCode(r.currency) === currency)
    .sort((a, b) => b.rate_date.localeCompare(a.rate_date));
}

/**
 * Registra la tasa en saTasa de Profit Plus vía Agente y actualiza el respaldo local
 */
export async function saveExchangeRate(
  record: ExchangeRateRecord,
  fetchFn?: typeof fetch,
  branchId?: string
): Promise<ExchangeRateRecord> {
  const cleanDate = normalizeIsoDate(record.rate_date) || new Date().toISOString().split('T')[0];
  const item: ExchangeRateRecord = {
    ...record,
    rate: Number(record.rate),
    currency: normalizeCurrencyCode(record.currency || 'USD'),
    source: record.source || 'Profit Plus (saTasa)',
    rate_date: cleanDate,
    updated_at: new Date().toISOString()
  };

  // 1. Guardar en respaldo JSON local
  const local = readLocalRates();
  const existingIdx = local.findIndex(
    (r) => r.rate_date === item.rate_date && normalizeCurrencyCode(r.currency) === item.currency
  );
  if (existingIdx >= 0) {
    local[existingIdx] = { ...local[existingIdx], ...item };
  } else {
    local.push(item);
  }
  saveLocalRates(local);

  // 2. Registrar en saTasa vía agente
  try {
    const branch = await resolveAgentBranch(branchId, fetchFn);
    if (branch && branch.agent_url && item.rate > 0) {
      const agentClient = new AgentClient(
        {
          slug: branch.id,
          agent_url: branch.agent_url,
          agent_api_key: branch.agent_token
        },
        undefined,
        fetchFn
      );
      await agentClient.request('/catalogos/tasa', {
        method: 'POST',
        body: JSON.stringify({ tasa: item.rate })
      });
      saTasaCache.clear();
    }
  } catch (err: any) {
    console.warn('[EXCHANGE RATES] No se pudo registrar tasa en Profit Plus:', err?.message || err);
  }

  return item;
}

/**
 * Genera un resolvedor síncrono en memoria con las tasas de saTasa para convertir montos por fecha
 */
export async function getExchangeRateResolver(
  currency = 'USD',
  branchId?: string,
  fetchFn?: typeof fetch
): Promise<(dateStr?: string | null) => ExchangeRateLookupResult> {
  const cur = normalizeCurrencyCode(currency);
  const rates = await getExchangeRates({ currency: cur, limit: 500, branchId, fetchFn });

  return function resolveRate(dateStr?: string | null): ExchangeRateLookupResult {
    if (rates.length === 0) {
      return {
        rate: 52.45,
        rate_date: new Date().toISOString().split('T')[0],
        source: 'Default BCV',
        is_exact: false
      };
    }

    // Si no se especifica fecha, devolver la más reciente de saTasa
    if (!dateStr) {
      const latest = rates[0];
      return {
        rate: latest.rate,
        rate_date: latest.rate_date,
        source: latest.source,
        is_exact: false
      };
    }

    const cleanDate = normalizeIsoDate(dateStr);

    // 1. Coincidencia exacta de fecha
    const exact = rates.find((r) => r.rate_date === cleanDate);
    if (exact) {
      return {
        rate: exact.rate,
        rate_date: exact.rate_date,
        source: exact.source,
        is_exact: true
      };
    }

    // 2. Tasa anterior más cercana en el tiempo (rates ordenado descendente por rate_date)
    const candidate = rates.find((r) => r.rate_date <= cleanDate);
    if (candidate) {
      return {
        rate: candidate.rate,
        rate_date: candidate.rate_date,
        source: candidate.source,
        is_exact: false
      };
    }

    // 3. Fallback: la tasa más antigua disponible en el rango consultado
    const oldest = rates[rates.length - 1];
    return {
      rate: oldest.rate,
      rate_date: oldest.rate_date,
      source: oldest.source,
      is_exact: false
    };
  };
}
