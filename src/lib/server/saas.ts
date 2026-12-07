import { env } from '$env/dynamic/private';
import { isExplicitSuperAdmin, type Profile } from '$lib/server/auth';
import {
  clearTenantResolverCache,
  getActiveTenant,
  getSaasPool,
  getTenantCacheKey,
  isSeparateSaasDb,
  queryLocalDb,
  querySaasDb,
} from '$lib/server/local-db';
import {
  inspectClientDatabase,
  sanitizeDbName,
  type ClientDbInspection,
} from '$lib/server/provisioning';

export type CompanyStatus = 'active' | 'trial' | 'suspended' | 'cancelled';
export type BillingCycle = 'monthly' | 'yearly' | 'custom';
export type SubscriptionStatus = 'active' | 'trial' | 'past_due' | 'suspended' | 'cancelled';
export type PaymentReportStatus = 'pending' | 'approved' | 'rejected';

export type SubscriptionEffectiveStatus =
  | 'active'
  | 'expiring_soon'
  | 'grace'
  | 'expired'
  | 'suspended'
  | 'no_subscription';

export interface Company {
  id: string;
  code: string;
  name: string;
  business_name: string | null;
  rif: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  logo_url: string | null;
  primary_color: string;
  app_title: string | null;
  footer_text: string | null;
  status: CompanyStatus;
  is_platform_owner: boolean;
  db_name: string | null;
  db_host: string | null;
  db_port: number;
  db_provisioned: boolean;
  db_provisioned_at: string | null;
  agent_url: string | null;
  agent_token: string | null;
  app_domain: string | null;
  settings: Record<string, any>;
  created_at: string;
  updated_at: string;
}

export interface SubscriptionPlan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price_monthly: number;
  price_yearly: number;
  currency: string;
  max_branches: number;
  max_users: number;
  grace_days: number;
  features: string[];
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface CompanySubscription {
  id: string;
  company_id: string;
  plan_id: string;
  plan_code?: string;
  plan_name?: string;
  billing_cycle: BillingCycle;
  status: SubscriptionStatus;
  starts_at: string;
  ends_at: string;
  grace_days: number;
  auto_block: boolean;
  custom_price: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface SubscriptionSummary {
  companyId: string;
  companyName: string;
  companyCode: string;
  companyStatus: CompanyStatus;
  isPlatformOwner: boolean;
  planName: string | null;
  planCode: string | null;
  billingCycle: BillingCycle | null;
  startsAt: string | null;
  endsAt: string | null;
  graceDays: number;
  autoBlock: boolean;
  effectiveStatus: SubscriptionEffectiveStatus;
  daysRemaining: number | null;
  graceDaysLeft: number;
  isBlocked: boolean;
  usage: {
    branchesCount: number;
    usersCount: number;
  };
  limits: {
    maxBranches: number | null;
    maxUsers: number | null;
  };
}

export interface CompanyWithSubscription extends Company {
  subscription: (CompanySubscription & { plan?: Partial<SubscriptionPlan> }) | null;
  summary: SubscriptionSummary;
  dbInspection?: ClientDbInspection | null;
}

export interface PaymentMethod {
  id: string;
  code: string;
  label: string;
  currency: string;
  details: Record<string, any>;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface PaymentReport {
  id: string;
  company_id: string;
  company_name?: string;
  company_code?: string;
  subscription_id: string | null;
  plan_id: string | null;
  plan_name?: string | null;
  billing_cycle: BillingCycle;
  reported_by_user_id: string | null;
  reported_by_email: string | null;
  reported_by_name: string | null;
  payment_method: string;
  payment_method_id: string | null;
  currency: string;
  amount: number;
  exchange_rate: number | null;
  amount_usd: number | null;
  reference_number: string;
  payment_date: string;
  receipt_url: string | null;
  notes: string | null;
  status: PaymentReportStatus;
  reviewed_by_user_id: string | null;
  reviewed_by_email: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
  months_credited: number;
  created_at: string;
  updated_at: string;
}

export interface PgErrorInfo {
  message: string;
  dbOffline: boolean;
  migrationMissing: boolean;
}

export function formatPgError(err: any): PgErrorInfo {
  const code = err?.code || err?.cause?.code || '';
  const msg = String(err?.message || err || 'Error desconocido de PostgreSQL');
  const lower = msg.toLowerCase();

  if (code === '42P01' || code === '42703' || lower.includes('does not exist') || lower.includes('no existe la relación')) {
    return {
      message: 'Las tablas SaaS aún no han sido migradas en PostgreSQL local. Ejecuta node scripts/migrate-saas-pg.mjs.',
      dbOffline: false,
      migrationMissing: true,
    };
  }

  if (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'ETIMEDOUT' ||
    code === 'EHOSTUNREACH' ||
    lower.includes('local_pg_url') ||
    lower.includes('econnrefused') ||
    lower.includes('connection terminated') ||
    lower.includes('timeout')
  ) {
    return {
      message: 'No hay conexión con PostgreSQL local. Verifica LOCAL_PG_URL o levanta Docker con docker compose up -d.',
      dbOffline: true,
      migrationMissing: false,
    };
  }

  if (code === '23505') {
    return {
      message: 'Ya existe un registro con ese código o identificador único.',
      dbOffline: false,
      migrationMissing: false,
    };
  }

  return {
    message: msg,
    dbOffline: false,
    migrationMissing: false,
  };
}

export function isPlatformSuperAdmin(profile: Profile | null | undefined): boolean {
  if (!profile) return false;
  if (!getActiveTenant()?.isPlatformOwner) return false;

  return isExplicitSuperAdmin(profile) || profile.permissions?.saas_companies?.read === true;
}

async function saasTableExists(tableName: string): Promise<boolean> {
  const res = await querySaasDb(`SELECT to_regclass($1) AS reg`, [`public.${tableName}`]);
  return Boolean(res.rows[0]?.reg);
}

async function saasColumnExists(tableName: string, columnName: string): Promise<boolean> {
  const res = await querySaasDb(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2 LIMIT 1`,
    [tableName, columnName]
  );
  return (res.rowCount ?? 0) > 0;
}

async function localColumnExists(tableName: string, columnName: string): Promise<boolean> {
  const res = await queryLocalDb(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2 LIMIT 1`,
    [tableName, columnName]
  );
  return (res.rowCount ?? 0) > 0;
}

function getLocalDbNameFromEnv(): string | null {
  try {
    const rawUrl = env.LOCAL_PG_URL?.trim();
    if (!rawUrl) return null;
    const parsed = new URL(rawUrl);
    const dbName = parsed.pathname.replace(/^\/+/, '').trim();
    return dbName || null;
  } catch {
    return null;
  }
}

export async function resolveUserCompanyId(profile: Profile | null | undefined): Promise<string | null> {
  if (!profile) return null;

  const activeTenant = getActiveTenant();
  if (activeTenant?.companyId) {
    return activeTenant.companyId;
  }

  const resolvedCompanyCode = activeTenant?.companyCode || env.COMPANY_CODE?.trim();
  if (resolvedCompanyCode) {
    try {
      const byCode = await querySaasDb(
        `SELECT id FROM companies WHERE LOWER(code) = LOWER($1) LIMIT 1`,
        [resolvedCompanyCode]
      );
      if (byCode.rows[0]?.id) {
        return String(byCode.rows[0].id);
      }
    } catch {
      // Continuar con siguientes estrategias
    }
  }

  const localDbName = activeTenant?.dbName || getLocalDbNameFromEnv();
  if (localDbName) {
    try {
      if (await saasColumnExists('companies', 'db_name')) {
        const byDb = await querySaasDb(
          `SELECT id FROM companies WHERE LOWER(db_name) = LOWER($1) LIMIT 1`,
          [localDbName]
        );
        if (byDb.rows[0]?.id) {
          return String(byDb.rows[0].id);
        }
      }
    } catch {
      // Continuar con fallback
    }
  }

  try {
    if (await localColumnExists('profiles', 'company_id')) {
      const res = await queryLocalDb(
        `SELECT company_id FROM profiles WHERE id::text = $1 OR ($2::text IS NOT NULL AND LOWER(email) = LOWER($2)) LIMIT 1`,
        [profile.id, profile.email ?? null]
      );
      if (res.rows[0]?.company_id) {
        return String(res.rows[0].company_id);
      }
    }
  } catch {
    // Continuar con fallback a empresa propietaria
  }

  const fallback = await querySaasDb(
    `SELECT id FROM companies ORDER BY is_platform_owner DESC, created_at ASC LIMIT 1`
  );
  return fallback.rows[0]?.id ? String(fallback.rows[0].id) : null;
}

export function computeSubscriptionSummary(
  company: Pick<Company, 'id' | 'name' | 'code' | 'status' | 'is_platform_owner'>,
  subscription: (CompanySubscription & { max_branches?: number; max_users?: number; plan_name?: string; plan_code?: string }) | null,
  usage: { branchesCount: number; usersCount: number }
): SubscriptionSummary {
  const graceDays = Number(subscription?.grace_days ?? 5);
  const autoBlock = subscription?.auto_block ?? true;
  const maxBranches =
    subscription?.max_branches !== undefined ? Number(subscription.max_branches) : null;
  const maxUsers =
    subscription?.max_users !== undefined ? Number(subscription.max_users) : null;

  const base: SubscriptionSummary = {
    companyId: company.id,
    companyName: company.name,
    companyCode: company.code,
    companyStatus: company.status,
    isPlatformOwner: Boolean(company.is_platform_owner),
    planName: subscription?.plan_name ?? null,
    planCode: subscription?.plan_code ?? null,
    billingCycle: subscription?.billing_cycle ?? null,
    startsAt: subscription?.starts_at ?? null,
    endsAt: subscription?.ends_at ?? null,
    graceDays,
    autoBlock,
    effectiveStatus: 'no_subscription',
    daysRemaining: null,
    graceDaysLeft: 0,
    isBlocked: false,
    usage,
    limits: {
      maxBranches,
      maxUsers,
    },
  };

  if (
    company.status === 'suspended' ||
    company.status === 'cancelled' ||
    subscription?.status === 'suspended' ||
    subscription?.status === 'cancelled'
  ) {
    return {
      ...base,
      effectiveStatus: 'suspended',
      isBlocked: !company.is_platform_owner,
    };
  }

  if (!subscription) {
    return {
      ...base,
      effectiveStatus: 'no_subscription',
      isBlocked: false,
    };
  }

  const nowMs = Date.now();
  const endsAtMs = new Date(subscription.ends_at).getTime();
  const diffMs = endsAtMs - nowMs;
  const daysRemaining = Math.ceil(diffMs / 86_400_000);

  if (diffMs >= 0) {
    return {
      ...base,
      effectiveStatus: daysRemaining <= 7 ? 'expiring_soon' : 'active',
      daysRemaining,
      graceDaysLeft: graceDays,
      isBlocked: false,
    };
  }

  const graceEndMs = endsAtMs + Math.max(0, graceDays) * 86_400_000;
  if (nowMs <= graceEndMs && graceDays > 0) {
    const graceDaysLeft = Math.max(1, Math.ceil((graceEndMs - nowMs) / 86_400_000));
    return {
      ...base,
      effectiveStatus: 'grace',
      daysRemaining,
      graceDaysLeft,
      isBlocked: false,
    };
  }

  return {
    ...base,
    effectiveStatus: 'expired',
    daysRemaining,
    graceDaysLeft: 0,
    isBlocked: !company.is_platform_owner && autoBlock,
  };
}

function mapCompanyRow(row: any): Company {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    business_name: row.business_name ?? null,
    rif: row.rif ?? null,
    email: row.email ?? null,
    phone: row.phone ?? null,
    address: row.address ?? null,
    logo_url: row.logo_url ?? null,
    primary_color: row.primary_color || '#3b82f6',
    app_title: row.app_title ?? null,
    footer_text: row.footer_text ?? null,
    status: row.status as CompanyStatus,
    is_platform_owner: Boolean(row.is_platform_owner),
    db_name: row.db_name ?? null,
    db_host: row.db_host ?? null,
    db_port: Number(row.db_port || 5432),
    db_provisioned: Boolean(row.db_provisioned),
    db_provisioned_at: row.db_provisioned_at ? new Date(row.db_provisioned_at).toISOString() : null,
    agent_url: row.agent_url ?? null,
    agent_token: row.agent_token ?? null,
    app_domain: row.app_domain ?? null,
    settings: typeof row.settings === 'object' && row.settings ? row.settings : {},
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

function mapPlanRow(row: any): SubscriptionPlan {
  let features: string[] = [];
  if (Array.isArray(row.features)) {
    features = row.features.map((f: any) => String(f));
  } else if (typeof row.features === 'string') {
    try {
      const parsed = JSON.parse(row.features);
      if (Array.isArray(parsed)) features = parsed.map(String);
    } catch {
      features = [];
    }
  }

  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    description: row.description ?? null,
    price_monthly: Number(row.price_monthly ?? 0),
    price_yearly: Number(row.price_yearly ?? 0),
    currency: String(row.currency || 'USD'),
    max_branches: Number(row.max_branches ?? 1),
    max_users: Number(row.max_users ?? 5),
    grace_days: Number(row.grace_days ?? 5),
    features,
    is_active: Boolean(row.is_active),
    sort_order: Number(row.sort_order ?? 0),
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

function mapPaymentMethodRow(row: any): PaymentMethod {
  return {
    id: String(row.id),
    code: String(row.code),
    label: String(row.label),
    currency: String(row.currency || 'USD'),
    details: typeof row.details === 'object' && row.details ? row.details : {},
    is_active: Boolean(row.is_active),
    sort_order: Number(row.sort_order ?? 0),
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

function mapPaymentReportRow(row: any): PaymentReport {
  return {
    id: String(row.id),
    company_id: String(row.company_id),
    company_name: row.company_name ?? undefined,
    company_code: row.company_code ?? undefined,
    subscription_id: row.subscription_id ? String(row.subscription_id) : null,
    plan_id: row.plan_id ? String(row.plan_id) : null,
    plan_name: row.plan_name ?? null,
    billing_cycle: (row.billing_cycle || 'monthly') as BillingCycle,
    reported_by_user_id: row.reported_by_user_id ? String(row.reported_by_user_id) : null,
    reported_by_email: row.reported_by_email ?? null,
    reported_by_name: row.reported_by_name ?? null,
    payment_method: String(row.payment_method),
    payment_method_id: row.payment_method_id ? String(row.payment_method_id) : null,
    currency: String(row.currency || 'USD'),
    amount: Number(row.amount ?? 0),
    exchange_rate: row.exchange_rate !== null && row.exchange_rate !== undefined ? Number(row.exchange_rate) : null,
    amount_usd: row.amount_usd !== null && row.amount_usd !== undefined ? Number(row.amount_usd) : null,
    reference_number: String(row.reference_number),
    payment_date:
      row.payment_date instanceof Date
        ? row.payment_date.toISOString().slice(0, 10)
        : String(row.payment_date).slice(0, 10),
    receipt_url: row.receipt_url ?? null,
    notes: row.notes ?? null,
    status: row.status as PaymentReportStatus,
    reviewed_by_user_id: row.reviewed_by_user_id ? String(row.reviewed_by_user_id) : null,
    reviewed_by_email: row.reviewed_by_email ?? null,
    reviewed_at: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
    rejection_reason: row.rejection_reason ?? null,
    months_credited: Number(row.months_credited ?? 1),
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

async function getUsageMaps(currentCompanyId?: string | null): Promise<{
  branchesByCompany: Map<string, number>;
  usersByCompany: Map<string, number>;
}> {
  const branchesByCompany = new Map<string, number>();
  const usersByCompany = new Map<string, number>();
  const separateSaas = isSeparateSaasDb();

  try {
    const hasBranchCompanyId = await localColumnExists('branches', 'company_id');
    if (currentCompanyId && (separateSaas || !hasBranchCompanyId)) {
      const bRes = await queryLocalDb(`SELECT COUNT(*)::int AS total FROM branches`);
      branchesByCompany.set(currentCompanyId, Number(bRes.rows[0]?.total ?? 0));
    } else if (hasBranchCompanyId) {
      const bRes = await queryLocalDb(
        `SELECT company_id::text AS cid, COUNT(*)::int AS total FROM branches WHERE company_id IS NOT NULL GROUP BY company_id`
      );
      for (const r of bRes.rows) {
        branchesByCompany.set(r.cid, Number(r.total));
      }
    }
  } catch {
    // Tabla branches aún no creada localmente
  }

  try {
    const hasProfileCompanyId = await localColumnExists('profiles', 'company_id');
    if (currentCompanyId && (separateSaas || !hasProfileCompanyId)) {
      const uRes = await queryLocalDb(`SELECT COUNT(*)::int AS total FROM profiles`);
      usersByCompany.set(currentCompanyId, Number(uRes.rows[0]?.total ?? 0));
    } else if (hasProfileCompanyId) {
      const uRes = await queryLocalDb(
        `SELECT company_id::text AS cid, COUNT(*)::int AS total FROM profiles WHERE company_id IS NOT NULL GROUP BY company_id`
      );
      for (const r of uRes.rows) {
        usersByCompany.set(r.cid, Number(r.total));
      }
    }
  } catch {
    // Tabla profiles aún no creada localmente
  }

  return { branchesByCompany, usersByCompany };
}

export async function listCompaniesWithSubscriptions(
  currentCompanyId?: string | null,
  options?: { inspectDbs?: boolean }
): Promise<CompanyWithSubscription[]> {
  const res = await querySaasDb(
    `SELECT
       c.*,
       s.id AS sub_id,
       s.plan_id AS sub_plan_id,
       s.billing_cycle AS sub_billing_cycle,
       s.status AS sub_status,
       s.starts_at AS sub_starts_at,
       s.ends_at AS sub_ends_at,
       s.grace_days AS sub_grace_days,
       s.auto_block AS sub_auto_block,
       s.custom_price AS sub_custom_price,
       s.notes AS sub_notes,
       s.created_at AS sub_created_at,
       s.updated_at AS sub_updated_at,
       p.code AS plan_code,
       p.name AS plan_name,
       p.max_branches AS plan_max_branches,
       p.max_users AS plan_max_users,
       p.price_monthly AS plan_price_monthly,
       p.price_yearly AS plan_price_yearly,
       p.currency AS plan_currency
     FROM companies c
     LEFT JOIN LATERAL (
       SELECT cs.*
       FROM company_subscriptions cs
       WHERE cs.company_id = c.id
       ORDER BY cs.ends_at DESC, cs.created_at DESC
       LIMIT 1
     ) s ON true
     LEFT JOIN subscription_plans p ON p.id = s.plan_id
     ORDER BY c.is_platform_owner DESC, c.created_at ASC`
  );

  const { branchesByCompany, usersByCompany } = await getUsageMaps(currentCompanyId);
  const mappedCompanies = res.rows.map((row) => mapCompanyRow(row));

  const inspectionResults = options?.inspectDbs
    ? await Promise.allSettled(
        mappedCompanies.map((c) =>
          c.db_name ? inspectClientDatabase(c.db_name, c.db_host, c.db_port) : Promise.resolve(null)
        )
      )
    : [];

  return res.rows.map((row, idx) => {
    const company = mappedCompanies[idx];
    const inspRes = inspectionResults[idx];
    const dbInspection = inspRes?.status === 'fulfilled' ? inspRes.value : null;

    const subscription = row.sub_id
      ? {
          id: String(row.sub_id),
          company_id: company.id,
          plan_id: String(row.sub_plan_id),
          plan_code: row.plan_code ?? undefined,
          plan_name: row.plan_name ?? undefined,
          billing_cycle: row.sub_billing_cycle as BillingCycle,
          status: row.sub_status as SubscriptionStatus,
          starts_at: new Date(row.sub_starts_at).toISOString(),
          ends_at: new Date(row.sub_ends_at).toISOString(),
          grace_days: Number(row.sub_grace_days ?? 5),
          auto_block: Boolean(row.sub_auto_block),
          custom_price:
            row.sub_custom_price !== null && row.sub_custom_price !== undefined
              ? Number(row.sub_custom_price)
              : null,
          notes: row.sub_notes ?? null,
          created_at: new Date(row.sub_created_at).toISOString(),
          updated_at: new Date(row.sub_updated_at).toISOString(),
          max_branches: Number(row.plan_max_branches ?? 0),
          max_users: Number(row.plan_max_users ?? 0),
          plan: {
            id: String(row.sub_plan_id),
            code: row.plan_code,
            name: row.plan_name,
            max_branches: Number(row.plan_max_branches ?? 0),
            max_users: Number(row.plan_max_users ?? 0),
            price_monthly: Number(row.plan_price_monthly ?? 0),
            price_yearly: Number(row.plan_price_yearly ?? 0),
            currency: row.plan_currency ?? 'USD',
          },
        }
      : null;

    const usage = {
      branchesCount: dbInspection?.reachable
        ? dbInspection.branchesCount
        : (branchesByCompany.get(company.id) ?? 0),
      usersCount: dbInspection?.reachable
        ? dbInspection.usersCount
        : (usersByCompany.get(company.id) ?? 0),
    };

    const summary = computeSubscriptionSummary(company, subscription, usage);

    return {
      ...company,
      subscription,
      summary,
      dbInspection,
    };
  });
}

interface CachedSubscriptionBanner {
  summary: SubscriptionSummary | null;
  expiresAt: number;
}

const SUBSCRIPTION_CACHE_TTL_MS = 15_000;
const subscriptionBannerCache = new Map<string, CachedSubscriptionBanner>();

export function invalidateSubscriptionCache(): void {
  subscriptionBannerCache.clear();
}

export async function getCompanyById(
  companyId: string,
  options?: { inspectDbs?: boolean }
): Promise<CompanyWithSubscription | null> {
  const companies = await listCompaniesWithSubscriptions(companyId, options);
  return companies.find((c) => c.id === companyId) ?? null;
}

export async function getSubscriptionBannerForProfile(
  profile: Profile | null | undefined,
  options?: { fresh?: boolean }
): Promise<SubscriptionSummary | null> {
  if (!profile) return null;
  const cacheKey = getTenantCacheKey() || profile.id;
  const now = Date.now();
  if (!options?.fresh) {
    const cached = subscriptionBannerCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.summary;
    }
  }

  try {
    if (!(await saasTableExists('companies'))) return null;
    const companyId = await resolveUserCompanyId(profile);
    if (!companyId) return null;
    const company = await getCompanyById(companyId);
    const summary = company?.summary ?? null;
    subscriptionBannerCache.set(cacheKey, {
      summary,
      expiresAt: Date.now() + SUBSCRIPTION_CACHE_TTL_MS,
    });
    return summary;
  } catch {
    return null;
  }
}

export interface UpsertCompanyInput {
  id?: string | null;
  code: string;
  name: string;
  business_name?: string | null;
  rif?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  logo_url?: string | null;
  primary_color?: string | null;
  app_title?: string | null;
  footer_text?: string | null;
  status?: CompanyStatus;
  is_platform_owner?: boolean;
  db_name?: string | null;
  db_host?: string | null;
  db_port?: number | null;
  agent_url?: string | null;
  agent_token?: string | null;
  app_domain?: string | null;
  plan_id?: string | null;
  billing_cycle?: BillingCycle;
  ends_at?: string | null;
}

export async function createCompany(input: UpsertCompanyInput): Promise<Company> {
  const pool = getSaasPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    if (input.is_platform_owner) {
      await client.query(`UPDATE companies SET is_platform_owner = false WHERE is_platform_owner = true`);
    }

    const safeDbName = sanitizeDbName(input.db_name?.trim() || input.code);

    const res = await client.query(
      `INSERT INTO companies (
        code, name, business_name, rif, email, phone, address, logo_url,
        primary_color, app_title, footer_text, status, is_platform_owner,
        db_name, db_host, db_port, agent_url, agent_token, app_domain
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
      RETURNING *`,
      [
        input.code.trim().toLowerCase(),
        input.name.trim(),
        input.business_name?.trim() || null,
        input.rif?.trim() || null,
        input.email?.trim() || null,
        input.phone?.trim() || null,
        input.address?.trim() || null,
        input.logo_url || null,
        input.primary_color?.trim() || '#3b82f6',
        input.app_title?.trim() || null,
        input.footer_text?.trim() || null,
        input.status || 'active',
        Boolean(input.is_platform_owner),
        safeDbName,
        input.db_host?.trim() || null,
        Number(input.db_port || 5432),
        input.agent_url?.trim() || null,
        input.agent_token?.trim() || null,
        input.app_domain?.trim() || null,
      ]
    );

    const company = mapCompanyRow(res.rows[0]);

    if (input.plan_id) {
      const planRes = await client.query(`SELECT * FROM subscription_plans WHERE id = $1 LIMIT 1`, [
        input.plan_id,
      ]);
      const plan = planRes.rows[0];
      if (plan) {
        const cycle: BillingCycle = input.billing_cycle || 'monthly';
        const defaultDays = cycle === 'yearly' ? 365 : 30;
        const endsAt = input.ends_at
          ? new Date(input.ends_at)
          : new Date(Date.now() + defaultDays * 86_400_000);

        await client.query(
          `INSERT INTO company_subscriptions (
            company_id, plan_id, billing_cycle, status, starts_at, ends_at, grace_days, auto_block, notes
          )
          VALUES ($1, $2, $3, $4, now(), $5, $6, $7, $8)`,
          [
            company.id,
            plan.id,
            cycle,
            company.status === 'trial' ? 'trial' : 'active',
            endsAt.toISOString(),
            Number(plan.grace_days ?? 5),
            !company.is_platform_owner,
            'Suscripción inicial asignada al crear la empresa',
          ]
        );
      }
    }

    await client.query('COMMIT');
    clearTenantResolverCache();
    invalidateSubscriptionCache();
    return company;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function updateCompany(companyId: string, input: UpsertCompanyInput): Promise<Company> {
  const pool = getSaasPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    if (input.is_platform_owner) {
      await client.query(
        `UPDATE companies SET is_platform_owner = false WHERE is_platform_owner = true AND id <> $1`,
        [companyId]
      );
    } else {
      const currentRes = await client.query(
        `SELECT is_platform_owner FROM companies WHERE id = $1 LIMIT 1`,
        [companyId]
      );
      if (currentRes.rows[0]?.is_platform_owner) {
        const otherOwnersRes = await client.query(
          `SELECT COUNT(*)::int AS total FROM companies WHERE is_platform_owner = true AND id <> $1`,
          [companyId]
        );
        if (Number(otherOwnersRes.rows[0]?.total ?? 0) === 0) {
          throw new Error(
            'Debe existir al menos una empresa propietaria de la plataforma. Para transferir la propiedad, marca otra empresa como propietaria.'
          );
        }
      }
    }

    const safeDbName = sanitizeDbName(input.db_name?.trim() || input.code);

    const res = await client.query(
      `UPDATE companies
       SET
         code = $2,
         name = $3,
         business_name = $4,
         rif = $5,
         email = $6,
         phone = $7,
         address = $8,
         logo_url = COALESCE($9, logo_url),
         primary_color = $10,
         app_title = $11,
         footer_text = $12,
         status = $13,
         is_platform_owner = $14,
         db_name = $15,
         db_host = $16,
         db_port = $17,
         agent_url = $18,
         agent_token = $19,
         app_domain = $20,
         updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [
        companyId,
        input.code.trim().toLowerCase(),
        input.name.trim(),
        input.business_name?.trim() || null,
        input.rif?.trim() || null,
        input.email?.trim() || null,
        input.phone?.trim() || null,
        input.address?.trim() || null,
        input.logo_url || null,
        input.primary_color?.trim() || '#3b82f6',
        input.app_title?.trim() || null,
        input.footer_text?.trim() || null,
        input.status || 'active',
        Boolean(input.is_platform_owner),
        safeDbName,
        input.db_host?.trim() || null,
        Number(input.db_port || 5432),
        input.agent_url?.trim() || null,
        input.agent_token?.trim() || null,
        input.app_domain?.trim() || null,
      ]
    );

    if ((res.rowCount ?? 0) === 0) {
      throw new Error('Empresa no encontrada.');
    }

    await client.query('COMMIT');
    clearTenantResolverCache();
    invalidateSubscriptionCache();
    return mapCompanyRow(res.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function setCompanyStatus(companyId: string, status: CompanyStatus): Promise<void> {
  await querySaasDb(
    `UPDATE companies SET status = $2, updated_at = now() WHERE id = $1`,
    [companyId, status]
  );
  clearTenantResolverCache();
  invalidateSubscriptionCache();
}

export async function deleteCompanyRecord(companyId: string): Promise<Company> {
  const existing = await querySaasDb(`SELECT * FROM companies WHERE id = $1 LIMIT 1`, [companyId]);
  if ((existing.rowCount ?? 0) === 0) {
    throw new Error('Empresa no encontrada.');
  }

  const company = mapCompanyRow(existing.rows[0]);
  if (company.is_platform_owner) {
    throw new Error('No se puede eliminar la empresa propietaria de la plataforma.');
  }

  await querySaasDb(`DELETE FROM companies WHERE id = $1`, [companyId]);
  clearTenantResolverCache();
  invalidateSubscriptionCache();
  return company;
}

export async function listPlans(onlyActive = false): Promise<SubscriptionPlan[]> {
  const sql = onlyActive
    ? `SELECT * FROM subscription_plans WHERE is_active = true ORDER BY sort_order ASC, price_monthly ASC`
    : `SELECT * FROM subscription_plans ORDER BY sort_order ASC, price_monthly ASC`;
  const res = await querySaasDb(sql);
  return res.rows.map(mapPlanRow);
}

export interface UpsertPlanInput {
  id?: string | null;
  code: string;
  name: string;
  description?: string | null;
  price_monthly: number;
  price_yearly: number;
  currency?: string;
  max_branches: number;
  max_users: number;
  grace_days: number;
  features?: string[];
  is_active?: boolean;
  sort_order?: number;
}

export async function upsertPlan(input: UpsertPlanInput): Promise<SubscriptionPlan> {
  const featuresJson = JSON.stringify(input.features ?? []);
  if (input.id) {
    const res = await querySaasDb(
      `UPDATE subscription_plans
       SET
         code = $2,
         name = $3,
         description = $4,
         price_monthly = $5,
         price_yearly = $6,
         currency = $7,
         max_branches = $8,
         max_users = $9,
         grace_days = $10,
         features = $11::jsonb,
         is_active = $12,
         sort_order = $13,
         updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [
        input.id,
        input.code.trim().toLowerCase(),
        input.name.trim(),
        input.description?.trim() || null,
        input.price_monthly,
        input.price_yearly,
        input.currency || 'USD',
        input.max_branches,
        input.max_users,
        input.grace_days,
        featuresJson,
        input.is_active ?? true,
        input.sort_order ?? 0,
      ]
    );
    if ((res.rowCount ?? 0) === 0) throw new Error('Plan no encontrado.');
    return mapPlanRow(res.rows[0]);
  }

  const res = await querySaasDb(
    `INSERT INTO subscription_plans (
      code, name, description, price_monthly, price_yearly, currency,
      max_branches, max_users, grace_days, features, is_active, sort_order
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12)
    RETURNING *`,
    [
      input.code.trim().toLowerCase(),
      input.name.trim(),
      input.description?.trim() || null,
      input.price_monthly,
      input.price_yearly,
      input.currency || 'USD',
      input.max_branches,
      input.max_users,
      input.grace_days,
      featuresJson,
      input.is_active ?? true,
      input.sort_order ?? 0,
    ]
  );
  return mapPlanRow(res.rows[0]);
}

export async function togglePlanActive(planId: string, isActive: boolean): Promise<void> {
  await querySaasDb(
    `UPDATE subscription_plans SET is_active = $2, updated_at = now() WHERE id = $1`,
    [planId, isActive]
  );
}

export interface UpsertSubscriptionInput {
  company_id: string;
  plan_id: string;
  billing_cycle: BillingCycle;
  status: SubscriptionStatus;
  starts_at: string;
  ends_at: string;
  grace_days: number;
  auto_block: boolean;
  custom_price?: number | null;
  notes?: string | null;
}

export async function upsertCompanySubscription(input: UpsertSubscriptionInput): Promise<void> {
  const pool = getSaasPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const latest = await client.query(
      `SELECT id FROM company_subscriptions WHERE company_id = $1 ORDER BY ends_at DESC, created_at DESC LIMIT 1`,
      [input.company_id]
    );

    if ((latest.rowCount ?? 0) > 0) {
      await client.query(
        `UPDATE company_subscriptions
         SET
           plan_id = $2,
           billing_cycle = $3,
           status = $4,
           starts_at = $5,
           ends_at = $6,
           grace_days = $7,
           auto_block = $8,
           custom_price = $9,
           notes = $10,
           updated_at = now()
         WHERE id = $1`,
        [
          latest.rows[0].id,
          input.plan_id,
          input.billing_cycle,
          input.status,
          input.starts_at,
          input.ends_at,
          input.grace_days,
          input.auto_block,
          input.custom_price ?? null,
          input.notes?.trim() || null,
        ]
      );
    } else {
      await client.query(
        `INSERT INTO company_subscriptions (
          company_id, plan_id, billing_cycle, status, starts_at, ends_at,
          grace_days, auto_block, custom_price, notes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          input.company_id,
          input.plan_id,
          input.billing_cycle,
          input.status,
          input.starts_at,
          input.ends_at,
          input.grace_days,
          input.auto_block,
          input.custom_price ?? null,
          input.notes?.trim() || null,
        ]
      );
    }

    if (input.status === 'active' || input.status === 'trial') {
      await client.query(
        `UPDATE companies SET status = $2, updated_at = now() WHERE id = $1`,
        [input.company_id, input.status]
      );
    } else if (input.status === 'suspended' || input.status === 'cancelled') {
      await client.query(
        `UPDATE companies SET status = $2, updated_at = now() WHERE id = $1`,
        [input.company_id, input.status]
      );
    }

    await client.query('COMMIT');
    invalidateSubscriptionCache();
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function listPaymentMethods(onlyActive = false): Promise<PaymentMethod[]> {
  const sql = onlyActive
    ? `SELECT * FROM payment_methods WHERE is_active = true ORDER BY sort_order ASC, label ASC`
    : `SELECT * FROM payment_methods ORDER BY sort_order ASC, label ASC`;
  const res = await querySaasDb(sql);
  return res.rows.map(mapPaymentMethodRow);
}

export interface UpsertPaymentMethodInput {
  id?: string | null;
  code: string;
  label: string;
  currency: string;
  details: Record<string, any>;
  is_active?: boolean;
  sort_order?: number;
}

export async function upsertPaymentMethod(input: UpsertPaymentMethodInput): Promise<PaymentMethod> {
  const detailsJson = JSON.stringify(input.details ?? {});
  if (input.id) {
    const res = await querySaasDb(
      `UPDATE payment_methods
       SET
         code = $2,
         label = $3,
         currency = $4,
         details = $5::jsonb,
         is_active = $6,
         sort_order = $7,
         updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [
        input.id,
        input.code.trim().toLowerCase(),
        input.label.trim(),
        input.currency.trim().toUpperCase(),
        detailsJson,
        input.is_active ?? true,
        input.sort_order ?? 0,
      ]
    );
    if ((res.rowCount ?? 0) === 0) throw new Error('Método de pago no encontrado.');
    return mapPaymentMethodRow(res.rows[0]);
  }

  const res = await querySaasDb(
    `INSERT INTO payment_methods (code, label, currency, details, is_active, sort_order)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6)
     RETURNING *`,
    [
      input.code.trim().toLowerCase(),
      input.label.trim(),
      input.currency.trim().toUpperCase(),
      detailsJson,
      input.is_active ?? true,
      input.sort_order ?? 0,
    ]
  );
  return mapPaymentMethodRow(res.rows[0]);
}

export async function deletePaymentMethod(methodId: string): Promise<void> {
  await querySaasDb(`DELETE FROM payment_methods WHERE id = $1`, [methodId]);
}

export async function listPaymentReports(filters?: {
  companyId?: string | null;
  status?: PaymentReportStatus | 'all' | null;
}): Promise<PaymentReport[]> {
  const conditions: string[] = [];
  const params: any[] = [];

  if (filters?.companyId) {
    params.push(filters.companyId);
    conditions.push(`pr.company_id = $${params.length}`);
  }

  if (filters?.status && filters.status !== 'all') {
    params.push(filters.status);
    conditions.push(`pr.status = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await querySaasDb(
    `SELECT
       pr.*,
       c.name AS company_name,
       c.code AS company_code,
       sp.name AS plan_name
     FROM payment_reports pr
     JOIN companies c ON c.id = pr.company_id
     LEFT JOIN subscription_plans sp ON sp.id = pr.plan_id
     ${whereClause}
     ORDER BY
       CASE WHEN pr.status = 'pending' THEN 0 ELSE 1 END,
       pr.created_at DESC`,
    params
  );

  return res.rows.map(mapPaymentReportRow);
}

export interface CreatePaymentReportInput {
  company_id: string;
  subscription_id?: string | null;
  plan_id?: string | null;
  billing_cycle: BillingCycle;
  reported_by_user_id?: string | null;
  reported_by_email?: string | null;
  reported_by_name?: string | null;
  payment_method: string;
  payment_method_id?: string | null;
  currency: string;
  amount: number;
  exchange_rate?: number | null;
  amount_usd?: number | null;
  reference_number: string;
  payment_date: string;
  receipt_url?: string | null;
  notes?: string | null;
  months_credited: number;
}

export async function createPaymentReport(input: CreatePaymentReportInput): Promise<PaymentReport> {
  const res = await querySaasDb(
    `INSERT INTO payment_reports (
      company_id, subscription_id, plan_id, billing_cycle,
      reported_by_user_id, reported_by_email, reported_by_name,
      payment_method, payment_method_id, currency, amount, exchange_rate, amount_usd,
      reference_number, payment_date, receipt_url, notes, months_credited, status
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, 'pending')
    RETURNING *`,
    [
      input.company_id,
      input.subscription_id || null,
      input.plan_id || null,
      input.billing_cycle,
      input.reported_by_user_id || null,
      input.reported_by_email || null,
      input.reported_by_name || null,
      input.payment_method.trim(),
      input.payment_method_id || null,
      input.currency.trim().toUpperCase(),
      input.amount,
      input.exchange_rate ?? null,
      input.amount_usd ?? null,
      input.reference_number.trim(),
      input.payment_date,
      input.receipt_url || null,
      input.notes?.trim() || null,
      Math.max(1, Math.trunc(input.months_credited || 1)),
    ]
  );
  invalidateSubscriptionCache();
  return mapPaymentReportRow(res.rows[0]);
}

export async function approvePaymentReport(
  reportId: string,
  reviewer: { userId: string; email: string | null }
): Promise<{ report: PaymentReport; newEndsAt: string }> {
  const pool = getSaasPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const reportRes = await client.query(
      `SELECT * FROM payment_reports WHERE id = $1 FOR UPDATE`,
      [reportId]
    );

    if ((reportRes.rowCount ?? 0) === 0) {
      throw new Error('Reporte de pago no encontrado.');
    }

    const report = reportRes.rows[0];
    if (report.status !== 'pending') {
      throw new Error('Este reporte ya fue procesado anteriormente.');
    }

    const monthsCredited = Math.max(1, Number(report.months_credited || 1));

    const updatedReportRes = await client.query(
      `UPDATE payment_reports
       SET
         status = 'approved',
         reviewed_by_user_id = $2,
         reviewed_by_email = $3,
         reviewed_at = now(),
         rejection_reason = NULL,
         updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [reportId, reviewer.userId, reviewer.email]
    );

    const subRes = await client.query(
      `SELECT * FROM company_subscriptions WHERE company_id = $1 ORDER BY ends_at DESC, created_at DESC LIMIT 1 FOR UPDATE`,
      [report.company_id]
    );

    let newEndsAtIso: string;

    if ((subRes.rowCount ?? 0) > 0) {
      const currentSub = subRes.rows[0];
      const nextSubRes = await client.query(
        `UPDATE company_subscriptions
         SET
           plan_id = COALESCE($2, plan_id),
           billing_cycle = COALESCE($3, billing_cycle),
           status = 'active',
           ends_at = GREATEST(COALESCE(ends_at, now()), now()) + ($4 || ' months')::interval,
           updated_at = now()
         WHERE id = $1
         RETURNING ends_at`,
        [currentSub.id, report.plan_id, report.billing_cycle, String(monthsCredited)]
      );
      newEndsAtIso = new Date(nextSubRes.rows[0].ends_at).toISOString();
    } else {
      let planId = report.plan_id;
      let graceDays = 5;
      if (!planId) {
        const defaultPlanRes = await client.query(
          `SELECT id, grace_days FROM subscription_plans WHERE is_active = true ORDER BY sort_order ASC LIMIT 1`
        );
        if ((defaultPlanRes.rowCount ?? 0) === 0) {
          throw new Error('No hay planes configurados para activar la suscripción.');
        }
        planId = defaultPlanRes.rows[0].id;
        graceDays = Number(defaultPlanRes.rows[0].grace_days ?? 5);
      } else {
        const planInfo = await client.query(
          `SELECT grace_days FROM subscription_plans WHERE id = $1 LIMIT 1`,
          [planId]
        );
        graceDays = Number(planInfo.rows[0]?.grace_days ?? 5);
      }

      const insertedSub = await client.query(
        `INSERT INTO company_subscriptions (
          company_id, plan_id, billing_cycle, status, starts_at, ends_at, grace_days, auto_block, notes
        )
        VALUES ($1, $2, $3, 'active', now(), now() + ($4 || ' months')::interval, $5, true, $6)
        RETURNING ends_at`,
        [
          report.company_id,
          planId,
          report.billing_cycle || 'monthly',
          String(monthsCredited),
          graceDays,
          `Activada por aprobación de reporte ref. ${report.reference_number}`,
        ]
      );
      newEndsAtIso = new Date(insertedSub.rows[0].ends_at).toISOString();
    }

    await client.query(
      `UPDATE companies SET status = 'active', updated_at = now() WHERE id = $1`,
      [report.company_id]
    );

    await client.query('COMMIT');
    invalidateSubscriptionCache();
    return {
      report: mapPaymentReportRow(updatedReportRes.rows[0]),
      newEndsAt: newEndsAtIso,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function rejectPaymentReport(
  reportId: string,
  reviewer: { userId: string; email: string | null },
  reason: string
): Promise<PaymentReport> {
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('Debes indicar el motivo del rechazo.');
  }

  const res = await querySaasDb(
    `UPDATE payment_reports
     SET
       status = 'rejected',
       reviewed_by_user_id = $2,
       reviewed_by_email = $3,
       reviewed_at = now(),
       rejection_reason = $4,
       updated_at = now()
     WHERE id = $1 AND status = 'pending'
     RETURNING *`,
    [reportId, reviewer.userId, reviewer.email, cleanReason]
  );

  if ((res.rowCount ?? 0) === 0) {
    throw new Error('No se encontró el reporte pendiente para rechazar.');
  }

  invalidateSubscriptionCache();
  return mapPaymentReportRow(res.rows[0]);
}

export async function getPendingReportsCount(): Promise<number> {
  const res = await querySaasDb(`SELECT COUNT(*)::int AS total FROM payment_reports WHERE status = 'pending'`);
  return Number(res.rows[0]?.total ?? 0);
}

export async function getDashboardMetrics() {
  const [companies, reports] = await Promise.all([
    listCompaniesWithSubscriptions(null, { inspectDbs: true }),
    listPaymentReports({ status: 'all' }),
  ]);

  const activeCompanies = companies.filter((c) => c.summary.effectiveStatus === 'active').length;
  const warningCompanies = companies.filter(
    (c) =>
      c.summary.effectiveStatus === 'expiring_soon' ||
      c.summary.effectiveStatus === 'grace' ||
      c.summary.effectiveStatus === 'no_subscription'
  ).length;
  const blockedCompanies = companies.filter(
    (c) =>
      c.summary.effectiveStatus === 'expired' ||
      c.summary.effectiveStatus === 'suspended'
  ).length;

  const pendingReports = reports.filter((r) => r.status === 'pending');
  const approvedTotalUsd = reports
    .filter((r) => r.status === 'approved')
    .reduce((acc, r) => acc + (r.amount_usd ?? (r.currency === 'VES' ? 0 : r.amount)), 0);

  const attentionCompanies = companies
    .filter((c) => c.summary.effectiveStatus !== 'active')
    .slice(0, 8);

  return {
    totalCompanies: companies.length,
    activeCompanies,
    warningCompanies,
    blockedCompanies,
    pendingReportsCount: pendingReports.length,
    approvedTotalUsd,
    attentionCompanies,
    recentPendingReports: pendingReports.slice(0, 6),
  };
}
