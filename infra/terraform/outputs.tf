output "kms_pii_key_id" {
  description = "Cloud KMS CryptoKey ID for PII envelope encryption (set as KMS_KEY_ID in Secret Manager)"
  value       = google_kms_crypto_key.pii_envelope_kek.id
}

output "redis_host" {
  description = "Managed Memorystore Redis private IP host"
  value       = google_redis_instance.fintekpro_redis.host
}

output "redis_port" {
  description = "Managed Memorystore Redis port"
  value       = google_redis_instance.fintekpro_redis.port
}

output "waf_policy_self_link" {
  description = "Cloud Armor WAF Security Policy self-link for attachment to Global HTTPS Load Balancer backend services"
  value       = google_compute_security_policy.fintekpro_waf.self_link
}
