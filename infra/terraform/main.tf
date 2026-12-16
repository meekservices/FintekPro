terraform {
  required_version = ">= 1.6.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 5.40"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

# ── 1. Cloud KMS KeyRing & 90-Day Rotating PII Envelope Key ─────────────────
resource "google_kms_key_ring" "fintekpro_keyring" {
  name     = "fintekpro-${var.environment}-keyring"
  location = var.region
}

resource "google_kms_crypto_key" "pii_envelope_kek" {
  name            = "pii-envelope-kek"
  key_ring        = google_kms_key_ring.fintekpro_keyring.id
  rotation_period = "7776000s" # 90 days (SOC 2 / SEBI CSCRF)

  lifecycle {
    prevent_destroy = true
  }
}

# ── 2. Managed Memorystore Redis (Cluster-Safe Sessions, Locks & Rate Limits) ─
resource "google_redis_instance" "fintekpro_redis" {
  name               = "fintekpro-${var.environment}-redis"
  tier               = var.redis_tier
  memory_size_gb     = var.redis_memory_size_gb
  region             = var.region
  redis_version      = "REDIS_7_0"
  auth_enabled       = true
  transit_encryption_mode = "SERVER_AUTHENTICATION"
  authorized_network = var.vpc_network

  maintenance_policy {
    weekly_maintenance_window {
      day = "SUNDAY"
      start_time {
        hours   = 2
        minutes = 0
        seconds = 0
        nanos   = 0
      }
    }
  }
}

# ── 3. Cloud Armor WAF Policy (OWASP Top 10 + Rate Limiting) ─────────────────
resource "google_compute_security_policy" "fintekpro_waf" {
  name        = "fintekpro-${var.environment}-waf"
  description = "Institutional OWASP Top 10 WAF and DDoS rate-limiting policy"

  rule {
    action   = "deny(403)"
    priority = 1000
    match {
      expr {
        expression = "evaluatePreconfiguredExpr('sqli-v33-stable') || evaluatePreconfiguredExpr('xss-v33-stable') || evaluatePreconfiguredExpr('lfi-v33-stable') || evaluatePreconfiguredExpr('rce-v33-stable')"
      }
    }
    description = "Block OWASP SQLi, XSS, LFI, and RCE probes"
  }

  rule {
    action   = "throttle"
    priority = 2000
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key = "IP"
      rate_limit_threshold {
        count        = 600
        interval_sec = 60
      }
    }
    description = "Global per-IP DDoS backstop (600 req/min)"
  }

  rule {
    action   = "allow"
    priority = 2147483647
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
    description = "Default allow"
  }
}

# ── 4. Autonomous Reconciliation Cloud Scheduler Trigger ─────────────────────
resource "google_cloud_scheduler_job" "reconciliation_daily" {
  name             = "fintekpro-${var.environment}-reconciliation-daily"
  description      = "Triggers autonomous daily payment/order/broker reconciliation, corporate actions, and WORM audit integrity verification"
  schedule         = "30 19 * * *" # 01:00 AM IST daily
  time_zone        = "Etc/UTC"
  region           = var.region
  attempt_deadline = "1800s"

  http_target {
    http_method = "POST"
    uri         = "https://${var.region}-run.googleapis.com/apis/run.googleapis.com/v1/namespaces/${var.project_id}/jobs/fintekpro-reconciliation:run"

    oauth_token {
      service_account_email = var.scheduler_service_account
    }
  }
}
