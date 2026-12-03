-- ==============================================================================
-- SYNC2K — MIGRACIÓN 020: MULTI-EMPRESA SAAS, PLANES, SUSCRIPCIONES Y PAGOS
-- Compatible con: PostgreSQL 14+ (Local / Docker / On-Premise)
-- 100% idempotente, sin dependencias propietarias de Supabase Cloud
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ==============================================================================
-- 1. TABLA: COMPANIES (Empresas / Tenants SaaS)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS companies (
  id                UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  code              VARCHAR(50)   NOT NULL UNIQUE,
  name              TEXT          NOT NULL,
  business_name     TEXT,
  rif               TEXT,
  email             TEXT,
  phone             TEXT,
  address           TEXT,
  logo_url          TEXT,
  primary_color     TEXT          NOT NULL DEFAULT '#3b82f6',
  app_title         TEXT,
  footer_text       TEXT,
  status            VARCHAR(20)   NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'trial', 'suspended', 'cancelled')),
  is_platform_owner BOOLEAN       NOT NULL DEFAULT false,
  settings          JSONB         NOT NULL DEFAULT '{}'::jsonb,
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_companies_status ON companies(status);
CREATE INDEX IF NOT EXISTS idx_companies_owner ON companies(is_platform_owner);

-- ==============================================================================
-- 2. TABLA: SUBSCRIPTION_PLANS (Planes comerciales configurables)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS subscription_plans (
  id            UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  code          VARCHAR(50)   NOT NULL UNIQUE,
  name          TEXT          NOT NULL,
  description   TEXT,
  price_monthly NUMERIC(12,2) NOT NULL DEFAULT 0,
  price_yearly  NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency      VARCHAR(10)   NOT NULL DEFAULT 'USD',
  max_branches  INTEGER       NOT NULL DEFAULT 1,   -- 0 = ilimitado
  max_users     INTEGER       NOT NULL DEFAULT 5,   -- 0 = ilimitado
  grace_days    INTEGER       NOT NULL DEFAULT 5,
  features      JSONB         NOT NULL DEFAULT '[]'::jsonb,
  is_active     BOOLEAN       NOT NULL DEFAULT true,
  sort_order    INTEGER       NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- ==============================================================================
-- 3. TABLA: COMPANY_SUBSCRIPTIONS (Suscripción vigente e historial por empresa)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS company_subscriptions (
  id             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     UUID          NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  plan_id        UUID          NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
  billing_cycle  VARCHAR(20)   NOT NULL DEFAULT 'monthly'
                 CHECK (billing_cycle IN ('monthly', 'yearly', 'custom')),
  status         VARCHAR(20)   NOT NULL DEFAULT 'active'
                 CHECK (status IN ('active', 'trial', 'past_due', 'suspended', 'cancelled')),
  starts_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
  ends_at        TIMESTAMPTZ   NOT NULL,
  grace_days     INTEGER       NOT NULL DEFAULT 5,
  auto_block     BOOLEAN       NOT NULL DEFAULT true,
  custom_price   NUMERIC(12,2),
  notes          TEXT,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_company_subscriptions_company_ends
  ON company_subscriptions(company_id, ends_at DESC);

-- ==============================================================================
-- 4. TABLA: PAYMENT_METHODS (Cuentas / métodos receptores configurados por plataforma)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS payment_methods (
  id          UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  code        VARCHAR(50)   NOT NULL UNIQUE,
  label       TEXT          NOT NULL,
  currency    VARCHAR(10)   NOT NULL DEFAULT 'USD',
  details     JSONB         NOT NULL DEFAULT '{}'::jsonb,
  is_active   BOOLEAN       NOT NULL DEFAULT true,
  sort_order  INTEGER       NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- ==============================================================================
-- 5. TABLA: PAYMENT_REPORTS (Reportes de pago de suscripción)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS payment_reports (
  id                   UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id           UUID          NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  subscription_id      UUID          REFERENCES company_subscriptions(id) ON DELETE SET NULL,
  plan_id              UUID          REFERENCES subscription_plans(id) ON DELETE SET NULL,
  billing_cycle        VARCHAR(20)   NOT NULL DEFAULT 'monthly'
                       CHECK (billing_cycle IN ('monthly', 'yearly', 'custom')),
  reported_by_user_id  UUID,
  reported_by_email    TEXT,
  reported_by_name     TEXT,
  payment_method       VARCHAR(60)   NOT NULL,
  payment_method_id    UUID          REFERENCES payment_methods(id) ON DELETE SET NULL,
  currency             VARCHAR(10)   NOT NULL DEFAULT 'USD',
  amount               NUMERIC(14,2) NOT NULL,
  exchange_rate        NUMERIC(14,4),
  amount_usd           NUMERIC(14,2),
  reference_number     TEXT          NOT NULL,
  payment_date         DATE          NOT NULL DEFAULT CURRENT_DATE,
  receipt_url          TEXT,
  notes                TEXT,
  status               VARCHAR(20)   NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by_user_id  UUID,
  reviewed_by_email    TEXT,
  reviewed_at          TIMESTAMPTZ,
  rejection_reason     TEXT,
  months_credited      INTEGER       NOT NULL DEFAULT 1,
  created_at           TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_reports_company ON payment_reports(company_id);
CREATE INDEX IF NOT EXISTS idx_payment_reports_status ON payment_reports(status);
CREATE INDEX IF NOT EXISTS idx_payment_reports_created ON payment_reports(created_at DESC);

-- ==============================================================================
-- 6. COLUMNAS MULTI-EMPRESA EN TABLAS CORE (idempotente)
-- ==============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'profiles') THEN
    ALTER TABLE profiles ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES companies(id) ON DELETE SET NULL;
    ALTER TABLE profiles ADD COLUMN IF NOT EXISTS is_superadmin BOOLEAN NOT NULL DEFAULT false;
    CREATE INDEX IF NOT EXISTS idx_profiles_company_id ON profiles(company_id);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'branches') THEN
    ALTER TABLE branches ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES companies(id) ON DELETE SET NULL;
    CREATE INDEX IF NOT EXISTS idx_branches_company_id ON branches(company_id);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'roles') THEN
    ALTER TABLE roles ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES companies(id) ON DELETE SET NULL;
    CREATE INDEX IF NOT EXISTS idx_roles_company_id ON roles(company_id);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'audit_log') THEN
    ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES companies(id) ON DELETE SET NULL;
    CREATE INDEX IF NOT EXISTS idx_audit_log_company_id ON audit_log(company_id);
  END IF;
END $$;

-- ==============================================================================
-- 7. SEEDS IDEMPOTENTES (Planes, Empresa Propietaria y Métodos de Pago)
-- ==============================================================================
INSERT INTO subscription_plans (
  code, name, description, price_monthly, price_yearly, currency,
  max_branches, max_users, grace_days, features, is_active, sort_order
)
VALUES
  (
    'starter',
    'Starter',
    'Ideal para 1 sucursal con operación esencial en Profit Plus.',
    49.00,
    490.00,
    'USD',
    1,
    5,
    5,
    '["1 Sucursal", "Hasta 5 usuarios", "Facturación, Cobros e Inventario", "Soporte estándar"]'::jsonb,
    true,
    1
  ),
  (
    'pro',
    'Profesional',
    'Multi-sucursal con traslados, bancos e integraciones.',
    99.00,
    990.00,
    'USD',
    3,
    20,
    5,
    '["Hasta 3 Sucursales", "Hasta 20 usuarios", "Traslados entre Sedes y Almacenes", "Integraciones HKA / Bancaribe / WispHub"]'::jsonb,
    true,
    2
  ),
  (
    'enterprise',
    'Enterprise',
    'Operación corporativa sin límites de sedes ni usuarios.',
    199.00,
    1990.00,
    'USD',
    0,
    0,
    7,
    '["Sucursales ilimitadas", "Usuarios ilimitados", "Multi-base Profit Plus", "Soporte prioritario"]'::jsonb,
    true,
    3
  )
ON CONFLICT (code) DO NOTHING;

INSERT INTO companies (
  code, name, business_name, status, is_platform_owner, primary_color, app_title
)
VALUES (
  'principal',
  'Empresa Principal',
  'Empresa Propietaria de la Plataforma',
  'active',
  true,
  '#3b82f6',
  'Sync2K | Gestión Inteligente'
)
ON CONFLICT (code) DO NOTHING;

-- Suscripción inicial para la empresa propietaria si aún no posee una
INSERT INTO company_subscriptions (
  company_id, plan_id, billing_cycle, status, starts_at, ends_at, grace_days, auto_block, notes
)
SELECT
  c.id,
  p.id,
  'yearly',
  'active',
  now(),
  now() + INTERVAL '365 days',
  7,
  false,
  'Suscripción inicial automática de la empresa propietaria'
FROM companies c
CROSS JOIN LATERAL (
  SELECT id FROM subscription_plans WHERE code = 'enterprise' LIMIT 1
) p
WHERE c.code = 'principal'
  AND NOT EXISTS (
    SELECT 1 FROM company_subscriptions cs WHERE cs.company_id = c.id
  );

-- Métodos de pago iniciales (solo si la tabla está vacía)
INSERT INTO payment_methods (code, label, currency, details, is_active, sort_order)
SELECT v.code, v.label, v.currency, v.details, v.is_active, v.sort_order
FROM (
  VALUES
    (
      'pago_movil',
      'Pago Móvil (Bs.)',
      'VES',
      '{"bank": "Banco por configurar", "phone": "0414-0000000", "rif": "J-00000000-0", "holder": "Titular por configurar"}'::jsonb,
      true,
      1
    ),
    (
      'transferencia_ves',
      'Transferencia Bancaria (Bs.)',
      'VES',
      '{"bank": "Banco por configurar", "account_number": "0102-0000-00-0000000000", "rif": "J-00000000-0", "holder": "Titular por configurar"}'::jsonb,
      true,
      2
    ),
    (
      'zelle',
      'Zelle (USD)',
      'USD',
      '{"email": "pagos@tuempresa.com", "holder": "Titular por configurar"}'::jsonb,
      true,
      3
    ),
    (
      'binance',
      'Binance Pay (USDT)',
      'USDT',
      '{"pay_id": "000000000", "email": "pagos@tuempresa.com", "network": "TRC20 / Binance Pay"}'::jsonb,
      true,
      4
    )
) AS v(code, label, currency, details, is_active, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM payment_methods);

-- Vincular perfiles/sucursales existentes sin empresa a la empresa principal (si existen esas tablas)
DO $$
DECLARE
  v_owner_id UUID;
BEGIN
  SELECT id INTO v_owner_id FROM companies WHERE is_platform_owner = true ORDER BY created_at ASC LIMIT 1;
  IF v_owner_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'profiles') THEN
      UPDATE profiles SET company_id = v_owner_id WHERE company_id IS NULL;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'branches') THEN
      UPDATE branches SET company_id = v_owner_id WHERE company_id IS NULL;
    END IF;
  END IF;
END $$;
