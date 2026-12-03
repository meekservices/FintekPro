#!/usr/bin/env bash
# ==============================================================================
# FintekPro Git History Scrub & Credential Rotation Operator Script
# ==============================================================================
# Removes exposed gcloud credential caches, deploy_temp/, deploy_test/,
# cloud-sql-proxy binary, and root diagnostic dumps from ALL git history.
#
# SAFE BY DEFAULT:
#   - Running without arguments performs a DRY RUN and prints exact steps.
#   - Pass --execute ONLY after coordinating a maintenance freeze with all
#     collaborators, because history rewrite changes commit SHAs and requires
#     `git push --force-with-lease --all` and fresh clones for team members.
#
# CRITICAL:
#   Scrubbing git history alone does NOT revoke exposed tokens/keys.
#   Before/immediately after running --execute, rotate ALL credentials that
#   were ever stored in .gcloud_config/ or gcloud_config/ (user OAuth refresh
#   tokens via `gcloud auth revoke` + `gcloud auth login`, and any SA keys
#   in Google Cloud IAM + Secret Manager + GitHub Actions secrets).
# ==============================================================================

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="dry-run"
if [[ "${1:-}" == "--execute" ]]; then
  MODE="execute"
fi

PURGE_PATHS=(
  ".gcloud_config"
  "gcloud_config"
  "deploy_temp"
  "deploy_test"
  "cloud-sql-proxy"
  "diagnostics_output.txt"
  "ts_errors.txt"
  "tsc_errors.txt"
  "tsc_output.txt"
)

echo "============================================================"
echo "FintekPro Git History Scrub (${MODE})"
echo "Repo: ${REPO_ROOT}"
echo "Paths targeted for full history removal:"
for p in "${PURGE_PATHS[@]}"; do
  echo "  - ${p}"
done
echo "============================================================"

if ! command -v git-filter-repo >/dev/null 2>&1; then
  echo ""
  echo "[!] git-filter-repo is not installed."
  echo "    Install on macOS: brew install git-filter-repo"
  echo "    Or via pipx/pip:  pipx install git-filter-repo"
  if [[ "${MODE}" == "execute" ]]; then
    exit 1
  fi
fi

cd "${REPO_ROOT}"

echo ""
echo "Historical commit count touching sensitive paths:"
git log --all --oneline -- "${PURGE_PATHS[@]}" | wc -l | xargs echo "  Commits referencing targeted paths:"

if [[ "${MODE}" != "execute" ]]; then
  echo ""
  echo "DRY RUN COMPLETE. Nothing was modified."
  echo ""
  echo "Checklist before running: bash scripts/scrub-git-history.sh --execute"
  echo "  1. Ensure no unpushed/uncommitted work or stashes will be stranded:"
  echo "     git status && git stash list"
  echo "  2. Rotate & revoke exposed credentials in Google Cloud / GitHub:"
  echo "     - Revoke old gcloud OAuth tokens: gcloud auth revoke --all"
  echo "     - Re-authenticate interactively: gcloud auth login && gcloud auth application-default login"
  echo "     - In GCP Console -> IAM -> Service Accounts, rotate any JSON keys or WIF bindings"
  echo "       used prior to scrub, and update GitHub Actions secrets if rotated."
  echo "  3. Notify collaborators to freeze pushes during rewrite."
  echo "  4. Run: bash scripts/scrub-git-history.sh --execute"
  echo "  5. Force-push rewritten history to origin after verification:"
  echo "     git push origin --force --all && git push origin --force --tags"
  echo "  6. Instruct all collaborators to re-clone fresh (do NOT merge old branches)."
  exit 0
fi

# Verify clean working tree before destructive history rewrite
if [[ -n "$(git status --porcelain)" ]]; then
  echo "[ERROR] Working tree has uncommitted changes. Commit or stash them before --execute."
  exit 1
fi

BACKUP_TAG="pre-history-scrub-$(date +%Y%m%d-%H%M%S)"
ORIGIN_URL="$(git remote get-url origin || true)"
echo "[1/4] Creating local safety backup ref: refs/tags/${BACKUP_TAG}"
git tag "${BACKUP_TAG}"

FILTER_ARGS=()
for p in "${PURGE_PATHS[@]}"; do
  FILTER_ARGS+=(--path "${p}")
done

echo "[2/4] Running git filter-repo --invert-paths ..."
git filter-repo --force --invert-paths "${FILTER_ARGS[@]}"

if [[ -n "${ORIGIN_URL}" ]] && ! git remote get-url origin >/dev/null 2>&1; then
  echo "[3/4] Restoring origin remote (${ORIGIN_URL})..."
  git remote add origin "${ORIGIN_URL}"
fi

echo "[4/4] Pruning reflogs and packing loose objects..."
git reflog expire --expire=now --all
git gc --prune=now --aggressive

echo ""
echo "History rewrite finished locally. Backup tag created: ${BACKUP_TAG}"
echo "Next manual steps:"
echo "  1. Verify repo integrity: git log --all --oneline -- .gcloud_config gcloud_config (should be empty)"
echo "  2. Run test suite: npm run check && npm test"
echo "  3. Force-push when ready: git push origin --force --all && git push origin --force --tags"
echo "  4. Delete local backup tag once remote verification passes: git tag -d ${BACKUP_TAG}"
