DO $$
BEGIN
    IF current_database() <> 'l2_one_smart_v8_db' THEN
        RAISE EXCEPTION 'Banco nao autorizado para Smart Pedido v8';
    END IF;
END $$;
CREATE TABLE IF NOT EXISTS smart_pedido_auditoria (
    id BIGSERIAL PRIMARY KEY,
    pedido_oficial_id text NOT NULL UNIQUE,
    cliente_id text NOT NULL,
    vendedor_id text NOT NULL,
    industria_id text NOT NULL,
    payload_json jsonb NOT NULL,
    assinatura_hmac text NOT NULL CHECK (assinatura_hmac ~ '^[0-9a-f]{64}$'),
    versao_chave text NOT NULL,
    criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_spa_cliente_pedido ON smart_pedido_auditoria(cliente_id,pedido_oficial_id);
CREATE INDEX IF NOT EXISTS idx_spa_vendedor_data ON smart_pedido_auditoria(vendedor_id,criado_em DESC);
CREATE OR REPLACE FUNCTION smart_v8_bloquear_mutacao() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Auditoria protegida: %', TG_OP USING ERRCODE='55000';
END $$;
DROP TRIGGER IF EXISTS smart_v8_bloquear_linha ON smart_pedido_auditoria;
CREATE TRIGGER smart_v8_bloquear_linha BEFORE UPDATE OR DELETE ON smart_pedido_auditoria FOR EACH ROW EXECUTE FUNCTION smart_v8_bloquear_mutacao();
DROP TRIGGER IF EXISTS smart_v8_bloquear_truncate ON smart_pedido_auditoria;
CREATE TRIGGER smart_v8_bloquear_truncate BEFORE TRUNCATE ON smart_pedido_auditoria FOR EACH STATEMENT EXECUTE FUNCTION smart_v8_bloquear_mutacao();
REVOKE UPDATE, DELETE, TRUNCATE ON smart_pedido_auditoria FROM PUBLIC;
-- A role de runtime separada do proprietario deve receber somente SELECT, INSERT e USAGE na sequence.
