-- ==============================================================================
-- 020_physical_inventory.sql
-- Módulo de Toma Física de Inventario (Conteo a ciegas, Sitios, Grupos,
-- Rondas 1/2/3, Foto del sistema ACT/DES y Propuestas de Ubicación Profit)
-- ==============================================================================

-- 1. Jornadas / Sesiones de Inventario (1 jornada = 1 Sucursal + 1 Almacén)
CREATE TABLE IF NOT EXISTS inventory_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_id TEXT NOT NULL,
    branch_name TEXT NOT NULL DEFAULT '',
    co_alma TEXT NOT NULL,
    des_alma TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ronda_1' CHECK (status IN ('abierta', 'ronda_1', 'ronda_2', 'ronda_3', 'cerrada')),
    snapshot_taken_at TIMESTAMPTZ,
    snapshot_count INTEGER NOT NULL DEFAULT 0,
    created_by UUID,
    created_by_name TEXT NOT NULL DEFAULT '',
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inv_sessions_branch_status
    ON inventory_sessions(branch_id, status, created_at DESC);

-- 2. Sitios físicos de conteo (Planta Baja, Primer Piso, Patio, Estantes, etc.)
CREATE TABLE IF NOT EXISTS inventory_sites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
    code TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_inv_sites_session_name UNIQUE (session_id, name)
);

CREATE INDEX IF NOT EXISTS idx_inv_sites_session_order
    ON inventory_sites(session_id, sort_order, name);

-- 3. Grupos de conteo
CREATE TABLE IF NOT EXISTS inventory_groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    is_round3_group BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_inv_groups_session_name UNIQUE (session_id, name)
);

CREATE INDEX IF NOT EXISTS idx_inv_groups_session
    ON inventory_groups(session_id, name);

-- 4. Usuarios asignados a cada grupo (múltiples usuarios simultáneos por grupo)
CREATE TABLE IF NOT EXISTS inventory_group_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
    group_id UUID NOT NULL REFERENCES inventory_groups(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    user_name TEXT NOT NULL DEFAULT '',
    user_email TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_inv_group_member UNIQUE (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_inv_group_members_user
    ON inventory_group_members(session_id, user_id);

-- 5. Asignaciones de Ronda + Sitio -> Grupo
CREATE TABLE IF NOT EXISTS inventory_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
    round_number SMALLINT NOT NULL CHECK (round_number IN (1, 2, 3)),
    site_id UUID NOT NULL REFERENCES inventory_sites(id) ON DELETE CASCADE,
    group_id UUID NOT NULL REFERENCES inventory_groups(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'en_progreso', 'confirmado')),
    confirmed_at TIMESTAMPTZ,
    confirmed_by UUID,
    confirmed_by_name TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_inv_assignment_round_site UNIQUE (session_id, round_number, site_id)
);

CREATE INDEX IF NOT EXISTS idx_inv_assignments_group
    ON inventory_assignments(session_id, group_id, round_number);

-- 6. Registros individuales de conteo (append-only para suma silenciosa multi-usuario y trazabilidad)
CREATE TABLE IF NOT EXISTS inventory_count_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
    assignment_id UUID NOT NULL REFERENCES inventory_assignments(id) ON DELETE CASCADE,
    round_number SMALLINT NOT NULL CHECK (round_number IN (1, 2, 3)),
    site_id UUID NOT NULL REFERENCES inventory_sites(id) ON DELETE CASCADE,
    group_id UUID NOT NULL REFERENCES inventory_groups(id) ON DELETE CASCADE,
    co_art TEXT NOT NULL,
    art_des TEXT NOT NULL DEFAULT '',
    modelo TEXT NOT NULL DEFAULT '',
    ref TEXT NOT NULL DEFAULT '',
    co_uni TEXT NOT NULL DEFAULT 'UND',
    des_uni TEXT NOT NULL DEFAULT 'UND',
    campo7 TEXT NOT NULL DEFAULT '',
    qty NUMERIC(18, 5) NOT NULL CHECK (qty >= 0),
    co_ubicacion_profit TEXT NOT NULL DEFAULT '',
    des_ubicacion_profit TEXT NOT NULL DEFAULT '',
    user_id UUID NOT NULL,
    user_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'borrador' CHECK (status IN ('borrador', 'confirmado')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inv_entries_session_art
    ON inventory_count_entries(session_id, co_art);

CREATE INDEX IF NOT EXISTS idx_inv_entries_session_round_site
    ON inventory_count_entries(session_id, round_number, site_id);

CREATE INDEX IF NOT EXISTS idx_inv_entries_assignment_user
    ON inventory_count_entries(assignment_id, user_id);

-- 7. Foto congelada del sistema Profit Plus (+8,000 artículos, ACT y DES por separado)
CREATE TABLE IF NOT EXISTS inventory_system_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
    co_art TEXT NOT NULL,
    art_des TEXT NOT NULL DEFAULT '',
    modelo TEXT NOT NULL DEFAULT '',
    ref TEXT NOT NULL DEFAULT '',
    co_uni TEXT NOT NULL DEFAULT 'UND',
    des_uni TEXT NOT NULL DEFAULT 'UND',
    co_lin TEXT NOT NULL DEFAULT '',
    lin_des TEXT NOT NULL DEFAULT '',
    co_cat TEXT NOT NULL DEFAULT '',
    cat_des TEXT NOT NULL DEFAULT '',
    campo7 TEXT NOT NULL DEFAULT '',
    stock_act NUMERIC(18, 5) NOT NULL DEFAULT 0,
    stock_des NUMERIC(18, 5) NOT NULL DEFAULT 0,
    co_ubicacion TEXT NOT NULL DEFAULT '',
    co_ubicacion2 TEXT NOT NULL DEFAULT '',
    co_ubicacion3 TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_inv_snapshot_session_art UNIQUE (session_id, co_art)
);

CREATE INDEX IF NOT EXISTS idx_inv_snapshot_session_art
    ON inventory_system_snapshots(session_id, co_art);

-- 8. Cola de artículos con diferencia (C1 != C2) para 3er Conteo Guiado a ciegas
CREATE TABLE IF NOT EXISTS inventory_round3_targets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
    co_art TEXT NOT NULL,
    art_des TEXT NOT NULL DEFAULT '',
    modelo TEXT NOT NULL DEFAULT '',
    ref TEXT NOT NULL DEFAULT '',
    co_uni TEXT NOT NULL DEFAULT 'UND',
    des_uni TEXT NOT NULL DEFAULT 'UND',
    campo7 TEXT NOT NULL DEFAULT '',
    site_id UUID NOT NULL REFERENCES inventory_sites(id) ON DELETE CASCADE,
    assignment_id UUID REFERENCES inventory_assignments(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'contado')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_inv_r3_target UNIQUE (session_id, co_art, site_id)
);

CREATE INDEX IF NOT EXISTS idx_inv_r3_session_site
    ON inventory_round3_targets(session_id, site_id, status);

-- ── Habilitar RLS y políticas de servicio ─────────────────────────────────────
ALTER TABLE inventory_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_count_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_system_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_round3_targets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access inventory_sessions" ON inventory_sessions;
CREATE POLICY "Service role full access inventory_sessions" ON inventory_sessions
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access inventory_sites" ON inventory_sites;
CREATE POLICY "Service role full access inventory_sites" ON inventory_sites
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access inventory_groups" ON inventory_groups;
CREATE POLICY "Service role full access inventory_groups" ON inventory_groups
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access inventory_group_members" ON inventory_group_members;
CREATE POLICY "Service role full access inventory_group_members" ON inventory_group_members
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access inventory_assignments" ON inventory_assignments;
CREATE POLICY "Service role full access inventory_assignments" ON inventory_assignments
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access inventory_count_entries" ON inventory_count_entries;
CREATE POLICY "Service role full access inventory_count_entries" ON inventory_count_entries
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access inventory_system_snapshots" ON inventory_system_snapshots;
CREATE POLICY "Service role full access inventory_system_snapshots" ON inventory_system_snapshots
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access inventory_round3_targets" ON inventory_round3_targets;
CREATE POLICY "Service role full access inventory_round3_targets" ON inventory_round3_targets
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ── Permisos independientes en tabla roles ────────────────────────────────────
-- A. Conteo físico a ciegas (inv_physical_count)
UPDATE roles
SET permissions = jsonb_set(
    COALESCE(permissions, '{}'::jsonb),
    '{inv_physical_count}',
    '{"read": true, "create": true, "update": true, "delete": true, "others": false}'::jsonb,
    true
)
WHERE name ILIKE '%admin%' OR name ILIKE '%root%' OR name ILIKE '%almac%' OR name ILIKE '%invent%';

UPDATE roles
SET permissions = jsonb_set(
    COALESCE(permissions, '{}'::jsonb),
    '{inv_physical_count}',
    '{"read": false, "create": false, "update": false, "delete": false, "others": false}'::jsonb,
    true
)
WHERE NOT (name ILIKE '%admin%' OR name ILIKE '%root%' OR name ILIKE '%almac%' OR name ILIKE '%invent%')
  AND NOT (COALESCE(permissions, '{}'::jsonb) ? 'inv_physical_count');

-- B. Administración, conciliación, reportes y aprobación Profit (inv_physical_admin)
UPDATE roles
SET permissions = jsonb_set(
    COALESCE(permissions, '{}'::jsonb),
    '{inv_physical_admin}',
    '{"read": true, "create": true, "update": true, "delete": true, "others": true, "authorize": true}'::jsonb,
    true
)
WHERE name ILIKE '%admin%' OR name ILIKE '%root%';

UPDATE roles
SET permissions = jsonb_set(
    COALESCE(permissions, '{}'::jsonb),
    '{inv_physical_admin}',
    '{"read": false, "create": false, "update": false, "delete": false, "others": false, "authorize": false}'::jsonb,
    true
)
WHERE NOT (name ILIKE '%admin%' OR name ILIKE '%root%')
  AND NOT (COALESCE(permissions, '{}'::jsonb) ? 'inv_physical_admin');

-- ── Permisos explícitos y recarga del schema cache de PostgREST ───────────────
GRANT ALL ON TABLE
    inventory_sessions,
    inventory_sites,
    inventory_groups,
    inventory_group_members,
    inventory_assignments,
    inventory_count_entries,
    inventory_system_snapshots,
    inventory_round3_targets
TO service_role;

NOTIFY pgrst, 'reload schema';

