#!/usr/bin/env bash
set -euo pipefail

# =============================================================================
# Migração de Schema Drizzle para Google Cloud SQL (PostgreSQL)
# =============================================================================
# Opção A — Usando Cloud SQL Auth Proxy (recomendado):
#   export CLOUDSQL_INSTANCE="PROJECT_ID:REGION:INSTANCE_NAME"
#   export DB_USER="postgres"
#   export DB_PASSWORD="SUA_SENHA_FORTE"
#   export DB_NAME="corridas_de_rua"
#   ./scripts/migrate-cloudsql.sh push      # ou: ./scripts/migrate-cloudsql.sh migrate
#
# Opção B — Usando DATABASE_URL já acessível (túnel ativo ou VPC):
#   export DATABASE_URL="postgresql://user:pass@127.0.0.1:5433/corridas_de_rua"
#   ./scripts/migrate-cloudsql.sh push
# =============================================================================

MODE="${1:-push}"
PROXY_PORT="${PROXY_PORT:-5433}"
PROXY_PID=""

cleanup() {
  if [[ -n "$PROXY_PID" ]]; then
    kill "$PROXY_PID" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

if [[ "$MODE" != "push" && "$MODE" != "migrate" ]]; then
  echo "Uso: $0 [push|migrate]" >&2
  exit 1
fi

if [[ -z "${DATABASE_URL:-}" && -z "${SQL_HOST:-}" ]]; then
  if [[ -z "${CLOUDSQL_INSTANCE:-}" || -z "${DB_USER:-}" || -z "${DB_PASSWORD:-}" || -z "${DB_NAME:-}" ]]; then
    echo "Erro: defina DATABASE_URL ou (CLOUDSQL_INSTANCE, DB_USER, DB_PASSWORD, DB_NAME)." >&2
    exit 1
  fi

  if ! command -v cloud-sql-proxy >/dev/null 2>&1; then
    echo "Erro: 'cloud-sql-proxy' não encontrado no PATH." >&2
    echo "Baixe em: https://cloud.google.com/sql/docs/postgres/sql-proxy#install" >&2
    exit 1
  fi

  echo "==> Iniciando Cloud SQL Auth Proxy na porta local ${PROXY_PORT}..."
  cloud-sql-proxy --port "$PROXY_PORT" "$CLOUDSQL_INSTANCE" >/tmp/cloud-sql-proxy.log 2>&1 &
  PROXY_PID=$!

  # Aguarda o proxy abrir a porta local
  for _ in $(seq 1 20); do
    if nc -z 127.0.0.1 "$PROXY_PORT" >/dev/null 2>&1; then
      break
    fi
    sleep 0.5
  done

  export SQL_HOST="127.0.0.1"
  export SQL_PORT="$PROXY_PORT"
  export SQL_DB_NAME="$DB_NAME"
  export SQL_ADMIN_USER="$DB_USER"
  export SQL_ADMIN_PASSWORD="$DB_PASSWORD"
fi

MIGRATIONS_DIR="${MIGRATIONS_DIR:-./drizzle}"

run_idempotent_sql_migrations() {
  if [[ ! -d "$MIGRATIONS_DIR" ]]; then
    echo "Aviso: diretório de migrações '${MIGRATIONS_DIR}' não encontrado; pulando SQL idempotente."
    return 0
  fi

  shopt -s nullglob
  local sql_files=("${MIGRATIONS_DIR}"/*.sql)
  shopt -u nullglob

  if [[ ${#sql_files[@]} -eq 0 ]]; then
    return 0
  fi

  if [[ -f "${MIGRATIONS_DIR}/meta/_journal.json" ]]; then
    echo "==> Executando migrações versionadas Drizzle no Cloud SQL (npm run db:migrate)..."
    npm run db:migrate
  elif command -v psql >/dev/null 2>&1; then
    echo "==> Aplicando arquivos SQL idempotentes (IF NOT EXISTS) via psql..."
    local conn_url="${DATABASE_URL:-}"
    if [[ -z "$conn_url" && -n "${SQL_HOST:-}" ]]; then
      export PGHOST="${SQL_HOST}"
      export PGPORT="${SQL_PORT:-5432}"
      export PGDATABASE="${SQL_DB_NAME}"
      export PGUSER="${SQL_ADMIN_USER:-${SQL_USER:-}}"
      export PGPASSWORD="${SQL_ADMIN_PASSWORD:-${SQL_PASSWORD:-}}"
    fi
    for sql_file in "${sql_files[@]}"; do
      echo "  -> Aplicando ${sql_file}..."
      if [[ -n "$conn_url" ]]; then
        psql "$conn_url" -v ON_ERROR_STOP=1 -f "$sql_file"
      else
        psql -v ON_ERROR_STOP=1 -f "$sql_file"
      fi
    done
  else
    echo "==> Aplicando migrações Drizzle (npm run db:migrate)..."
    npm run db:migrate
  fi
}

if [[ "$MODE" == "push" ]]; then
  echo "==> Aplicando schema Drizzle no Cloud SQL (npm run db:push)..."
  npm run db:push
  echo "==> Garantindo migrações SQL idempotentes (IF NOT EXISTS)..."
  run_idempotent_sql_migrations
else
  run_idempotent_sql_migrations
fi

echo "==> Banco de dados sincronizado com sucesso!"
