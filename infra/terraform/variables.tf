variable "project_id" {
  description = "GCP Project ID"
  type        = string
  default     = "fintekpro"
}

variable "region" {
  description = "Primary GCP region (e.g., asia-south1 for India, us-east1 for US, europe-west4 for EU, me-central1 for UAE)"
  type        = string
  default     = "asia-south1"
}

variable "environment" {
  description = "Deployment environment (staging | prod)"
  type        = string
  default     = "prod"
}

variable "vpc_network" {
  description = "VPC network self-link or name for Memorystore Redis and Cloud Run VPC Connector"
  type        = string
  default     = "default"
}

variable "redis_tier" {
  description = "Memorystore Redis tier (BASIC for staging, STANDARD_HA for institutional production)"
  type        = string
  default     = "STANDARD_HA"
}

variable "redis_memory_size_gb" {
  description = "Memorystore Redis memory allocation in GB"
  type        = number
  default     = 2
}

variable "scheduler_service_account" {
  description = "Service account email authorized to invoke Cloud Run Jobs from Cloud Scheduler"
  type        = string
}
