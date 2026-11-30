"""Run only in the dedicated Smart Pedido v8 Render service."""
import os
from pathlib import Path

import psycopg
from staging_guard import validate_database_target

EXPECTED_DB = "l2_one_smart_v8_db"
EXPECTED_USER = "l2_one_smart_v8_db_user"
EXPECTED_BRANCH = "feature/smart-pedido-v8-homologacao"

def main():
    if os.getenv("ENVIRONMENT", "").strip().lower() != "homologacao":
        raise RuntimeError("Ambiente nao autorizado")
    if os.getenv("L2_EXPECTED_DATABASE") != EXPECTED_DB:
        raise RuntimeError("Banco esperado incorreto")
    if os.getenv("RENDER_GIT_BRANCH") != EXPECTED_BRANCH:
        raise RuntimeError("Branch nao autorizada")
    flag = os.getenv("SMART_PEDIDO_OFICIAL_ATIVO")
    if flag not in ("false", "true"):
        raise RuntimeError("Flag Smart Pedido inválida")
    if flag == "true":
        from smart_pedido_v8 import enabled
        if not enabled():
            raise RuntimeError("Ativação Smart Pedido exige contrato validado e chave de homologação")
    url = os.environ["DATABASE_URL"]
    validate_database_target(url, EXPECTED_DB)
    with psycopg.connect(url) as con:
        actual = con.execute("SELECT current_database(), current_user").fetchone()
        if actual != (EXPECTED_DB, EXPECTED_USER):
            raise RuntimeError("Identidade do banco nao autorizada")
        con.execute(Path(__file__).with_name("smart_pedido_v8_auditoria.sql").read_text(encoding="utf-8"))
        print("Smart v8: identidade do banco e migracao verificadas")
    print("Smart v8: commit da migracao confirmado")
    if os.getenv("L2_SMART_ACCEPTANCE") == "true":
        from smart_pedido_v8_acceptance import main as run_acceptance
        run_acceptance()

if __name__ == "__main__":
    main()
