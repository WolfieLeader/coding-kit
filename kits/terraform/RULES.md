# Terraform rules

Each check of [`check-terraform.ts`](scripts/check-terraform.ts): why it's there, what it reports, and what to write instead. It works the same for Terraform and OpenTofu. [TFLint's rules](#rules-of-other-tools) are at the end.

`go test ./kits/terraform/` runs every example, with `--engine=tofu`.

## lock-file

The lock file holds a checksum of every provider. Without it in git, each machine downloads whatever fits the version, and nothing checks what came.

❌ No `.terraform.lock.hcl`:

```hcl
terraform {
  backend "gcs" {
    bucket = "acme-tofu-state"
  }
}

provider "google" {
  project = "acme"
}
```

✅ Commit it, with an `h1:` checksum for each platform that runs it. `tofu providers lock` writes them:

```hcl
# main.tf
terraform {
  backend "gcs" {
    bucket = "acme-tofu-state"
  }
}

provider "google" {
  project = "acme"
}
# .terraform.lock.hcl
provider "registry.opentofu.org/hashicorp/google" {
  version = "8.4.0"
  hashes = [
    "h1:<linux_amd64>",
    "h1:<linux_arm64>",
    "h1:<darwin_arm64>",
  ]
}
```

## state-locking

When two people change the same state at once, they break it, unless a lock makes one of them wait. S3 doesn't lock unless you ask.

❌ No lock:

```hcl
terraform {
  backend "s3" {
    bucket = "acme-tofu-state"
    key    = "prod.tfstate"
    region = "eu-west-1"
  }
}
```

❌ State that is only on your computer:

```hcl
terraform {
  backend "local" {}
}
```

❌ With no backend at all, it's only on your computer too:

```hcl
provider "aws" {
  region = "eu-west-1"
}
```

✅ Ask for the lock:

```hcl
terraform {
  backend "s3" {
    bucket       = "acme-tofu-state"
    key          = "prod.tfstate"
    region       = "eu-west-1"
    use_lockfile = true
  }
}
```

## module-source-pin

The lock file doesn't cover modules. A tag or a branch can point to other code at the next `init`, and only a full commit can't.

❌ A tag can move:

```hcl
module "network" {
  source = "git::https://github.com/acme/network.git?ref=v2.1.0"
}
```

❌ Without `git::`, the engine downloads the address over HTTP and never reads the `?ref=`:

```hcl
module "network" {
  source = "https://github.com/acme/network.git?ref=4f2d1c9b8a7e6f5d4c3b2a1908f7e6d5c4b3a291"
}
```

❌ A tag of an `oci://` image can move too. Only `?digest=` can't:

```hcl
module "network" {
  source = "oci://ghcr.io/acme/network?tag=v2.1.0"
}
```

✅ The commit, with its release in a comment. A Mercurial source (`hg::`) takes it in `?rev=`:

```hcl
module "network" {
  # v2.1.0
  source = "git::https://github.com/acme/network.git?ref=4f2d1c9b8a7e6f5d4c3b2a1908f7e6d5c4b3a291"
}
```

## literal-pins

With a variable in a version, `-var` on the command line runs code that nobody reviewed.

❌ The version comes from outside:

```hcl
module "database" {
  source  = "terraform-aws-modules/rds/aws"
  version = var.rds_version
}
```

✅ Write it out:

```hcl
module "database" {
  source  = "terraform-aws-modules/rds/aws"
  version = "7.2.0"
}
```

## secret-variables

A default puts the secret in git. And without `sensitive`, every plan prints it, also in the CI log.

❌ The password is in git:

```hcl
variable "db_password" {
  type      = string
  sensitive = true
  default   = "change-me"
}
```

❌ The plan prints it:

```hcl
variable "db_password" {
  type = string
}
```

✅ No default, and hidden in the plan. `ephemeral` keeps it out of the state as well:

```hcl
variable "db_password" {
  type      = string
  sensitive = true
  ephemeral = true
}
```

## state-in-git

The state is plain text, with every password that a resource returned.

❌ Whoever reads the repository reads the state:

```json
// terraform.tfstate
{ "version": 4, "serial": 12, "resources": [] }
```

✅ Keep it in a backend, and out of git:

```gitignore
# .gitignore
.terraform/
*.tfstate
*.tfstate.*
```

## inline-suppression

A comment hides a report from everyone who reads the file later. A rule that is wrong for you goes off in your `.tflint.hcl`, with the reason.

❌ Nobody knows why this one is fine:

```hcl
# tflint-ignore: aws_instance_previous_type
resource "aws_instance" "api" {
  instance_type = "t2.micro"
}
```

✅ Do what the rule asks:

```hcl
resource "aws_instance" "api" {
  instance_type = "t4g.micro"
}
```

## tofu-files

TFLint doesn't read `.tofu` files. OpenTofu reads one in place of the `.tf` file with the same name, so the code that runs is the code that nothing checked.

❌ No linter sees this file:

```hcl
# storage.tofu
resource "aws_s3_bucket" "logs" {
  bucket = "acme-logs"
}
```

✅ OpenTofu reads `.tf` as well:

```hcl
# storage.tf
resource "aws_s3_bucket" "logs" {
  bucket = "acme-logs"
}
```

## Rules of other tools

| Tool | On or off, and why | What each rule means |
| --- | --- | --- |
| TFLint | [rules/terraform.yaml](rules/terraform.yaml) | [Terraform rules](https://github.com/terraform-linters/tflint-ruleset-terraform/tree/v0.17.0/docs/rules) |
| TFLint for AWS | [rules/aws.yaml](rules/aws.yaml) | [AWS rules](https://github.com/terraform-linters/tflint-ruleset-aws/tree/v0.50.0/docs/rules) |
| TFLint for Google | [rules/google.yaml](rules/google.yaml) | [Google rules](https://github.com/terraform-linters/tflint-ruleset-google/tree/v0.41.0/docs/rules) |
| TFLint for Azure | [rules/azurerm.yaml](rules/azurerm.yaml) | [Azure rules](https://github.com/terraform-linters/tflint-ruleset-azurerm/tree/v0.33.0/docs/rules) |
