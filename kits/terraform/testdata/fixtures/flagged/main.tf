terraform {
  required_version = "1.13.11"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "6.0.0"
    }
  }

  backend "local" {}
}

variable "db_password" {
  type        = string
  description = "The database password."
}

variable "api_token" {
  type        = string
  description = "The API token."
  sensitive   = true
  default     = "not-a-real-token"
}

variable "module_source" {
  type        = string
  description = "Where the module is."
  default     = "./modules/empty"
}

module "network" {
  source = "git::https://example.com/network.git?ref=v1.2.0"
}

module "dynamic" {
  source = var.module_source
}

resource "aws_instance" "web" {
  # tflint-ignore: aws_instance_invalid_type
  instance_type = "t9.nope"
  user_data     = var.db_password
  tags          = { token = var.api_token }
}
