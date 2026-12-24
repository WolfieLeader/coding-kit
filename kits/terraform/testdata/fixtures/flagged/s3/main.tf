terraform {
  required_version = "1.13.13"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "6.0.0"
    }
  }

  backend "s3" {
    bucket         = "state"
    key            = "s3.tfstate"
    region         = "eu-west-1"
    dynamodb_table = "locks"
  }
}

resource "aws_s3_bucket" "logs" {
  bucket = "logs"
}
