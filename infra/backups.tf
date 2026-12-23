# Daily database backups (docs/architecture.md, "Backups"). A private bucket that only takes new
# files: the job that adds them cannot read, replace or delete any.
resource "google_storage_bucket" "backups" {
  name     = "${var.project_id}-backups"
  location = "US-EAST1" # Google's free 5 GB covers only us-east1, us-west1 and us-central1

  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  # Every backup is kept 30 days: nothing can delete it sooner while this policy stands, and
  # then it goes by itself. The
  # sign-up form promises that deleted accounts are gone from backups after 30 days, so Google's
  # "soft delete", which would keep them a week longer, is off.
  retention_policy {
    retention_period = 30 * 24 * 60 * 60
  }
  lifecycle_rule {
    condition {
      age = 30
    }
    action {
      type = "Delete"
    }
  }
  soft_delete_policy {
    retention_duration_seconds = 0
  }

  lifecycle {
    prevent_destroy = true
  }
  depends_on = [google_project_service.enabled]
}

resource "google_service_account" "backup" {
  account_id   = "mtg-backup"
  display_name = "Database backup (GitHub Actions)"
}

resource "google_storage_bucket_iam_member" "backup_adds_files" {
  bucket = google_storage_bucket.backups.name
  role   = "roles/storage.objectCreator"
  member = google_service_account.backup.member
}

# Keyless, like the deployer: only this repository's main branch may act as it.
resource "google_service_account_iam_member" "github_acts_as_backup" {
  service_account_id = google_service_account.backup.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.repository/${var.github_repository}"
}
