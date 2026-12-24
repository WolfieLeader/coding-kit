terraform {
  required_version = "1.13.13"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "6.0.0"
    }
  }
}

resource "aws_s3_bucket" "named" {
  bucket = var.name
}
