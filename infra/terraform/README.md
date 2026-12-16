# FintekPro GCP Infrastructure as Code (Terraform / OpenTofu)

Codifies institutional production infrastructure for multi-region repeatability:
- **Cloud KMS (`pii-envelope-kek`)**: 90-day automatic key rotation for DEK/KEK PII envelope encryption.
- **Memorystore Redis (`STANDARD_HA`)**: Eliminates "Zero-Redis" degradation so sessions, distributed locks, rate limiters, circuit breakers, and JWT revocations are cluster-safe across Cloud Run pods.
- **Cloud Armor WAF**: OWASP Top 10 (SQLi/XSS/LFI/RCE) blocking + global per-IP DDoS throttling.
- **Cloud Scheduler**: Autonomous nightly trigger for `fintekpro-reconciliation` Cloud Run Job.

## Usage

```bash
cd infra/terraform
terraform init
terraform plan \
  -var="project_id=fintekpro" \
  -var="region=asia-south1" \
  -var="environment=prod" \
  -var="scheduler_service_account=fintekpro-scheduler@fintekpro.iam.gserviceaccount.com"
terraform apply
```

To provision an international regional cell (e.g., EU or UAE data residency), override `-var="region=europe-west4"` or `-var="region=me-central1"` with a dedicated Terraform workspace/state backend.
