output "service_url" {
  description = "The API's HTTPS address."
  value       = google_cloud_run_v2_service.api.uri
}

# The values below are GitHub repository variables for the deploy and backup workflows (not
# secrets: none of them grants anything on its own).
output "github_variables" {
  value = {
    GCP_PROJECT_ID       = var.project_id
    GCP_REGION           = var.region
    GCP_WIF_PROVIDER     = google_iam_workload_identity_pool_provider.github.name
    GCP_DEPLOYER_ACCOUNT = google_service_account.deployer.email
    GCP_BACKUP_ACCOUNT   = google_service_account.backup.email
    GCP_BACKUP_BUCKET    = google_storage_bucket.backups.name
  }
}
