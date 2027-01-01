# Terraform rules

Each check of [`check-terraform.ts`](scripts/check-terraform.ts): why it's there, what it reports, its [severity](../README.md#severity), and what to write instead. It works the same for Terraform and OpenTofu. [TFLint's rules](#rules-of-other-tools) are at the end.

`go test ./kits/terraform/` runs every example, with `--engine=tofu`.

## lock-file

**Severity:** 🟠 High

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

**Severity:** 🟠 High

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

**Severity:** 🔴 Critical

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

**Severity:** 🟠 High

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

**Severity:** 🔴 Critical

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

**Severity:** 🔴 Critical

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

**Severity:** 🟡 Medium

A comment hides a report from everyone who reads the file later. A rule that is wrong for you goes off in your `.tflint.hcl`, with the reason. Checkov has a place for the reason behind the ID of its check, so a `checkov:skip` with one passes. One word, such as `skip`, `n/a` or `TODO`, is no reason.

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

✅ Or, for Checkov, say why not:

```hcl
# checkov:skip=CKV_AWS_18:This bucket holds the access logs of the others
resource "aws_s3_bucket" "logs" {
  bucket = "acme-logs"
}
```

## tofu-files

**Severity:** 🟡 Medium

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

## oidc-wildcard-sub

**Severity:** 🔴 Critical

GitHub signs a token for every workflow of every repository, and only the trust policy says which one gets your role. With `repo:acme/*`, the smallest repository of the organization can deploy to production, and with `repo:acme/api*` so can a new one named `api-test`. The check reads AWS, Google Cloud and Azure.

❌ Every repository of the organization:

```hcl
data "aws_iam_policy_document" "deploy" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = ["arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com"]
    }
    condition {
      test     = "StringLike"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:acme/*"]
    }
  }
}
```

❌ The audience is the same for everyone, so without a `sub` nothing says who:

```hcl
resource "aws_iam_role" "deploy" {
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRoleWithWebIdentity"
      Principal = { Federated = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com" }
      Condition = {
        StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
      }
    }]
  })
}
```

❌ Google Cloud takes every token when no condition is there:

```hcl
resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = "github"
  workload_identity_pool_provider_id = "github"
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}
```

❌ The organization changed its subject, and this one names only the owner:

```hcl
data "aws_iam_policy_document" "deploy" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = ["arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com"]
    }
    condition {
      test     = "StringLike"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repository_owner:acme:*"]
    }
  }
}
```

❌ Each side of an `||` lets tokens in, and the second one names no repository:

```hcl
resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = "github"
  workload_identity_pool_provider_id = "github"
  attribute_condition                = "assertion.repository == 'acme/api' || assertion.ref == 'refs/heads/main'"
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}
```

❌ `matches()` looks anywhere in the text, so without `^` and `$` this takes `acme/api-test` too:

```hcl
resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = "github"
  workload_identity_pool_provider_id = "github"
  attribute_condition                = "assertion.repository.matches('acme/api')"
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}
```

✅ One repository and one environment. A branch works too, such as `repo:acme/api:ref:refs/heads/main`:

```hcl
data "aws_iam_policy_document" "deploy" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = ["arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:acme/api:environment:prod"]
    }
  }
}
```

✅ On Google Cloud:

```hcl
resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = "github"
  workload_identity_pool_provider_id = "github"
  attribute_condition                = "assertion.repository == 'acme/api' && assertion.ref == 'refs/heads/main'"
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}
```

## public-database-port

**Severity:** 🔴 Critical

A database that every address reaches has one password, or one missing patch, between a stranger and your data. The check knows the ports of PostgreSQL (5432), MySQL (3306), Redis and Valkey (6379), MongoDB (27017), SQL Server (1433), Oracle (1521), Redshift (5439), CouchDB (5984), Cassandra (9042), etcd (2379), Kafka (9092), NATS (4222), RabbitMQ (5672), OpenSearch and Elasticsearch (9200) and Memcached (11211), also inside a range. It leaves 80, 443, 8080, 8123 and 9000 alone, where many other servers listen.

❌ The whole internet reaches PostgreSQL:

```hcl
resource "aws_vpc_security_group_ingress_rule" "orders" {
  security_group_id = aws_security_group.orders.id
  cidr_ipv4         = "0.0.0.0/0"
  from_port         = 5432
  to_port           = 5432
  ip_protocol       = "tcp"
}
```

❌ Every port, so Valkey's too:

```hcl
resource "google_compute_firewall" "cache" {
  name          = "cache"
  network       = "main"
  source_ranges = ["0.0.0.0/0"]
  allow {
    protocol = "tcp"
  }
}
```

❌ On Azure, `*` is every address:

```hcl
resource "azurerm_network_security_rule" "orders" {
  name                        = "orders"
  resource_group_name         = "shop"
  network_security_group_name = "orders"
  priority                    = 100
  direction                   = "Inbound"
  access                      = "Allow"
  protocol                    = "Tcp"
  source_port_range           = "*"
  source_address_prefix       = "*"
  destination_port_range      = "1433"
  destination_address_prefix  = "*"
}
```

❌ A managed database has a firewall of its own. This one lets in everybody too:

```hcl
resource "google_sql_database_instance" "orders" {
  database_version = "POSTGRES_18"
  region           = "europe-west1"

  settings {
    tier = "db-custom-2-8192"

    ip_configuration {
      authorized_networks {
        value = "0.0.0.0/0"
      }
    }
  }
}
```

❌ And this one, on Azure. The check counts the addresses between the two, and reports half of the internet or more:

```hcl
resource "azurerm_postgresql_flexible_server_firewall_rule" "orders" {
  name             = "orders"
  server_id        = azurerm_postgresql_flexible_server.orders.id
  start_ip_address = "0.0.0.0"
  end_ip_address   = "255.255.255.255"
}
```

❌ Azure reads `0.0.0.0` in both as "allow Azure services". That is [every service on Azure, also those of other customers](https://learn.microsoft.com/en-us/azure/azure-sql/database/firewall-configure#connections-from-inside-azure):

```hcl
resource "azurerm_mssql_firewall_rule" "azure" {
  name             = "AllowAzureServices"
  server_id        = azurerm_mssql_server.orders.id
  start_ip_address = "0.0.0.0"
  end_ip_address   = "0.0.0.0"
}
```

✅ Let in only what connects to it:

```hcl
resource "aws_vpc_security_group_ingress_rule" "orders" {
  security_group_id            = aws_security_group.orders.id
  referenced_security_group_id = aws_security_group.api.id
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
}
```

## public-bucket

**Severity:** 🔴 Critical

A public bucket gives its files to whoever finds the name, and scanners look for names all day. S3 and Google Cloud keep a new bucket private, so it's the code that opens it:

- **AWS:** a public ACL, a grant to `AllUsers`, a bucket policy that allows the principal `*`, or an `aws_s3_bucket_public_access_block` with a setting that is not `true`. S3 blocks public access when nothing is said, but this resource turns off each setting that it leaves out.
- **Google Cloud:** `allUsers` or `allAuthenticatedUsers`, which is anyone with a Google account, also in the `google_iam_policy` that a bucket gets.
- **Azure:** `allow_nested_items_to_be_public = true` on the account, or a container with `blob` or `container` access.

A bucket that is a website, or that a Google load balancer serves (`google_compute_backend_bucket`), passes when the same folder says so. With `this["site"]` that is only the one with this key, and with `each.key` those of a block with the same `for_each`. An account on Azure doesn't pass: its website [works with `allow_nested_items_to_be_public = false`](https://learn.microsoft.com/en-us/azure/storage/blobs/anonymous-read-access-prevent) too. A name such as `public_assets` proves nothing about what somebody puts in later. For files that everyone may read, keep the bucket private and [let CloudFront serve it](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html). A policy with a condition of its own, such as `aws:SourceVpce`, passes too. One that only asks for TLS, a referer or a browser lets in everyone.

❌ `restrict_public_buckets` is missing, so it's off:

```hcl
resource "aws_s3_bucket_public_access_block" "invoices" {
  bucket              = aws_s3_bucket.invoices.id
  block_public_acls   = true
  block_public_policy = true
  ignore_public_acls  = true
}
```

❌ Everyone reads the invoices:

```hcl
resource "google_storage_bucket_iam_member" "invoices" {
  bucket = google_storage_bucket.invoices.name
  role   = "roles/storage.objectViewer"
  member = "allUsers"
}
```

❌ Everyone reads the invoices, over TLS:

```hcl
data "aws_iam_policy_document" "invoices" {
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.invoices.arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["true"]
    }
  }
}

resource "aws_s3_bucket_policy" "invoices" {
  bucket = aws_s3_bucket.invoices.id
  policy = data.aws_iam_policy_document.invoices.json
}
```

❌ Any container in this account may be made public:

```hcl
resource "azurerm_storage_account" "invoices" {
  name                            = "invoices"
  resource_group_name             = "shop"
  location                        = "westeurope"
  account_tier                    = "Standard"
  account_replication_type        = "ZRS"
  allow_nested_items_to_be_public = true
}
```

✅ Leave the bucket private, and sign a URL for one file and a few minutes:

```hcl
resource "aws_s3_bucket_public_access_block" "invoices" {
  bucket                  = aws_s3_bucket.invoices.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
```

✅ A website is public on purpose:

```hcl
resource "google_storage_bucket" "site" {
  name                        = "shop-site"
  location                    = "EU"
  uniform_bucket_level_access = true

  website {
    main_page_suffix = "index.html"
  }
}

resource "google_storage_bucket_iam_member" "site" {
  bucket = google_storage_bucket.site.name
  role   = "roles/storage.objectViewer"
  member = "allUsers"
}
```

## Rules of other tools

| Tool | On or off, and why | What each rule means |
| --- | --- | --- |
| TFLint | [rules/terraform.yaml](rules/terraform.yaml) | [Terraform rules](https://github.com/terraform-linters/tflint-ruleset-terraform/tree/v0.17.0/docs/rules) |
| TFLint for AWS | [rules/aws.yaml](rules/aws.yaml) | [AWS rules](https://github.com/terraform-linters/tflint-ruleset-aws/tree/v0.50.0/docs/rules) |
| TFLint for Google | [rules/google.yaml](rules/google.yaml) | [Google rules](https://github.com/terraform-linters/tflint-ruleset-google/tree/v0.41.0/docs/rules) |
| TFLint for Azure | [rules/azurerm.yaml](rules/azurerm.yaml) | [Azure rules](https://github.com/terraform-linters/tflint-ruleset-azurerm/tree/v0.33.0/docs/rules) |
