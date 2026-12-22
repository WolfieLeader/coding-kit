output "arn" {
  description = "The bucket's ARN."
  value       = aws_s3_bucket.named.arn
}

output "password_length" {
  description = "The password's length."
  value       = length("${var.admin_password}${var.api_key}")
  sensitive   = true
}
