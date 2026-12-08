-- ============================================================
-- Sync2K / Profit Web — Migración v2.2
-- Permisos independientes para Módulo de Anticipos en Caja (cash_advances)
-- ============================================================

-- 1. Otorgar permiso cash_advances completo a roles administradores
UPDATE roles
SET permissions = jsonb_set(
  COALESCE(permissions, '{}'::jsonb),
  '{cash_advances}',
  '{"read": true, "create": true, "update": false, "delete": true, "void": true, "others": true}'::jsonb,
  true
)
WHERE name ILIKE '%admin%' OR name ILIKE '%root%';

-- 2. Inicializar la clave cash_advances desactivada en los demás roles que aún no la tengan
UPDATE roles
SET permissions = jsonb_set(
  COALESCE(permissions, '{}'::jsonb),
  '{cash_advances}',
  '{"read": false, "create": false, "update": false, "delete": false, "void": false, "others": false}'::jsonb,
  true
)
WHERE NOT (name ILIKE '%admin%' OR name ILIKE '%root%')
  AND NOT (COALESCE(permissions, '{}'::jsonb) ? 'cash_advances');
