terraform {
  required_version = "1.13.13"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "6.0.0"
    }
  }

  backend "s3" {
    bucket       = "state"
    key          = "live.tfstate"
    region       = "eu-west-1"
    use_lockfile = true
  }
}

variable "admin_password" {
  description = "The password nobody prints."
  type        = string
  sensitive   = true
}

module "bucket" {
  source = "../modules/bucket"

  name           = "logs"
  admin_password = var.admin_password
}

module "network" {
  source = "git::https://example.com/network.git?ref=0123456789abcdef0123456789abcdef01234567"
}

module "label" {
  source  = "cloudposse/label/null"
  version = "0.25.0"
}

output "bucket_arn" {
  description = "The bucket's ARN."
  value       = module.bucket.arn
}
