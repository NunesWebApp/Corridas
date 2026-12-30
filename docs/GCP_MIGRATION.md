# Guia de Migração para Google Cloud Platform (GCP)

Arquitetura gerenciada para o aplicativo **Corridas de Rua**:
- **Google Cloud Run**: servidor Node.js/Express + frontend estático Vite/PWA na porta `8080` (escala automática `0 → N`).
- **Google Cloud SQL (PostgreSQL)**: banco gerenciado conectado via Unix Domain Socket (`/cloudsql/PROJECT_ID:REGION:INSTANCE_NAME`).
- **Google Secret Manager**: armazenamento seguro das credenciais sensíveis (`DATABASE_URL`, `GEMINI_API_KEY`, `STRAVA_CLIENT_SECRET`, `STRAVA_VERIFY_TOKEN`, `VAPID_PRIVATE_KEY`).

---

## 1. Criar a instância Cloud SQL (PostgreSQL)

```bash
export PROJECT_ID="SEU_PROJECT_ID"
export REGION="southamerica-east1"
export INSTANCE_NAME="corridas-db"
export DB_NAME="corridas_de_rua"
export DB_USER="corridas_app"

gcloud config set project "$PROJECT_ID"
gcloud services enable sqladmin.googleapis.com secretmanager.googleapis.com

# Instância Sandbox/Dev (db-f1-micro) com PostgreSQL 16
gcloud sql instances create "$INSTANCE_NAME" \
  --database-version=POSTGRES_16 \
  --tier=db-f1-micro \
  --region="$REGION" \
  --storage-type=SSD \
  --storage-size=10GB \
  --availability-type=zonal

# Criar banco e usuário da aplicação (substitua pela senha forte gerada)
gcloud sql databases create "$DB_NAME" --instance="$INSTANCE_NAME"
gcloud sql users create "$DB_USER" \
  --instance="$INSTANCE_NAME" \
  --password="TROQUE_POR_SENHA_FORTE"
```

---

## 2. Cadastrar segredos no Google Secret Manager

```bash
export CLOUDSQL_INSTANCE="${PROJECT_ID}:${REGION}:${INSTANCE_NAME}"

# Crie cada segredo (sem salvar em arquivos no Git)
printf '%s' "postgresql://${DB_USER}:SUA_SENHA@/${DB_NAME}?host=/cloudsql/${CLOUDSQL_INSTANCE}" | \
  gcloud secrets create DATABASE_URL --data-file=-

printf '%s' "SUA_CHAVE_GEMINI" | gcloud secrets create GEMINI_API_KEY --data-file=-
printf '%s' "SEU_STRAVA_CLIENT_SECRET" | gcloud secrets create STRAVA_CLIENT_SECRET --data-file=-
printf '%s' "SEU_STRAVA_VERIFY_TOKEN" | gcloud secrets create STRAVA_VERIFY_TOKEN --data-file=-
printf '%s' "SUA_VAPID_PRIVATE_KEY" | gcloud secrets create VAPID_PRIVATE_KEY --data-file=-

# Conceder permissão de leitura e acesso ao Cloud SQL à conta de serviço padrão do Cloud Run
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
RUN_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${RUN_SA}" \
  --role="roles/secretmanager.secretAccessor"

gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${RUN_SA}" \
  --role="roles/cloudsql.client"
```

---

## 3. Aplicar o schema Drizzle no Cloud SQL

Antes do primeiro deploy (ou sempre que alterar `src/db/schema.ts`), execute:

```bash
chmod +x scripts/migrate-cloudsql.sh
export CLOUDSQL_INSTANCE="${PROJECT_ID}:${REGION}:${INSTANCE_NAME}"
export DB_USER="corridas_app"
export DB_PASSWORD="SUA_SENHA"
export DB_NAME="corridas_de_rua"

./scripts/migrate-cloudsql.sh push
```

> Para migrações versionadas em produção, gere o SQL com `npm run db:generate` e aplique com `./scripts/migrate-cloudsql.sh migrate`.

---

## 4. Executar o deploy para o Cloud Run

```bash
chmod +x deploy-gcp.sh
export PROJECT_ID="SEU_PROJECT_ID"
export REGION="southamerica-east1"
export CLOUDSQL_INSTANCE="${PROJECT_ID}:${REGION}:${INSTANCE_NAME}"
export STRAVA_CLIENT_ID="SEU_STRAVA_CLIENT_ID"
export VAPID_PUBLIC_KEY="SUA_VAPID_PUBLIC_KEY"
export VAPID_SUBJECT="mailto:contato@seudominio.com"

./deploy-gcp.sh
```

---

## 5. Checklist de Pós-Implantação

1. **Strava OAuth 2.0**:
   - Acesse [Strava My API Application](https://www.strava.com/settings/api).
   - Em **Authorization Callback Domain**, informe o domínio gerado pelo Cloud Run (ex: `corridas-de-rua-xxxxx-rj.a.run.app`) ou o seu domínio próprio (sem `https://`).
   - Confirme que `STRAVA_REDIRECT_URI` no Cloud Run aponta para `https://SEU_DOMINIO/api/strava/callback`.
2. **Firebase Authentication (Login Google)**:
   - No Console do Firebase → **Authentication → Settings → Authorized domains**, adicione o domínio do Cloud Run e o seu domínio personalizado.
3. **Validação da API Gemini & Saúde do Serviço**:
   - Teste `GET https://SEU_DOMINIO/api/health` (`{"ok":true,...}`).
   - Gere uma planilha na aba **Run** ou **Trail** para confirmar que a `GEMINI_API_KEY` está ativa (sem fallback offline).
4. **Mapeamento de Domínio Personalizado e DNS**:
   ```bash
   gcloud beta run domain-mappings create \
     --service corridas-de-rua \
     --domain app.seudominio.com \
     --region "$REGION"
   ```
   - Cadastre o registro **CNAME** (`ghs.googlehosted.com.`) — ou registros **A/AAAA** para domínio raiz — no seu provedor de DNS.
   - Após o certificado HTTPS ser provisionado, atualize `APP_URL` e `STRAVA_REDIRECT_URI` no Cloud Run para o domínio personalizado:
     ```bash
     gcloud run services update corridas-de-rua \
       --region "$REGION" \
       --update-env-vars "APP_URL=https://app.seudominio.com,STRAVA_REDIRECT_URI=https://app.seudominio.com/api/strava/callback"
     ```
