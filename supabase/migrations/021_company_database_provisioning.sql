-- ==============================================================================
-- SYNC2K — MIGRACIÓN 021: APROVISIONAMIENTO DE BD POR CLIENTE (1 BD / EMPRESA)
-- Compatible con: PostgreSQL 14+ (Local / Docker)
-- ==============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'companies') THEN
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS db_name VARCHAR(63);
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS db_host TEXT;
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS db_port INTEGER NOT NULL DEFAULT 5432;
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS db_provisioned BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS db_provisioned_at TIMESTAMPTZ;
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS agent_url TEXT;
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS agent_token TEXT;
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS app_domain TEXT;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_companies_db_name_unique
      ON companies(db_name)
      WHERE db_name IS NOT NULL;
  END IF;
END $$;
