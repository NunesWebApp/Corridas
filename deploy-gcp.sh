#!/usr/bin/env bash
set -euo pipefail

# =============================================================================
# Corridas de Rua — Deploy automatizado para Google Cloud Run + Cloud SQL
# =============================================================================
# Uso básico (recomendado com Google Secret Manager):
#   export PROJECT_ID="meu-projeto-gcp"
#   export REGION="southamerica-east1"
#   export CLOUDSQL_INSTANCE="${PROJECT_ID}:${REGION}:corridas-db"
#   export STRAVA_CLIENT_ID="123456"
#   export VAPID_PUBLIC_KEY="BEl6..."
#   export VAPID_SUBJECT="mailto:contato@seudominio.com"
#   ./deploy-gcp.sh
#
# Segredos esperados no Google Secret Manager (USE_SECRET_MANAGER=true):
#   - DATABASE_URL           (ex: postgresql://user:pass@/corridas?host=/cloudsql/PROJECT:REGION:INSTANCE)
#   - GEMINI_API_KEY
#   - STRAVA_CLIENT_SECRET
#   - STRAVA_VERIFY_TOKEN
#   - VAPID_PRIVATE_KEY
#
# Alternativa sem Secret Manager (ambiente sandbox/dev):
#   Crie um arquivo env.cloudrun.yaml (fora do Git!) e rode:
#   USE_SECRET_MANAGER=false ENV_VARS_FILE=./env.cloudrun.yaml ./deploy-gcp.sh
# =============================================================================

PROJECT_ID="${PROJECT_ID:-}"
REGION="${REGION:-southamerica-east1}"
SERVICE_NAME="${SERVICE_NAME:-corridas-de-rua}"
AR_REPO="${AR_REPO:-corridas-de-rua-repo}"
CLOUDSQL_INSTANCE="${CLOUDSQL_INSTANCE:-}"
USE_SECRET_MANAGER="${USE_SECRET_MANAGER:-true}"
ENV_VARS_FILE="${ENV_VARS_FILE:-}"
MIN_INSTANCES="${MIN_INSTANCES:-0}"
MAX_INSTANCES="${MAX_INSTANCES:-5}"
MEMORY="${MEMORY:-512Mi}"
CPU="${CPU:-1}"
CUSTOM_DOMAIN_URL="${APP_URL:-}"

if [[ -z "$PROJECT_ID" ]]; then
  echo "Erro: defina PROJECT_ID antes de executar (ex: export PROJECT_ID=meu-projeto-gcp)." >&2
  exit 1
fi

if [[ -z "$CLOUDSQL_INSTANCE" ]]; then
  echo "Erro: defina CLOUDSQL_INSTANCE no formato PROJECT_ID:REGION:INSTANCE_NAME." >&2
  exit 1
fi

if ! command -v gcloud >/dev/null 2>&1; then
  echo "Erro: Google Cloud CLI (gcloud) não encontrado. Instale em https://cloud.google.com/sdk/docs/install" >&2
  exit 1
fi

TAG="$(date +%Y%m%d-%H%M%S)"
IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/${AR_REPO}/${SERVICE_NAME}:${TAG}"

echo "==> 1/5 Configurando projeto GCP: ${PROJECT_ID} (região: ${REGION})"
gcloud config set project "$PROJECT_ID" >/dev/null

echo "==> 2/5 Habilitando APIs necessárias do GCP..."
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  sqladmin.googleapis.com \
  secretmanager.googleapis.com

echo "==> 3/5 Garantindo repositório no Artifact Registry (${AR_REPO})..."
if ! gcloud artifacts repositories describe "$AR_REPO" --location="$REGION" >/dev/null 2>&1; then
  gcloud artifacts repositories create "$AR_REPO" \
    --repository-format=docker \
    --location="$REGION" \
    --description="Imagens Docker do aplicativo Corridas de Rua"
fi

echo "==> 4/5 Compilando e publicando imagem via Cloud Build: ${IMAGE_URI}"
gcloud builds submit --tag "$IMAGE_URI" .

echo "==> 5/5 Implantando no Google Cloud Run (${SERVICE_NAME})..."
DEPLOY_ARGS=(
  run deploy "$SERVICE_NAME"
  --image "$IMAGE_URI"
  --region "$REGION"
  --platform managed
  --port 8080
  --allow-unauthenticated
  --add-cloudsql-instances "$CLOUDSQL_INSTANCE"
  --min-instances "$MIN_INSTANCES"
  --max-instances "$MAX_INSTANCES"
  --memory "$MEMORY"
  --cpu "$CPU"
  --timeout 300
)

if [[ "$USE_SECRET_MANAGER" == "true" ]]; then
  ENV_PAIRS=("NODE_ENV=production")
  [[ -n "${STRAVA_CLIENT_ID:-}" ]] && ENV_PAIRS+=("STRAVA_CLIENT_ID=${STRAVA_CLIENT_ID}")
  [[ -n "${VAPID_PUBLIC_KEY:-}" ]] && ENV_PAIRS+=("VAPID_PUBLIC_KEY=${VAPID_PUBLIC_KEY}")
  [[ -n "${VAPID_SUBJECT:-}" ]] && ENV_PAIRS+=("VAPID_SUBJECT=${VAPID_SUBJECT}")
  [[ -n "${CUSTOM_DOMAIN_URL:-}" ]] && ENV_PAIRS+=("APP_URL=${CUSTOM_DOMAIN_URL}")
  [[ -n "${STRAVA_REDIRECT_URI:-}" ]] && ENV_PAIRS+=("STRAVA_REDIRECT_URI=${STRAVA_REDIRECT_URI}")

  JOINED_ENV="$(IFS=,; echo "${ENV_PAIRS[*]}")"
  DEPLOY_ARGS+=(--update-env-vars "$JOINED_ENV")

  # Vincula segredos sensíveis diretamente do Secret Manager
  SECRETS_LIST="DATABASE_URL=DATABASE_URL:latest,GEMINI_API_KEY=GEMINI_API_KEY:latest,STRAVA_CLIENT_SECRET=STRAVA_CLIENT_SECRET:latest,STRAVA_VERIFY_TOKEN=STRAVA_VERIFY_TOKEN:latest,VAPID_PRIVATE_KEY=VAPID_PRIVATE_KEY:latest"
  DEPLOY_ARGS+=(--update-secrets "$SECRETS_LIST")
else
  if [[ -z "$ENV_VARS_FILE" || ! -f "$ENV_VARS_FILE" ]]; then
    echo "Erro: com USE_SECRET_MANAGER=false, informe ENV_VARS_FILE apontando para um YAML válido." >&2
    exit 1
  fi
  DEPLOY_ARGS+=(--env-vars-file "$ENV_VARS_FILE")
fi

gcloud "${DEPLOY_ARGS[@]}"

SERVICE_URL="$(gcloud run services describe "$SERVICE_NAME" --region "$REGION" --format='value(status.url)')"
PUBLIC_BASE_URL="${CUSTOM_DOMAIN_URL:-$SERVICE_URL}"

# Atualiza APP_URL e STRAVA_REDIRECT_URI automaticamente no primeiro deploy caso não tenham sido fixados
if [[ -z "${CUSTOM_DOMAIN_URL:-}" && -z "${STRAVA_REDIRECT_URI:-}" ]]; then
  echo "==> Sincronizando APP_URL e STRAVA_REDIRECT_URI com a URL gerada do Cloud Run..."
  gcloud run services update "$SERVICE_NAME" \
    --region "$REGION" \
    --update-env-vars "APP_URL=${SERVICE_URL},STRAVA_REDIRECT_URI=${SERVICE_URL}/api/strava/callback" \
    >/dev/null
fi

echo ""
echo "============================================================================="
echo "Deploy concluído com sucesso!"
echo "URL do Serviço:          ${SERVICE_URL}"
echo "Health Check:            ${SERVICE_URL}/api/health"
echo "Strava Callback URI:     ${PUBLIC_BASE_URL}/api/strava/callback"
echo "Strava Callback Domain:  ${PUBLIC_BASE_URL#https://}"
echo "============================================================================="
echo ""
echo "Verificando /api/health..."
curl -fsS "${SERVICE_URL}/api/health" && echo ""
