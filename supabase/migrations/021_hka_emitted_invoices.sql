-- ==============================================================================
-- 021_hka_emitted_invoices.sql
-- Tabla de trazabilidad y prevención de duplicados para facturas emitidas en
-- The Factory HKA (SENIAT V2) desde Profit Plus y WispHub.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.hka_emitted_invoices (
    id TEXT PRIMARY KEY,
    profit_doc_num TEXT,
    id_servicio BIGINT,
    periodo TEXT NOT NULL DEFAULT '',
    cliente_nombre TEXT NOT NULL DEFAULT '',
    cliente_cedula TEXT NOT NULL DEFAULT '',
    tipo_identificacion TEXT,
    numero_identificacion TEXT,
    tipo_documento TEXT NOT NULL DEFAULT '01',
    serie TEXT NOT NULL DEFAULT '',
    numero_documento TEXT NOT NULL DEFAULT '',
    numero_control TEXT NOT NULL DEFAULT '',
    rango_asignado TEXT,
    url_consulta TEXT,
    imprenta_digital TEXT,
    monto_usd NUMERIC(18, 4),
    monto_ves NUMERIC(18, 2) NOT NULL DEFAULT 0,
    base_imponible_ves NUMERIC(18, 2) NOT NULL DEFAULT 0,
    iva_ves NUMERIC(18, 2) NOT NULL DEFAULT 0,
    tasa_bcv NUMERIC(18, 6),
    tasa_bcv_fecha TEXT,
    hka_codigo TEXT NOT NULL DEFAULT '',
    hka_mensaje TEXT NOT NULL DEFAULT '',
    hka_fecha_asignacion TEXT,
    hka_hora_asignacion TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by TEXT,
    raw_resultado JSONB
);

CREATE INDEX IF NOT EXISTS idx_hka_emitted_periodo
    ON public.hka_emitted_invoices (periodo, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_hka_emitted_profit_doc
    ON public.hka_emitted_invoices (profit_doc_num, tipo_documento);

CREATE INDEX IF NOT EXISTS idx_hka_emitted_tipo_serie_doc
    ON public.hka_emitted_invoices (tipo_documento, serie, numero_documento);

CREATE INDEX IF NOT EXISTS idx_hka_emitted_control
    ON public.hka_emitted_invoices (numero_control);

CREATE INDEX IF NOT EXISTS idx_hka_emitted_servicio_periodo
    ON public.hka_emitted_invoices (id_servicio, periodo);

CREATE INDEX IF NOT EXISTS idx_hka_emitted_ident_periodo
    ON public.hka_emitted_invoices (numero_identificacion, periodo);

-- Habilitar Row Level Security y acceso total para service_role
ALTER TABLE public.hka_emitted_invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access hka_emitted_invoices" ON public.hka_emitted_invoices;
CREATE POLICY "Service role full access hka_emitted_invoices" ON public.hka_emitted_invoices
    FOR ALL TO service_role USING (true) WITH CHECK (true);

GRANT ALL ON TABLE public.hka_emitted_invoices TO service_role;

NOTIFY pgrst, 'reload schema';

