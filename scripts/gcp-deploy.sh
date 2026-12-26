#!/bin/bash
# GCP Deployment Helper for FintekPro
# ─────────────────────────────────────────────────────────────────────────────
# IMPORTANT: This script always deploys from the FintekPro SOURCE repository
# root (the directory that contains this scripts/ folder), regardless of where
# you invoke it from. This eliminates the "stale deploy directory" risk where
# FintekPro_Deploy/ was out of sync with FintekPro/.
# ─────────────────────────────────────────────────────────────────────────────
set -eo pipefail

# Force Python 3.12 for gcloud — Python 3.13 (brew default on macOS) has a
# known gzip.close() crash when compressing large archives (OSError: unexpected
# end of data). gcloud SDK 566+ requires Python ≥3.10; 3.12 is the sweet spot.
# Install once with: brew install python@3.12
if [ -x "/opt/homebrew/bin/python3.12" ]; then
  export CLOUDSDK_PYTHON="/opt/homebrew/bin/python3.12"
elif [ -x "/usr/local/bin/python3.12" ]; then
  export CLOUDSDK_PYTHON="/usr/local/bin/python3.12"
fi

# Resolve the project root (parent of the scripts/ directory)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "📂 Deploying from source: $PROJECT_ROOT"
cd "$PROJECT_ROOT"

# Configuration
PROJECT_ID="fintekpro"
REGION="asia-south1"
SERVICE_NAME="fintekpro-app"
REPO_NAME="fintekpro-repo"

echo "🚀 Starting FintekPro GCP Deployment Process"

# ── Pre-Flight Dirty-Tree Guard (runs BEFORE Cloud Build / migrations / deploy) ──
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  DIRTY_FILES=$(git diff --name-only; git diff --cached --name-only)
  if [ -n "$DIRTY_FILES" ]; then
    echo ""
    echo "┌─────────────────────────────────────────────────────────────┐"
    echo "│  ⚠️  UNCOMMITTED CHANGES DETECTED — deploy blocked          │"
    echo "└─────────────────────────────────────────────────────────────┘"
    echo ""
    echo "The following files have local changes not yet committed:"
    echo "$DIRTY_FILES" | sed 's/^/  • /'
    echo ""
    if [ "${FORCE_DEPLOY:-0}" = "1" ]; then
      echo "⚠️  FORCE_DEPLOY=1 set — proceeding with uncommitted workspace changes."
    else
      echo "Fix options:"
      echo "  1. Commit all:  git add -A && git commit -m 'chore: commit pending changes'"
      echo "  2. Force-skip:  FORCE_DEPLOY=1 bash scripts/gcp-deploy.sh"
      echo "  3. Stash:       git stash && bash scripts/gcp-deploy.sh"
      echo ""
      echo "❌ Aborting deploy BEFORE mutating Cloud Build or Cloud Run."
      exit 1
    fi
  fi
fi

# ── Quality Gate (must pass before Cloud Build) ────────────────────────────
echo ""
echo "🔒 Running pre-deploy quality gate..."
if ! bash "$SCRIPT_DIR/pre-commit-check.sh"; then
  echo ""
  echo "❌ Deploy BLOCKED — quality gate failed."
  echo "   Fix all errors above, then re-run the deploy script."
  echo "   Emergency bypass: SKIP_PRECOMMIT=1 bash scripts/gcp-deploy.sh"
  exit 1
fi
echo ""

# 1. Ensure gcloud is configured
echo "📝 Checking GCP configuration..."

# 2. Build and Push using Cloud Build (Server-side build, no local Docker needed)
echo "🏗️  Building and pushing image to Artifact Registry..."
IMAGE_URL="$REGION-docker.pkg.dev/$PROJECT_ID/$REPO_NAME/$SERVICE_NAME:latest"

# ── Build strategy: platform-aware ──────────────────────────────────────────
# macOS ARM (Apple Silicon): gcloud builds submit crashes with
#   OSError: unexpected end of data (Python tarfile bug on live filesystems)
# Fix: use cloudbuild-github.yaml — clones from GitHub on the remote build
#   server so no local files are read. Requires the commit to be pushed first.
# Linux/CI: standard builds submit works fine.
_ARCH="$(uname -m)"
_OS="$(uname -s)"
_SCRIPT_DIR="$SCRIPT_DIR"
_REPO_ROOT="$PROJECT_ROOT"
_CB_GITHUB="${_REPO_ROOT}/cloudbuild-github.yaml"

if [[ "$_OS" == "Darwin" && "$_ARCH" == "arm64" ]]; then
  echo "🍎 macOS ARM detected — using GitHub-clone Cloud Build (avoids tarfile OSError)"
  if [[ ! -f "$_CB_GITHUB" ]]; then
    echo "❌ cloudbuild-github.yaml not found at ${_CB_GITHUB}" && exit 1
  fi

  # ── MANDATORY: push to GitHub BEFORE Cloud Build ─────────────────────────
  # Cloud Build clones from GitHub (not local files). If local commits are not
  # pushed first, Cloud Build builds a stale commit → container crash at runtime.
  CURRENT_BRANCH_PRE="$(git rev-parse --abbrev-ref HEAD)"
  HAS_ORIGIN_PRE="$(git remote | grep -c '^origin$' || true)"
  if [[ "$HAS_ORIGIN_PRE" -gt 0 ]]; then
    LOCAL_SHA="$(git rev-parse HEAD)"
    REMOTE_SHA="$(git ls-remote origin "refs/heads/${CURRENT_BRANCH_PRE}" 2>/dev/null | awk '{print $1}')"
    if [[ "$LOCAL_SHA" != "$REMOTE_SHA" ]]; then
      echo ""
      echo "📤 Pushing ${CURRENT_BRANCH_PRE} → origin before Cloud Build..."
      echo "   (GitHub-clone builds require all commits to be pushed first)"
      if ! git push --no-verify origin "${CURRENT_BRANCH_PRE}" 2>&1; then
        echo ""
        echo "❌ git push failed — cannot deploy. Fix push errors and retry."
        exit 1
      fi
      echo "✅ GitHub sync complete — Cloud Build will clone the correct HEAD."
    else
      echo "✅ GitHub already up to date — Cloud Build will clone correct HEAD."
    fi
  fi

  gcloud builds submit \
    --config="${_CB_GITHUB}" \
    --project="${PROJECT_ID}" \
    --no-source \
    --timeout=30m
else
  # Linux / CI: standard local-source build
  gcloud builds submit --tag "${IMAGE_URL}" --timeout=30m .
fi


# 3. Deploy to Cloud Run
# ─── Secret Discovery (Single Batch Call instead of 22+ serial describes) ──
EXISTING_SECRETS=$(gcloud secrets list --project="$PROJECT_ID" --format="value(name)" 2>/dev/null || true)
has_secret() {
  printf '%s\n' "$EXISTING_SECRETS" | grep -qx "$1"
}

# ─── Redis & VPC Configuration ─────────────────────────────────────────────
# Automatically detects if REDIS_URL secret exists in Secret Manager:
# - If REDIS_URL exists: wires it into Cloud Run secrets.
# - If a VPC connector exists (e.g. fintekpro-vpc-connector for Memorystore): attaches it.
# - If REDIS_URL does not exist: continues smoothly in Zero-Redis PostgreSQL mode.
# ─────────────────────────────────────────────────────────────────────────────
REDIS_SECRET_FLAG=""
if has_secret "REDIS_URL"; then
  echo "✅ REDIS_URL secret detected in Secret Manager — wiring into Cloud Run"
  REDIS_SECRET_FLAG="REDIS_URL=REDIS_URL:latest,"
else
  echo "ℹ️  REDIS_URL secret not found — operating in Zero-Redis PostgreSQL mode"
fi

# ─── VPC & Cloud NAT Configuration (Static Outbound IP 8.231.118.86) ────────
VPC_CONNECTOR_FLAG="--clear-vpc-connector --vpc-egress=private-ranges-only"
if gcloud compute networks vpc-access connectors describe fintekpro-vpc-connector --region="$REGION" --project="$PROJECT_ID" >/dev/null 2>&1; then
  echo "🔗 Attaching VPC connector fintekpro-vpc-connector (Cloud NAT static IP 8.231.118.86)"
  VPC_CONNECTOR_FLAG="--vpc-connector=fintekpro-vpc-connector --vpc-egress=all-traffic"
else
  echo "ℹ️  No VPC connector found — using direct connection"
fi

# ─── LinkedIn OAuth Configuration ──────────────────────────────────────────
LINKEDIN_SECRET_FLAG=""
if has_secret "LINKEDIN_CLIENT_ID" && has_secret "LINKEDIN_CLIENT_SECRET"; then
  echo "✅ LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET detected in Secret Manager — wiring into Cloud Run"
  LINKEDIN_SECRET_FLAG="LINKEDIN_CLIENT_ID=LINKEDIN_CLIENT_ID:latest,LINKEDIN_CLIENT_SECRET=LINKEDIN_CLIENT_SECRET:latest,"
else
  echo "ℹ️  LinkedIn OAuth secrets not found in Secret Manager — skipping LinkedIn Cloud Run mount"
fi

# ─── Angel One SmartAPI (NCDEX Agri-Commodities) ───────────────────────────
ANGEL_SECRET_FLAG=""
if has_secret "ANGEL_API_KEY"; then
  echo "✅ Angel One SmartAPI secrets detected in Secret Manager — wiring into Cloud Run"
  ANGEL_SECRET_FLAG="ANGEL_API_KEY=ANGEL_API_KEY:latest,ANGEL_CLIENT_CODE=ANGEL_CLIENT_CODE:latest,ANGEL_PIN=ANGEL_PIN:latest,ANGEL_TOTP_SECRET=ANGEL_TOTP_SECRET:latest,"
fi

# ─── Additional Free-Tier AI Providers (SambaNova, Mistral, NVIDIA NIM) ────
EXTRA_AI_SECRET_FLAG=""
for AI_SECRET in SAMBANOVA_API_KEY MISTRAL_API_KEY NVIDIA_API_KEY; do
  if has_secret "$AI_SECRET"; then
    echo "✅ $AI_SECRET detected in Secret Manager — wiring into Cloud Run"
    EXTRA_AI_SECRET_FLAG="${EXTRA_AI_SECRET_FLAG}${AI_SECRET}=${AI_SECRET}:latest,"
  fi
done

# ─── Optional Cashfree Product-Scoped Secrets (Secure ID / Environment Overrides) ─
EXTRA_CASHFREE_SECRET_FLAG=""
for CF_SECRET in \
  CASHFREE_PG_ENVIRONMENT \
  CASHFREE_SECUREID_APP_ID \
  CASHFREE_SECUREID_SECRET_KEY \
  CASHFREE_SECUREID_ENVIRONMENT \
  CASHFREE_SUBSCRIPTIONS_APP_ID \
  CASHFREE_SUBSCRIPTIONS_SECRET_KEY; do
  if has_secret "$CF_SECRET"; then
    echo "✅ $CF_SECRET detected in Secret Manager — wiring into Cloud Run"
    EXTRA_CASHFREE_SECRET_FLAG="${EXTRA_CASHFREE_SECRET_FLAG}${CF_SECRET}=${CF_SECRET}:latest,"
  fi
done

# ─── Google Workspace Integration Secrets (Gmail DWD, Drive Vault, Chat, SSO, Calendar) ────
EXTRA_WORKSPACE_SECRET_FLAG=""
for WS_SECRET in \
  GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON \
  GOOGLE_WORKSPACE_DOMAIN \
  GOOGLE_WORKSPACE_SENDER_EMAIL \
  GOOGLE_WORKSPACE_ADMIN_EMAIL \
  GOOGLE_WORKSPACE_SECONDARY_ADMIN_EMAIL \
  GOOGLE_WORKSPACE_SHARED_DRIVE_ID \
  GOOGLE_WORKSPACE_COMPLIANCE_CALENDAR_ID \
  GOOGLE_WORKSPACE_CLIENT_ID \
  GOOGLE_WORKSPACE_CLIENT_SECRET \
  GOOGLE_WORKSPACE_SMTP_RELAY_HOST \
  GOOGLE_CHAT_WEBHOOK_ALERTS \
  GOOGLE_CHAT_WEBHOOK_OPS \
  GOOGLE_CHAT_WEBHOOK_KYC \
  GOOGLE_CHAT_WEBHOOK_APPROVALS \
  GOOGLE_CHAT_WEBHOOK_COMPLIANCE \
  GOOGLE_PUBSUB_VERIFICATION_TOKEN \
  GOOGLE_PUBSUB_OIDC_AUDIENCE \
  META_WHATSAPP_ACCESS_TOKEN \
  META_WHATSAPP_PHONE_NUMBER_ID \
  META_WHATSAPP_APP_SECRET \
  META_WHATSAPP_VERIFY_TOKEN \
  META_WHATSAPP_BUSINESS_NUMBER \
  META_WHATSAPP_OTP_TEMPLATE \
  META_WHATSAPP_TEMPLATE_LANG \
  FAST2SMS_API_KEY \
  FAST2SMS_DLT_SENDER_ID \
  FAST2SMS_DLT_ENTITY_ID \
  FAST2SMS_DLT_OTP_TEMPLATE_ID \
  FAST2SMS_DLT_RESET_OTP_TEMPLATE_ID \
  UPRANK_COUPON_SIGNING_SECRET \
  GURUKUL_PUBLISHER_API_KEY \
  TAXLEGAL_BRIDGE_SIGNING_SECRET; do
  if has_secret "$WS_SECRET"; then
    echo "✅ $WS_SECRET detected in Secret Manager — wiring into Cloud Run"
    EXTRA_WORKSPACE_SECRET_FLAG="${EXTRA_WORKSPACE_SECRET_FLAG}${WS_SECRET}=${WS_SECRET}:latest,"
  fi
done

# ── Pre-Deploy Database Migration Gate (Expand-Contract / Zero-Downtime) ─────
# Executes schema repairs and migrations in a dedicated one-off Cloud Run Job
# BEFORE deploying the new web service revision. This guarantees:
# 1. Zero runtime DDL execution inside the Express server boot.
# 2. No advisory lock contention or 503s across autoscaled web pods.
# 3. Web container cold starts drop from ~15s to <2s.
if [ "${SKIP_PREDEPLOY_MIGRATIONS:-0}" != "1" ]; then
  echo ""
  echo "🛡️  [Pre-Deploy Gate] Updating fintekpro-schema-repairs job with new image..."
  gcloud run jobs update fintekpro-schema-repairs \
      --image=$IMAGE_URL \
      --project=$PROJECT_ID \
      --region=$REGION \
      $VPC_CONNECTOR_FLAG \
      --add-cloudsql-instances=fintekpro:asia-south1:fintekpro-db,fintekpro:asia-south1:fintekpro-db-replica \
      --command="node" \
      --args="dist/startup/schema-repairs-runner.js" \
      --set-secrets="PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest" \
      --quiet

  echo "⏳ [Pre-Deploy Gate] Executing schema migrations job (waiting for completion)..."
  if gcloud run jobs execute fintekpro-schema-repairs --project=$PROJECT_ID --region=$REGION --wait --quiet; then
    echo "✅ [Pre-Deploy Gate] Schema migrations applied successfully!"
  else
    echo "❌ [Pre-Deploy Gate] Pre-deploy schema repair failed — aborting web deploy"
    exit 1
  fi
fi

echo "🚀 Deploying to Cloud Run..."
gcloud run deploy $SERVICE_NAME \
    --image $IMAGE_URL \
    --quiet \
    --platform managed \
    --region $REGION \
    --allow-unauthenticated \
    --port 8080 \
    --memory 4Gi \
    --cpu 2 \
    --timeout 300 \
    --cpu-boost \
    --concurrency 50 \
    --min-instances 1 \
    --max-instances 8 \
    --add-cloudsql-instances=fintekpro:asia-south1:fintekpro-db,fintekpro:asia-south1:fintekpro-db-replica \
    $VPC_CONNECTOR_FLAG \
    --startup-probe=initialDelaySeconds=10,periodSeconds=5,failureThreshold=30,httpGet.port=8080,httpGet.path=/api/ready \
    --liveness-probe=initialDelaySeconds=30,periodSeconds=15,timeoutSeconds=5,failureThreshold=3,httpGet.port=8080,httpGet.path=/api/health \
    --set-env-vars="NODE_ENV=production,NODE_OPTIONS=--max-old-space-size=3072,DEBUG_SUBDOMAIN=false,CUSTOM_DOMAIN=fintekpro.com,RUN_STARTUP_MIGRATIONS=false,RUN_BACKGROUND_SCHEDULERS=false,PRIVATE_OBJECT_DIR=gs://fintekpro-documents/private,ALLOW_TESTER_BYPASS=false,INDIAN_API_BASE_URL=https://analyst.indianapi.in,FINTEKPRO_BENCHMARKS_SHEET_ID=1xzD7NAwDkFZwcuF6ytydbEcE5t5QEre8kQvomcSmHnI" \
    --set-secrets="\
${REDIS_SECRET_FLAG}\
${LINKEDIN_SECRET_FLAG}\
${ANGEL_SECRET_FLAG}\
${EXTRA_AI_SECRET_FLAG}\
${EXTRA_CASHFREE_SECRET_FLAG}\
${EXTRA_WORKSPACE_SECRET_FLAG}\
PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,\
DATABASE_URL=DATABASE_URL:latest,\
READ_DATABASE_URL=READ_DATABASE_URL:latest,\
SESSION_SECRET=SESSION_SECRET:latest,\
FIELD_ENCRYPTION_KEY=FIELD_ENCRYPTION_KEY:latest,\
ENCRYPTION_MASTER_KEY=ENCRYPTION_MASTER_KEY:latest,\
KMS_KEY_ID=KMS_KEY_ID:latest,\
CASHFREE_APP_ID=CASHFREE_APP_ID:latest,\
CASHFREE_SECRET_KEY=CASHFREE_SECRET_KEY:latest,\
CASHFREE_ENVIRONMENT=CASHFREE_ENVIRONMENT:latest,\
CASHFREE_PG_APP_ID=CASHFREE_PG_APP_ID:latest,\
CASHFREE_PG_SECRET_KEY=CASHFREE_PG_SECRET_KEY:latest,\
CASHFREE_PAYOUTS_APP_ID=CASHFREE_PAYOUTS_APP_ID:latest,\
CASHFREE_PAYOUTS_SECRET_KEY=CASHFREE_PAYOUTS_SECRET_KEY:latest,\
PHONEPE_MERCHANT_ID=PHONEPE_MERCHANT_ID:latest,\
PHONEPE_SALT_KEY=PHONEPE_SALT_KEY:latest,\
PHONEPE_SALT_INDEX=PHONEPE_SALT_INDEX:latest,\
OPENAI_API_KEY=OPENAI_API_KEY:latest,\
GEMINI_API_KEY=GEMINI_API_KEY:latest,\
GROQ_API_KEY=GROQ_API_KEY:latest,\
SANDBOX_API_KEY=SANDBOX_API_KEY:latest,\
SANDBOX_API_SECRET=SANDBOX_API_SECRET:latest,\
SANDBOX_BASE_URL=SANDBOX_BASE_URL:latest,\
TRUTHSCREEN_USERNAME=TRUTHSCREEN_USERNAME:latest,\
TRUTHSCREEN_PASSWORD=TRUTHSCREEN_PASSWORD:latest,\
AUTHBRIDGE_API_KEY=AUTHBRIDGE_API_KEY:latest,\
AUTHBRIDGE_CLIENT_ID=AUTHBRIDGE_CLIENT_ID:latest,\
AUTHBRIDGE_CLIENT_SECRET=AUTHBRIDGE_CLIENT_SECRET:latest,\
TWILIO_ACCOUNT_SID=TWILIO_ACCOUNT_SID:latest,\
TWILIO_AUTH_TOKEN=TWILIO_AUTH_TOKEN:latest,\
TWILIO_PHONE_NUMBER=TWILIO_PHONE_NUMBER:latest,\
TWILIO_PRIMARY_PHONE=TWILIO_PRIMARY_PHONE:latest,\
TWILIO_MESSAGING_SERVICE_SID=TWILIO_MESSAGING_SERVICE_SID:latest,\
TWILIO_VERIFY_SERVICE_SID=TWILIO_VERIFY_SERVICE_SID:latest,\
TWILIO_WHATSAPP_NUMBER=TWILIO_WHATSAPP_NUMBER:latest,\
PYTHON_SERVICE_URL=PYTHON_SERVICE_URL:latest,\
PYTHON_SERVICE_SECRET=PYTHON_SERVICE_SECRET:latest,\
FINNHUB_API_KEY=FINNHUB_API_KEY:latest,\
ALPHA_VANTAGE_API_KEY=ALPHA_VANTAGE_API_KEY:latest,\
POLYGON_API_KEY=POLYGON_API_KEY:latest,\
FMP_API_KEY=FMP_API_KEY:latest,\
ZOHO_CLIENT_ID=ZOHO_CLIENT_ID:latest,\
ZOHO_CLIENT_SECRET=ZOHO_CLIENT_SECRET:latest,\
ZOHO_REFRESH_TOKEN=ZOHO_REFRESH_TOKEN:latest,\
ZOHO_WEBHOOK_SECRET=ZOHO_WEBHOOK_SECRET:latest,\
COMPLIANCE_SECRET=COMPLIANCE_SECRET:latest,\
CLOUDFLARE_ACCOUNT_ID=CLOUDFLARE_ACCOUNT_ID:latest,\
CLOUDFLARE_API_KEY=CLOUDFLARE_API_KEY:latest,\
EMAIL_HOST=EMAIL_HOST:latest,\
EMAIL_USER=EMAIL_USER:latest,\
EMAIL_PASS=EMAIL_PASS:latest,\
EMAIL_PORT=EMAIL_PORT:latest,\
EMAIL_FROM=EMAIL_FROM:latest,\
CEREBRAS_API_KEY=CEREBRAS_API_KEY:latest,\
INDIAN_API_KEY=INDIAN_API_KEY:latest,\
DEFAULT_OBJECT_STORAGE_BUCKET_ID=DEFAULT_OBJECT_STORAGE_BUCKET_ID:latest,\
IRIS_USERNAME=IRIS_USERNAME:latest,\
IRIS_PASSWORD=IRIS_PASSWORD:latest,\
IRIS_TENANT_CODE=IRIS_TENANT_CODE:latest,\
ERROR_ALERT_WEBHOOK=ERROR_ALERT_WEBHOOK:latest,\
ZOHO_REDIRECT_URI=ZOHO_REDIRECT_URI:latest,\
ZOHO_DATACENTER=ZOHO_DATACENTER:latest,\
EXPLORIUM_API_KEY=EXPLORIUM_API_KEY:latest,\
EXPLORIUM_PARTNER_ID=EXPLORIUM_PARTNER_ID:latest,\
EXPLORIUM_WEBHOOK_SECRET=EXPLORIUM_WEBHOOK_SECRET:latest,\
PROBE42_API_KEY=PROBE42_API_KEY:latest,\
UPSTOX_ACCESS_TOKEN=UPSTOX_ACCESS_TOKEN:latest,\
UPSTOX_TOKEN_ISSUED_AT=UPSTOX_TOKEN_ISSUED_AT:latest,\
ALPACA_TRADING_API_KEY=ALPACA_TRADING_API_KEY:latest,\
ALPACA_TRADING_SECRET_KEY=ALPACA_TRADING_SECRET_KEY:latest\
"


echo ""
echo "🔀 Migrating traffic to latest revision..."
gcloud run services update-traffic $SERVICE_NAME \
    --to-latest \
    --project=$PROJECT_ID \
    --region=$REGION

echo "✅ Deployment complete!"
gcloud run services describe $SERVICE_NAME --platform managed --region $REGION --format='value(status.url)'

# ── Git Push: keep GitHub in sync with production ──────────────────────────
# gcloud builds submit deploys from a source tarball sent to Cloud Build —
# it does NOT push to GitHub. Without this step, GitHub silently falls behind
# production every time we deploy, causing "unsync code changes" confusion.
#
# Guards:
#   • CI=true  → skip (CI runners push via their own pipeline)
#   • detached HEAD or no origin → skip (unusual local states)
#   • dirty working tree → warn only, still push committed HEAD
if [ "${CI:-false}" = "true" ]; then
  echo ""
  echo "ℹ️  CI environment detected — skipping git push (CI pipeline handles this)"
else
  CURRENT_BRANCH=$(git symbolic-ref --short HEAD 2>/dev/null || echo "")
  HAS_ORIGIN=$(git remote get-url origin 2>/dev/null || echo "")

  if [ -z "$CURRENT_BRANCH" ]; then
    echo ""
    echo "⚠️  Detached HEAD — skipping git push. Run: git push origin main manually."
  elif [ -z "$HAS_ORIGIN" ]; then
    echo ""
    echo "⚠️  No 'origin' remote found — skipping git push."
  else
    echo ""
    echo "🔄 Pushing ${CURRENT_BRANCH} → origin (keeping GitHub in sync with production)..."
    if git push --no-verify origin "$CURRENT_BRANCH" 2>&1; then
      echo "✅ GitHub sync complete — origin/${CURRENT_BRANCH} is up to date."
    else
      echo "⚠️  git push failed (non-fatal). Run: git push origin ${CURRENT_BRANCH} manually."
    fi
  fi
fi

# ── Update ALL Cloud Run Jobs (image + Cloud SQL + secrets) ───────────────────
# All 3 cron jobs need --add-cloudsql-instances so the /cloudsql socket exists.
# Without it, the DB connection silently fails and jobs exit(0) in <500ms.

# Ensure :latest tag is attached to the deployed image so Cloud Run jobs never fail with image not found
DEPLOYED_IMAGE=$(gcloud run services describe $SERVICE_NAME --project=$PROJECT_ID --region=$REGION --format='value(spec.template.spec.containers[0].image)' 2>/dev/null || echo "")
if [ -n "$DEPLOYED_IMAGE" ]; then
  echo "🏷️  Ensuring deployed image is tagged as :latest for Cloud Run jobs..."
  gcloud artifacts docker tags add "$DEPLOYED_IMAGE" "asia-south1-docker.pkg.dev/${PROJECT_ID}/${REPO_NAME}/${SERVICE_NAME}:latest" --quiet 2>/dev/null || true
fi

# Single batch list of existing Cloud Run Jobs (replaces 8 serial describe calls)
EXISTING_JOBS=$(gcloud run jobs list --project="$PROJECT_ID" --region="$REGION" --format="value(metadata.name)" 2>/dev/null || true)
has_job() {
  printf '%s\n' "$EXISTING_JOBS" | grep -qx "$1"
}

JOB_IMAGE="asia-south1-docker.pkg.dev/${PROJECT_ID}/fintekpro-repo/fintekpro-app:latest"
CLOUDSQL_BOTH="fintekpro:asia-south1:fintekpro-db,fintekpro:asia-south1:fintekpro-db-replica"
CLOUDSQL_PRIMARY="fintekpro:asia-south1:fintekpro-db"

# Helper to create or update a Cloud Run Job using the pre-fetched EXISTING_JOBS list
upsert_job() {
  local job_name="$1"
  shift
  if has_job "$job_name"; then
    gcloud run jobs update "$job_name" \
      --image="$JOB_IMAGE" \
      --project="$PROJECT_ID" \
      --region="$REGION" \
      --add-cloudsql-instances="$CLOUDSQL_BOTH" \
      --quiet \
      "$@" >/dev/null
  else
    gcloud run jobs create "$job_name" \
      --image="$JOB_IMAGE" \
      --project="$PROJECT_ID" \
      --region="$REGION" \
      --set-cloudsql-instances="$CLOUDSQL_PRIMARY" \
      --quiet \
      "$@" >/dev/null
  fi
}

echo ""
echo "🔧 Updating all Cloud Run Jobs in parallel..."
JOB_PIDS=()
JOB_NAMES=()

run_job_update_bg() {
  local name="$1"
  shift
  ("$@") &
  JOB_PIDS+=($!)
  JOB_NAMES+=("$name")
}

if [ "${SKIP_PREDEPLOY_MIGRATIONS:-0}" = "1" ]; then
  run_job_update_bg "fintekpro-schema-repairs" upsert_job fintekpro-schema-repairs \
    $VPC_CONNECTOR_FLAG \
    --command="node" \
    --args="dist/startup/schema-repairs-runner.js" \
    --set-secrets="PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest"
fi

run_job_update_bg "fintekpro-compliance" upsert_job fintekpro-compliance \
  --command="node" \
  --args="dist/jobs/compliance.js" \
  --set-secrets="PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,EMAIL_HOST=EMAIL_HOST:latest,EMAIL_USER=EMAIL_USER:latest,EMAIL_PASS=EMAIL_PASS:latest,EMAIL_PORT=EMAIL_PORT:latest,EMAIL_FROM=EMAIL_FROM:latest,TWILIO_ACCOUNT_SID=TWILIO_ACCOUNT_SID:latest,TWILIO_AUTH_TOKEN=TWILIO_AUTH_TOKEN:latest,TWILIO_PHONE_NUMBER=TWILIO_PHONE_NUMBER:latest,COMPLIANCE_SECRET=COMPLIANCE_SECRET:latest"

run_job_update_bg "fintekpro-enrichment" upsert_job fintekpro-enrichment \
  $VPC_CONNECTOR_FLAG \
  --memory=2Gi \
  --cpu=2 \
  --set-env-vars="NODE_OPTIONS=--max-old-space-size=1536,FINTEKPRO_BENCHMARKS_SHEET_ID=1xzD7NAwDkFZwcuF6ytydbEcE5t5QEre8kQvomcSmHnI" \
  --task-timeout=1200 \
  --command="node" \
  --args="dist/jobs/enrichment.js" \
  --set-secrets="${EXTRA_WORKSPACE_SECRET_FLAG}PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,READ_DATABASE_URL=READ_DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest,FMP_API_KEY=FMP_API_KEY:latest,INDIAN_API_KEY=INDIAN_API_KEY:latest,FINNHUB_API_KEY=FINNHUB_API_KEY:latest,ALPHA_VANTAGE_API_KEY=ALPHA_VANTAGE_API_KEY:latest,EMAIL_HOST=EMAIL_HOST:latest,EMAIL_USER=EMAIL_USER:latest,EMAIL_PASS=EMAIL_PASS:latest,EMAIL_PORT=EMAIL_PORT:latest,EMAIL_FROM=EMAIL_FROM:latest,IRIS_USERNAME=IRIS_USERNAME:latest,IRIS_PASSWORD=IRIS_PASSWORD:latest,IRIS_TENANT_CODE=IRIS_TENANT_CODE:latest"

run_job_update_bg "fintekpro-nav-sync" upsert_job fintekpro-nav-sync \
  --command="node" \
  --args="dist/jobs/nav-sync.js" \
  --set-secrets="PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,EMAIL_HOST=EMAIL_HOST:latest,EMAIL_USER=EMAIL_USER:latest,EMAIL_PASS=EMAIL_PASS:latest,EMAIL_PORT=EMAIL_PORT:latest,EMAIL_FROM=EMAIL_FROM:latest"

run_job_update_bg "fintekpro-picks" upsert_job fintekpro-picks \
  $VPC_CONNECTOR_FLAG \
  --memory=4Gi \
  --cpu=2 \
  --set-env-vars="NODE_ENV=production,NODE_OPTIONS=--max-old-space-size=3072,FINTEKPRO_BENCHMARKS_SHEET_ID=1xzD7NAwDkFZwcuF6ytydbEcE5t5QEre8kQvomcSmHnI" \
  --command="node" \
  --args="dist/jobs/picks.js" \
  --set-secrets="${ANGEL_SECRET_FLAG}${EXTRA_AI_SECRET_FLAG}${EXTRA_WORKSPACE_SECRET_FLAG}PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,READ_DATABASE_URL=READ_DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest,PYTHON_SERVICE_URL=PYTHON_SERVICE_URL:latest,PYTHON_SERVICE_SECRET=PYTHON_SERVICE_SECRET:latest,GEMINI_API_KEY=GEMINI_API_KEY:latest,GROQ_API_KEY=GROQ_API_KEY:latest,CEREBRAS_API_KEY=CEREBRAS_API_KEY:latest,CLOUDFLARE_API_KEY=CLOUDFLARE_API_KEY:latest,CLOUDFLARE_ACCOUNT_ID=CLOUDFLARE_ACCOUNT_ID:latest,OPENROUTER_API_KEY=OPENROUTER_API_KEY:latest,OPENAI_API_KEY=OPENAI_API_KEY:latest,INDIAN_API_KEY=INDIAN_API_KEY:latest,UPSTOX_ACCESS_TOKEN=UPSTOX_ACCESS_TOKEN:latest,FMP_API_KEY=FMP_API_KEY:latest,ALPHA_VANTAGE_API_KEY=ALPHA_VANTAGE_API_KEY:latest,POLYGON_API_KEY=POLYGON_API_KEY:latest,FINNHUB_API_KEY=FINNHUB_API_KEY:latest" \
  --max-retries=1 \
  --task-timeout=1200

run_job_update_bg "fintekpro-picks-refresh" upsert_job fintekpro-picks-refresh \
  $VPC_CONNECTOR_FLAG \
  --memory=2Gi \
  --cpu=2 \
  --set-env-vars="NODE_ENV=production,NODE_OPTIONS=--max-old-space-size=1536,FINTEKPRO_BENCHMARKS_SHEET_ID=1xzD7NAwDkFZwcuF6ytydbEcE5t5QEre8kQvomcSmHnI" \
  --command="node" \
  --args="dist/jobs/picks.js,--action=refresh" \
  --set-secrets="${ANGEL_SECRET_FLAG}${EXTRA_WORKSPACE_SECRET_FLAG}PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,READ_DATABASE_URL=READ_DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest,PYTHON_SERVICE_URL=PYTHON_SERVICE_URL:latest,PYTHON_SERVICE_SECRET=PYTHON_SERVICE_SECRET:latest,INDIAN_API_KEY=INDIAN_API_KEY:latest,UPSTOX_ACCESS_TOKEN=UPSTOX_ACCESS_TOKEN:latest,FMP_API_KEY=FMP_API_KEY:latest,ALPHA_VANTAGE_API_KEY=ALPHA_VANTAGE_API_KEY:latest,POLYGON_API_KEY=POLYGON_API_KEY:latest,FINNHUB_API_KEY=FINNHUB_API_KEY:latest" \
  --max-retries=1 \
  --task-timeout=600

run_job_update_bg "fintekpro-picks-squareoff" upsert_job fintekpro-picks-squareoff \
  $VPC_CONNECTOR_FLAG \
  --memory=2Gi \
  --cpu=1 \
  --set-env-vars="NODE_ENV=production,NODE_OPTIONS=--max-old-space-size=1536,FINTEKPRO_BENCHMARKS_SHEET_ID=1xzD7NAwDkFZwcuF6ytydbEcE5t5QEre8kQvomcSmHnI" \
  --command="node" \
  --args="dist/jobs/picks.js,--action=square-off" \
  --set-secrets="${ANGEL_SECRET_FLAG}${EXTRA_WORKSPACE_SECRET_FLAG}PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,READ_DATABASE_URL=READ_DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest,INDIAN_API_KEY=INDIAN_API_KEY:latest,UPSTOX_ACCESS_TOKEN=UPSTOX_ACCESS_TOKEN:latest" \
  --max-retries=1 \
  --task-timeout=300

run_job_update_bg "fintekpro-rebalance" upsert_job fintekpro-rebalance \
  $VPC_CONNECTOR_FLAG \
  --memory=2Gi \
  --cpu=2 \
  --set-env-vars="NODE_ENV=production,NODE_OPTIONS=--max-old-space-size=1536,FINTEKPRO_BENCHMARKS_SHEET_ID=1xzD7NAwDkFZwcuF6ytydbEcE5t5QEre8kQvomcSmHnI" \
  --command="node" \
  --args="dist/jobs/rebalance.js" \
  --set-secrets="${EXTRA_WORKSPACE_SECRET_FLAG}PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,READ_DATABASE_URL=READ_DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest,UPSTOX_ACCESS_TOKEN=UPSTOX_ACCESS_TOKEN:latest,INDIAN_API_KEY=INDIAN_API_KEY:latest,GEMINI_API_KEY=GEMINI_API_KEY:latest,GROQ_API_KEY=GROQ_API_KEY:latest" \
  --max-retries=1 \
  --task-timeout=1200

run_job_update_bg "fintekpro-regulatory-sync" upsert_job fintekpro-regulatory-sync \
  --command="node" \
  --args="dist/jobs/regulatory-sync.js" \
  --set-secrets="PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest"

run_job_update_bg "fintekpro-premarket-watchdog" upsert_job fintekpro-premarket-watchdog \
  $VPC_CONNECTOR_FLAG \
  --memory=2Gi \
  --cpu=1 \
  --set-env-vars="NODE_ENV=production,NODE_OPTIONS=--max-old-space-size=1536,FINTEKPRO_BENCHMARKS_SHEET_ID=1xzD7NAwDkFZwcuF6ytydbEcE5t5QEre8kQvomcSmHnI" \
  --command="node" \
  --args="dist/jobs/premarket-watchdog.js" \
  --set-secrets="${EXTRA_WORKSPACE_SECRET_FLAG}PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,READ_DATABASE_URL=READ_DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest,UPSTOX_ACCESS_TOKEN=UPSTOX_ACCESS_TOKEN:latest,UPSTOX_TOKEN_ISSUED_AT=UPSTOX_TOKEN_ISSUED_AT:latest,SANDBOX_API_KEY=SANDBOX_API_KEY:latest,SANDBOX_API_SECRET=SANDBOX_API_SECRET:latest,INDIAN_API_KEY=INDIAN_API_KEY:latest,FMP_API_KEY=FMP_API_KEY:latest,ALPACA_TRADING_API_KEY=ALPACA_TRADING_API_KEY:latest,ALPACA_TRADING_SECRET_KEY=ALPACA_TRADING_SECRET_KEY:latest" \
  --max-retries=1 \
  --task-timeout=300

run_job_update_bg "fintekpro-market-intel" upsert_job fintekpro-market-intel \
  $VPC_CONNECTOR_FLAG \
  --memory=2Gi \
  --cpu=2 \
  --command="node" \
  --args="dist/jobs/market-intel.js" \
  --set-env-vars="FINTEKPRO_BENCHMARKS_SHEET_ID=1xzD7NAwDkFZwcuF6ytydbEcE5t5QEre8kQvomcSmHnI" \
  --set-secrets="${EXTRA_WORKSPACE_SECRET_FLAG}PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,READ_DATABASE_URL=READ_DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest,GEMINI_API_KEY=GEMINI_API_KEY:latest,INDIAN_API_KEY=INDIAN_API_KEY:latest,FINNHUB_API_KEY=FINNHUB_API_KEY:latest,ALPHA_VANTAGE_API_KEY=ALPHA_VANTAGE_API_KEY:latest" \
  --task-timeout=1200

MAINT_SECRETS="PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest"
if has_secret "ERROR_ALERT_WEBHOOK"; then
  MAINT_SECRETS="${MAINT_SECRETS},ERROR_ALERT_WEBHOOK=ERROR_ALERT_WEBHOOK:latest"
fi
run_job_update_bg "fintekpro-data-maintenance" upsert_job fintekpro-data-maintenance \
  --command="node" \
  --args="dist/jobs/data-maintenance.js" \
  --set-secrets="${MAINT_SECRETS}" \
  --task-timeout=600

run_job_update_bg "fintekpro-reconciliation" upsert_job fintekpro-reconciliation \
  $VPC_CONNECTOR_FLAG \
  --memory=2Gi \
  --cpu=2 \
  --set-env-vars="NODE_ENV=production,NODE_OPTIONS=--max-old-space-size=1536" \
  --command="node" \
  --args="dist/jobs/reconciliation.js" \
  --set-secrets="${EXTRA_WORKSPACE_SECRET_FLAG}PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,READ_DATABASE_URL=READ_DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest,COMPLIANCE_SECRET=COMPLIANCE_SECRET:latest,UPSTOX_ACCESS_TOKEN=UPSTOX_ACCESS_TOKEN:latest,UPSTOX_TOKEN_ISSUED_AT=UPSTOX_TOKEN_ISSUED_AT:latest" \
  --max-retries=2 \
  --task-timeout=1800

run_job_update_bg "fintekpro-prop-algo-paper" upsert_job fintekpro-prop-algo-paper \
  $VPC_CONNECTOR_FLAG \
  --memory=2Gi \
  --cpu=2 \
  --set-env-vars="NODE_ENV=production,NODE_OPTIONS=--max-old-space-size=1536,FINTEKPRO_BENCHMARKS_SHEET_ID=1xzD7NAwDkFZwcuF6ytydbEcE5t5QEre8kQvomcSmHnI" \
  --command="node" \
  --args="dist/jobs/prop-algo-paper.js" \
  --set-secrets="${EXTRA_WORKSPACE_SECRET_FLAG}PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,READ_DATABASE_URL=READ_DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest,INDIAN_API_KEY=INDIAN_API_KEY:latest,UPSTOX_ACCESS_TOKEN=UPSTOX_ACCESS_TOKEN:latest,UPSTOX_TOKEN_ISSUED_AT=UPSTOX_TOKEN_ISSUED_AT:latest,ALPACA_TRADING_API_KEY=ALPACA_TRADING_API_KEY:latest,ALPACA_TRADING_SECRET_KEY=ALPACA_TRADING_SECRET_KEY:latest" \
  --max-retries=1 \
  --task-timeout=600

YT_SECRETS="PRODUCTION_DATABASE_URL=PRODUCTION_DATABASE_URL:latest,DATABASE_URL=DATABASE_URL:latest,REDIS_URL=REDIS_URL:latest"
if has_secret "YOUTUBE_REFRESH_TOKEN"; then
  YT_SECRETS="${YT_SECRETS},YOUTUBE_CLIENT_ID=YOUTUBE_CLIENT_ID:latest,YOUTUBE_CLIENT_SECRET=YOUTUBE_CLIENT_SECRET:latest,YOUTUBE_REFRESH_TOKEN=YOUTUBE_REFRESH_TOKEN:latest"
fi
if has_secret "YOUTUBE_STAGE_QUEUE_JSON"; then
  YT_SECRETS="${YT_SECRETS},YOUTUBE_STAGE_QUEUE_JSON=YOUTUBE_STAGE_QUEUE_JSON:latest"
fi
run_job_update_bg "fintekpro-youtube-publisher" upsert_job fintekpro-youtube-publisher \
  --command="node" \
  --args="dist/jobs/youtube-publisher.js" \
  --memory=2Gi \
  --set-secrets="${YT_SECRETS}" \
  --task-timeout=1800

JOB_FAILURES=0
for i in "${!JOB_PIDS[@]}"; do
  if wait "${JOB_PIDS[$i]}"; then
    echo "  ✅ ${JOB_NAMES[$i]}"
  else
    echo "  ❌ ${JOB_NAMES[$i]} failed to update"
    JOB_FAILURES=$((JOB_FAILURES + 1))
  fi
done
if [ "$JOB_FAILURES" -gt 0 ]; then
  echo "❌ ${JOB_FAILURES} Cloud Run Job(s) failed to update"
  exit 1
fi
echo "✅ All ${#JOB_PIDS[@]} Cloud Run Jobs updated in parallel — next executions will have DB access + latest code."

# ── Ensure Intraday 30-min POTD Refresh Cloud Scheduler trigger exists ────────
INTRADAY_TRIGGER="fintekpro-picks-intraday-refresh-trigger"
INTRADAY_URI="https://run.googleapis.com/v2/projects/${PROJECT_ID}/locations/${REGION}/jobs/fintekpro-picks-refresh:run"
SCHEDULER_SA="124901641600-compute@developer.gserviceaccount.com"
echo ""
echo "⏰ Ensuring Cloud Scheduler trigger ${INTRADAY_TRIGGER} (0,30 10-14 * * 1-5 Asia/Kolkata)..."
if gcloud scheduler jobs describe "$INTRADAY_TRIGGER" --location="$REGION" --project="$PROJECT_ID" >/dev/null 2>&1; then
  gcloud scheduler jobs update http "$INTRADAY_TRIGGER" \
    --location="$REGION" \
    --project="$PROJECT_ID" \
    --schedule="0,30 10-14 * * 1-5" \
    --time-zone="Asia/Kolkata" \
    --uri="$INTRADAY_URI" \
    --http-method=POST \
    --oauth-service-account-email="$SCHEDULER_SA" \
    --oauth-token-scope="https://www.googleapis.com/auth/cloud-platform" \
    --description="Refreshes live POTD prices, trailing stops, and target/stoploss hits every 30 min during NSE session (10:00–14:30 IST)" \
    --quiet >/dev/null && echo "  ✅ ${INTRADAY_TRIGGER} updated"
else
  gcloud scheduler jobs create http "$INTRADAY_TRIGGER" \
    --location="$REGION" \
    --project="$PROJECT_ID" \
    --schedule="0,30 10-14 * * 1-5" \
    --time-zone="Asia/Kolkata" \
    --uri="$INTRADAY_URI" \
    --http-method=POST \
    --oauth-service-account-email="$SCHEDULER_SA" \
    --oauth-token-scope="https://www.googleapis.com/auth/cloud-platform" \
    --description="Refreshes live POTD prices, trailing stops, and target/stoploss hits every 30 min during NSE session (10:00–14:30 IST)" \
    --quiet >/dev/null && echo "  ✅ ${INTRADAY_TRIGGER} created"
fi

# ── Ensure Annual Exchange Holiday Calendar Sync Scheduler trigger exists ───
ANNUAL_HOLIDAY_TRIGGER="fintekpro-annual-holiday-sync-trigger"
ANNUAL_HOLIDAY_URI="https://run.googleapis.com/v2/projects/${PROJECT_ID}/locations/${REGION}/jobs/fintekpro-data-maintenance:run"
echo ""
echo "⏰ Ensuring Cloud Scheduler trigger ${ANNUAL_HOLIDAY_TRIGGER} (0 9 15 12 * Asia/Kolkata)..."
if gcloud scheduler jobs describe "$ANNUAL_HOLIDAY_TRIGGER" --location="$REGION" --project="$PROJECT_ID" >/dev/null 2>&1; then
  gcloud scheduler jobs update http "$ANNUAL_HOLIDAY_TRIGGER" \
    --location="$REGION" \
    --project="$PROJECT_ID" \
    --schedule="0 9 15 12 *" \
    --time-zone="Asia/Kolkata" \
    --uri="$ANNUAL_HOLIDAY_URI" \
    --http-method=POST \
    --oauth-service-account-email="$SCHEDULER_SA" \
    --oauth-token-scope="https://www.googleapis.com/auth/cloud-platform" \
    --description="Annual exchange holiday calendar sync (NSE/BSE/MCX/NYSE/NASDAQ) and next-year readiness audit every Dec 15" \
    --quiet >/dev/null && echo "  ✅ ${ANNUAL_HOLIDAY_TRIGGER} updated"
else
  gcloud scheduler jobs create http "$ANNUAL_HOLIDAY_TRIGGER" \
    --location="$REGION" \
    --project="$PROJECT_ID" \
    --schedule="0 9 15 12 *" \
    --time-zone="Asia/Kolkata" \
    --uri="$ANNUAL_HOLIDAY_URI" \
    --http-method=POST \
    --oauth-service-account-email="$SCHEDULER_SA" \
    --oauth-token-scope="https://www.googleapis.com/auth/cloud-platform" \
    --description="Annual exchange holiday calendar sync (NSE/BSE/MCX/NYSE/NASDAQ) and next-year readiness audit every Dec 15" \
    --quiet >/dev/null && echo "  ✅ ${ANNUAL_HOLIDAY_TRIGGER} created"
fi

# ── Firebase Hosting Deploy (serves the static frontend at partner.fintekpro.com) ──
if [ "${SKIP_FIREBASE:-0}" = "1" ]; then
  echo ""
  echo "⏭️  SKIP_FIREBASE=1 set — skipping local frontend build & Firebase Hosting deploy."
else
  echo ""
  HEAD_SHA="$(git rev-parse HEAD 2>/dev/null || echo "")"
  GCS_FRONTEND_TAR="gs://${PROJECT_ID}_cloudbuild/dist-public/${HEAD_SHA}.tar.gz"
  LOCAL_TAR="/tmp/fintekpro-dist-public-${HEAD_SHA:-latest}.tar.gz"

  if [ -n "$HEAD_SHA" ] && gcloud storage cp "$GCS_FRONTEND_TAR" "$LOCAL_TAR" --project="$PROJECT_ID" >/dev/null 2>&1; then
    echo "⚡ Downloaded Cloud Build frontend bundle for ${HEAD_SHA:0:9} (~2s — skipped 13-min local Vite build!)"
    rm -rf dist/public && mkdir -p dist/public
    tar -xzf "$LOCAL_TAR" -C dist/public
    rm -f "$LOCAL_TAR"
  else
    echo "🔥 Cloud Build frontend tarball not found — building frontend locally (client-only, no sourcemaps)..."
    echo "   (Firebase Hosting serves partner.fintekpro.com — skipping redundant server esbuild & .map generation)"
    if ! NODE_OPTIONS=--max-old-space-size=8192 ./node_modules/.bin/vite build --sourcemap false; then
      echo "❌ Local vite build failed — Firebase deploy aborted"
      exit 1
    fi
  fi
  AGENT_HASH=$(ls dist/public/assets/chunk-agent-*.js 2>/dev/null | head -1 | xargs basename 2>/dev/null || echo "unknown")
  echo "   Frontend bundle: ${AGENT_HASH}"

  echo ""
  echo "🔥 Deploying frontend to Firebase Hosting..."
  echo "   (Firebase Hosting is the CDN that serves partner.fintekpro.com — must stay in sync with Cloud Run)"
  if command -v firebase >/dev/null 2>&1; then
    firebase deploy --only hosting --project fintekpro --non-interactive 2>&1 | tail -8
  else
    npm_config_cache=/tmp/npm-cache-fb npx -y firebase-tools@latest deploy --only hosting --project fintekpro --non-interactive 2>&1 | tail -8
  fi

  echo ""
  echo "✅ Firebase Hosting deploy complete — frontend is now in sync with backend!"
fi

# ── Post-Deploy Cleanup (keep costs low) ───────────────────────────────────
# Artifact Registry: keep only 3 most recent image versions per repo.
# Pricing ~$0.10/GB/month — old images accumulate fast (~447 GB before cleanup).
# This prunes the fintekpro-repo and cloud-run-source-deploy repos safely.
echo ""
echo "🧹 Cleaning up old Docker image versions (keeping 3 latest)..."
for REGISTRY_IMAGE in \
  "asia-south1-docker.pkg.dev/${PROJECT_ID}/${REPO_NAME}/${SERVICE_NAME}" \
  "asia-south1-docker.pkg.dev/${PROJECT_ID}/cloud-run-source-deploy/${SERVICE_NAME}"; do

  OLD_DIGESTS=$(gcloud artifacts docker images list "${REGISTRY_IMAGE}" \
    --include-tags \
    --filter="NOT tags:cache AND NOT tags:latest" \
    --format="get(version)" \
    --sort-by="~UPDATE_TIME" \
    --limit=1000 2>/dev/null | tail -n +4 || true)

  if [ -z "$OLD_DIGESTS" ]; then
    echo "  ✅ ${REGISTRY_IMAGE##*/}: already clean (≤3 versions)"
    continue
  fi

  CLEANED=0
  while IFS= read -r digest; do
    [ -z "$digest" ] && continue
    # Never delete an image if it's currently deployed or matches DEPLOYED_IMAGE
    if [ -n "$DEPLOYED_IMAGE" ] && [[ "$DEPLOYED_IMAGE" == *"$digest"* ]]; then
      continue
    fi
    gcloud artifacts docker images delete \
      "${REGISTRY_IMAGE}@${digest}" \
      --delete-tags --quiet 2>/dev/null && CLEANED=$((CLEANED+1)) || true
  done <<< "$OLD_DIGESTS"
  echo "  ✅ ${REGISTRY_IMAGE##*/}: removed ${CLEANED} old image version(s)"
done

# Re-affirm :latest tag after cleanup so jobs are never left without an image
if [ -n "$DEPLOYED_IMAGE" ]; then
  gcloud artifacts docker tags add "$DEPLOYED_IMAGE" "asia-south1-docker.pkg.dev/${PROJECT_ID}/${REPO_NAME}/${SERVICE_NAME}:latest" --quiet 2>/dev/null || true
fi

# Cloud Run: prune old revisions (keep 5 latest, delete the rest).
# Old revisions don't cost compute but clutter the console and slow gcloud CLI.
echo ""
echo "🧹 Pruning old Cloud Run revisions (keeping 5 latest)..."
REVS_TO_DEL=$(gcloud run revisions list \
  --service=$SERVICE_NAME --region=$REGION \
  --format="value(metadata.name)" \
  --sort-by="~metadata.creationTimestamp" \
  --limit=1000 2>/dev/null | tail -n +6 || true)

PRUNED=0
while IFS= read -r rev; do
  [ -z "$rev" ] && continue
  gcloud run revisions delete "$rev" --region=$REGION --quiet 2>/dev/null \
    && PRUNED=$((PRUNED+1)) || true
done <<< "$REVS_TO_DEL"
echo "  ✅ Removed ${PRUNED} old revision(s) — 5 latest kept"

echo ""
echo "🎉 Deploy + cleanup complete!"
echo ""

# ── Final GitHub sync status reminder ──────────────────────────────────────
if [ "${CI:-false}" != "true" ]; then
  AHEAD=$(git rev-list --count origin/$(git symbolic-ref --short HEAD 2>/dev/null || echo main)..HEAD 2>/dev/null || echo "?")
  if [ "$AHEAD" = "0" ]; then
    echo "✅ GitHub is fully in sync with production (0 commits ahead)."
  elif [ "$AHEAD" = "?" ]; then
    echo "ℹ️  Could not check GitHub sync status."
  else
    echo "⚠️  GitHub is still ${AHEAD} commit(s) behind. Run: git push origin main"
  fi
fi
