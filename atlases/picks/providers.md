# Providers: facts for one pick per job

Facts for choosing one provider per job for the agentic-kit kits: Go 1.27 and TypeScript (Node 26, Cloudflare Workers, React 19 first). This file records facts with sources. It makes no recommendation and records no decision.

Snapshot: 2026-12-14. Every price, version and status was read on that date unless a row says otherwise. Sources: vendor pricing, docs and trust pages; the npm registry; the Go module proxy; the GitHub API; the AWS Price List API; and status-page APIs. See [Method](#method).

## How to read a section

Each job has a side-by-side table with the same rows where they apply:

- **TypeScript SDK** and **Go SDK**: the vendor's own package, latest version and its publish date, license, whether types ship in the package, and whether the vendor documents Cloudflare Workers support.
- **Open standards**: wire protocols and APIs the service speaks (Postgres wire, S3 API, OTLP, SMTP, OpenFeature, OIDC, SAML).
- **Self-host**: whether the engine can run elsewhere, and its license.
- **Free tier** and **entry paid price**: quoted from the pricing page, read 2026-12-14.
- **Data regions**, **compliance** (as listed on the vendor's trust page), **status page** (recent incidents), **ownership or license changes**, **deprecations**, and **export and lock-in**.
- Job-specific rows follow.

"Not stated" means the source read does not say. "Not found" means the search described in the row found nothing. "Blocked headless read" means the page refused or did not render for an automated reader.

## Contents

| Job | Section |
| --- | --- |
| 1 | [Hosting and compute](#1-hosting-and-compute) |
| 2 | [Managed PostgreSQL](#2-managed-postgresql) |
| 3 | [Managed Valkey and Redis](#3-managed-valkey-and-redis) |
| 4 | [Authentication](#4-authentication) |
| 5 | [Email (transactional)](#5-email-transactional) |
| 6 | [Payments](#6-payments) |
| 7 | [Observability: traces and metrics](#7-observability-traces-and-metrics) |
| 8 | [Product analytics and feature flags](#8-product-analytics-and-feature-flags) |
| 9 | [LLM APIs and SDKs](#9-llm-apis-and-sdks) |
| 10 | [Managed document, edge-SQL, analytics and search stores](#10-managed-document-edge-sql-analytics-and-search-stores) |
| 11 | [Log management](#11-log-management) |
| 12 | [Error tracking](#12-error-tracking) |
| 13 | [Managed Kafka, brokers and queues](#13-managed-kafka-brokers-and-queues) |
| 14 | [Managed workflow engines](#14-managed-workflow-engines) |
| 15 | [Secrets management](#15-secrets-management) |
| 16 | [Object storage and CDN](#16-object-storage-and-cdn) |
| 17 | [DNS, domains and container registries](#17-dns-domains-and-container-registries) |
| 18 | [Search as a service](#18-search-as-a-service) |
| 19 | [Managed vector and graph databases](#19-managed-vector-and-graph-databases) |
| — | [Platform SDKs and CLIs](#platform-sdks-and-clis) |

## Summary

One to three facts per job. Each comes from the job's section, which carries the sources.

| Job | Facts |
| --- | --- |
| 1. Hosting | Only the `cloudflare` npm package names Workers as a supported runtime. Fly.io has no Terraform provider and no official TypeScript SDK. Vercel has no Go SDK. Cloud Run lists a `go127` runtime; Lambda runs Go on the OS-only `provided.al2023` runtime; Vercel's Go runtime is in beta. |
| 2. PostgreSQL | Neon (GA) and PlanetScale (preview) offer Postgres 19; RDS, Aurora, Cloud SQL and AlloyDB stop at 18. PlanetScale Postgres has no free tier. Databricks announced the Neon acquisition on 2025-05-14. |
| 3. Valkey and Redis | Only Upstash documents a Workers path (HTTP SDK). ElastiCache and Memorystore run Valkey 9.1 (BSD-3-Clause); Redis 8 is RSALv2, SSPLv1 or AGPLv3. |
| 4. Authentication | Better Auth took over Auth.js (2025-09-22), and Vercel announced it is acquiring Better Auth (2026-07-07). Twilio completed its Stytch acquisition (2025-11-14). Zitadel moved from Apache-2.0 to AGPL-3.0 (v3.0.0, 2025). |
| 5. Email | Cloudflare Email Sending is in beta for Workers. Go's `net/smtp` is "frozen". SendGrid has had no permanent free plan since 2025. Resend keeps all account data in the US. |
| 6. Payments | Lemon Squeezy stops processing payments on 2027-03-31. Stripe now sells a merchant-of-record product, Managed Payments, at 3.5% on top of standard pricing. Polar archived its Go SDK. |
| 7. Traces and metrics | No OpenTelemetry SDK lists Workers; Cloudflare exports traces and logs as OTLP/HTTP JSON only. OTel JS 3.0 removed `sdk-trace-base/-node/-web`. Sentry does not ingest OTLP metrics. |
| 8. Analytics and flags | Statsig: OpenAI announced its acquisition (2025-09-02), then Statsig says Amplitude acquired it (2026-05-05). Unleash's server moved to AGPL-3.0 in v8.0.0. PostHog's status page records unauthorized access to its systems, 2026-12-06 to 2026-12-08. |
| 9. LLM APIs | Anthropic's flagship requires 30-day retention (no Legacy ZDR by default). OpenAI's Go SDK moved to `/v4` on 2026-12-02. Effect 4 has no Gemini provider, and all its AI modules are `unstable` or `experimental`. |
| 10. Document, edge SQL, analytics, search | Supabase announced it is acquiring Turso (2026-10-02). D1 caps a database at 10 GB on Workers Paid. Elastic added AGPL-3.0 in v8.16.0; Meilisearch put sharding in a BUSL-1.1 Enterprise Edition. |
| 11. Logs | Cloudflare bills Workers Logs per GB since 2026-12-01. Single-rate ingest per GB runs from $0.10 (Better Stack EU) to $0.50 (Sentry, CloudWatch Standard); Grafana and Datadog charge in several parts. Better Stack and Datadog state a preference for their own client or agent; Cloudflare recommends OTLP export to third parties. |
| 12. Error tracking | Highlight.io ended services on 2026-02-28; its SDKs moved to LaunchDarkly. Better Stack Errors ingests Sentry SDK payloads and has no SDK of its own. Sentry is FSL-1.1, converting to Apache-2.0 after two years. |
| 13. Kafka, brokers, queues | IBM closed its Confluent acquisition on 2026-03-17. Redpanda archived its GitHub repo and moved Community Edition to a new license with a 50-core cap. Upstash Kafka was discontinued (2024-09-06). |
| 14. Workflow engines | Server licenses: Temporal MIT, Trigger.dev Apache-2.0, Inngest SSPL with a delayed Apache-2.0 grant, Restate BUSL 1.1. Trigger.dev has no Go SDK. Cloudflare Workflows billing for steps and storage began 2026-08-10. |
| 15. Secrets | Vault, its Secrets Operator and its CSI provider are all under the Business Source License; Vault's licensor is IBM. OpenBao is MPL-2.0, but its secrets operator repo is archived. Cloudflare Secrets Store is in open beta. |
| 16. Object storage | R2 Standard storage rises from $0.015 to $0.0185 per GB-month in 2027; egress stays free. The R2 binding cannot sign presigned URLs. B2 has no official TypeScript SDK. |
| 17. DNS and registries | Docker Hub's docs and pricing page state different free pull limits. GHCR container storage and bandwidth are "currently free". Cloudflare Registrar domains must use Cloudflare nameservers. |
| 18. Search | Covered in job 10. |
| 19. Vector and graph | Weaviate went open-core in v1.40.0. FalkorDB added AGPL-3.0-only as an alternative to SSPL (v6.2.0). pgvector 1.0.0 shipped 2026-12-08. |
| Platform SDKs and CLIs | `cf` 1.0.0 shipped 2026-12-08; its `dev`, `build` and `deploy` need `cloudflare.config.ts`, so unmigrated projects stay on wrangler. Cloudflare publishes no R2 SDK. Telemetry is on by default in `cf`, wrangler, the Vercel CLI and flyctl. |

## 1. Hosting and compute

Candidates: Cloudflare (Workers, Containers), AWS (Lambda, ECS on Fargate), Google Cloud (Cloud Run), Fly.io (Machines), Hetzner (Cloud), Vercel (Functions), Railway, Render. None added.

All facts read 2026-12-14 unless a cell gives another date. npm data from `npm view <pkg> --json`; Go data from `proxy.golang.org/<module>/@latest`; Terraform data from `registry.terraform.io/v1/providers/<ns>/<name>`; licenses from `gh api repos/O/R`.

### Side by side: Cloudflare, AWS, Google Cloud, Fly.io

| Fact | Cloudflare | AWS | Google Cloud | Fly.io |
| --- | --- | --- | --- | --- |
| TypeScript SDK | `cloudflare` 7.5.0 (2026-12-02), Apache-2.0, types bundled (`types` and `exports` `types`), Workers: "Cloudflare Workers." under supported runtimes ([README](https://github.com/cloudflare/cloudflare-typescript/blob/v7.5.0/README.md#L500-L511)) | `@aws-sdk/client-lambda` and `@aws-sdk/client-ecs` 3.1189.0 (2026-12-10), Apache-2.0, types bundled (`types`), Workers: not stated (has `browser` and `react-native` fields, no `workerd` condition), `engines.node` ">=20.0.0" | `@google-cloud/run` 4.4.0 (2026-12-08), Apache-2.0, types bundled (`types`), Workers: not stated, `engines.node` ">=22" | No official TS SDK. Docs: "Other languages: generate a client from the OpenAPI spec" ([docs](https://fly.io/docs/machines/api/)) |
| Go SDK | `github.com/cloudflare/cloudflare-go/v7` v7.16.0 (2026-12-02), Apache-2.0, "This library requires Go 1.26+." ([README](https://github.com/cloudflare/cloudflare-go/blob/v7.16.0/README.md#L34)). Unsuffixed root module: v0.119.0 (2026-09-25) | `github.com/aws/aws-sdk-go-v2` v1.49.1 (2026-12-08); `service/lambda` v1.120.1 and `service/ecs` v1.107.1 (2026-12-10); Apache-2.0 | `cloud.google.com/go/run` v1.25.0 (2026-11-10), Apache-2.0 | `github.com/superfly/fly-go` v0.12.20 (2026-12-10), Apache-2.0. Docs: "Go client for the Machines API and the Fly.io GraphQL API" ([docs](https://fly.io/docs/machines/api/)) |
| Open standards | Wasm ([docs](https://developers.cloudflare.com/workers/languages/)); Node.js API subset; OpenTelemetry export ([docs](https://developers.cloudflare.com/workers/observability/opentelemetry-export/)); Linux container images | OCI and Docker v2 images for Lambda ([docs](https://docs.aws.amazon.com/lambda/latest/dg/images-create.html)); container images on Fargate | Docker v2 and OCI images ([contract](https://cloud.google.com/run/docs/container-contract)); Admin API v1 paths are `serving.knative.dev/v1` ([REST](https://cloud.google.com/run/docs/reference/rest)) | Docker images run as VMs; Machines API OpenAPI spec; WireGuard private network ([security](https://fly.io/security)) |
| Self-host | `workerd`, Apache-2.0, v1.20261211.1 (2026-12-13): "self-host Workers and Durable Objects" ([README](https://github.com/cloudflare/workerd/blob/v1.20261211.1/README.md#L5-L9)) | None for Lambda or Fargate. Runtime Interface Emulator, Apache-2.0, v1.38, is for local tests ([README](https://github.com/aws/aws-lambda-runtime-interface-emulator/blob/v1.38/README.md#L7-L8)) | Knative Serving, Apache-2.0, knative-v1.24.2 (2026-12-08) ([tag](https://github.com/knative/serving/releases/tag/knative-v1.24.2)) | None. Its hypervisor, Firecracker, is open source: Apache-2.0, v1.18.0 ([tag](https://github.com/firecracker-microvm/firecracker/releases/tag/v1.18.0)) |
| Free tier (read 2026-12-14) | Workers Free: "100,000 per day" requests, "10 milliseconds of CPU time per invocation" ([pricing](https://developers.cloudflare.com/workers/platform/pricing/)). Containers Free: "N/A" ([pricing](https://developers.cloudflare.com/containers/pricing/)) | Lambda: "one million requests and 400,000 GB-seconds per month" ([pricing](https://aws.amazon.com/lambda/pricing/)). New accounts: "up to $200 in credits" ([free](https://aws.amazon.com/free/)) | Cloud Run: "2 million requests per month", "360,000 GB-seconds of memory, 180,000 vCPU-seconds" ([free](https://cloud.google.com/free/docs/free-cloud-features)). Trial: "$300 Welcome credit to spend over 90 days" | Free plan: "$1 of credit with no credit card, and $5 of usage every month once you add a card"; up to 3 Machines ([docs](https://docs.fly.io/about/free-plan)) |
| Entry paid price (read 2026-12-14) | Workers Paid: "minimum charge of $5 USD per month"; "+$0.30 per additional million" requests; "+$0.02 per additional million CPU milliseconds". Containers: "+ $0.000020 per additional vCPU-second" ([pricing](https://developers.cloudflare.com/containers/pricing/)) | Lambda: "$0.20 per million requests", "$0.0000166667 per GB-s". Fargate Linux/x86 us-east-1: "$0.000011244 per vCPU second", "$0.000001235 per GB per second" ([pricing](https://aws.amazon.com/fargate/pricing/)) | Request-based, us-central1: CPU "$0.000024" per vCPU-second, memory "$0.0000025" per GiB-second, "$0.40" per 1,000,000 requests ([pricing](https://cloud.google.com/run/pricing)) | Pay As You Go "$0 / mo, plus usage"; `shared-cpu-1x · 256MB` "$0.0030" per hour, "$2.19" per month, Ashburn ([pricing](https://fly.io/pricing/)) |
| Data regions | Network: "348 cities · 8 regions" ([network](https://www.cloudflare.com/network/)). Containers: "Cloudflare selects a suitable location" ([FAQ](https://developers.cloudflare.com/containers/faq/)) | "127 Availability Zones within 40 Geographic Regions" ([infra](https://aws.amazon.com/about-aws/global-infrastructure/)) | 43 Cloud Run regions: 20 Tier 1 + 23 Tier 2, counted from the list ([locations](https://cloud.google.com/run/docs/locations)) | 17 regions, counted from the table ([regions](https://fly.io/docs/reference/regions/)) |
| Compliance (trust page) | SOC 2 Type II: listed; ISO 27001: listed ([trust](https://www.cloudflare.com/trust-hub/)); GDPR DPA: listed ([GDPR](https://www.cloudflare.com/trust-hub/gdpr/)); HIPAA BAA: listed, "Enterprise-level customers" only; Workers in scope, Containers not in the list ([HIPAA](https://www.cloudflare.com/trust-hub/compliance-resources/hipaa/)) | SOC 2: listed ([programs](https://aws.amazon.com/compliance/programs/)), "Type II" not stated for SOC 2 on the [FAQ](https://aws.amazon.com/compliance/soc-faqs/); ISO 27001: listed; GDPR DPA: listed ([GDPR](https://aws.amazon.com/compliance/gdpr-center/)); HIPAA BAA: listed; Lambda, ECS, Fargate on the [eligible list](https://aws.amazon.com/compliance/hipaa-eligible-services-reference/) | SOC 2 Type II: listed ([SOC 2](https://cloud.google.com/security/compliance/soc-2)); ISO/IEC 27001: listed ([ISO](https://cloud.google.com/security/compliance/iso-27001)); GDPR DPA: listed ([DPA](https://cloud.google.com/terms/data-processing-addendum)); HIPAA BAA: listed; Cloud Run in scope ([HIPAA](https://cloud.google.com/security/compliance/hipaa)) | SOC 2 Type II: listed; ISO 27001: not listed for Fly.io, "our hardware runs in ISO 27001 datacenters"; GDPR DPA: listed; HIPAA BAA: listed, "BAA pre-signed" on every plan ([compliance](https://fly.io/compliance/), [pricing](https://fly.io/pricing/)) |
| Status page | [cloudflarestatus.com](https://www.cloudflarestatus.com/) (Statuspage): the 50 most recent incidents span 2026-11-28 to 2026-12-13; 2 rated major or critical | [AWS Health Dashboard](https://health.aws.amazon.com/health/status), not Statuspage. Public events feed: 2 open, me-central-1 and me-south-1, since 2026-03 | [status.cloud.google.com](https://status.cloud.google.com/), not Statuspage. `incidents.json` holds 8 incidents, 2026-02-27 to 2026-10-20; `severity` high: 1; 3 list Cloud Run | [status.flyio.net](https://status.flyio.net/) (Statuspage): the feed returns 25; they span 2026-10-26 to 2026-12-07; 7 rated major or critical |
| Ownership or license changes | None found | None for AWS. Terraform namespace `hashicorp`: IBM completed its HashiCorp acquisition 2025-02-27 ([IBM](https://newsroom.ibm.com/2025-02-27-ibm-completes-acquisition-of-hashicorp,-creates-comprehensive,-end-to-end-hybrid-cloud-platform)) | None for Google Cloud. Same `hashicorp` note | None found |
| Deprecations | Legacy Bundled and Unbound usage models; "migration to Standard pricing on March 1, 2024" ([pricing](https://developers.cloudflare.com/workers/platform/pricing/)) | SDK for JS v2 end of support "September 8, 2025" ([blog](https://aws.amazon.com/blogs/developer/announcing-end-of-support-for-aws-sdk-for-javascript-v2/)); SDK for Go v1 "July 31, 2025" ([blog](https://aws.amazon.com/blogs/developer/announcing-end-of-support-for-aws-sdk-for-go-v1-on-july-31-2025/)); Lambda Go 1.x runtime deprecated | `go125` deprecated 2026-10-01; `nodejs20` decommission 2026-10-30 ([runtimes](https://cloud.google.com/run/docs/runtimes/function-runtimes)) | Hobby, Launch, Scale plans: stopped selling "October 7, 2024" ([docs](https://docs.fly.io/about/discontinued-plans)); Terraform provider repo archived |
| Export and lock-in | Workers code runs on `workerd` outside Cloudflare; Containers take standard images | Lambda image functions and Fargate tasks run container images from ECR | "Containerized applications are inherently portable and run anywhere a container can run." ([docs](https://cloud.google.com/run/docs/overview/what-is-cloud-run)) | "turning Docker images into VMs"; images can be pushed to `registry.fly.io` ([docs](https://docs.fly.io/blueprints/working-with-docker)) |
| Compute model | Workers: V8 isolates ([docs](https://developers.cloudflare.com/workers/reference/how-workers-works/)). Containers: "Each container instance runs in a microVM with its own kernel" ([docs](https://developers.cloudflare.com/containers/platform-details/architecture/)) | Functions (Lambda); containers (ECS tasks on Fargate) | Containers (services, jobs, functions): "you can run any binary on Cloud Run" | VMs from container images: "Apps on Fly.io run inside Firecracker" ([compliance](https://fly.io/compliance/)) |
| Node 26 support | Workers is not Node: Node.js API subset; `nodejs_compat` on by default from compatibility date `2026-08-04` ([docs](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)). Containers: any image | `nodejs26.x`, Amazon Linux 2023, deprecation Apr 30, 2029 ([runtimes](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html)) | `nodejs26`: GA in the [release notes](https://cloud.google.com/run/docs/release-notes) of 2026-11-23 (Preview from 2026-07-27); the [runtimes](https://cloud.google.com/run/docs/runtimes/function-runtimes) table still says "Node.js 26 (Preview)" | No runtime list; runs the app image |
| Go support | Workers via Wasm: "including C, C++, Kotlin, Go and more" ([docs](https://developers.cloudflare.com/workers/languages/)). Containers: image | OS-only runtime `provided.al2023`, or container image ([runtimes](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html)) | Native `go127` (Go 1.27) and `go126`; or image | Container only. `fly launch` "detects Go, generates a Dockerfile" ([docs](https://fly.io/docs/languages-and-frameworks/golang/)) |
| Management SDK or API | REST API v4; SDKs above | Per-service APIs; SDKs above | Cloud Run Admin API v1 and v2; SDKs above | Machines REST API with OpenAPI spec; GraphQL API |
| Official Terraform provider | `cloudflare/cloudflare` 5.30.0 (2026-12-05), partner tier, Apache-2.0 ([registry](https://registry.terraform.io/providers/cloudflare/cloudflare/5.30.0)) | `hashicorp/aws` 6.75.0 (2026-12-03), official tier, MPL-2.0 ([registry](https://registry.terraform.io/providers/hashicorp/aws/6.75.0)) | `hashicorp/google` 8.12.0 (2026-11-17), official tier, MPL-2.0 ([registry](https://registry.terraform.io/providers/hashicorp/google/8.12.0)) | None: "Fly.io has no Terraform provider." ([docs](https://docs.fly.io/blueprints/infra-automation-without-terraform)). `fly-apps/fly` 0.0.23 (2023-06-22), repo archived |
| Container image / OCI | Containers: built "for the `linux/amd64` architecture"; 50 GB image storage per account ([limits](https://developers.cloudflare.com/containers/platform-details/limits/)) | Lambda: "Open Container Initiative (OCI) Specifications (v1.0.0 and up)", 10 GB uncompressed max | "Docker Image Manifest V2, Schema 1, Schema 2, and OCI image formats" | Docker images; Fly registry |

### Side by side: Hetzner, Vercel, Railway, Render

| Fact | Hetzner | Vercel | Railway | Render |
| --- | --- | --- | --- | --- |
| TypeScript SDK | No official TS SDK. API docs list official Go and Python libraries and point to a community "Awesome List" ([spec](https://docs.hetzner.cloud/cloud.spec.json)) | `@vercel/sdk` 1.28.75 (2026-12-11), Apache-2.0, types bundled (`types` and `exports` `types`), Workers: not stated; lists browsers, Node "v18 and v20", Bun, Deno ([RUNTIMES](https://github.com/vercel/sdk/blob/v1.28.75/RUNTIMES.md#L13-L19)) | `railway` 3.22.0 (2026-12-11), MIT, types bundled (`types` and `exports` `types`), Workers: not named; "safe to import in the browser and edge runtimes" ([README](https://github.com/railwayapp/railway-ts-sdk/blob/v3.22.0/README.md#L617-L618)) | `@renderinc/sdk` 1.15.0 (2026-12-09), MIT, types bundled (`types` and `exports` `types`), Workers: not stated. Covers Workflows, Sandboxes, object storage; not service management ([README](https://github.com/render-oss/sdk/blob/05ab792070525b56a8846a0531c0405dd86fff1f/README.md#L12-L20)) |
| Go SDK | `github.com/hetznercloud/hcloud-go/v2` v2.54.0 (2026-12-02), MIT; no `/v3` on the proxy | No official Go SDK. SDK docs name only `@vercel/sdk` ([docs](https://vercel.com/docs/rest-api/sdk)) | No Go API client. `github.com/railwayapp/railway-go-sdk` v0.6.0 (2026-10-14), MIT: "Thin Railway Infrastructure as Code authoring helpers for Go." ([README](https://github.com/railwayapp/railway-go-sdk/blob/v0.6.0/README.md#L1-L3)) | No Go API client. `github.com/render-oss/sdk/go` v0.1.0 (2025-10-24), Apache-2.0: "Render Workflows Go SDK", "Early Access" ([README](https://github.com/render-oss/sdk/blob/58d1d4a61d31a7ae097a9855c9a0966c36620c80/go/README.md#L1-L5)) |
| Open standards | VMs; cloud-init user data; OpenAPI 3.1.2 spec ([spec](https://docs.hetzner.cloud/cloud.spec.json)) | OCI images (Container Runtime, Beta); OpenTelemetry ([tracing](https://vercel.com/docs/tracing)) | Dockerfiles and registry images; OpenTelemetry trace export ([docs](https://docs.railway.com/observability/tracing/go)) | Docker images; OpenAPI spec for the REST API; OpenTelemetry metrics streams ([docs](https://render.com/docs/metrics-streams-reference)) |
| Self-host | Not applicable: plain VMs | None found | None for the platform. Builder Railpack, MIT, v0.46.1 (2026-12-09): "the successor to Nixpacks" ([README](https://github.com/railwayapp/railpack/blob/v0.46.1/README.md#L6-L9)) | None found |
| Free tier (read 2026-12-14) | None listed on [hetzner.com/cloud](https://www.hetzner.com/cloud/) | Hobby "$0/mo.": Active CPU "4 hours / month", memory "360 GB-hrs / month", invocations "1M / month" ([pricing](https://vercel.com/pricing)) | Free: "$0/month with $5 of monthly usage credits"; services "sleep after 5 to 10 minutes without outbound traffic". Trial: "$5 one-time credit (30 days)" ([pricing](https://railway.com/pricing)) | Free instance "$0/month", 512 MB ([pricing](https://render.com/pricing)); "spins down a Free web service that goes 15 minutes without receiving any inbound traffic" ([docs](https://render.com/docs/free)) |
| Entry paid price (read 2026-12-14) | Calculator default CPX02, 1 vCPU AMD, Helsinki, IPv6 only: "€ 4.99" per month, "€ 0.0080" per hour, "excl. VAT" ([cloud](https://www.hetzner.com/cloud/)) | Pro "$20/mo.", "$20 included credit"; Active CPU "Starting at $0.128 per hour"; memory "$0.0106 per GB-hr"; invocations "$0.60 per 1M" | Hobby "$5/month, including $5 of monthly usage credits"; CPU "$0.00000772 per vCPU/s"; memory "$0.00000386 per GB/s" | Hobby workspace "$0/month + compute"; smallest paid instance "$7/month", 512 MB RAM; Pro workspace "$25/month + compute" |
| Data regions | "four network zones and six locations": Falkenstein, Nuremberg, Helsinki, Ashburn VA, Hillsboro OR, Singapore ([docs](https://docs.hetzner.com/cloud/general/locations/)) | 19 compute regions, counted (excludes `dev1`); each maps to an AWS region name, e.g. `iad1` = `us-east-1` ([regions](https://vercel.com/docs/regions)) | 4 "Metal" regions: California, Virginia, Amsterdam, Singapore ([docs](https://docs.railway.com/deployments/regions)) | 5: Oregon, Ohio, Virginia, Frankfurt, Singapore ([docs](https://render.com/docs/regions)) |
| Compliance (trust page) | SOC 2: not listed; ISO 27001: listed, "DIN ISO/IEC 27001:2022", scope Nuremberg, Falkenstein, Helsinki ([cert](https://www.hetzner.com/unternehmen/zertifizierung/)); GDPR DPA: listed ([DPA](https://docs.hetzner.com/general/company-and-policy/data-protection-at-hetzner/)); HIPAA BAA: not listed | SOC 2 Type 2: listed; ISO 27001:2022: listed; GDPR DPA: listed; HIPAA BAA: listed, "eligible Pro and Enterprise customers" ([compliance](https://vercel.com/docs/security/compliance)) | SOC 2 Type II: listed (also SOC 3); ISO 27001: not listed; GDPR DPA: listed; HIPAA BAA: listed, "an add-on with a paid monthly spend threshold" ([compliance](https://docs.railway.com/enterprise/compliance)) | SOC 2 Type 2: listed; ISO 27001: listed; GDPR DPA: listed ([security](https://render.com/security)); HIPAA BAA: listed, "require a Scale or Enterprise plan" ([HIPAA](https://render.com/docs/hipaa-compliance)) |
| Status page | [status.hetzner.com](https://status.hetzner.com/), custom; `/api/v2/incidents.json` returns 404. Front page: "Fault of vSwitch coupling", in progress since 2026-11-25 | [vercel-status.com](https://www.vercel-status.com/) (Statuspage): the 50 most recent incidents span 2026-06-09 to 2026-12-01; 19 rated major or critical | [status.railway.com](https://status.railway.com/), custom. The [2026 history](https://status.railway.com/historical) links 158 incidents (unique incident URLs counted) | [status.render.com](https://status.render.com/) (Statuspage): the 50 most recent incidents span 2026-03-25 to 2026-11-11; 21 rated major or critical |
| Ownership or license changes | None found | None found | None found | None found |
| Deprecations | API: Data Center endpoints "return HTTP 410 Gone" since 2026-10-01; `Link` headers removed "1 April 2027" ([changelog](https://docs.hetzner.cloud/changelog)); hcloud-go "`v1` is unsupported since February 2025." ([README](https://github.com/hetznercloud/hcloud-go/blob/v2.54.0/README.md#L96-L99)) | Edge runtime: "We recommend migrating from edge to Node.js"; "Starting in Next.js 16.3, setting `runtime = 'edge'` is no longer supported." ([docs](https://vercel.com/docs/functions/runtimes/edge)) | None found in the docs index. TS SDK: "The SDK is in beta and there will be breaking changes" ([README](https://github.com/railwayapp/railway-ts-sdk/blob/v3.22.0/README.md#L6)) | None found for compute. Go SDK "Early Access" |
| Export and lock-in | Snapshots serve only to rebuild or create servers; they move "to another project"; no download in the [Snapshot FAQ](https://docs.hetzner.com/cloud/servers/backups-snapshots/faq/) | Registry images pull with `docker pull vcr.vercel.com/...` ([VCR](https://vercel.com/docs/container-registry)); Build Output API: "a file-system-based specification" ([docs](https://vercel.com/docs/build-output-api)) | Railpack (MIT) builds images outside Railway; Dockerfile deploys | "Pull and run a prebuilt image from a registry such as Docker Hub" ([docs](https://render.com/docs/docker)); Blueprints YAML |
| Compute model | VMs, shared or dedicated vCPU | Functions on "Fluid compute", several invocations per instance ([docs](https://vercel.com/docs/fluid-compute)); Container Runtime (Beta) | Containers built by Railpack or a Dockerfile; VMs for sandboxes | Services from native runtimes or Docker images |
| Node 26 support | Not applicable: install any runtime | "26.x (default)", also 24.x and 22.x ([docs](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)) | Railpack "Defaults to `lts`" ([docs](https://railpack.com/languages/node)); Node 26 is LTS since v26.13.0 (2026-10-28, [nodejs.org index](https://nodejs.org/dist/index.json)) | Default `24.24.0`; other versions via `NODE_VERSION`, `.node-version` or `engines`; 26 not named ([docs](https://render.com/docs/node-version)) |
| Go support | Not applicable: VM | Go runtime "available in Beta on all plans"; version from `go.mod` ([docs](https://vercel.com/docs/functions/runtimes/go)) | Railpack docs: "Defaults to `1.23`" ([docs](https://railpack.com/languages/golang)); source: `DEFAULT_GO_VERSION = "1.26"` ([code](https://github.com/railwayapp/railpack/blob/v0.46.1/core/providers/golang/golang.go#L18)) | Native: "latest stable Go `1.x`"; "You can't pin to a specific Go version unless you deploy a Docker image." ([docs](https://render.com/docs/language-support)) |
| Management SDK or API | REST, OpenAPI 3.1.2 spec ([reference](https://docs.hetzner.cloud/reference/cloud)) | REST API; `@vercel/sdk` | GraphQL: "the same API that powers the Railway dashboard" ([docs](https://docs.railway.com/integrations/api)) | REST with OpenAPI spec ([docs](https://render.com/docs/api)) |
| Official Terraform provider | `hetznercloud/hcloud` 1.71.0 (2026-12-02), partner tier, MPL-2.0 ([registry](https://registry.terraform.io/providers/hetznercloud/hcloud/1.71.0)) | `vercel/vercel` 5.31.0 (2026-12-09), partner tier, MPL-2.0 ([registry](https://registry.terraform.io/providers/vercel/vercel/5.31.0)) | None official; docs index has no "terraform" hit. Registry: `terraform-community-providers/railway` 0.6.3 (2026-10-19), community tier, MPL-2.0. Own IaC: `.railway/railway.ts`, `.py`, `.go` ([docs](https://docs.railway.com/infrastructure-as-code)) | `render-oss/render` 1.9.2 (2026-12-07), partner tier, Apache-2.0; docs: "Render's official Terraform provider" ([docs](https://render.com/docs/terraform-provider)) |
| Container image / OCI | None in compute: VMs only | "Open Container Initiative (OCI) container images", Beta ([docs](https://vercel.com/docs/functions/runtimes/container)) | Dockerfiles; images from private registries ([docs](https://docs.railway.com/builds/private-registries)) | Docker images from a registry or a Dockerfile |

### Notes

#### Cloudflare
- HIPAA: "Yes. Cloudflare enters into a BAA with *Enterprise-level customers* whose use of our services involves PHI." The in-scope Developer Platform list names Workers and Durable Objects, not Containers ([HIPAA](https://www.cloudflare.com/trust-hub/compliance-resources/hipaa/)).
- Containers sit behind a Worker and a Durable Object: "incoming requests to your containers are handled by your Worker, and each container has its own Durable Object." ([pricing](https://developers.cloudflare.com/containers/pricing/))

- **Limits on requests, and what they can't hold** (read 2026-12-24):
  - **[Global rate limiting](https://blog.cloudflare.com/global-rate-limiting/)** (2026-12-21) is in early access for customers of Advanced Rate Limiting, which is an [Enterprise plan](https://developers.cloudflare.com/waf/rate-limiting-rules/#availability). A rule counts worldwide when its `characteristics` leave out `cf.colo.id`, and it can't count by `ip.src` or `cf.unique_visitor_id`. "Global counting is asynchronous": counts can lag "during sharp spikes, letting extra requests through". The plan is to make it generally available "for Advanced Rate Limiting and Workers".
  - **The Workers [rate limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)** counts for each Cloudflare location, and "requests can exceed your configured limit". For "one strict limit across all locations" its docs name Durable Objects. So neither one holds a hard limit, such as one on money: that takes a count in durable storage.
  - **[Autonomous WAF](https://blog.cloudflare.com/autonomous-waf/)** (2026-12-22) is in closed beta for Enterprise customers. About every 10 minutes it compares a zone's traffic with its own baseline, with models on Workers AI. It sends an alert with a suggested rule, which it first replays against the zone's last seven days of traffic. In the beta, "It never blocks, challenges, or modifies requests".

#### Fly.io
- "HIPAA at no extra cost, with the BAA pre-signed. The BAA is in the Trust Center of your dashboard on every plan, and the SOC 2 report (under NDA) on paid plans." ([pricing](https://fly.io/pricing/))

#### Hetzner
- "The scope of Hetzner's certified ISMS includes the infrastructure, operation and customer support of the data center parks in all three locations: Nuremberg, Falkenstein, and Helsinki." Ashburn, Hillsboro and Singapore are not named ([cert](https://www.hetzner.com/unternehmen/zertifizierung/)).

#### Railway
- "This status page reports incidents with significant, widespread user impact. Smaller or isolated issues won't show up here." ([status](https://status.railway.com/))

### Facts that stand out
- Fly.io has no Terraform provider and no official TypeScript SDK. Its docs point other languages to the OpenAPI spec.
- Vercel has no Go SDK. The Railway and Render Go modules are not API clients: one writes IaC files, the other is an early-access Workflows SDK.
- Only the `cloudflare` package names Cloudflare Workers as a supported runtime. No package has a `workerd` export condition.
- Railpack's docs give Go `1.23` as the default; its v0.46.1 source sets `1.26`.
- BAA terms differ. Fly.io offers one on every plan. Vercel needs Pro, Render needs Scale ($499/month), Cloudflare needs Enterprise, and Railway needs a spend threshold. Hetzner lists no BAA.

### Could not verify
- Hetzner per-plan price tables render "€ 0.00" headless, even after waiting for network idle. Only the calculator default (CPX02) is recorded. Treat Hetzner prices as a blocked headless read (2026-12-14).
- The Google Cloud compliance offerings page rendered navigation only. The per-standard pages were used.
- AWS's SOC FAQ does not say "Type II" for SOC 2; it does for SOC 1.
- The Fly.io Statuspage feed returns 25 incidents, not 50.
- The HashiCorp licensing blog showed a "Vercel Security Checkpoint" page (blocked headless read, 2026-12-14). It is not used.
- Ownership: no primary source showed a change of control. Funding rounds reported only by secondary sites are left out.
- Azure (Container Apps, Functions), Netlify and Deno Deploy were not researched.

## 2. Managed PostgreSQL

Candidates: Neon, PlanetScale (Postgres), Supabase, AWS RDS/Aurora (PostgreSQL), Google Cloud SQL/AlloyDB. Cloudflare Hyperdrive is recorded as a connection layer, not a database. No candidates added. All reads 2026-12-14 unless a cell says otherwise.

### Side by side

| Fact | Neon | PlanetScale (Postgres) | Supabase |
| --- | --- | --- | --- |
| TypeScript SDK | Driver `@neondatabase/serverless` 1.2.2 (2026-11-27), MIT, types bundled (`types`), Workers: "In serverless environments such as Vercel Edge Functions or Cloudflare Workers, WebSocket connections can't outlive a single request" ([README](https://github.com/neondatabase/serverless/blob/v1.2.2/README.md#L133-L137)). Management `@neon/sdk` 7.23.1 (2026-12-11), Apache-2.0, types bundled | No Postgres SDK. `@planetscale/database` 2.0.0 (2026-09-24) "does not work with Postgres"; docs use `@neondatabase/serverless` ([docs](https://planetscale.com/docs/postgres/connecting/neon-serverless-driver)) | `@supabase/supabase-js` 2.120.0 (2026-11-30), MIT, types bundled (`exports` `types`), Workers: "We support Cloudflare Workers runtime environments" ([README](https://github.com/supabase/supabase-js/blob/v2.120.0/packages/core/supabase-js/README.md#L219-L221)) |
| Go SDK | No official Go SDK ([SDK list](https://neon.com/docs/reference/sdk): TypeScript, Python). Go guide uses pgx v5 ([docs](https://neon.com/docs/guides/go)) | `github.com/planetscale/planetscale-go` v0.178.0 (2026-07-09), Apache-2.0 ([LICENSE](https://github.com/planetscale/planetscale-go/blob/v0.178.0/LICENSE)); API client | No official Go SDK. Docs list community `github.com/supabase-community/supabase-go` v0.0.4 (2024-05-29), MIT ([client libs](https://supabase.com/docs/guides/api/rest/client-libs)) |
| Open standards | Postgres wire; HTTP and WebSocket via driver | Postgres wire; HTTP via Neon driver | Postgres wire; HTTP via Data API |
| Self-host | Storage engine `neondatabase/neon`, Apache-2.0 ([LICENSE](https://github.com/neondatabase/neon/blob/fa504217c61bbcaf5c512d75830564541f917f8f/LICENSE)) | None found | `supabase/supabase`, Apache-2.0 ([LICENSE](https://github.com/supabase/supabase/blob/342e6e2af614f4b43a7347bd36d7195706cb86ef/LICENSE)) |
| Free tier (read 2026-12-14) | "$0/month"; "100 CU-hours/project"; "1 GB/project, 20 GB account total" ([pricing](https://neon.com/pricing)) | None. "A payment card is required before the first database" ([docs](https://planetscale.com/docs/postgres/cluster-configuration/versions)) | "$0/month, including 500 MB database size. Free projects are paused after 1 week of inactivity." ([pricing](https://supabase.com/pricing)) |
| Entry paid price (read 2026-12-14) | Launch: "$0.106/CU-hour", storage "$0.35/GB-month"; example "Intermittent load" "$15" ([pricing](https://neon.com/pricing)) | "single-node Postgres (`PS-5`) at $5/month"; HA `PS-5` "$15", AWS us-east-1 ([pricing](https://planetscale.com/pricing)) | "Pro: from $25/month, including 8 GB disk size per project and $10/month in compute credits" ([pricing](https://supabase.com/pricing)) |
| Data regions | 8 AWS; Azure regions "deprecated" ([regions](https://neon.com/docs/introduction/regions)) | 22: 12 AWS, 7 GCP, 3 Azure ([regions](https://planetscale.com/docs/plans/regions)) | 17 specific AWS regions plus 3 "general" ([regions](https://supabase.com/docs/guides/platform/regions)) |
| Compliance (trust page) | SOC 2 Type II: listed; ISO 27001: listed, "covered by Databricks' ISO 27001"; GDPR DPA: listed (public DPA); HIPAA BAA: listed, Scale plan ([compliance](https://neon.com/docs/security/compliance), [trust](https://trust.neon.com)) | SOC 2 Type II: listed ("SOC 2 Type 2+ HIPAA available"); ISO 27001: not listed; GDPR DPA: listed; HIPAA BAA: listed ([security](https://planetscale.com/docs/security)); trust.planetscale.com: blocked headless read (2026-12-14) | SOC 2 Type II: listed; ISO 27001: listed; GDPR DPA: listed; HIPAA BAA: listed, Team and Enterprise ([security](https://supabase.com/security)) |
| Status page | [neonstatus.com](https://neonstatus.com) (status.io, not Atlassian). [History](https://neonstatus.com/pages/history/6878fc85709daa75be6c7e3c) shows 20 entries, 2026-05-14 to 2026-11-13, incl. maintenance | [planetscalestatus.com](https://www.planetscalestatus.com) (incident.io). Its `/api/v2/incidents.json` returns 25 incidents, 2026-01-08 to 2026-11-17; 14 major or critical (Vitess included) | [status.supabase.com](https://status.supabase.com) (incident.io). `/api/v2/incidents.json` returns 25 incidents, 2026-10-22 to 2026-12-02; 0 major or critical |
| Ownership or license changes | Databricks "announced its intent to acquire Neon", 2025-05-14 ([press release](https://www.databricks.com/company/newsroom/press-releases/databricks-agrees-acquire-neon-help-developers-deliver-ai-systems)) | None found | None found |
| Deprecations | `@neondatabase/api-client` replaced by `@neon/sdk` ([migrate](https://neon.com/docs/reference/migrate-api-client-to-sdk)); Azure regions deprecated; JSR driver frozen at 1.0.1 | None found for Postgres | supabase-js dropped Node 20 in 2.110.0 ([README](https://github.com/supabase/supabase-js/blob/v2.120.0/packages/core/supabase-js/README.md#L195-L199)). Postgres 17 deprecates `timescaledb`, `plv8`, `pgjwt` and others ([upgrading](https://supabase.com/docs/guides/platform/upgrading)) |
| Export and lock-in | `pg_dump`/`pg_restore`; logical replication, "Neon can act as a publisher or subscriber" ([LR](https://neon.com/docs/guides/logical-replication-guide)) | Logical replication and CDC ([docs](https://planetscale.com/docs/postgres/integrations/logical-cdc)); `pg_dump` import path documented | CLI backup ([docs](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)); restore to self-hosted ([docs](https://supabase.com/docs/guides/self-hosting/restore-from-platform)); manual logical replication ([docs](https://supabase.com/docs/guides/database/replication)) |
| Postgres majors offered | 14, 15, 16, 17, 18, 19; 18 is default ([versions](https://neon.com/docs/postgresql/postgres-version-policy)) | 17.12, 18.7 GA; 19.0 "Preview" ([versions](https://planetscale.com/docs/postgres/cluster-configuration/versions)) | 15.20, 17.12, OrioleDB-17 ([image release file](https://github.com/supabase/postgres/blob/f401c5198dbb5cf12188fe274af78d5ea40394ac/ansible/postgres_release.yml#L2-L5)) |
| Workers driver; TCP via Hyperdrive | HTTP and WebSocket driver; Hyperdrive documented ([guide](https://neon.com/docs/guides/cloudflare-workers)) | Neon driver over HTTP; Hyperdrive with `pg` documented ([tutorial](https://planetscale.com/docs/postgres/tutorials/planetscale-postgres-cloudflare-workers)) | supabase-js over HTTP; Hyperdrive documented by Cloudflare (direct connection string) |
| Branching | Yes, all plans; extra "$1.50/branch-month" | Yes; "New branches incur additional charges" ([branching](https://planetscale.com/docs/postgres/branching)) | Paid add-on, "$0.01344 per branch, per hour"; Free: "Not included" |
| PITR window at entry price | Free "6 hours (1 GB limit)"; Launch "Up to 7 days" | Default "from 2 days ago up to 5 minutes before the current time" ([PITR](https://planetscale.com/docs/postgres/backups/point-in-time-recovery)) | Pro: not included; add-on "$100 per month per 7 days retention"; daily backups 7 days |
| Built-in pooling | PgBouncer, transaction mode, "up to 10,000" connections ([pooling](https://neon.com/docs/connect/connection-pooling)) | PgBouncer, transaction mode; local or dedicated (billed) ([PgBouncer](https://planetscale.com/docs/postgres/connecting/pgbouncer)) | Supavisor shared pooler; "dedicated pooler (PgBouncer)" on Pro+ ([docs](https://supabase.com/docs/guides/database/connecting-to-postgres)) |
| pgvector | Listed in plan features | Yes ([pgvector](https://planetscale.com/docs/postgres/extensions/pgvector)) | Yes (docs page `extensions/pgvector`) |

| Fact | AWS RDS/Aurora (PostgreSQL) | Google Cloud SQL / AlloyDB | Cloudflare Hyperdrive (layer) |
| --- | --- | --- | --- |
| TypeScript SDK | `@aws-sdk/client-rds` 3.1189.0 (2026-12-10), Apache-2.0, types bundled (`types`), Workers: not stated. Data API client `@aws-sdk/client-rds-data` 3.1189.0 (2026-12-10) | `@google-cloud/cloud-sql-connector` 1.13.1 (2026-11-23), Apache-2.0, types bundled (`exports` `types`); admin `@google-cloud/sql` 0.35.0, `@google-cloud/alloydb` 3.6.0. Workers: not stated | Workers binding. Management `cloudflare` 7.5.0 (2026-12-02), Apache-2.0, types bundled (`types`) |
| Go SDK | `github.com/aws/aws-sdk-go-v2/service/rds` v1.137.1 (2026-12-10), Apache-2.0 | `cloud.google.com/go/cloudsqlconn` v1.27.2 (2026-12-02); `cloud.google.com/go/alloydbconn` v1.21.0 (2026-12-10); Apache-2.0 | `github.com/cloudflare/cloudflare-go/v7` v7.16.0 (2026-12-02), Apache-2.0 |
| Open standards | Postgres wire; Data API over HTTPS (Aurora) | Postgres wire | Postgres and MySQL wire |
| Self-host | n/a (PostgreSQL itself) | AlloyDB Omni, "Downloadable edition of AlloyDB" ([Omni](https://cloud.google.com/alloydb/omni)); license not read | n/a |
| Free tier (read 2026-12-14) | New accounts: "up to $200 in credits ... over 6 months" ([free](https://aws.amazon.com/free/)) | Cloud SQL: "$300 in free credits" for new customers. AlloyDB Express: "50 compute units and 2 GB of storage per billing account for the first 12 months" ([pricing](https://cloud.google.com/alloydb/pricing)) | Included in Workers Free: "100,000 / day" queries ([pricing](https://developers.cloudflare.com/hyperdrive/platform/pricing/)) |
| Entry paid price (read 2026-12-14) | db.t4g.micro Single-AZ $0.016/hour, us-east-1, plus storage ([pricing](https://aws.amazon.com/rds/postgresql/pricing/), price file published 2026-12-11) | db-f1-micro "$0.0105 / 1 hour", Iowa, not covered by SLA ([pricing](https://cloud.google.com/sql/pricing)) | Workers Paid "minimum charge of $5 USD per month"; queries "Unlimited" |
| Data regions | 38 named locations in the RDS PostgreSQL price file (incl. 2 GovCloud and Los Angeles) | Cloud SQL pricing region menu: 46 | Cloudflare network; origin is the database's region |
| Compliance (trust page) | SOC 2, ISO 27001: [scope table](https://aws.amazon.com/compliance/services-in-scope/) blocked headless read (2026-12-14); GDPR DPA: listed ([GDPR](https://aws.amazon.com/compliance/gdpr-center/)); HIPAA BAA: listed, RDS PostgreSQL and Aurora eligible ([HIPAA](https://aws.amazon.com/compliance/hipaa-eligible-services-reference/)) | SOC 2: listed, Cloud SQL and AlloyDB in "Services in scope" ([SOC 2](https://cloud.google.com/security/compliance/soc-2)); ISO 27001: product scope not rendered; GDPR DPA: listed ([CDPA](https://cloud.google.com/terms/data-processing-addendum)); HIPAA BAA: listed ([HIPAA](https://cloud.google.com/security/compliance/hipaa)) | Blocked headless read (2026-12-14) ([trust hub](https://www.cloudflare.com/trust-hub/compliance-resources/)) |
| Status page | [health.aws.amazon.com](https://health.aws.amazon.com/health/status) | [status.cloud.google.com](https://status.cloud.google.com/) | [cloudflarestatus.com](https://www.cloudflarestatus.com) (Atlassian): the 50 most recent incidents span 2026-11-28 to 2026-12-13; 2 rated major or critical; none name Hyperdrive |
| Ownership or license changes | None | None | None found |
| Deprecations | PostgreSQL 11 to 13 past RDS end of standard support; Extended Support pricing applies ([calendar](https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html)) | Cloud SQL 9.6 to 12 end of standard support "February 1, 2025", 13 "February 1, 2026" ([versions](https://cloud.google.com/sql/docs/postgres/db-versions)) | None found |
| Export and lock-in | `pg_dump`; logical replication (`rds.logical_replication`); snapshot export to S3 in "Apache Parquet format" ([export](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_ExportSnapshot.html)) | SQL dump or CSV to Cloud Storage ([import-export](https://cloud.google.com/sql/docs/postgres/import-export)); logical replication and decoding ([LR](https://cloud.google.com/sql/docs/postgres/replication/configure-logical-replication)) | Stateless proxy; config holds an origin connection string |
| Postgres majors offered | RDS 11 to 18; Aurora 11 to 18 (Aurora 18 released 11 June 2026) ([Aurora](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraPostgreSQLReleaseNotes/aurorapostgresql-release-calendar.html)) | Cloud SQL 9.6 to 18, "PostgreSQL 18 (default)"; AlloyDB 14 to 18, 18 default ([AlloyDB](https://cloud.google.com/alloydb/docs/db-version-policies)) | "`9.0` to `18.x`" ([supported](https://developers.cloudflare.com/hyperdrive/reference/supported-databases-and-features/)) |
| Workers driver; TCP via Hyperdrive | Data API over HTTPS (Aurora); Hyperdrive documents "AWS RDS and Aurora" | No HTTP driver; Hyperdrive documents Cloud SQL; AlloyDB not named (Cloudflare docs search: "No results found") | Documented providers include Neon, PlanetScale, Supabase, AWS RDS and Aurora, Google Cloud SQL ([index](https://developers.cloudflare.com/hyperdrive/llms.txt)) |
| Branching | No branching; Aurora clones use "a copy-on-write protocol" ([clone](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/Aurora.Managing.Clone.html)) | None found | n/a |
| PITR window at entry price | Retention "between 0 and 35 days"; default "one day" if unset ([retention](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_WorkingWithAutomatedBackups.BackupRetention.html)) | Enterprise edition "Up to 7 days"; Enterprise Plus "Up to 35 days" ([editions](https://cloud.google.com/sql/docs/editions-intro)) | n/a |
| Built-in pooling | RDS Proxy (separate service) ([Proxy](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/rds-proxy.html)) | Managed Connection Pooling: Enterprise Plus "Yes", Enterprise "No" | Is the pool: origin connections "~20" Free, "up to 1,500" Paid ([limits](https://developers.cloudflare.com/hyperdrive/platform/limits/)) |
| pgvector | Yes; 0.8.6 on newest column ([extensions](https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-extensions.html)) | Cloud SQL 0.8.5 ([extensions](https://cloud.google.com/sql/docs/postgres/extensions)); AlloyDB `vector` 0.8.5.google-1 | n/a |

Standard clients named in provider docs: `github.com/jackc/pgx/v5` v5.13.0 (2026-11-11), MIT (Neon Go guide); `pg` 8.23.1 (2026-09-30), MIT, no bundled types (`@types/pg` 8.23.1, 2026-08-17) (PlanetScale Node tutorial, Hyperdrive, Neon); `postgres` 4.3.0 (2026-12-08), Unlicense, types bundled, has a `workerd` export condition (Supabase "Query Postgres with Postgres.js", Hyperdrive).

### Notes

#### Neon
- Pricing page header: "Neon is a complete set of cloud backend primitives built around Lakebase Postgres, for developers, startups, and agent platforms, from Databricks."
- Workers guide: "When using Hyperdrive with Neon, use native Postgres drivers like node-postgres or Postgres.js instead of the Neon serverless driver."
- Public engine repo commits on `main` (counted with `gh api .../commits?since&until`): 1,342 in 2025-H1, 305 in 2025-H2, 5 from 2026-01-01 to 2026-12-13. Latest release tags date from 2025-07.

#### PlanetScale
- "PlanetScale Postgres supports SQL over HTTP through `@neondatabase/serverless`. `@planetscale/database` does not work with Postgres."
- Pricing: "`price` is the cluster SKU only. It does not include extra EBS beyond the included volume, extra backups, extra egress, dedicated PgBouncer, or extra replicas".

#### AWS
- Data API: "Data API doesn't require a persistent connection to the DB cluster. Instead, it provides a secure HTTP endpoint and integration with AWS SDKs."

#### Cloudflare Hyperdrive
- Supported list: "Neon currently runs Postgres 15.x"; "Supabase currently runs Postgres 15.x".
- Unsupported: "`LISTEN` and `NOTIFY`", session advisory locks, SQL-level `PREPARE`.
- "The minimum version of `node-postgres` required for Hyperdrive is `8.16.3`."

### Facts that stand out
- Neon and PlanetScale offer Postgres 19 (Neon GA, PlanetScale preview). RDS, Aurora, Cloud SQL and AlloyDB stop at 18. Hyperdrive lists "`9.0` to `18.x`".
- PlanetScale Postgres has no free tier. Its HTTP path uses Neon's driver.
- Neon's public engine repo has had 5 commits in 2026, after the Databricks acquisition (2025-05-14).
- Supabase PITR is a paid add-on on every plan; Neon's Free plan includes a 6-hour history window.
- Hyperdrive documents AWS RDS/Aurora and Cloud SQL by name; AlloyDB is not named.

### Could not verify
- PlanetScale trust center and Cloudflare compliance page: blocked headless read (2026-12-14).
- AWS SOC 2 and ISO 27001 scope for RDS: table did not render headless.
- Google ISO 27001 product scope for Cloud SQL and AlloyDB.
- AlloyDB Omni license terms.
- Whether Neon's engine development moved to a private repository; no statement found.

## 3. Managed Valkey and Redis

Candidates: Upstash, AWS ElastiCache (Valkey), Google Memorystore (Valkey), Redis Cloud, Aiven for Valkey. No candidates added. All reads 2026-12-14 unless a cell says otherwise.

Upstream engines: Valkey 9.2.2 (released 2026-12-09), Redis Open Source 8.12.2 (released 2026-12-08), per GitHub releases.

### Side by side

| Fact | Upstash | AWS ElastiCache (Valkey) | Google Memorystore (Valkey) |
| --- | --- | --- | --- |
| TypeScript SDK | `@upstash/redis` 1.41.1 (2026-11-24), MIT, types bundled (`types`), has a `./cloudflare` export; Workers: "Cloudflare Workers" listed as a target ([README](https://github.com/upstash/redis-js/blob/25524427a3f0c1411d4258e19fa4b73cd42e1bba/README.md#L15-L19)) | `@aws-sdk/client-elasticache` 3.1189.0 (2026-12-10), Apache-2.0, types bundled (`types`); management only. Workers: not stated | `@google-cloud/memorystore` 0.16.0 (2026-12-08), Apache-2.0, types bundled (`types`); management only. Workers: not stated |
| Go SDK | No official Go Redis SDK (upstash org has Go repos for QStash, Vector, Workflow, Blob) | `github.com/aws/aws-sdk-go-v2/service/elasticache` v1.67.1 (2026-12-10), Apache-2.0 | `cloud.google.com/go/memorystore` v1.9.0 (2026-11-10), Apache-2.0 |
| Clients named in docs | Node `ioredis`; Go `redigo` ([connect](https://upstash.com/docs/redis/howto/connect-client)) | GLIDE for IAM on public endpoints ([connect](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/connecting-public-endpoint.html)); client guide examples are "redis-py, PHPRedis, and Lettuce" ([guide](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/BestPractices.Clients.redis.html)) | Valkey GLIDE, incl. Go and Node.js ([samples](https://cloud.google.com/memorystore/docs/valkey/client-library-code-samples)) |
| Open standards | RESP over TCP; REST over HTTPS: "Upstash supports both native Redis TCP and HTTPS REST." | RESP over TCP with TLS | RESP over TCP |
| Self-host | None found; engine source not found | Run Valkey (BSD-3-Clause) | Run Valkey (BSD-3-Clause) |
| Free tier (read 2026-12-14) | "$0/month", 250 MB, "500K commands per month" ([pricing](https://upstash.com/pricing/redis)) | New accounts: AWS credits model; pre-2025-07-15 accounts "750 hours of ElastiCache cache.t3.micro" ([pricing](https://aws.amazon.com/elasticache/pricing/)) | None for Memorystore; Google Cloud "$300 in free credits" ([pricing](https://cloud.google.com/memorystore/docs/valkey/pricing)) |
| Entry paid price (read 2026-12-14) | PAYG "$0.20 per 100K commands"; Fixed 250MB "$10/month" | cache.t4g.micro Valkey $0.0128/hour; Serverless Valkey $0.084/GB-hour plus $0.0000000023/ECPU, us-east-1 (price file published 2026-12-10) | custom-pico (1.25 GB) "$0.0308 / 1 hour"; shared-core-nano (1.4 GB) "$0.0318 / 1 hour", Iowa |
| Data regions | 18: 14 AWS, 4 GCP ([regions](https://upstash.com/docs/redis/features/globaldatabase)) | 38 locations in the ElastiCache price file (incl. 2 GovCloud and Los Angeles) | 44 regions ([locations](https://cloud.google.com/memorystore/docs/valkey/locations)) |
| Compliance (trust page) | SOC 2 Type II: listed ("a SOC 2 Type II report"); ISO 27001: not listed, "in the process"; GDPR DPA: listed; HIPAA BAA: listed, Enterprise plan ([compliance](https://upstash.com/docs/common/help/compliance)) | SOC 2 / ISO 27001: scope table blocked headless read (2026-12-14); GDPR DPA: listed (AWS GDPR DPA); HIPAA BAA: listed, ElastiCache HIPAA-eligible ([HIPAA](https://aws.amazon.com/compliance/hipaa-eligible-services-reference/)) | SOC 2: listed, Memorystore in scope ([SOC 2](https://cloud.google.com/security/compliance/soc-2)); ISO 27001: product scope not rendered; GDPR DPA: listed ([CDPA](https://cloud.google.com/terms/data-processing-addendum)); HIPAA BAA: listed ([HIPAA](https://cloud.google.com/security/compliance/hipaa)) |
| Status page | [status.upstash.com](https://status.upstash.com) (Atlassian): the 50 most recent incidents span 2024-06-03 to 2026-11-26; 19 rated major or critical | [health.aws.amazon.com](https://health.aws.amazon.com/health/status) | [status.cloud.google.com](https://status.cloud.google.com/) |
| Ownership or license changes | None found | None | None |
| Deprecations | None found | Redis OSS 5 "reached end of support on January 31, 2026" (pricing page example) | None found |
| Export and lock-in | "export your Upstash Redis database as an RDB file"; download button; "Redis Functions data will not be available in the export" ([import/export](https://upstash.com/docs/redis/howto/importexport)) | Backup export as `.rdb` to S3; "available for: node-based Valkey clusters ... and Valkey, Memcached, and Redis OSS serverless caches" ([export](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/backups-exporting.html)) | "You can export a backup to a Cloud Storage bucket"; backup files are `.rdb` ([manage backups](https://cloud.google.com/memorystore/docs/valkey/manage-backups)) |
| Engine and version | Own service; "Redis client protocol up to version `8.4`" ([compat](https://upstash.com/docs/redis/overall/compatibility)) | Valkey 7.2.6, 8.0, 8.1, 8.2, 9.0, 9.1; Redis OSS up to 7.2 ([versions](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/supported-engine-versions.html)) | Valkey 7.2, 8.0, 9.0, 9.1; "The default version is 9.1" ([versions](https://cloud.google.com/memorystore/docs/valkey/supported-versions)) |
| Engine license | Not published | Valkey: BSD-3-Clause | Valkey: BSD-3-Clause |
| Workers access | HTTP SDK; Cloudflare documents an Upstash integration ([Cloudflare](https://developers.cloudflare.com/workers/databases/third-party-integrations/upstash/)) | TCP via `connect()` not documented. Serverless public endpoint exists for "Valkey 9.0 or later", needs IAM auth and "TLS 1.3" ([public endpoint](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/serverless-public-endpoints-chapter.html)) | Not documented |
| Persistence | "persistence is always enabled" ([durability](https://upstash.com/docs/redis/features/durability)) | Backups $0.085 per GiB-month | Automated and on-demand backups |

| Fact | Redis Cloud | Aiven for Valkey |
| --- | --- | --- |
| TypeScript SDK | No management SDK found on npm. Client `redis` (node-redis) 6.4.0 (2026-11-23), MIT, types bundled (`types`); Workers: not stated | No official TypeScript SDK found on npm. Workers: not stated |
| Go SDK | `github.com/RedisLabs/rediscloud-go-api` v0.56.0 (2026-12-08), Apache-2.0, "Go SDK for Redis Enterprise Cloud Pro" | `github.com/aiven/go-client-codegen` v0.247.0 (2026-12-08), Apache-2.0. Older `github.com/aiven/aiven-go-client/v2` v2.44.0 (2026-05-06), MIT |
| Clients named in docs | node-redis, ioredis, go-redis ([clients](https://redis.io/docs/latest/develop/clients/)) | Go `valkey-go` ([Go](https://aiven.io/docs/products/valkey/howto/connect-go)); Node `ioredis` ([Node](https://aiven.io/docs/products/valkey/howto/connect-node)) |
| Open standards | RESP over TCP | RESP over TCP with TLS |
| Self-host | Redis Open Source, tri-licensed (see license row) | Run Valkey (BSD-3-Clause) |
| Free tier (read 2026-12-14) | "Free ... $0 ... Up to 30 MB" ([pricing](https://redis.io/pricing/)) | "$0/ month", "1 GB RAM per VM" ([pricing](https://aiven.io/pricing/valkey)); single node, not covered by SLA ([free tier](https://aiven.io/docs/products/valkey/concepts/valkey-free-tier)) |
| Entry paid price (read 2026-12-14) | Essentials "From $0.007/hour", "Total $5/month"; Pro "From $0.014/hour", "Minimum $200 /month" | Developer "$15/ month" (4 GB RAM); Hobbyist "$19/ month", "$0.03 / hour" |
| Data regions | AWS, Google Cloud, Azure. Regex count of region codes on the page: 34 AWS-style, 42 GCP-style ([regions](https://redis.io/docs/latest/operate/rc/supported-regions/)) | Platform cloud list: 133 codes (26 AWS, 43 Google, 39 Azure, 9 DigitalOcean, 16 UpCloud), counted by regex ([clouds](https://aiven.io/docs/platform/reference/list_of_clouds)) |
| Compliance (trust page) | SOC 2 Type II: listed ("SOC 2 Type 2 Report"); ISO 27001: listed; GDPR DPA: listed ("Data Processing Addendum"); HIPAA BAA: HIPAA listed, BAA wording not found ([trust](https://trust.redis.io)) | SOC 2 Type II: listed ("ISAE 3000/SOC2 Type II reports"); ISO 27001: listed (27001:2022 certificate); GDPR DPA: GDPR listed, DPA not on page; HIPAA BAA: HIPAA "Compliant since 2018", BAA not on page ([security](https://aiven.io/security-compliance)) |
| Status page | [status.redis.io](https://status.redis.io) (FireHydrant): blocked headless read (2026-12-14) | [status.aiven.io](https://status.aiven.io) (incident.io). `/api/v2/incidents.json` returns 25 incidents, 2026-03-01 to 2026-12-01; 11 major or critical (all Aiven services) |
| Ownership or license changes | 2024-03-20: Redis 7.4+ under RSALv2 and SSPLv1 ([blog](https://redis.io/blog/redis-adopts-dual-source-available-licensing/)). 2025-05-01: AGPLv3 added "starting with Redis 8" ([blog](https://redis.io/blog/agplv3/)) | None found |
| Deprecations | None found | Valkey 9.0.x "Aiven EOL" 2026-08-31 ([EOL](https://aiven.io/docs/platform/reference/eol-for-major-versions)). aiven-go-client: "This client will eventually be replaced by go-client-codegen" ([README](https://github.com/aiven/aiven-go-client/blob/v2.44.0/README.md#L4-L6)) |
| Export and lock-in | "Backups are saved in RDB format"; paid plans only: "Free plans cannot back up or export a database" ([backups](https://redis.io/docs/latest/operate/rc/databases/back-up-data/)) | Backups stored in the region's object storage; no user RDB download documented ([backups](https://aiven.io/docs/products/valkey/howto/configure-backups)) |
| Engine and version | Redis 7.4, 8.0, 8.2, 8.4, 8.6 ([versions](https://redis.io/docs/latest/operate/rc/changelog/version-release-notes/)) | Valkey 8.1.x, 9.0.x, 9.1.x, 9.2.x ([EOL](https://aiven.io/docs/platform/reference/eol-for-major-versions)) |
| Engine license | Redis 8: RSALv2, SSPLv1 or AGPLv3; 7.4: RSALv2 or SSPLv1; 7.2 and earlier: BSD-3-Clause ([LICENSE.txt](https://github.com/redis/redis/blob/8.12.2/LICENSE.txt#L1-L6)) | Valkey: BSD-3-Clause |
| Workers access | TCP via `connect()` not documented | Not documented |
| Persistence | Pro: backup interval 24 to 1 hours; Essentials: every 24 hours | Backups deleted "30 days after the service's deletion date" |

Standard clients named in provider docs: `github.com/redis/go-redis/v9` v9.24.1 (2026-11-27), BSD-2-Clause; `github.com/valkey-io/valkey-go` v1.0.80 (2026-11-16), Apache-2.0; `github.com/valkey-io/valkey-glide/go/v2` v2.6.1 (2026-11-17), Apache-2.0; `github.com/gomodule/redigo` v1.9.3 (2025-10-08), Apache-2.0; `ioredis` 6.1.1 (2026-12-02), MIT, types bundled, repo now `redis/ioredis`; `redis` 6.4.0 (2026-11-23), MIT; `@valkey/valkey-glide` 2.6.0 (2026-11-10), Apache-2.0. Not named by any provider doc read: `iovalkey` 0.4.0 (2026-07-27), MIT.

### Notes

#### Licenses (primary sources)
- Redis [LICENSE.txt at 8.12.2](https://github.com/redis/redis/blob/8.12.2/LICENSE.txt#L1-L6): "Starting with Redis 8, Redis Open Source is moving to a tri-licensing model" ... "your choice of: (a) the Redis Source Available License v2 (RSALv2);or (b) the Server Side Public License v1 (SSPLv1); or (c) the GNU Affero General Public License v3 (AGPLv3). Redis Open Source 7.2 and prior releases remain subject to the BSDv3 clause license".
- Redis, 2024-03-20: "Starting with Redis 7.4, Redis will be dual-licensed under the Redis Source Available License (RSALv2) and Server Side Public License (SSPLv1)".
- Redis, 2025-05-01: "Adding the OSI-approved AGPL as an additional licensing option for Redis, starting with Redis 8".
- Valkey [COPYING at 9.2.2](https://github.com/valkey-io/valkey/blob/9.2.2/COPYING#L1-L5): "BSD 3-Clause License"; "Copyright (c) 2024-present, Valkey contributors"; "Copyright (c) 2006-2020, Redis Ltd."
- Linux Foundation, 2024-03-28: "the Linux Foundation announced its intent to form Valkey, an open source alternative to the Redis in-memory, NoSQL data store" ([press release](https://www.linuxfoundation.org/press/linux-foundation-launches-open-source-valkey-community)).

#### Upstash
- Pricing: "Prod Pack" "+$200/month per database: uptime SLA, multi-zone high availability, SOC 2 report, encryption at rest and advanced monitoring".
- Import accepts "an existing backup or an RDB file".

#### AWS ElastiCache
- Pricing: "Valkey is priced 20% lower than Redis OSS".
- Serverless minimum: "100 MB per cache for ElastiCache Serverless for Valkey".

#### Redis Cloud
- Backups: "If the database is comprised of multiple shards, an RDB file will be created for each shard".

### Facts that stand out
- Only Upstash documents Workers access (HTTP SDK, plus a Cloudflare integration page). The others document no Workers path.
- ElastiCache and Memorystore offer Valkey 9.1; Aiven offers 9.2.x; upstream is 9.2.2. ElastiCache offers no Redis 8.
- Redis Cloud runs Redis under RSALv2/SSPLv1/AGPLv3; the three Valkey services run a BSD-3-Clause engine.
- Upstash, ElastiCache, Memorystore and Redis Cloud (paid) document RDB export. Aiven documents none.

### Could not verify
- Redis status page: renders "Loading..." headless (2026-12-14).
- AWS SOC 2 and ISO 27001 scope for ElastiCache: table did not render headless.
- Google ISO 27001 product scope for Memorystore.
- Upstash engine implementation and license: no source repository found.
- Redis Cloud and Aiven region counts are regex counts over page text, not official totals.

## 4. Authentication

Candidates: Better Auth (library), Auth.js (library), Ory (Kratos/Hydra/Polis and Ory Network), Keycloak (self-host), Zitadel (self-host and cloud), WorkOS, Clerk, Supabase Auth, Stytch, and Auth0 (added).
Auth0 (Okta) is added as a hosted peer: three other candidates publish migration guides from it ([WorkOS](https://workos.com/docs/migrate/auth0), [Better Auth](https://better-auth.com/docs/guides/auth0-migration-guide), [Zitadel](https://zitadel.com/docs/guides/migrate/sources/auth0)).

All facts read 2026-12-14. npm and Go versions come from `npm view <pkg> --json` (`dist-tags.latest`, `time[<version>]`) and `proxy.golang.org/<module>/@latest`. Licenses come from `gh api repos/O/R`.

### Side by side: libraries and self-hostable servers

| Fact | Better Auth | Auth.js | Ory | Keycloak | Zitadel |
| --- | --- | --- | --- | --- | --- |
| TypeScript SDK | `better-auth` 1.7.30 (2026-12-07), MIT, types bundled (`types` and `exports` types) | `next-auth` 4.24.15 (2026-07-20), ISC, types bundled (`types`); `beta` tag 5.0.0-beta.32 (2026-07-20); `@auth/core` 0.41.3 (2026-07-20) | `@ory/client-fetch` 1.22.66 (2026-07-28), Apache-2.0, types bundled (`types`) | `@keycloak/keycloak-admin-client` 26.8.2 (2026-11-05), Apache-2.0, types bundled (`types`) | `@zitadel/sdk` 4.1.2 (2026-04-02), Apache-2.0, types bundled (`types` and `exports` types) ([pkg](https://github.com/zitadel/zitadel-node/blob/v4.1.2/package.json)) |
| React 19 SDK | `better-auth/react` subpath of 1.7.30; peer react `^18.0.0 \|\| ^19.0.0` | `next-auth/react` subpath of 4.24.15; peer react `^17.0.2 \|\| ^18 \|\| ^19` | `@ory/elements-react` 1.5.0 (2026-11-30); peer react `^18.0.0 \|\| ^19.0.0 \|\| ^19.0.0-0` | No React package; `keycloak-js` 26.2.5 (2026-10-27): "A client-side JavaScript OpenID Connect library" | `@zitadel/react` 1.1.1 (2026-01-30), MIT, "Wraps oidc-client-ts"; no react peer declared |
| Workers support | "Cloudflare Workers enable Node.js compatibility by default from compatibility date `2026-08-04`" ([guide](https://better-auth.com/docs/guides/cloudflare)) | "you can run the core Auth.js functionality on any JavaScript runtime you choose" ([edge guide](https://authjs.dev/guides/edge-compatibility)) | Token validation at the edge, "community-maintained" ([doc](https://www.ory.com/docs/integrates-with/edge-token-validation/cloudflare-workers)) | not stated | not stated |
| Go SDK | no official Go SDK | no official Go SDK | `github.com/ory/client-go` v1.22.103 (2026-12-11), Apache-2.0 | no official Go SDK | `github.com/zitadel/zitadel-go/v3` v3.30.1 (2026-11-17), Apache-2.0 |
| OIDC provider; MCP auth | Yes: `@better-auth/oauth-provider` implements "OAuth 2.1, OpenID Connect Core, and RFC 8414" ([doc](https://better-auth.com/docs/plugins/oauth-provider)); `@better-auth/mcp` ([doc](https://better-auth.com/docs/plugins/mcp)) | No provider role found in docs read | Hydra "is OpenID certified" ([doc](https://www.ory.com/docs/security-compliance/compliance-and-certifications)); MCP guide ([doc](https://www.ory.com/docs/guides/mcp/hydra-oauth)) | OIDC and SAML IdP; MCP guide "Using Keycloak as an authorization server for Model Context Protocol (MCP) servers" ([doc](https://www.keycloak.org/securing-apps/mcp-authz-server)) | OpenID certified badge ([site](https://zitadel.com/pricing)); RFC 7591 dynamic client registration ([doc](https://zitadel.com/docs/guides/integrate/dynamic-client-registration), [commit 2026-07-30](https://github.com/zitadel/zitadel/commit/f34cc45eac5b550822755817b923550622a29bf1)) |
| SAML SSO; SCIM | SAML via `@better-auth/sso` ([doc](https://better-auth.com/docs/plugins/sso/saml)); inbound SCIM 2.0 via `@better-auth/scim` ([doc](https://better-auth.com/docs/plugins/scim)) | SAML through the BoxyHQ SAML provider ([doc](https://authjs.dev/getting-started/providers/boxyhq-saml)); SCIM not found | SAML and SCIM directory sync through Ory Polis ([doc](https://www.ory.com/docs/polis/directory-sync)) | SAML IdP; "SCIM API (supported)" since 26.8.0 ([notes](https://www.keycloak.org/docs/latest/release_notes/index.html#scim-api-supported)) | SAML IdP ([doc](https://zitadel.com/docs/guides/integrate/login/saml)); "SCIM v2 service provider interface" ([doc](https://zitadel.com/docs/guides/manage/user/scim2)) |
| Passkeys | `@better-auth/passkey` ([doc](https://better-auth.com/docs/plugins/passkey)) | "experimental and not recommended for production use" ([doc](https://authjs.dev/getting-started/authentication/webauthn)) | Yes ([doc](https://www.ory.com/docs/network/kratos/passwordless/passkeys-mobile)) | "Passkeys integration (supported)" since 26.4.0 ([notes](https://www.keycloak.org/docs/latest/release_notes/index.html#passkeys-integration-supported)) | Listed row "Passkeys" ([pricing detail](https://zitadel.com/pricing/detail)) |
| Self-host | Library in your app, MIT ([LICENSE](https://github.com/better-auth/better-auth/blob/v1.7.30/LICENSE.md)) | Library in your app, ISC ([LICENSE](https://github.com/nextauthjs/next-auth/blob/next-auth%404.24.15/LICENSE)) | Kratos, Hydra: Apache-2.0, v26.2.0 (2026-03-20) ([LICENSE](https://github.com/ory/kratos/blob/v26.2.0/LICENSE)); paid "Ory Enterprise License" ([pricing](https://www.ory.com/pricing)) | Apache-2.0, 26.8.2 (2026-11-05) ([LICENSE](https://github.com/keycloak/keycloak/blob/26.8.2/LICENSE.txt)) | AGPL-3.0-only server, v4.22.0 (2026-12-09); listed paths Apache-2.0 ([LICENSING](https://github.com/zitadel/zitadel/blob/v4.22.0/LICENSING.md#L3-L20)) |
| Free tier, MAU (read 2026-12-14) | Library free; Infrastructure "Starter" "$0/ month" ([pricing](https://www.better-auth.com/pricing)) | not applicable (library) | "Developer" "Free"; 0 production environments ([pricing](https://www.ory.com/pricing)) | not applicable (self-host) | "US$0/Month", "100 Daily Active Users" ([pricing](https://zitadel.com/pricing)) |
| Entry paid; per extra MAU (read 2026-12-14) | Infrastructure "Pro" "$20/ month"; not MAU-priced | not applicable | "Production" "$770 / year"; "$0.14 / aDAU / month" | not applicable | "PRO" "US$100/Month", "25'000 Daily Active Users per month included"; DAU unit size not stated |
| Enterprise SSO connection (read 2026-12-14) | Infrastructure Pro: "1 connection, then $50/month per connection" | not applicable | Growth ($9,350/year) lists "B2B SSO (OIDC only)"; per-connection price not stated | not applicable | Pro: "3 identity providers included"; calculator unit price $100 ([detail](https://zitadel.com/pricing/detail)) |
| Data regions | Your infrastructure | Your infrastructure | Personal data held per region; EU and US named; "Global" and "US Continental" for enterprise ([doc](https://www.ory.com/docs/security-compliance/personal-data-location)) | Your infrastructure | "Data Residency: EU, US, Switzerland, Australia" ([pricing](https://zitadel.com/pricing)) |
| Compliance (trust page) | not applicable (library) | not applicable (library) | SOC 2 Type II: listed; ISO 27001: listed; GDPR DPA: listed; HIPAA BAA: not listed ([trust](https://trust.ory.com/)) | not applicable (self-hosted software) | SOC 2 Type II: listed; ISO 27001: listed; GDPR DPA: listed; HIPAA BAA: not listed ([trust](https://zitadel.com/trust)) |
| Status page | not applicable | not applicable | [status.ory.com](https://status.ory.com/) (Uptime.com); RSS holds 73 notices, 2023-07-13 to 2026-12-08 | not applicable | [zitadelstatus.com](https://www.zitadelstatus.com/) (incident.io); its `/api/v2/incidents.json` returned 5 incidents, 2025-09-18 to 2026-09-09; 2 major or critical |
| Ownership or license changes | Took over Auth.js (2025-09-22); Vercel acquisition announced 2026-07-07 ([Vercel](https://vercel.com/blog/vercel-acquires-better-auth)) | Maintained by the Better Auth team since 2025-09-22 ([post](https://better-auth.com/blog/authjs-joins-better-auth)) | Acquired BoxyHQ; SAML Jackson became Ory Polis (2025-05-29) ([post](https://www.ory.com/blog/introducing-ory-polis-for-enterprise-single-sign-on)) | CNCF Incubating since 2023-04-10 ([CNCF](https://www.cncf.io/projects/keycloak/)) | Apache-2.0 to AGPL-3.0 with v3 (see Notes) |
| Deprecations | none found in pages read | Security and urgent fixes only (see Notes); v5 is still on the `beta` tag | none found in pages read | none found in pages read | none declared; Node docs install `@zitadel/zitadel-node`, which returns 404 on npm ([doc](https://zitadel.com/docs/sdk-examples/client-libraries/node)) |
| Export and lock-in | Users live in your database | Users live in your database (adapters) | Admin API `include_credential` returns `hashed_password` ([spec](https://github.com/ory/kratos/blob/v26.2.0/spec/api.json#L4327)) | `kc.sh export --users <strategy>` to JSON ([doc](https://www.keycloak.org/server/importExport)) | `/admin/v1/export` with `with_passwords` "to include the hashed_passwords" ([doc](https://zitadel.com/docs/guides/migrate/sources/zitadel)) |

### Side by side: hosted services

| Fact | WorkOS | Clerk | Supabase Auth | Stytch | Auth0 |
| --- | --- | --- | --- | --- | --- |
| TypeScript SDK | `@workos-inc/node` 12.5.0 (2026-12-10), MIT, types bundled (`types`) | `@clerk/backend` 3.39.0 (2026-12-11), MIT, types bundled (`exports` types) | `@supabase/supabase-js` 2.120.0 (2026-11-30), MIT, types bundled (`types` and `exports` types) | `stytch` 14.3.1 (2026-12-03), MIT, types bundled (`types` and `exports` types) | `auth0` 7.10.0 (2026-12-09), MIT, types bundled (`types` and `exports` types) |
| React 19 SDK | `@workos-inc/authkit-react` 0.16.3 (2026-09-30); peer react `>=17` | `@clerk/react` 6.22.1 (2026-12-11); peer react `~19.0.3 \|\| ~19.1.4 \|\| ~19.2.3 \|\| ~19.3.0-0` (and `^18.0.0`) | No auth React package; `@supabase/auth-ui-react` 0.4.7 (2024-01-04), repo archived | `@stytch/react` 20.4.1 (2026-12-03); peer react `>= 17.0.2` | `@auth0/auth0-react` 2.31.0 (2026-12-01); peer react `~19.0.1 \|\| ~19.1.2 \|\| ^19.2.1` (and 16-18) |
| Workers support | `workerd` and `edge-light` export conditions map to `lib/index.worker.*` (npm `exports`) | "Node.js `>=20.9.0` (or later) or any V8 isolates runtime" ([README](https://github.com/clerk/javascript/blob/e57750b047b66efcce6dffc8cd09357898fa384f/packages/backend/README.md#L34)) | "We support Cloudflare Workers runtime environments." ([README](https://github.com/supabase/supabase-js/blob/v2.120.0/packages/core/supabase-js/README.md#L219-L221)) | SDK: not stated; MCP guide app "can also be deployed as a Cloudflare Worker" ([guide](https://stytch.com/docs/connected-apps/guides/mcp-servers-cloudflare)) | README lists "Cloudflare Workers" ([README](https://github.com/auth0/node-auth0/blob/v7.10.0/README.md#L683-L687)) |
| Go SDK | `github.com/workos/workos-go/v11` v11.0.0 (2026-12-10), MIT | `github.com/clerk/clerk-sdk-go/v2` v2.11.1 (2026-11-30), MIT | no official Go SDK; docs list community `supabase-go` ([doc](https://supabase.com/docs/guides/api/rest/client-libs)): proxy `@latest` v0.0.4 (2024-05-29), MIT | `github.com/stytchauth/stytch-go/v18` v18.1.1 (2026-12-03), MIT | `github.com/auth0/go-auth0/v3` v3.14.0 (2026-12-09), MIT |
| OIDC provider; MCP auth | Connect is "built on top of ... OAuth 2.0 and OpenID Connect" ([doc](https://workos.com/docs/authkit/connect)); AuthKit "is a spec-compatible OAuth authorization server" for MCP ([doc](https://workos.com/docs/authkit/mcp)) | OAuth apps, dynamic client registration ([doc](https://clerk.com/docs/guides/configure/auth-strategies/oauth/how-clerk-implements-oauth)); MCP on Workers guide ([doc](https://clerk.com/docs/guides/ai/mcp/cloudflare-workers)) | "can act as an OAuth 2.1 and OpenID Connect (OIDC) identity provider" ([doc](https://supabase.com/docs/guides/auth/oauth-server)); MCP auth ([doc](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication)) | Connected Apps: "an OAuth and OIDC Authorization server" ([doc](https://stytch.com/docs/connected-apps/overview)); MCP ([doc](https://stytch.com/docs/connected-apps/guides/mcp-auth-overview)) | "Auth0 primarily uses OpenID Connect (OIDC)" ([doc](https://auth0.com/docs/troubleshoot/customer-support/manage-subscriptions/export-data)); pricing lists "Secure Agentic AI workflows" |
| SAML SSO; SCIM | SSO and Directory Sync priced per connection ([pricing](https://workos.com/pricing)) | SAML, OIDC, EASIE connections; Directory Sync "uses ... (SCIM) 2.0" ([doc](https://clerk.com/docs/guides/configure/auth-strategies/enterprise-connections/directory-sync)) | "SAML 2.0 support is offered on plans Pro and above" ([doc](https://supabase.com/docs/guides/auth/enterprise-sso/auth-sso-saml)); SCIM: no page in docs index | "5 SSO or SCIM Connections" free ([pricing](https://stytch.com/pricing)) | Free plan: "1 Enterprise Connection", "SCIM (NEW)" ([pricing](https://auth0.com/pricing)) |
| Passkeys | Included in AuthKit ([doc](https://workos.com/docs/authkit/passkeys)) | Pro and Business only ([pricing](https://clerk.com/pricing)) | "Passkey support is experimental" ([doc](https://supabase.com/docs/guides/auth/passkeys)) | Yes ([doc](https://stytch.com/docs/consumer-auth/authentication/passkeys/overview)) | "Included" on all plans ([pricing](https://auth0.com/pricing)) |
| Self-host | not listed on pricing page | not listed on pricing page | Server `supabase/auth` MIT, v2.199.0 (2026-11-25) ([LICENSE](https://github.com/supabase/auth/blob/v2.199.0/LICENSE)) | not listed on pricing page | No; Enterprise add-on "Private Deployment" |
| Free tier, MAU (read 2026-12-14) | "First 1M MAUs" "Free" ([pricing](https://workos.com/pricing)) | Hobby: "50,000 MRU limit per app"; bills retained users, not MAU ([pricing](https://clerk.com/pricing)) | Free: "50,000 monthly active users", 2 active projects ([pricing](https://supabase.com/pricing)) | "10,000 monthly active users and AI agents" ([pricing](https://stytch.com/pricing)) | Free: "Up to 25,000 monthly active users" ([pricing](https://auth0.com/pricing)) |
| Entry paid; per extra MAU (read 2026-12-14) | Usage-based; "Each additional 1M MAUs" "$2,500/mo" | Pro "$25/mo ($20/mo billed annually)"; 50,001-100,000 MRU "$0.02/mo each" | Pro "from $25/month"; "100,000 monthly active users (then $0.00325 per MAU)" | Base "$0"; per-MAU rate not printed in plan table (see Notes) | Essentials "$35/month" (B2C) or "$150/month" (B2B) at 500 MAU; priced by MAU tier, no per-MAU rate |
| Enterprise SSO connection (read 2026-12-14) | "$125/ea" (1-15), "$100/ea" (16-30), "$80/ea" (31-50), "$65/ea" (51-100) | 1 included per app on paid plans; "$75/mo each" (2-15) | SAML: "50 included, then $0.015 per MAU" (Pro) | 5 included; "$125/connection" | B2B Essentials: 3 included, "$100/month ($1,100/year) per additional connection (max 30 total)" |
| Data regions | not stated in docs index or security page | "Clerk does not offer regional data residency or region selection" ([security](https://clerk.com/security)) | 17 specific AWS regions plus 3 general regions ([doc](https://supabase.com/docs/guides/platform/regions)) | not stated in pages read | Public cloud: US, AU, CA, EU, JP, UK ([doc](https://auth0.com/docs/troubleshoot/customer-support/operational-policies/public-cloud-service-endpoints)); status page lists 10 environments |
| Compliance (trust page) | SOC 2 Type II: listed; ISO 27001: not listed; GDPR DPA: listed; HIPAA BAA: listed, enterprise plans ([trust](https://trust.workos.com/), [security](https://workos.com/security)) | SOC 2 Type II: listed; ISO 27001: "Not held"; GDPR DPA: listed; HIPAA BAA: listed, Enterprise plan ([security](https://clerk.com/security)) | SOC 2 Type II: listed; ISO 27001: listed; GDPR DPA: listed; HIPAA BAA: listed, Team and Enterprise ([security](https://supabase.com/security)) | SOC 2 Type II: listed; ISO 27001: listed (Twilio scope); GDPR DPA: listed (Twilio DPA); HIPAA BAA: listed, Enterprise ([Twilio](https://www.twilio.com/en-us/legal/security-overview), [pricing](https://stytch.com/pricing)) | SOC 2 (type not shown): listed; ISO 27001: listed; GDPR DPA: listed; HIPAA: listed ([Okta trust](https://security.okta.com/)) |
| Status page | [status.workos.com](https://status.workos.com) (Atlassian Statuspage): the 50 most recent incidents span 2026-05-14 to 2026-12-13; 21 rated major or critical | [status.clerk.com](https://status.clerk.com/) (incident.io): API returned 25 incidents, 2026-05-26 to 2026-11-23; 4 major or critical | [status.supabase.com](https://status.supabase.com/) (incident.io): API returned 25 incidents, 2026-10-22 to 2026-12-02; 0 major or critical | [status.stytch.com](https://status.stytch.com/history) (Instatus): RSS holds 29 notices, 2023-09-20 to 2026-12-03; Live API "100.00%" Oct-Dec 2026 | [status.auth0.com](https://status.auth0.com/) (own page): US-1 "Past 12 months: 99.99% uptime" |
| Ownership or license changes | none found in sources read | none found in sources read | Auth server is "a fork of the GoTrue project, originally created by Netlify" ([doc](https://supabase.com/docs/guides/auth/architecture)) | Twilio acquisition announced 2025-10-30, completed 2025-11-14 (see Notes) | Okta completed acquisition 2021-05-03 ([Okta](https://investor.okta.com/news-and-events/news-releases/news-details/2021/Okta-Completes-Acquisition-of-Auth0-05-03-2021)) |
| Deprecations | none found in pages read | `@clerk/clerk-react` deprecated for `@clerk/react` (npm `deprecated`) | `@supabase/auth-helpers-nextjs` deprecated on npm; `supabase-community/auth-ui` archived | none found in pages read | none found in pages read |
| Export and lock-in | Dashboard CSV without hashes; hashes only through support ([doc](https://workos.com/docs/migrate/export-from-workos)) | Dashboard CSV "includes the users' password digests" ([doc](https://clerk.com/docs/guides/development/migrating/export-from-clerk)) | Users stored "in the Auth schema" of the project database ([doc](https://supabase.com/docs/guides/auth/users)); hash export not described in pages read | Search users API and export utility; hashes through support ([doc](https://stytch.com/docs/resources/migrations/exporting-from-stytch)) | Management API Bulk User Export; hashes by support ticket, not on Free ([doc](https://auth0.com/docs/troubleshoot/customer-support/manage-subscriptions/export-data)) |

### Notes

#### Better Auth and Auth.js
- Auth.js announcement, 2025-09-22: "Auth.js, formerly known as NextAuth.js, is now being maintained and overseen by Better Auth team" ([post](https://better-auth.com/blog/authjs-joins-better-auth)). Same post: "we’ll keep addressing security patches and urgent issues as they come up."
- Auth.js maintainers' discussion, opened 2025-09-26: "maintenance will continue for security and urgent issues" ([discussion](https://github.com/nextauthjs/next-auth/discussions/13252)).
- Auth.js README banner: "Auth js is now part of [Better Auth] ... We recommend new projects to start with Better Auth unless there are some very specific feature gaps (most notably stateless session management without a database)." ([README](https://github.com/nextauthjs/next-auth/blob/a1a16a5a7780488c7449feece410033f445d0b31/README.md#L21)). The authjs.dev footer reads "Auth.js © Better Auth Inc. - 2026".
- `nextauthjs/next-auth`: last GitHub release `next-auth@4.24.15` (2026-07-20); last push 2026-07-22 (`gh api`).
- Vercel post, 2026-07-07: "Vercel is acquiring [Better Auth], the company behind the open source TypeScript authentication library" and "The library remains free and open source under MIT, retains its name" ([Vercel](https://vercel.com/blog/vercel-acquires-better-auth)). Better Auth post: "Better Auth is joining Vercel" ([post](https://better-auth.com/blog/better-auth-joins-vercel)).
- Better Auth Infrastructure is "a paid service" for a dashboard, security and email ([doc](https://better-auth.com/docs/infrastructure/introduction)). Its pricing page still lists Starter, Pro and Enterprise (read 2026-12-14).

#### Ory
- Ory Network bills per "aDAU". Production includes a "$21.00" monthly credit; Growth "$0.12 / aDAU / month" ([pricing](https://www.ory.com/pricing)).
- Kratos schema `identityCredentialsPassword.hashed_password`: "HashedPassword is a hash-representation of the password." ([spec](https://github.com/ory/kratos/blob/v26.2.0/spec/api.json#L1214-L1218)).
- `boxyhq/jackson` now resolves to `ory/polis` on GitHub (Apache-2.0).
- Go proxy `@latest` for `github.com/ory/kratos` is v1.3.1 (2024-10-28), while the newest GitHub release is v26.2.0 (2026-03-20).

#### Zitadel
- Blog, 2025-03-13: "Core (our backend), Console, and the Hosted-Login are moving to AGPL 3.0" and "Proto Service Definitions, APIs, and SDKs remain under Apache 2.0" ([blog](https://zitadel.com/blog/apache-to-agpl)).
- LICENSE changed in commit "chore!: Introduce ZITADEL v3 (#9645)", 2025-04-02 ([commit](https://github.com/zitadel/zitadel/commit/07ce3b69055a9277a93492dd405af01066a72335)). The GitHub release v3.0.0 is dated 2025-05-02 ([release](https://github.com/zitadel/zitadel/releases/tag/v3.0.0)).
- Two Node packages exist: `@zitadel/node` 3.0.28 (2025-11-12) and `@zitadel/sdk` 4.1.2 (repo `zitadel/zitadel-node`). Its README: "this SDK is tailored for service users and is not intended for user authentication scenarios" ([README](https://github.com/zitadel/zitadel-node/blob/v4.1.2/README.md)).
- The site banner reads "Zitadel Next is here. Try local auth in about a minute." and labels it "Alpha" ([page](https://zitadel.com/next)).

#### Keycloak
- "Keycloak was accepted to CNCF on April 10, 2023 at the **Incubating** maturity level." ([CNCF](https://www.cncf.io/projects/keycloak/)).

#### Stytch
- Stytch blog, 2025-10-30: "We’re excited to share that Stytch is now a part of Twilio." ([post](https://stytch.com/blog/stytch-joins-twilio)). Changelog, 2025-11-14: "It’s official, Twilio’s acquisition of Stytch is now final!" ([changelog](https://changelog.stytch.com/announcements/2025-11-14-a-new-chapter-begins-stytch-joins-twilio)).
- `stytch.com/docs/resources/security-and-trust/security` redirects to Twilio's security overview. That page defines "Twilio Services" to include the platform "branded as “Stytch”" and lists ISO/IEC 27001 for "Twilio Services" and SOC 2 Type 2 for "All Services".
- Per-MAU price: the FAQ example says "you'd be charged the base MAU rate, e.g. either $0.00 or $0.05 after your plan's free MAU allotment". The page's calculator config holds `"perUnitPrice":0.2` for MAU (raw HTML).

#### WorkOS, Clerk, Auth0
- WorkOS: "WorkOS deliberately doesn't offer an API or dashboard export of password hashes." ([doc](https://workos.com/docs/migrate/export-from-workos)).
- Clerk: Directory Sync billing "starts January 1, 2027" ([pricing](https://clerk.com/pricing)).
- Auth0: "The only information which is not available through the API (for security reasons) are the password hashes of your Auth0-hosted database users and private keys." ... "This operation is not available for our Free subscription tier" ([doc](https://auth0.com/docs/troubleshoot/customer-support/manage-subscriptions/export-data)).

### Facts that stand out
- Five ownership changes touch this set: Okta–Auth0 (2021-05-03), Ory–BoxyHQ (2025-05-29), Better Auth–Auth.js (2025-09-22), Twilio–Stytch (completed 2025-11-14), and Vercel–Better Auth (announced 2026-07-07).
- Password-hash export takes three forms. Ory and Zitadel return hashes from an admin API. Clerk returns them in a dashboard CSV. WorkOS, Stytch and Auth0 release them only through support; Auth0 does not offer this on Free. The Keycloak export guide does not say whether hashes are included.
- Free tiers use different units: MAU (WorkOS 1M, Supabase 50,000, Auth0 25,000, Stytch 10,000), retained users (Clerk 50,000 MRU), and daily active users (Zitadel 100 DAU; Ory bills aDAU).
- Of the ten server SDKs checked, only `@workos-inc/node` publishes a `workerd` export condition. Supabase, Auth0 and Clerk state Workers support in their READMEs.
- Better Auth, Ory, Keycloak, WorkOS, Clerk, Supabase and Stytch document an authorization-server role for MCP clients. Zitadel added RFC 7591 registration in a commit that names MCP clients. Auth.js: none found. Auth0: not verified.

### Could not verify
- Stytch per-extra-MAU price: the plan table does not print it. Only an FAQ example and a calculator value were found (see Notes).
- Zitadel DAU unit size behind the $50 calculator unit price. Ory per-SSO-connection price and full region list.
- Auth0 MCP docs: the index file `auth0.com/_llms/en/ai-agents-and-mcp.txt` returned 404 (2026-12-14).
- Data regions for WorkOS, Stytch and Better Auth Infrastructure. Status and trust pages for Better Auth Infrastructure: `status.better-auth.com` returned Vercel `DEPLOYMENT_NOT_FOUND`.
- `trust.stytch.com` did not resolve (DNS). Stytch compliance comes from the pricing FAQ and Twilio's page.
- Supabase SCIM support and password-hash export: no page found in the docs index.
- Whether Keycloak `kc.sh export` output includes password hashes: the guide does not say.
- incident.io pages (Clerk, Supabase, Zitadel) are not Atlassian Statuspage. Their compatible API returned at most 25 incidents, so the spans are not comparable with WorkOS's 50.

## 5. Email (transactional)

Candidates: Resend, AWS SES, Postmark, SendGrid, Mailgun. Added: Cloudflare Email Service, because Cloudflare documents an email-sending product for the Workers runtime ([docs](https://developers.cloudflare.com/email-service/), read 2026-12-14). SMTP libraries (nodemailer, Go `net/smtp`) have their own table.

All prices read 2026-12-14. npm data from `npm view <pkg> --json`; Go data from `proxy.golang.org/<module>/@latest`.

### Side by side (1 of 2)

| Fact | Resend | AWS SES | Postmark |
| --- | --- | --- | --- |
| TypeScript SDK | `resend` 6.44.0 (2026-12-11), MIT, types bundled (`exports` `types` condition), Workers: docs guide "Send emails with Cloudflare Workers" ([src](https://resend.com/docs/send-with-cloudflare-workers)); no `workerd` condition | `@aws-sdk/client-sesv2` 3.1189.0 (2026-12-10), Apache-2.0, types bundled (`types`), Workers: not stated (package has `browser` and `react-native` fields) | `postmark` 5.1.1 (2026-11-10), MIT, types bundled (`types`), Workers: not stated; docs list "Node.js 18+ or Bun" ([src](https://postmarkapp.com/developer/integration/official-libraries)) |
| Go SDK | `github.com/resend/resend-go/v4` v4.16.1 (2026-12-09), MIT | `github.com/aws/aws-sdk-go-v2/service/sesv2` v1.81.0 (2026-12-09), Apache-2.0 | No official Go SDK. Docs list 3 community libraries ([src](https://postmarkapp.com/developer/integration/community-libraries#google-go)) |
| Open standards | SMTP relay, DKIM/SPF/DMARC, BIMI; webhooks use Standard Webhooks (`standardwebhooks` dependency) | SMTP, DKIM, SPF, DMARC | SMTP, DKIM, SPF, DMARC |
| Self-host | None | None | None |
| Free tier | 3,000 emails/mo; "The Free plan is limited to 100 emails per day." ([pricing](https://resend.com/pricing)) | No SES free quota on the page. "up to $200 in AWS Free Tier credits" for new AWS customers ([pricing](https://aws.amazon.com/ses/pricing/)) | "$0.00/mo"; "100 emails/month"; "it doesn't expire" ([pricing](https://postmarkapp.com/pricing)) |
| Entry paid price | "Pro \| $20/mo \| 50,000 \| $0.90" overage per 1,000 | À la carte: "Outbound email \| $0.10 / 1,000 emails". Essentials plan: "$0.16 per 1,000 emails" (0-10M) | Basic "$15.00/mo", "Starting at 10,000 emails/month.", "Extra emails @ $1.80 / 1,000" |
| Data regions | 4 sending regions (us-east-1, eu-west-1, sa-east-1, ap-northeast-1); data stored in the US ([src](https://resend.com/docs/dashboard/domains/regions)) | 34 regions with API endpoints (32 commercial + 2 GovCloud), 19 with SMTP endpoints, 22 with inbound ([src](https://docs.aws.amazon.com/general/latest/gr/ses.html)) | Deft data center near Chicago plus AWS; no EU servers planned ([src](https://postmarkapp.com/eu-privacy)) |
| Compliance (trust page) | SOC 2 Type II: listed; ISO 27001: not held; GDPR DPA: listed; HIPAA BAA: not offered ([security](https://resend.com/security)) | SOC 1,2,3: listed ([SOC](https://aws.amazon.com/compliance/services-in-scope/SOC/)); ISO 27001: listed ([ISO](https://aws.amazon.com/compliance/iso-certified/)); GDPR DPA: listed ([GDPR](https://aws.amazon.com/compliance/gdpr-center/)); HIPAA: eligible ([list](https://aws.amazon.com/compliance/hipaa-eligible-services-reference/)) | SOC 2: Postmark not audited, its data center is; ISO 27001: not listed; GDPR DPA: listed; HIPAA BAA: not listed ([src](https://postmarkapp.com/eu-privacy)) |
| Status page | [resend-status.com](https://resend-status.com) (incident.io). Its `/api/v2/incidents.json` returned 25 incidents, 2026-08-09 to 2026-12-06; 3 rated major or critical | [AWS Health Dashboard](https://health.aws.amazon.com/health/status); not a Statuspage | [status.postmarkapp.com](https://status.postmarkapp.com) (Sorry). Monthly history pages; "Last incident at 15:36 EST - 5 November 2026" |
| Ownership or license changes | None found | None found | Acquired by ActiveCampaign, post dated 2022-05-03 ([src](https://postmarkapp.com/blog/postmark-and-dmarc-digests-acquired-by-activecampaign)) |
| Deprecations | None found | AWS SDK for JavaScript v2 end-of-support 2025-09-08 ([src](https://github.com/aws/aws-sdk-js/blob/9d3c66eca8c4416a9d347d0703f27b65775d65ef/README.md#L5-L7)); AWS SDK for Go v1 end-of-support 2025-07-31 ([src](https://github.com/aws/aws-sdk-go/blob/070853e88d22854d2355c2543d0958a5f76ad407/README.md#L5-L10)) | None found |
| Export and lock-in | CSV export of emails, logs, domains and more ([src](https://resend.com/docs/dashboard/emails/manage-emails#export-your-data)); SMTP relay | `CreateExportJob` API ([src](https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_CreateExportJob.html)); SMTP | Message search API; 45-day default retention ([pricing](https://postmarkapp.com/pricing)); SMTP |
| Send API and SMTP relay | REST + SMTP ([SMTP](https://resend.com/docs/send-with-smtp)) | HTTPS API + SMTP ([SMTP](https://docs.aws.amazon.com/ses/latest/dg/send-email-smtp.html)) | REST + SMTP ([SMTP](https://postmarkapp.com/developer/user-guide/send-email-with-smtp)) |
| Inbound email | Yes, all plans incl. Free ([src](https://resend.com/docs/dashboard/receiving/introduction)) | Yes, 22 regions; Mail Manager ([src](https://docs.aws.amazon.com/ses/latest/dg/receiving-email.html)) | Pro and Platform plans only ([pricing](https://postmarkapp.com/pricing)) |
| Webhooks and signature | Svix headers (`svix-signature` etc.); SDK `resend.webhooks.verify` ([docs](https://resend.com/docs/webhooks/verify-webhooks-requests), [SDK](https://github.com/resend/resend-node/blob/v6.44.0/src/webhooks/webhooks.ts#L130-L132)) | Event publishing ([src](https://docs.aws.amazon.com/ses/latest/dg/monitor-using-event-publishing.html)), e.g. to SNS, which signs messages ([src](https://docs.aws.amazon.com/sns/latest/dg/sns-verify-signature-of-message.html)) | No HMAC signature; HTTP Basic auth plus IP allowlist ([src](https://postmarkapp.com/developer/webhooks/webhooks-overview)) |
| Dedicated IP price | "$30 / mo", Scale plan, over 3,000 emails/day | Standard "$24.95 / month / IP"; Managed "$15 / month / account + per-email fee" | "Starts at $50/month per IP", for 300,000+ emails/month |
| DKIM/SPF/DMARC docs | [domains](https://resend.com/docs/dashboard/domains/introduction), [DMARC](https://resend.com/docs/dashboard/domains/dmarc) | [auth](https://docs.aws.amazon.com/ses/latest/dg/send-email-authentication.html), [DMARC](https://docs.aws.amazon.com/ses/latest/dg/send-email-authentication-dmarc.html) | [DKIM](https://postmarkapp.com/guides/dkim), [SPF](https://postmarkapp.com/guides/spf), [DMARC](https://postmarkapp.com/guides/dmarc) |
| React Email | Resend maintains React Email; [integration](https://react.email/docs/integrations/resend) | [integration page](https://react.email/docs/integrations/aws-ses) | [integration page](https://react.email/docs/integrations/postmark) |

### Side by side (2 of 2)

| Fact | SendGrid | Mailgun | Cloudflare Email Service |
| --- | --- | --- | --- |
| TypeScript SDK | `@sendgrid/mail` 8.1.6 (2025-09-19), MIT, types bundled (`index.d.ts` beside `main`; no `types` field), Workers: not stated | `mailgun.js` 14.1.2 (2026-12-08), `package.json` says MIT, repo [`LICENSE`](https://github.com/mailgun/mailgun.js/blob/v14.1.2/LICENSE) is Apache-2.0, types bundled (`exports` `types` condition), Workers: not stated; has a `useFetch` option ([README](https://github.com/mailgun/mailgun.js/blob/v14.1.2/README.md#L142-L148)) | Workers binding `env.EMAIL.send()`. REST SDK `cloudflare` 7.5.0 (2026-12-02), Apache-2.0, types bundled (`types`), README runtimes include "Cloudflare Workers." ([src](https://github.com/cloudflare/cloudflare-typescript/blob/v7.5.0/README.md#L504-L511)) |
| Go SDK | `github.com/sendgrid/sendgrid-go` v3.16.1+incompatible (2025-05-29), MIT; `/v4` has only v4.0.0-rc.10 (2025-08-18) | `github.com/mailgun/mailgun-go/v5` v5.22.4 (2026-12-12), BSD-3-Clause | `github.com/cloudflare/cloudflare-go/v7` v7.16.0 (2026-12-02), Apache-2.0; has an `email_sending` package ([src](https://github.com/cloudflare/cloudflare-go/tree/v7.16.0/email_sending)) |
| Open standards | SMTP, DKIM, SPF | SMTP, DKIM | SMTP submission, DKIM, ARC, SPF, DMARC, MTA-STS ([changelog](https://developers.cloudflare.com/email-service/platform/changelog/)) |
| Self-host | None | None | None |
| Free tier | "Free trial lets you send 100 emails/day for 60 days" ([pricing](https://www.twilio.com/en-us/products/email-api/pricing)) | "$0/mo", "3,000 emails/mo included", "100 emails per day" ([pricing](https://www.mailgun.com/pricing/)) | Workers Free: "Free, to verified destination addresses only" ([pricing](https://developers.cloudflare.com/email-service/platform/pricing/)) |
| Entry paid price | Essentials "Starting $19.95/mo", "Send 50,000 - 100,000 emails/mo" | Basic "$15/mo", "10,000 emails/mo included", "from $1.80 / 1,000 emails" | Workers Paid: "3,000 included per month, then $0.35 per 1,000 emails"; plan minimum "$5 USD per month" ([src](https://developers.cloudflare.com/workers/platform/pricing/)) |
| Data regions | Global and EU; EU sending needs EU dedicated IPs for EU-pinned subusers ([src](https://www.twilio.com/docs/sendgrid/ui/account-and-settings/dedicated-ip-addresses)) | US and EU ([pricing](https://www.mailgun.com/pricing/)) | Not stated |
| Compliance (trust page) | Twilio-wide ("do not apply to every product"): SOC 2 Type II, ISO/IEC 27001: listed ([src](https://www.twilio.com/en-us/security)); GDPR DPA: listed; HIPAA: SendGrid not on Twilio's eligible list ([PDF](https://www.twilio.com/content/dam/twilio-com/global/en/other/hipaa/pdf/HIPAA-Eligible-Services.pdf)) | SOC 2 Type II: listed; ISO 27001: listed ([security](https://www.mailgun.com/security/)); GDPR DPA: listed ([GDPR](https://www.mailgun.com/gdpr/)); HIPAA BAA: not listed | Cloudflare-wide: SOC 2 Type II, ISO 27001:2022, PCI DSS 4.0, HIPAA listed ([src](https://www.cloudflare.com/trust-hub/compliance-resources/)); Email Service scope not stated |
| Status page | [status.sendgrid.com](https://status.sendgrid.com) (Statuspage): the 50 most recent incidents span 2026-11-01 to 2026-12-13; 0 rated major or critical | [status.mailgun.com](https://status.mailgun.com) (Statuspage): the 50 most recent incidents span 2025-05-14 to 2026-11-30; 13 rated major or critical | [cloudflarestatus.com](https://www.cloudflarestatus.com) (Statuspage, whole company): the 50 most recent incidents span 2026-11-28 to 2026-12-13; 2 rated major or critical |
| Ownership or license changes | Twilio completed the SendGrid acquisition 2019-02-01 ([SEC exhibit](https://www.sec.gov/Archives/edgar/data/1447669/000110465919005275/a19-3826_1ex99d1.htm)) | Sinch completed the Pathwire (Mailgun) acquisition 2021-12-07 ([src](https://www.group.sinch.com/media/press-releases-and-news/2021/sinch-completes-the-acquisition-of-pathwire/)) | n/a |
| Deprecations | Free plan retired "starting May 27, 2025" ([src](https://www.twilio.com/en-us/changelog/sendgrid-free-plan)) | mailgun.js v14.0.0 (2026-08-12): "Breaking change: update IP Pools client to Mailgun v3 API" | Sending in public beta since 2026-04-16; SMTP beta since 2026-06-08 |
| Export and lock-in | DPA 6.2: on termination Twilio will "delete or return to Customer any Customer Content" ([DPA](https://www.twilio.com/en-us/legal/data-protection-addendum)); SMTP | Not found on pages read; SMTP | Not found; SMTP submission |
| Send API and SMTP relay | v3 API + SMTP ([SMTP](https://www.twilio.com/docs/sendgrid/for-developers/sending-email/getting-started-smtp)) | "RESTful email APIs and SMTP relay" ([SMTP](https://documentation.mailgun.com/docs/mailgun/user-manual/sending-messages/send-smtp)) | Workers binding, REST API, SMTP on `smtp.mx.cloudflare.net:465` |
| Inbound email | Inbound Parse Webhook ([src](https://www.twilio.com/docs/sendgrid/for-developers/parsing-email/setting-up-the-inbound-parse-webhook)) | Routes: Free "1 inbound route", Basic "5 inbound routes" ([routes](https://documentation.mailgun.com/docs/mailgun/user-manual/receive-forward-store/routes)) | Email Routing: "Unlimited" inbound on both plans |
| Webhooks and signature | Signed Event Webhook, ECDSA; OAuth 2.0 option ([src](https://www.twilio.com/docs/sendgrid/for-developers/tracking-events/getting-started-event-webhook-security-features)); helper `@sendgrid/eventwebhook` 8.0.0 | "Hex-encoded HMAC-SHA256 of `timestamp + token`" ([src](https://documentation.mailgun.com/docs/mailgun/user-manual/webhooks/securing-webhooks)) | No HTTP webhooks; 6 event types published to Queues ([src](https://developers.cloudflare.com/email-service/reference/event-subscriptions/)) |
| Dedicated IP price | Pro "1 included"; "You can purchase additional IPs as an add-on"; add-on price not stated | Included on Scale ("$90/mo", 100,000 emails) ([src](https://www.mailgun.com/compare/mailgun-vs-resend/)); add-on price not on pricing page | Not offered in docs read ([limits](https://developers.cloudflare.com/email-service/platform/limits/)) |
| DKIM/SPF/DMARC docs | [domain authentication](https://www.twilio.com/docs/sendgrid/ui/account-and-settings/how-to-set-up-domain-authentication) | [DKIM security](https://documentation.mailgun.com/docs/mailgun/user-manual/domains/dkim_security) | [email authentication](https://developers.cloudflare.com/email-service/concepts/email-authentication/) ("handles authentication automatically") |
| React Email | [integration page](https://react.email/docs/integrations/sendgrid) | [integration page](https://react.email/docs/integrations/mailgun) | No integration page in React Email docs; `@react-email/render` has a `workerd` export condition |

### SMTP libraries

| Fact | nodemailer | Go `net/smtp` |
| --- | --- | --- |
| Version | 10.6.7 (2026-12-13), types bundled (`types`) | Standard library, go1.27.5 |
| License | MIT-0: npm `license` "MIT-0"; README "MIT No Attribution license" ([src](https://github.com/nodemailer/nodemailer/blob/v10.6.7/README.md#L106-L108)); GitHub API reports `NOASSERTION` | BSD-3-Clause (Go license) |
| Status | Active | "The smtp package is frozen and is not accepting new features." Go docs name no library; they link "https://godoc.org/?q=smtp" ([src](https://github.com/golang/go/blob/go1.27.5/src/net/smtp/smtp.go#L5-L18)) |
| Workers | README: runs "on Cloudflare Workers with the `nodejs_compat` compatibility flag" ([src](https://github.com/nodemailer/nodemailer/blob/v10.6.7/README.md#L13-L15)) | n/a |

### Notes

#### Workers outbound TCP
- `connect()` from `cloudflare:sockets` opens outbound TCP; docs name SMTP as a use case ([src](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/)).
- Same page: "By default, Workers cannot create outbound TCP connections on port `25` to send email to SMTP mail servers."
- `node:net` sockets "use [`connect`] functionality from the built-in `cloudflare:sockets` module" ([src](https://developers.cloudflare.com/workers/runtime-apis/nodejs/net/)).

#### Resend
- "All account data, including email metadata, logs, and API records, is stored in the United States regardless of the sending region you select." ([src](https://resend.com/docs/dashboard/domains/regions))

#### AWS SES
- "New SES accounts and account x region combinations with no metered SES activity since June 1, 2025 will start on the Essentials plan beginning July 21, 2026." ([src](https://aws.amazon.com/ses/pricing/))

#### Postmark
- "Even though Postmark itself has not undergone a SOC audit, our data center has." ([src](https://postmarkapp.com/eu-privacy))

#### Cloudflare Email Service
- "**Email Sending** Beta sends outbound transactional emails." ([src](https://developers.cloudflare.com/email-service/))
- FAQ: "Can I use Email Service for marketing emails? No." ([src](https://developers.cloudflare.com/email-service/reference/faq/))

#### React Email
- `react-email` 6.11.20 (2026-12-10), MIT. Changelog for 6.0.0 (April 16, 2026): "All components and rendering utilities unified into the `react-email` package, so `@react-email/components` and individual component packages are no longer needed" ([src](https://react.email/docs/changelog)).
- npm marks `@react-email/components` 1.0.12 deprecated: "Package no longer supported. Contact Support at https://www.npmjs.com/support for more info."

### Facts that stand out
- Cloudflare Email Sending is beta. Workers cannot open outbound port 25; nodemailer states its SMTP transports run on Workers with `nodejs_compat`.
- Postmark has no HMAC webhook signatures and no SOC audit of its own.
- SendGrid has no permanent free plan since 2025; SendGrid is not on Twilio's HIPAA-eligible list.
- Resend stores all account data in the US whatever the sending region.

### Could not verify
- SendGrid and Mailgun add-on dedicated IP prices (not on current pricing pages).
- Cloudflare Email Service data region and product-level compliance scope.
- Postmark HIPAA position (no statement found on security or EU privacy pages).
- A documented bulk export path for Mailgun and Cloudflare Email Service.

## 6. Payments

Candidates: Stripe, Paddle, Lemon Squeezy, Polar. No candidates added. Stripe's merchant-of-record product (Managed Payments) is recorded inside the Stripe column.

All prices read 2026-12-14. npm data from `npm view <pkg> --json`; Go data from `proxy.golang.org/<module>/@latest`.

### Side by side

| Fact | Stripe | Paddle | Lemon Squeezy | Polar |
| --- | --- | --- | --- | --- |
| TypeScript SDK | `stripe` 23.3.0 (2026-12-08), MIT, types bundled (`types` and `exports` `types` condition) | `@paddle/paddle-node-sdk` 3.13.0 (2026-12-01), Apache-2.0, types bundled (`types`) | `@lemonsqueezy/lemonsqueezy.js` 4.0.0 (2024-11-05), MIT, types bundled (`types`) | `@polar-sh/sdk` 1.6.0 (2026-12-07), MIT, types bundled (`exports` `types` condition); source now in `polarsource/polar` `sdk/typescript` |
| Go SDK | `github.com/stripe/stripe-go/v87` v87.2.0 (2026-11-19), MIT; no `/v88` | `github.com/PaddleHQ/paddle-go-sdk/v6` v6.1.0 (2026-12-01), Apache-2.0 | No official Go SDK found; docs libraries page blocked headless read (2026-12-14) | `github.com/polarsource/polar-go` v0.16.0 (2026-04-03), MIT, repo archived: "This package is no longer maintained." ([src](https://github.com/polarsource/polar-go/blob/07d01f780e499a33f721c9a484684ab7ef12b86f/README.md#L1-L4)) |
| Open standards | PCI DSS (attested); webhooks HMAC-SHA256 in `Stripe-Signature` ([src](https://docs.stripe.com/webhooks)) | PCI DSS 4.0.1 (attested); webhooks HMAC-SHA256 in `Paddle-Signature` ([src](https://developer.paddle.com/webhooks/about/signature-verification)) | Webhooks HMAC hex digest in `X-Signature` ([src](https://docs.lemonsqueezy.com/help/webhooks/signing-requests)) | Standard Webhooks for secrets made on or after 2026-09-08 ([src](https://polar.sh/docs/integrate/webhooks/endpoints)) |
| Self-host | None | None | None | Source is Apache-2.0 ([LICENSE](https://github.com/polarsource/polar/blob/b0baa6af107e88bf0ec3e9379dbf201278151a3e/LICENSE)); no self-hosting page in the docs index |
| Free tier | No monthly fee: "No setup fees" ([pricing](https://stripe.com/pricing)) | No monthly fee: "No monthly fees, migration fees, or hidden extras" ([pricing](https://www.paddle.com/pricing)) | No monthly fee: "There are no monthly charges for ecommerce features" ([pricing](https://www.lemonsqueezy.com/pricing)) | Starter plan: "Free \| 5% + 50¢" ([fees](https://polar.sh/docs/merchant-of-record/fees)) |
| Entry paid price | Per transaction (next row) | Per transaction (next row) | Per transaction (next row) | Pro: "\$20/mo \| 3.8% + 40¢" |
| Standard fee (verbatim) | "2.9% + $0.30" "per successful transaction for domestic cards" (US page as served). Managed Payments: "3.5% per successful Managed Payments transaction" "+ standard payments pricing" ([src](https://stripe.com/managed-payments/pricing)) | "5% + 50¢" "per Checkout transaction" | "5% + 50¢" | Starter "5% + 50¢"; Early Member (orgs created before 2026-05-27) "4% + 40¢" plus "+0.5%" on subscriptions |
| Merchant of record | Standard Stripe: no. Managed Payments: yes ("Merchant of record \| Stripe \| Your business") ([src](https://docs.stripe.com/payments/managed-payments)) | Yes: "Start selling globally with Paddle as your Merchant of Record." | Yes: "Lemon Squeezy is your merchant of record." | Yes: "As your MoR, Polar resells your software" ([src](https://polar.sh/docs/merchant-of-record/introduction)) |
| Seller or payout countries | [stripe.com/global](https://stripe.com/global) lists 51 entries: 44 self-serve, 2 "Preview" (India, Indonesia), 5 "Extended network" via Paystack. Managed Payments: 37 business locations ([src](https://docs.stripe.com/payments/managed-payments/eligibility)) | All countries except 28 listed unsupported entries ([src](https://www.paddle.com/help/start/intro-to-paddle/which-countries-are-supported-by-paddle)) | Bank payouts: 119 listed countries; "PayPal payouts are supported in 200+ countries and regions" ([src](https://docs.lemonsqueezy.com/help/getting-started/supported-countries)) | 118 countries via Stripe Connect Express (names counted in the docs table) ([src](https://polar.sh/docs/merchant-of-record/supported-countries)) |
| Webhook verification helper | Node `stripe.webhooks.constructEventAsync` ([src](https://github.com/stripe/stripe-node/blob/v23.3.0/src/Webhooks.ts#L106)); Go `webhook.ConstructEvent` ([src](https://github.com/stripe/stripe-go/blob/v87.2.0/webhook/client.go#L64)) | Node `paddle.webhooks.unmarshal`; Go `paddle.NewWebhookVerifier` ([src](https://github.com/PaddleHQ/paddle-go-sdk/blob/v6.1.0/README.md#L142)) | None in SDK: `webhooks` module has create, get, update, delete, list only ([src](https://github.com/lmsqueezy/lemonsqueezy.js/blob/v4.0.0/src/webhooks/index.ts#L24-L130)) | TS `webhooks.validateEvent` ([src](https://polar.sh/docs/integrate/sdk/typescript)) |
| Workers support in TS SDK | `worker` and `workerd` export conditions load `stripe.*.worker.js` ([src](https://github.com/stripe/stripe-node/blob/v23.3.0/package.json#L87-L94)); worker build defaults to `createFetchHttpClient()` and `createSubtleCryptoProvider()` ([src](https://github.com/stripe/stripe-node/blob/v23.3.0/src/platform/WebPlatformFunctions.ts#L7-L50)) | `worker` and `workerd` export conditions load the `edge` build ([src](https://github.com/PaddleHQ/paddle-node-sdk/blob/v3.13.0/package.json#L78-L85)); docs say "Node.js 18 or later." ([src](https://developer.paddle.com/sdks/libraries/node)) | Not stated; SDK calls global `fetch` ([src](https://github.com/lmsqueezy/lemonsqueezy.js/blob/v4.0.0/src/internal/fetch/index.ts#L62)) | Not stated; "It requires Node.js 24 or later." No runtime export conditions |
| Data regions | Not stated on pages read | Not stated on pages read | Not stated on pages read | "Polar's Stripe account is in the US" ([src](https://polar.sh/docs/migrate-away)) |
| Compliance (trust page) | PCI: "PCI Service Provider Level 1"; SOC 2 Type II: listed; ISO 27001: not listed; GDPR DPA: listed; HIPAA BAA: not listed ([src](https://docs.stripe.com/security)) | SOC 2: listed (Type II reports 2023-2025); PCI DSS 4.0.1: listed, level not stated; GDPR: listed; ISO 27001: not listed; HIPAA BAA: not listed ([trust](https://trust.paddle.com)) | No security page (`/security` returns 404); GDPR DPA: listed ([DPA](https://www.lemonsqueezy.com/dpa)); SOC 2, ISO 27001, PCI, HIPAA: not listed | GDPR DPA: listed ([legal](https://polar.sh/legal)); SOC 2, ISO 27001, PCI, HIPAA: not listed in docs or legal page |
| Status page | [status.stripe.com](https://status.stripe.com): blocked headless read (2026-12-14) | [paddlestatus.com](https://paddlestatus.com) (incident.io). Its `/api/v2/incidents.json` returned 25 incidents, 2025-09-09 to 2026-11-17; 6 rated major or critical | [status.lemonsqueezy.com](https://status.lemonsqueezy.com) (Oh Dear): per-component uptime, "Incidents in the past 7 days", full-history link | [status.polar.sh](https://status.polar.sh/incidents) (Better Stack): Oct-Dec 2026 shows 1 incident, 2026-10-13 "Event ingestion degraded" |
| Ownership or license changes | Acquired Lemon Squeezy (see that column) | None found | Acquired by Stripe; post dated 2024-07-26 ([src](https://www.lemonsqueezy.com/blog/stripe-acquires-lemon-squeezy)) | None found |
| Deprecations | None found | Paddle Classic succeeded by Paddle Billing, August 2023 ([src](https://developer.paddle.com/migrate/paddle-classic/)) | Product shutting down: sign-ups closed 2026-11-16; payments stop 2027-03-31 ([src](https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy)). SDK last published 2024-11-05 | Old JS SDK repo archived: "This SDK is now deprecated and archived." ([src](https://github.com/polarsource/polar-js/blob/7a043c39fde9d960db45699865a1157e2b7a8776/README.md#L1-L4)); Go SDK archived; new fee plans from 2026-05-27 |
| Export and lock-in | Card data export to a PCI DSS Level 1 processor ([src](https://docs.stripe.com/get-started/data-migrations/pan-export)) | Card details moved to the new provider's PCI-compliant vault ([src](https://www.paddle.com/seller-guides/subscription-migration)) | Orders CSV export ([src](https://docs.lemonsqueezy.com/help/orders/exporting-orders)); migration intake form for card subscriptions | Support-assisted move; cards via Stripe-to-Stripe transfer or Stripe PAN export ([src](https://polar.sh/docs/migrate-away)) |

### Notes

#### Stripe
- PAN export: "We believe our customers own the sensitive data they entrust to Stripe." and "we can only transfer your card data to another PCI DSS Level 1-compliant payment processor." ([src](https://docs.stripe.com/get-started/data-migrations/pan-export))
- Export exclusion: "You can't transfer the payment credentials saved with Link between payment processors."
- `WebPlatformFunctions` doc comment: "Specializes WebPlatformFunctions using APIs available in Web workers." Its `createNodeHttpClient()` throws: "Please use `createFetchHttpClient()` instead." The class methods are exposed as `Stripe.createFetchHttpClient` and `Stripe.createSubtleCryptoProvider` ([src](https://github.com/stripe/stripe-node/blob/v23.3.0/src/stripe.core.ts#L1129-L1134)).
- Managed Payments handles "sales tax, VAT, and GST compliance in more than 80 countries" ([src](https://docs.stripe.com/payments/managed-payments)).
- Security page: "SOC 1 and SOC 2 Type II reports are produced annually and can be provided upon request." ([src](https://docs.stripe.com/security))

#### Paddle
- Leaving Paddle: "Notify us that you'd like to migrate your customer payment details to a new provider's PCI-compliant vault. After making the necessary security checks with the new vault to ensure their compliance, we will transfer the payment method details within 2 weeks." ([src](https://www.paddle.com/seller-guides/subscription-migration))
- Signature: "Paddle generates signatures using a keyed-hash message authentication code (HMAC) with SHA256 and a secret key." ([src](https://developer.paddle.com/webhooks/about/signature-verification))
- npm `engines` says `node >=20`; the docs page says Node.js 18 or later.

#### Lemon Squeezy
- Shutdown post (2026-11-16): "As of today, we've closed new store sign-ups, and Lemon Squeezy will stop processing payments on March 31, 2027." ([src](https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy))
- Same post: "Managed Payments isn't available in every country Lemon Squeezy supports. If it isn't available where your business is based, you'll need to move to another provider."
- Acquisition post (2024-07-26): "We're excited and humbled to announce that @stripe has acquired @lmsqueezy." ([src](https://www.lemonsqueezy.com/blog/stripe-acquires-lemon-squeezy))
- Site footer: "Sold through Link, LLC f/k/a Lemon Squeezy LLC".

#### Polar
- Leaving Polar: "your customers' payment methods are securely vaulted with our payment processor (Stripe). Moving them to your own account is a coordinated, support-assisted process rather than a one-click export" ([src](https://polar.sh/docs/migrate-away))
- Same page: "Other providers must be PCI DSS Level 1 compliant to receive card data. The CVC is never exported."
- "Polar is built on Stripe" ([src](https://polar.sh/docs/merchant-of-record/introduction)).
- "Organizations created before **May 27, 2026** keep the Early Member rate for as long as they stay on it" ([src](https://polar.sh/docs/merchant-of-record/fees)).
- Docs list official SDKs for TypeScript and Python only ([src](https://polar.sh/docs/integrate/sdk/introduction)).

### Facts that stand out
- Lemon Squeezy closed new sign-ups on 2026-11-16 and stops processing payments on 2027-03-31; its site links "Start with Managed Payments" to Stripe.
- Stripe Managed Payments is a merchant of record at 3.5% on top of standard pricing, for 37 business locations.
- Stripe and Paddle TS SDKs ship `workerd` export conditions; Polar's SDK requires Node.js 24 or later; Lemon Squeezy's SDK has no release since 2024-11-05.
- Polar archived its Go SDK and its first JS SDK repo; the docs list TypeScript and Python SDKs only.
- Stripe, Paddle and Polar each document a card-data path out to a PCI-compliant processor; Lemon Squeezy documents a CSV export and an intake form.

### Could not verify
- Stripe status history (status.stripe.com rendered empty headless).
- Lemon Squeezy's libraries page (blocked headless read), so whether its docs link a Go library.
- Data regions for Stripe, Paddle and Lemon Squeezy.
- Paddle ownership history and Stripe HIPAA position (no statement found on pages read).

## 7. Observability: traces and metrics

Snapshot 2026-12-14. Versions: `npm view <pkg> --json` (`dist-tags.latest`, `time[<version>]`) and `proxy.golang.org/<module>/@latest`. Licenses: GitHub API `license.spdx_id` unless a file is linked. Statuspage counts: `/api/v2/incidents.json`, `impact` field.

### OpenTelemetry SDK status

| Fact | JS/Node | Cloudflare Workers | Go |
| --- | --- | --- | --- |
| Packages, latest | `@opentelemetry/api` 1.10.0 (2026-10-20); `sdk-trace` 3.1.2, `sdk-metrics` 3.1.2, `sdk-logs` 3.1.2 (all 2026-12-02); `sdk-node` and `exporter-*-otlp-http` 0.302.0 (2026-12-02) | No official OTel SDK; OTel JS lists Node, browsers, React Native ([README](https://github.com/open-telemetry/opentelemetry-js/blob/v3.1.2/README.md#L130-L139)). Community: `@microlabs/otel-cf-workers` 1.0.0-rc.52 (2025-05-19), BSD-3-Clause, linked by Axiom docs | `go.opentelemetry.io/otel`, `/sdk`, `/sdk/metric`, `/sdk/log`, `/log`, `otlptrace*`, `otlpmetric*` v1.48.0; `otlplog/otlploghttp` and `otlploggrpc` v0.24.0 (all 2026-12-03). No `/v2` module |
| Signal stability, repo | Traces, Metrics, Logs: "Stable" API and SDK ([README](https://github.com/open-telemetry/opentelemetry-js/blob/v3.1.2/README.md#L231-L237)). `sdk-node`: "experimental package" ([README](https://github.com/open-telemetry/opentelemetry-js/blob/v3.1.2/experimental/packages/opentelemetry-sdk-node/README.md#L6)). [opentelemetry.io/status](https://opentelemetry.io/status/): Logs "Development" | Cloudflare automatic tracing: "early beta" ([docs](https://developers.cloudflare.com/workers/observability/traces/)) | Traces, Metrics, Logs: "Stable" ([README](https://github.com/open-telemetry/opentelemetry-go/blob/v1.48.0/README.md#L15-L21)). Logs API and SDK stable since v1.47.0, 2026-10-02 ([CHANGELOG](https://github.com/open-telemetry/opentelemetry-go/blob/v1.48.0/CHANGELOG.md#L221-L227)). opentelemetry.io/status: all Stable |
| Runtime support | Node v26, v24, v22 listed ([README](https://github.com/open-telemetry/opentelemetry-js/blob/v3.1.2/README.md#L130-L144)). 3.x `engines`: `node >=22.15.0`; api `>=8.0.0` | Worker runtime only | `go 1.26.0` in [go.mod](https://github.com/open-telemetry/opentelemetry-go/blob/v1.48.0/go.mod#L3); tested on Go 1.27 and 1.26 ([README](https://github.com/open-telemetry/opentelemetry-go/blob/v1.48.0/README.md#L49-L66)) |
| Breaking change | 3.0 (tag 2026-10-20) removed `sdk-trace-base`, `-node`, `-web` for `@opentelemetry/sdk-trace` ([README](https://github.com/open-telemetry/opentelemetry-js/blob/v3.1.2/packages/opentelemetry-sdk-trace-base/README.md#L1-L12)); npm marks them deprecated: "Use @opentelemetry/sdk-trace package" | n/a | v1.47.0 dropped Go 1.25 ([CHANGELOG](https://github.com/open-telemetry/opentelemetry-go/blob/v1.48.0/CHANGELOG.md#L306-L311)) |
| Types | Bundled (`types` and `exports` `types`); no `workerd` condition | n/a | n/a |
| OTLP export | OTLP over HTTP (json, proto) and gRPC exporter packages | Cloudflare exports Workers traces and Workers logs over OTLP/HTTP JSON; "does not support the binary format"; no metrics listed ([docs](https://developers.cloudflare.com/observability/export/opentelemetry/)) | `otlptracehttp`/`grpc`, `otlpmetrichttp`/`grpc`, `otlploghttp`/`grpc` |
| Built in, no OTel | `diagnostics_channel` Stable; `tracingChannel` "Marked as stable" in v26.8.0 ([doc](https://github.com/nodejs/node/blob/v26.15.0/doc/api/diagnostics_channel.md#L234-L246)); `perf_hooks` Stable ([doc](https://github.com/nodejs/node/blob/v26.15.0/doc/api/perf_hooks.md#L5)); `trace_events` Experimental ([doc](https://github.com/nodejs/node/blob/v26.15.0/doc/api/tracing.md#L5)). No OTLP flag in `cli.md` | Workers Logs, Workers Traces; custom spans via `import { tracing } from "cloudflare:workers"` ([docs](https://developers.cloudflare.com/workers/observability/traces/custom-spans/)) | `log/slog` `JSONHandler` ([src](https://github.com/golang/go/blob/go1.27.5/src/log/slog/json_handler.go#L22-L23)); `runtime/metrics` "stable interface" ([src](https://github.com/golang/go/blob/go1.27.5/src/runtime/metrics/doc.go#L8-L11)); `net/http/pprof` ([src](https://github.com/golang/go/blob/go1.27.5/src/net/http/pprof/pprof.go#L5-L10)); `runtime/trace` incl. `FlightRecorder` ([src](https://github.com/golang/go/blob/go1.27.5/src/runtime/trace/flightrecorder.go#L15-L18)) |
| Price (read 2026-12-14) | Apache-2.0 | Free: 0.5 GB/day, 7 days. Paid: 50 GB and 10 GB-month included, then $0.25/GB, $0.10/GB-month; from 2026-12-01 ([pricing](https://developers.cloudflare.com/observability/pricing/)) | Apache-2.0 |

### Side by side

| Fact | Sentry | Grafana Cloud | Datadog |
| --- | --- | --- | --- |
| TypeScript SDK | `@sentry/node` 11.27.0 (2026-12-11), MIT, types bundled (`types` + `exports` import `types`); `engines` covers Node 26 | No Node SDK. `@grafana/faro-web-sdk` 2.16.0 (2026-12-01), Apache-2.0, `types`; README: "frontend JavaScript applications" | `dd-trace` 6.28.0 (2026-12-11), "Apache-2.0 OR BSD-3-Clause", `types` (`index.d.ts`), `engines` `node >=22`. Workers: not stated |
| Go SDK | `github.com/getsentry/sentry-go` v0.50.1 (2026-12-10), MIT; no `/v2` | No official Go SDK for traces or metrics; docs route Go to upstream OTel ([docs](https://grafana.com/docs/grafana-cloud/monitor-applications/application-observability/instrument/)) | `github.com/DataDog/dd-trace-go/v2` v2.12.0 (2026-11-03), dual "Apache 2.0 or BSD3" ([LICENSE](https://github.com/DataDog/dd-trace-go/blob/v2.12.0/LICENSE#L1-L4)); no `/v3` (proxy 404) |
| Open standards | OTLP/HTTP traces and logs; `propagateTraceparent` for W3C `traceparent` ([docs](https://docs.sentry.io/concepts/otlp/)) | OTLP metrics, logs, traces; Prometheus `remote_write` ([docs](https://grafana.com/docs/grafana-cloud/send-data/metrics/metrics-prometheus/)); Loki push API | OTLP intake `http/protobuf` and `http/json`; traces: "`grpc` is not supported" ([docs](https://docs.datadoghq.com/opentelemetry/setup/otlp_ingest/traces/)) |
| Self-host | `getsentry/self-hosted`, FSL-1.1-Apache-2.0 ([LICENSE.md](https://github.com/getsentry/self-hosted/blob/eeb8a34169b2e19bc36383020887b8b0c4b207d3/LICENSE.md#L1-L5)) | Grafana, Loki, Tempo, Mimir: AGPL-3.0; Alloy: Apache-2.0 | None (SaaS). Agent is Apache-2.0 |
| Free tier (read 2026-12-14) | Developer: 1 user, 5,000 errors, 5M spans, 5 GB logs, 5 GB metrics, "30-day lookback" ([pricing](https://sentry.io/pricing/)) | $0: 10k active series, 50 GB logs, 50 GB traces, "14 days retention" ([pricing](https://grafana.com/pricing/)) | Infra only: "up to five Basic hosts with 1-day metric retention" ([pricing](https://www.datadoghq.com/pricing/)). No APM free tier listed |
| Entry paid price (read 2026-12-14) | Team "$29/mo monthly, $26/mo annual"; then "From $0.0000020 / span" | Pro "$19/ month + usage" | APM "$31" per APM host/month annual, "$36" month-to-month ([list](https://www.datadoghq.com/pricing/list/)) |
| Data regions | 2: US (Iowa), EU (Frankfurt) ([docs](https://docs.sentry.io/organization/data-storage-location/)) | 29 cloud regions listed, 1 "unavailable" ([docs](https://grafana.com/docs/grafana-cloud/security-and-account-management/regional-availability/)) | 9 sites: US1, US3, US5, EU1, US1-FED, US2-FED, AP1, AP2, UK1 ([docs](https://docs.datadoghq.com/getting_started/site/)) |
| Compliance (trust page) | SOC 2 Type II: listed; ISO 27001: listed; DPA: listed; BAA: listed ([security](https://sentry.io/security/)) | SOC 2 Type 2: listed; ISO 27001: listed; GDPR DPA: listed; HIPAA: not listed ([security](https://grafana.com/security/), [trust](https://trust.grafana.com/)) | SOC 2 Type 2: listed; ISO/IEC 27001: listed; DPA: listed; HIPAA: listed, no "BAA" wording ([trust](https://trust.datadoghq.com/)) |
| Status page | [status.sentry.io](https://status.sentry.io) (Atlassian). 50 most recent incidents span 2026-06-11 to 2026-12-11; 25 rated major or critical | [status.grafana.com](https://status.grafana.com) (Atlassian). 50 span 2026-10-12 to 2026-12-13; 15 major or critical | [status.datadoghq.com](https://status.datadoghq.com) (own app, not Atlassian). API HTTP 403; blocked headless read (2026-12-14) |
| Ownership or license changes | BSL 1.1 2019-11-06 ([ca8674c](https://github.com/getsentry/sentry/commit/ca8674c533a0dffc48a177554479bb85fa05891b)); FSL-1.0-Apache-2.0 2023-11-17 ([d4d89e2](https://github.com/getsentry/sentry/commit/d4d89e2fa93ad99f13d54d06d3e7df3e7753b2dc)); FSL-1.1 2024-02-27 ([1760ab3](https://github.com/getsentry/sentry/commit/1760ab3c6bffb86c199bd9eb5a349e95e08d7833)) | Apache-2.0 to AGPL-3.0 on 2021-04-20 ([grafana 8db3eb9](https://github.com/grafana/grafana/commit/8db3eb90ae8c20e1a2bbbad300e0683def9bf8fb), [loki a9d85de](https://github.com/grafana/loki/commit/a9d85de4aa5290cf2f8b2dca5d08645bbd0dc66c)) | None found on pages read |
| Deprecations | sentry-go removed `sentryotel.NewSentrySpanProcessor()` in v0.47.0 ([docs](https://docs.sentry.io/platforms/go/tracing/instrumentation/opentelemetry/)) | Grafana Agent "reached End-of-Life (EOL) on November 1, 2025" ([README](https://github.com/grafana/agent/blob/372611b64f2cace1b684c43f6cf0b265b07dbee1/README.md#L1-L2)) | `dd-trace` v5 "Maintenance", EOL 2027-07-02 ([README](https://github.com/DataDog/dd-trace-js/blob/v6.28.0/README.md#L25-L32)); dd-trace-go v1.74+ "transitional" ([docs](https://docs.datadoghq.com/tracing/trace_collection/custom_instrumentation/go/migration/)) |
| Export and lock-in | Data Forwarding: errors only, Trial/Business/Enterprise ([docs](https://docs.sentry.io/integrations/data-forwarding/)). FSL grants Apache-2.0 "on the second anniversary" ([LICENSE.md](https://github.com/getsentry/sentry/blob/3c207db633af9ae14ad137251f8b79f9b8d902ec/LICENSE.md#L87-L91)) | Ingest is OTLP and Prometheus; backends are the AGPL projects above | "DDOT components send standard OTLP, so you can also send your data to other OTLP-compatible backends" ([docs](https://docs.datadoghq.com/opentelemetry/)) |
| OTLP ingest (traces, metrics) | Traces yes; metrics no: "Sentry does not support OTLP metrics at this time." `https://o<orgId>.ingest.sentry.io/api/<projectId>/integration/otlp/v1/traces` ([docs](https://docs.sentry.io/concepts/otlp/direct/traces/)) | Yes, both: "OTLP compliant". `https://otlp-gateway-<REGION>.grafana.net/otlp/v1/{traces,metrics}` ([docs](https://grafana.com/docs/grafana-cloud/send-data/otlp/send-data-otlp/)) | Yes, both, agentless. Metrics example `https://otlp.datadoghq.com/v1/metrics` ([docs](https://docs.datadoghq.com/opentelemetry/setup/otlp_ingest/metrics/)) |
| Native non-OTel path | `@sentry/node`, `@sentry/cloudflare`, `sentry-go` (versions above) | Alloy v1.22.1 (2026-12-10) agent; Beyla eBPF; Prometheus `remote_write` | `dd-trace` 6.28.0, `dd-trace-go/v2` v2.12.0, Agent 7.86.1 (2026-12-09) |
| Plain JSON logs without SDK | No plain-JSON endpoint found. Drains: Vercel, Cloudflare Workers, Heroku ([docs](https://docs.sentry.io/product/drains/)) | Loki `POST /loki/api/v1/push` takes `application/json` ([docs](https://github.com/grafana/loki/blob/v3.7.11/docs/sources/reference/loki-http-api.md#L215-L229)); Alloy tails files | `POST https://http-intake.logs.datadoghq.com/api/v2/logs`, "Log to send (JSON format)" ([API](https://docs.datadoghq.com/api/latest/logs/send-logs/)); Agent collects container `stdout`/`stderr` |
| Vendor's stated preference | No stated preference. "The Sentry JavaScript SDK creates and sends spans without an OpenTelemetry pipeline." ([docs](https://docs.sentry.io/platforms/javascript/guides/node/opentelemetry/)) | OTel: "Grafana Labs recommends that you set up OpenTelemetry components" ([docs](https://grafana.com/docs/grafana-cloud/monitor-applications/application-observability/instrument/)) | "Datadog recommends the DDOT setup." DDOT SDKs are dd-trace in OTLP mode, "(Preview)" ([docs](https://docs.datadoghq.com/opentelemetry/)) |
| Workers integration | `@sentry/cloudflare`: "you need to set the `nodejs_compat` compatibility flag" ([docs](https://docs.sentry.io/platforms/javascript/guides/cloudflare/)). Also Cloudflare OTLP destination and Sentry drain | Cloudflare OTLP destination (traces, logs) ([CF docs](https://developers.cloudflare.com/observability/export/opentelemetry/)) | Cloudflare OTLP destination `https://cloudflare.integrations.otlp.<DD_SITE>/v1/traces` ([docs](https://docs.datadoghq.com/opentelemetry/setup/otlp_ingest/managed_platforms/)) |
| Pricing unit | Per error, per span, per GB logs/metrics | Traces per GB ("$0.05/GB Process", "$0.40/GB Write", "$0.10/GB Retain"); metrics "$6.50/ 1k series" | Per APM host; extra ingested spans $0.10/GB; indexed spans per 1M |
| Retention at entry price | Team: "Up to 90-day lookback" | Pro: traces "30 days", metrics "13 months" | 1M indexed spans/host/month, "15-day retention"; ingested spans "15-minute live trace search" |

| Fact | Honeycomb | Axiom | Better Stack |
| --- | --- | --- | --- |
| TypeScript SDK | `@honeycombio/opentelemetry-node` 0.7.2 (2024-04-09), Apache-2.0, `types`; repo archived. `libhoney` 4.3.1 (2024-12-20), Apache-2.0 | `@axiomhq/js` 2.0.0 (2026-08-04), MIT, `types`; `engines` `node >=20`. Workers: not stated | `@logtail/node` 0.6.1 (2026-11-06), ISC, `types`; logs only. Workers: `@logtail/edge` 0.6.1 |
| Go SDK | `beeline-go` v1.20.0 (2026-04-13) "legacy"; `libhoney-go` v1.27.1 (2026-04-14); `otel-config-go` v1.17.0 archived. All Apache-2.0 | `github.com/axiomhq/axiom-go` v0.42.0 (2026-12-10), MIT; no `/v2` | `github.com/BetterStackHQ/slog-betterstack` v1.5.1 (2026-11-03), MIT; logs only (slog handler) |
| Open standards | OTLP "over gRPC, HTTP/protobuf, and HTTP/JSON" for traces, metrics, logs ([docs](https://docs.honeycomb.io/send-data/opentelemetry/)) | OTLP/HTTP traces, logs, metrics; Protobuf all, JSON for logs and traces ([docs](https://axiom.co/docs/send-data/opentelemetry)); Splunk HEC-compatible ingest | OTLP HTTP and gRPC for traces, metrics, logs ([docs](https://betterstack.com/docs/logs/open-telemetry/)); Prometheus scrape |
| Self-host | None found; "Private Cloud" in pricing nav | "Bring Your Own Cloud plan" named ([docs](https://axiom.co/docs/platform-overview/security)) | "Host data in your own bucket" $208/mo annual; custom cluster: enterprise ([pricing](https://betterstack.com/pricing)) |
| Free tier (read 2026-12-14) | "Up to 20M" events/month, "Up to 100M" metrics data points ([pricing](https://www.honeycomb.io/pricing)) | Personal $0: 500 GB/mo loading, 10 GB-hours query, 25 GB storage, "30-day retention" ([pricing](https://axiom.co/pricing)) | 3 GB traces and 3 GB logs "retained for 3 days", 30 GB metrics ([pricing](https://betterstack.com/pricing)) |
| Entry paid price (read 2026-12-14) | Pro "Starting at $150 per month" ("$150 / 50M events") | Axiom Cloud "$25 /month", "Platform fee + usage" | Nano bundle EU $25/mo annual, $30 monthly (40 GB each signal); US $38/$45. Pay as you go: ingest $0.10/GB EU, $0.15/GB US |
| Data regions | US and EU (`api.eu1.honeycomb.io`) ([docs](https://docs.honeycomb.io/send-data/opentelemetry/)) | 2 edge deployments: US East 1 (AWS), EU Central 1 (AWS) ([docs](https://axiom.co/docs/reference/edge-deployments)) | 3 priced: Europe, United States, Singapore ([pricing](https://betterstack.com/pricing)) |
| Compliance (trust page) | SOC 2 Type II: listed; ISO 27001: not listed; DPA: listed ("Will enter into a DPA"); HIPAA: listed, no BAA wording ([trust](https://trust.honeycomb.io/)) | ISO 27001: listed; SOC 2 Type II: listed; DPA: on request; HIPAA BAA: listed ([docs](https://axiom.co/docs/platform-overview/security)) | SOC 2 Type 2: listed; ISO 27001: "data centers" only; GDPR DPA: listed; HIPAA: "currently not HIPAA compliant" ([security](https://betterstack.com/security)) |
| Status page | [status.honeycomb.io](https://status.honeycomb.io) (Atlassian). 50 span 2025-08-27 to 2026-12-12; 17 major or critical | [status.axiom.co](https://status.axiom.co) (incident.io). Its `/api/v2/incidents.json` returned 25 incidents, 2026-02-26 to 2026-12-06; 9 major, 0 critical | [status.betterstack.com](https://status.betterstack.com) (own product). History Oct-Dec 2026 lists 2 incidents (2026-10-21, 2026-11-02) |
| Ownership or license changes | None found on pages read | None found on pages read | None found on pages read |
| Deprecations | Node OTel distro sunset (2024); `otel-config-go` archived; Beelines "legacy" (Notes) | None found | None found |
| Export and lock-in | Ingest is OTLP | Ingest is OTLP and JSON/NDJSON/CSV API | Ingest is OTLP; own-bucket hosting option |
| OTLP ingest (traces, metrics) | Yes, both. `https://api.honeycomb.io/v1/traces`, `/v1/metrics`; gRPC `api.honeycomb.io:443` | Yes, both. `https://AXIOM_DOMAIN/v1/traces`, `/v1/metrics` (header `x-axiom-metrics-dataset`) | Yes, both. `https://$INGESTING_HOST/v1/traces`, `/v1/metrics`; gRPC `:443` |
| Native non-OTel path | `libhoney`, `libhoney-go`, Beelines; Honeytail v1.12.0 (2026-10-20) tails files | `@axiomhq/js`, `axiom-go` (slog, Zap, Logrus adapters) | `@logtail/node`, `@logtail/edge`, `slog-betterstack`; Better Stack collector (eBPF) |
| Plain JSON logs without SDK | Honeytail tails JSON log files ([docs](https://docs.honeycomb.io/send-data/logs/structured/)); `POST /1/batch/{datasetSlug}` ([API](https://docs.honeycomb.io/api/events/create-events)) | `POST https://AXIOM_DOMAIN/v1/ingest/DATASET_NAME`, JSON, NDJSON or CSV ([docs](https://axiom.co/docs/restapi/ingest)) | HTTP endpoint: "Either application/json, application/msgpack, or application/x-ndjson" ([docs](https://betterstack.com/docs/logs/ingesting-data/http/logs/)) |
| Vendor's stated preference | OTel: "If instrumenting code for the first time, we recommend using OpenTelemetry." ([docs](https://docs.honeycomb.io/send-data/opentelemetry/)) | No stated preference (read: methods, opentelemetry, go, javascript guides) | Own tools: "Recommended: Better Stack JavaScript client" ([docs](https://betterstack.com/docs/logs/javascript/)); collector "is the recommended way" ([docs](https://betterstack.com/docs/logs/open-telemetry/)) |
| Workers integration | Cloudflare OTLP destination ([CF docs](https://developers.cloudflare.com/observability/export/opentelemetry/)) | Cloudflare OTLP destination; Axiom guide uses `@microlabs/otel-cf-workers` ([docs](https://axiom.co/docs/guides/opentelemetry-cloudflare-workers)) | `@logtail/edge` ([docs](https://betterstack.com/docs/logs/cloudflare-worker/)). Not in Cloudflare's OTLP destination table |
| Pricing unit | Per event; metrics per data point | Per GB loaded, per GB-hour query, per GB stored | Per GB ingested and per GB-month retained |
| Retention at entry price | 60 days (pricing FAQ) | Cloud: "Configurable"; Personal: 30 days | Bundles: "30 day logs retention"; traces retention billed per GB-month |

### Notes

- Cloudflare: "While automatic tracing is in early beta, this setting will not enable tracing by default, and will only enable logs." ([traces](https://developers.cloudflare.com/workers/observability/traces/)). "A custom receiver must accept OTLP over HTTP with JSON encoding." ([export](https://developers.cloudflare.com/observability/export/opentelemetry/)). Cloudflare docs search for `otel-cf-workers`: "No results found".
- Sentry OTLP: "Span events are not supported. All span events are dropped during ingestion." ([docs](https://docs.sentry.io/concepts/otlp/direct/traces/))
- Honeycomb: "Beelines are Honeycomb's legacy instrumentation libraries." ([README](https://github.com/honeycombio/beeline-go/blob/54975bd6f5d926251d3c5c44e65e99aa1157efe6/README.md#L9)). `otel-config-go`: "archived and no longer maintained" ([README](https://github.com/honeycombio/otel-config-go/blob/93bc279d29ec2a4b4602f7d59c1115444e4ce340/README.md#L5)). Node distro: "Project is being Sunset" ([issue #312](https://github.com/honeycombio/honeycomb-opentelemetry-node/issues/312)).

### Facts that stand out
- OTel JS 3.0 (tag 2026-10-20) removed `sdk-trace-base/-node/-web`; 3.x packages need Node `>=22.15.0`.
- OTel Go logs API and SDK are stable since v1.47.0; the OTLP log exporters are still v0.24.0. Minimum Go is 1.26.
- No OTel SDK lists Cloudflare Workers. Cloudflare's own export sends traces and logs only, as OTLP/HTTP JSON.
- Sentry ingests OTLP traces and logs but not OTLP metrics. Datadog's OTLP trace intake rejects gRPC.
- Honeycomb archived its Node and Go OTel distributions and points to the upstream SDKs.

### Could not verify
- Axiom overage rates (not in headless read).
- Datadog incident history (API 403) and APM trial length.
- A Better Stack or Grafana Cloud Go tracing SDK; none found.
- Workers support for `@axiomhq/js` and `dd-trace` (not stated).

## 8. Product analytics and feature flags

Candidates: PostHog, Statsig, GrowthBook, LaunchDarkly, Unleash, and the OpenFeature standard. Noted, not profiled: Cloudflare Flagship, a peer because the TS kit targets Workers: "Flagship ships official SDKs for TypeScript (Workers, Node.js, and browsers), Python, Go, and Rust" ([docs](https://developers.cloudflare.com/flagship/)); npm `@cloudflare/flagship` 0.7.1 (2026-12-11). Dates are publish dates; pages read 2026-12-14.

### OpenFeature

| Fact | Value |
| --- | --- |
| Spec version | v0.9.0 (2026-07-29); previous v0.8.0 (2024-03-11) ([release](https://github.com/open-feature/spec/releases/tag/v0.9.0)) |
| CNCF maturity | `project: incubating`, `accepted: '2022-06-17'`, `incubating: '2023-11-21'` ([landscape.yml](https://github.com/cncf/landscape/blob/4fd2075d387e93d5f1505ac4529e806333b6a07d/landscape.yml#L11124-L11135)) |
| JS server | `@openfeature/server-sdk` 1.23.0 (2026-07-28), Apache-2.0, types bundled (`types` and `exports`) |
| JS web | `@openfeature/web-sdk` 1.10.0 (2026-07-28), Apache-2.0, types bundled (`types` and `exports`) |
| React | `@openfeature/react-sdk` 1.4.1 (2026-06-19), peer `react` ">=16.8.0" |
| Workers | No `workerd` or `worker` export condition in the three packages. Not stated |
| Go SDK | `github.com/open-feature/go-sdk` v1.20.1 (2026-12-05), Apache-2.0. No `/v2` module on proxy.golang.org |
| OFREP status | The repository has no tags or releases. The OpenAPI file declares `version: 0.4.0` ([openapi.yaml @dc96695](https://github.com/open-feature/protocol/blob/dc96695852c9c9ba22c2c0755eb62bc52e6e5a1e/service/openapi.yaml#L5-L6)). Providers: `@openfeature/ofrep-provider` 0.2.5, `@openfeature/ofrep-web-provider` 0.4.3, Go `providers/ofrep` v0.1.7 |
| Reference backend | flagd v0.19.0 (2026-11-17), Apache-2.0 |

### Side by side: PostHog, Statsig, GrowthBook

| Fact | PostHog | Statsig | GrowthBook |
| --- | --- | --- | --- |
| TypeScript SDK | Server: `posthog-node` 6.9.0 (2026-12-10), MIT, types (`types` and `exports`). Browser: `posthog-js` 1.458.10 (2026-12-13), "(Apache-2.0 AND MIT)", `types`. Workers: `workerd` and `edge-light` export conditions | Server: `@statsig/statsig-node-core` 0.24.2 (2026-11-06), ISC, `types` and `exports`. Legacy `statsig-node` 6.5.2 (2026-08-13). Browser: `@statsig/js-client` 3.33.9 (2026-12-09), `types` | `@growthbook/growthbook` 2.2.0 (2026-11-18), MIT, `types` and `exports`. Workers: `@growthbook/edge-cloudflare` 0.4.0 (2026-11-26) |
| Go SDK | `github.com/posthog/posthog-go` v1.44.1 (2026-11-13), MIT | Legacy: `github.com/statsig-io/go-sdk/v2` v2.5.5 (2026-11-09), ISC. Server Core: `statsig-io/statsig-go-core` v0.24.2 (2026-11-06), no license detected by GitHub | `github.com/growthbook/growthbook-golang` v0.8.0 (2026-11-20), MIT |
| Open standards | OpenFeature (vendor-official JS providers). OTLP: "Any OpenTelemetry client can send logs and traces over OTLP" ([llms.txt](https://posthog.com/llms.txt)) | OpenFeature (community providers only). Warehouse Native | OpenFeature (vendor-official). Warehouse-native: "Bring your own warehouse" ([pricing](https://www.growthbook.io/pricing)) |
| Self-host | MIT Expat outside `ee/`, which has its own license ([LICENSE @91bf421](https://github.com/PostHog/posthog/blob/91bf421c3992a75773e7b2a5194978f76b57fa22/LICENSE#L1-L7)) | None found | MIT Expat, except three `enterprise` directories under the "GrowthBook Enterprise License" ([LICENSE @v5.2.1](https://github.com/growthbook/growthbook/blob/v5.2.1/LICENSE#L1-L10)) |
| Free tier (read 2026-12-14) | "1,000,000 events", "5,000 recordings", "1,000,000 requests" of flags per month. "no per-seat charges" ([pricing](https://posthog.com/pricing)) | Developer: "2M events per month", "Unlimited flag & config checks", "50,000 session replays per month" ([pricing](https://www.statsig.com/pricing)) | Starter: "Free", "Up to 3 users", "1 project", "Unlimited traffic" ([pricing](https://www.growthbook.io/pricing)) |
| Entry paid price (read 2026-12-14) | Pay-as-you-go: "$0/mo base price". Then "$0.00005 per event" and "$0.0001 per request" | Pro: "$150 /mo", "5M events included, then $0.05 per 1K events" | Pro: "$40 / seat / month", "Up to 30 users" |
| Data regions | "US Cloud (`us.posthog.com`) and EU Cloud (`eu.posthog.com`)" ([llms.txt](https://posthog.com/llms.txt)) | Not stated. The trust page lists the AWS subprocessor in "United States, Germany" | Not found |
| Compliance (trust page) | SOC 2 Type II: listed; ISO 27001: not listed; GDPR DPA: listed; HIPAA BAA: listed ([trust](https://trust.posthog.com/)) | SOC 2 Type II: listed; ISO 27001: not listed; GDPR: badge, DPA not seen; HIPAA BAA: not listed ([trust](https://trust.amplitude.com/?product=statsig)) | SOC 2 Type II: listed; ISO 27001: not listed; GDPR: listed, DPA not seen; HIPAA BAA: Enterprise ([security](https://www.growthbook.io/security)) |
| Status page | [posthogstatus.com](https://www.posthogstatus.com/) (incident.io; `/api/v2/incidents.json` returns HTML). The page embeds 59 resolved incidents, 2026-06-18 to 2026-12-08, with no impact field | [status.statsig.com](https://status.statsig.com/): the 50 most recent incidents span 2025-05-06 to 2026-12-07; 28 rated major or critical | [status.growthbook.io](https://status.growthbook.io/) (Instatus). Its RSS feed lists 6 incidents, 2023-03-13 to 2025-08-21, with no impact field |
| Ownership or license changes | None found | OpenAI acquired Statsig (2025-09-02). Statsig says Amplitude acquired it on 2026-05-05. See Notes | None found |
| Deprecations | None flagged on npm | Server Core is "the second generation of Server SDKs". Legacy SDKs still get bug fixes. See Notes | README: `hashVersion` 1 "is deprecated" |
| Export and lock-in | Batch exports: "1,000,000 rows" free, then "$0.000015 per row" (pricing) | "Export exposure, event, and result data" (pricing) | Warehouse-native: event data stays in your warehouse |
| OpenFeature provider (JS / Go) | JS: `@posthog/openfeature-node-provider` 0.3.0 (2026-12-08) and `@posthog/openfeature-web-provider` 0.2.0 (2026-12-04), vendor-official. Go: community `dhaus67/openfeature-posthog-go` v0.1.2 (2024-11-13) ([dataset](https://github.com/open-feature/openfeature.dev/blob/ace1fe85ca5f9f3d01e705e1e05195473b4cfc84/src/datasets/providers/posthog.ts#L9-L36)) | JS: none listed. Go: community `go-sdk-contrib/providers/statsig` v0.0.4 (2025-07-10) | JS: client and server marked vendor-official; npm `@openfeature/growthbook-provider` 0.1.2 (2025-01-10). Go: `growthbook-openfeature-provider-go` v0.0.3 (2025-05-09), MIT ([dataset](https://github.com/open-feature/openfeature.dev/blob/ace1fe85ca5f9f3d01e705e1e05195473b4cfc84/src/datasets/providers/growthbook.ts#L9-L42)) |
| Local evaluation (server) | Yes: "local evaluation only bills for the periodic poll for flag definitions" ([docs](https://posthog.com/docs/feature-flags/local-evaluation)) | Not read | Not read |
| Edge / Workers | Docs page for Workers with `posthog-node` ([docs](https://posthog.com/docs/libraries/cloudflare-workers)) | "Run Statsig Feature Gate and experiment evaluations at the edge with Cloudflare Workers" ([docs](https://docs.statsig.com/integrations/cloudflare)) | "Evaluate GrowthBook feature flags and AI Visual Editor experiments at the edge on Cloudflare Workers" ([docs](https://docs.growthbook.io/lib/edge/cloudflare)) |
| React 19 SDK | `@posthog/react` 1.11.3 (2026-09-29), peer `react` ">=16.8.0" | `@statsig/react-bindings` 3.33.9 (2026-12-09), peer "^16.6.3 \|\| ^17.0.0 \|\| ^18.0.0 \|\| ^19.0.0" | `@growthbook/growthbook-react` 2.2.0 (2026-11-18), peer "^16.8.0-0 \|\| … \|\| ^19.0.0-0" |
| Product analytics included | Yes: product analytics, session replay (pricing) | Yes: "Product and web analytics", "Session replays" (pricing) | Product analytics: yes ("Funnel Builder" on Pro). Session replay: not on the pricing page |
| Pricing unit | Events, recordings and flag requests. No seats | Metered events (exposures and logged events). Flag checks are not billed | Seats |

### Side by side: LaunchDarkly, Unleash

| Fact | LaunchDarkly | Unleash |
| --- | --- | --- |
| TypeScript SDK | Server: `@launchdarkly/node-server-sdk` 9.17.3 (2026-12-08), Apache-2.0, `types` and `exports`. Browser: `@launchdarkly/js-client-sdk` 4.14.7 (2026-12-11). Workers: `@launchdarkly/cloudflare-server-sdk` 2.7.58 (2026-12-08) | Server: `unleash-client` 6.12.2 (2026-09-28), Apache-2.0, `types`. Browser: `unleash-proxy-client` 3.8.3 (2026-11-25), `types` and `exports` |
| Go SDK | `github.com/launchdarkly/go-server-sdk/v7` v7.23.2 (2026-12-09). No `/v8` module. Apache 2.0 text ([LICENSE.txt @v7.23.2](https://github.com/launchdarkly/go-server-sdk/blob/v7.23.2/LICENSE.txt)) | `github.com/Unleash/unleash-go-sdk/v6` v6.5.1 (2026-08-20), Apache-2.0 ([go.mod @v6.5.1](https://github.com/Unleash/unleash-go-sdk/blob/v6.5.1/go.mod#L1)) |
| Open standards | OpenFeature. OpenTelemetry for errors, traces and logs. Warehouse-native experiments with the Data Export add-on ([pricing](https://launchdarkly.com/pricing/)) | OpenFeature |
| Self-host | No self-hosted service. The Relay Proxy (Apache 2.0, [LICENSE.txt @v9.2.0](https://github.com/launchdarkly/ld-relay/blob/v9.2.0/LICENSE.txt)) runs "in your own infrastructure" | Server: AGPL-3.0 since v8.0.0 ([LICENSE @v8.0.0](https://github.com/Unleash/unleash/blob/v8.0.0/LICENSE#L1-L2)). Edge: MIT except `crates/enterprise/` ([LICENSE @unleash-edge-v20.6.5](https://github.com/Unleash/unleash-edge/blob/unleash-edge-v20.6.5/LICENSE#L1-L3)) |
| Free tier (read 2026-12-14) | Developer: "$0 per mo, forever". "Service connections" "5 free / month", "Client-side MAU" "1K free / month", "Session replays" "5K free / month" ([pricing](https://launchdarkly.com/pricing/)) | "Unleash Open Source is free, self-hosted, and has no limit on seats", "1 project, 2 environments, and 5,000 feature flags per instance" ([pricing](https://www.getunleash.io/pricing)) |
| Entry paid price (read 2026-12-14) | Foundation: "$10 each billed yearly ($12 each billed monthly)" per service connection; "$8.33/1K billed yearly ($10/1K billed monthly)" per client-side MAU | Pay-As-You-Go: "$75/seat/month", "53M API requests per month ($5 per million thereafter) for Cloud", "5 seat minimum for self-hosted" |
| Data regions | US commercial by default. "EU instance, hosted in AWS Frankfurt" and a federal instance are Enterprise only ([pricing](https://launchdarkly.com/pricing/)) | Not found |
| Compliance (trust page) | SOC 2 Type II: listed; ISO 27001: listed; GDPR DPA: listed ("offers a Data Processing Agreement"); HIPAA BAA: Enterprise only; also "FedRAMP authorized" ([security](https://launchdarkly.com/security/), [pricing](https://launchdarkly.com/pricing/)) | SOC 2 Type II, ISO 27001, GDPR DPA, HIPAA BAA: not listed. The security page links only to a customer use-case page. `trust.getunleash.io` does not resolve |
| Status page | [status.launchdarkly.com](https://status.launchdarkly.com/): the 50 most recent incidents span 2026-03-03 to 2026-12-10; 7 rated major or critical | [unleash.instatus.com](https://unleash.instatus.com/) (Instatus, linked from the site). Its RSS feed lists 29 incidents, 2021-01-04 to 2026-02-03, with no impact field |
| Ownership or license changes | Acquired Highlight (2025-04-21). See Notes | Server relicensed from Apache-2.0 to AGPL-3.0 in v8.0.0 (2026-06-09). See Notes |
| Deprecations | Two React SDKs: `launchdarkly-react-client-sdk` 3.9.4 (2026-08-10) and `@launchdarkly/react-sdk`; neither deprecated on npm | Repos renamed to `unleash-go-sdk` and `unleash-node-sdk`; npm name still `unleash-client` |
| Export and lock-in | "Data Export: (Stream flag evaluation, custom, and experimentation events to your warehouse or event pipeline, such as Snowflake, BigQuery, Kinesis, or Pub/Sub.)" Add-on, not on Developer | Not read |
| OpenFeature provider (JS / Go) | JS: `@launchdarkly/openfeature-node-server` 2.1.14 (2026-12-08), vendor-official. Go: community `go-sdk-contrib/providers/launchdarkly` v0.2.0 (2026-10-27) ([dataset](https://github.com/open-feature/openfeature.dev/blob/ace1fe85ca5f9f3d01e705e1e05195473b4cfc84/src/datasets/providers/launchdarkly.ts#L9-L54)) | JS: `@unleash/openfeature-node-provider` 1.0.1 (2026-10-16), vendor-official. Go: community `providers/unleash` v0.1.1-alpha (2025-10-30) ([dataset](https://github.com/open-feature/openfeature.dev/blob/ace1fe85ca5f9f3d01e705e1e05195473b4cfc84/src/datasets/providers/unleash.ts#L9-L80)) |
| Local evaluation (server) | Not read for Node. Cloudflare SDK reads flags from KV "without connecting to LaunchDarkly for each flag evaluation" ([docs](https://launchdarkly.com/docs/sdk/edge/cloudflare)) | "Unleash backend SDKs fetch the flag configuration once, cache it in memory, and evaluate flags locally" (pricing FAQ) |
| Edge / Workers | "The Cloudflare SDK uses the Cloudflare KV as a persistent feature store" (docs above) | Not stated |
| React 19 SDK | `@launchdarkly/react-sdk` 4.2.9 (2026-12-11), peer `react` ">=18.0.0", types via `exports` only | `@unleash/proxy-client-react` 6.0.1 (2026-07-30), peer "^16.8.0 \|\| ^17.0.0 \|\| ^18.0.0 \|\| ^19.0.0" |
| Product analytics included | Session replay: yes. Product analytics: not on the pricing page (funnel metric groups exist for experiments) | Not on the pricing page |
| Pricing unit | Service connections and client-side MAU. "Seats, flags, and flag evaluations aren't billed" | Seats. Cloud API requests above 53M |

### Notes

#### Statsig
- OpenAI, 2025-09-02: "we’re acquiring Statsig". "It will continue operating independently and serving its customer base out of its Seattle office." ([openai.com](https://openai.com/index/vijaye-raji-to-become-cto-of-applications-with-acquisition-of-statsig/))
- Statsig's note on the same post: "Statsig was acquired by Amplitude on May 5, 2026. While the original team stayed at OpenAI, the product, brand, and customer base are now part of the Amplitude family." ([statsig.com](https://www.statsig.com/blog/openai-acquisition))
- Amplitude's own post calls it "a strategic partnership": "Amplitude will take on Statsig’s brand and customers." ([amplitude.com](https://amplitude.com/blog/amplitude-and-statsig-partnership))
- "Server Core SDKs are available on an opt-in basis, with native SDKs still available and supported in all languages." "Certain environments, such as the edge, aren't compatible with this build process. Use native SDKs in those cases." ([docs](https://docs.statsig.com/server-core))

#### Unleash
- v8.0.0 release notes: "Starting with Unleash v8, the source code in the primary Unleash GitHub repository and the `unleash-server` npm package move from the Apache 2.0 license to the GNU Affero General Public License v3 (AGPLv3)." Also: "Official open-source Docker images remain under Apache 2.0." ([release v8.0.0](https://github.com/Unleash/unleash/releases/tag/v8.0.0)). The change landed in commit [34b5661](https://github.com/Unleash/unleash/commit/34b5661eb631a80f4af3b0fa6dabe9969b6c2d4a) (2026-05-26).

#### LaunchDarkly
- 2025-04-21: "Today, we’re thrilled to share that Highlight is officially joining the LaunchDarkly team!" ([blog](https://launchdarkly.com/blog/launchdarkly-acquires-highlight/)).

#### PostHog
- Status page incident, published 2026-12-06: "An attacker began chaining several vulnerabilities in PostHog to get into our internal systems. They were looking for secrets, mostly AI provider keys." On 2026-12-08: "we signed everyone out in the US and EU, blocked the network addresses the attacker used, and revoked connected app tokens". The incident is now resolved ([status](https://www.posthogstatus.com/)).

### Facts that stand out
- Statsig has had two announced acquirers: OpenAI (2025-09-02), then Amplitude (2026-05-05, per Statsig).
- Unleash's server moved from Apache-2.0 to AGPL-3.0 in v8.0.0 (2026-06-09). Its SDKs stay permissive.
- PostHog's status page records an unauthorized access to its systems on 2026-12-06 to 2026-12-08.
- Vendor-official OpenFeature Go providers: GrowthBook only (v0.0.3) among the five. PostHog, Statsig, LaunchDarkly and Unleash have community Go providers.

### Could not verify
- OFREP support in any of the five vendors' own services.
- Data regions for Statsig, GrowthBook and Unleash.
- Server-side local evaluation for Statsig, GrowthBook and LaunchDarkly Node.
- SDK telemetry defaults and opt-out settings for all five.
- Unleash export path and compliance attestations. The GrowthBook trust center (`trust.growthbook.io`) rendered empty.
- Amplitude's acquisition of Statsig in a filing; only blog posts were read.

## 9. LLM APIs and SDKs

Candidates: Anthropic, OpenAI, Google Gemini, OpenRouter (model APIs); Vercel AI SDK, Effect AI (SDK layers). No candidate added. All reads 2026-12-14. "Flagship" and "smallest" follow each vendor's own wording, quoted in Notes.

### Model APIs side by side

| Fact | Anthropic | OpenAI | Google Gemini | OpenRouter |
| --- | --- | --- | --- | --- |
| TypeScript SDK | `@anthropic-ai/sdk` 1.20.0 (2026-12-10), Apache-2.0, types bundled (`types` + `exports` `types`), 3 deps. Workers: README lists "Cloudflare Workers." ([src](https://github.com/anthropics/anthropic-sdk-typescript/blob/sdk-v1.20.0/README.md#L39-L45)) | `openai` 7.74.0 (2026-12-12), Apache-2.0, types bundled (`types` + `exports` `types`), 0 deps (7 optional peers). Workers: README lists "Cloudflare Workers." ([src](https://github.com/openai/openai-node/blob/v7.74.0/README.md#L871-L877)) | `@google/genai` 3.9.0 (2026-12-10), Apache-2.0, types bundled (`types` + per-condition `types`), 4 deps. Workers: not stated; `exports` has `node` and `browser` conditions, no `workerd` | `@openrouter/sdk` 1.5.221 (2026-12-13), Apache-2.0, types via `exports` `types`, 1 dep. Workers: not stated; RUNTIMES.md lists browsers, Node, Bun, Deno ([src](https://github.com/OpenRouterTeam/typescript-sdk/blob/v1.5.221/RUNTIMES.md#L13-L19)) |
| Go SDK | `github.com/anthropics/anthropic-sdk-go/v2` v2.21.0 (2026-12-10), Apache-2.0. `/v1` last v1.84.0 (2026-10-20) | `github.com/openai/openai-go/v4` v4.7.0 (2026-12-12), Apache-2.0. `/v3` still released: v3.111.0 (2026-12-01) | `google.golang.org/genai` v1.82.0 (2026-12-09), Apache-2.0 | `github.com/OpenRouterTeam/go-sdk` v0.9.212 (2026-12-13), Apache-2.0, README: "This SDK is in **beta**." ([src](https://github.com/OpenRouterTeam/go-sdk/blob/v0.9.212/README.md#L13-L17)) |
| Other first-party JS packages | `@anthropic-ai/bedrock-sdk` 1.3.0, `vertex-sdk`, `foundry-sdk`, `aws-sdk`, `google-cloud-sdk` 1.2.0 ([tree](https://github.com/anthropics/anthropic-sdk-typescript/tree/sdk-v1.20.0/packages)) | Azure and Bedrock built into `openai` ([src](https://github.com/openai/openai-node/blob/v7.74.0/README.md#L543-L580)) | none checked | `@openrouter/ai-sdk-provider` 3.1.0 (2026-09-19), Apache-2.0, 0 deps |
| Wire APIs | Messages API (`POST /v1/messages`); OpenAI SDK compatibility endpoint (quote in Notes) | Responses API, Chat Completions; Assistants API shut down Aug 26, 2026 | Interactions API ("standard interface"), `generateContent` ("legacy"), OpenAI-compatible endpoint `generativelanguage.googleapis.com/v1beta/openai/` | OpenAI-compatible chat completions; Responses API (Go README) |
| Tool use / structured output | Tool use on all current models; structured outputs in native API; compat layer ignores `strict` ([docs](https://platform.claude.com/docs/en/cli-sdks-libraries/libraries/openai-sdk)) | Structured Outputs listed per region in the residency table ([docs](https://developers.openai.com/api/docs/guides/data-residency)) | Interactions API "covers ... tools, structured output" ([src](https://github.com/googleapis/js-genai/blob/v3.9.0/README.md#L16-L23)) | not read |
| MCP | API-side MCP connector, beta header `mcp-client-2025-11-20` ([docs](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector)) | "Remote MCP server tool" in Responses ([docs](https://developers.openai.com/api/docs/guides/data-residency)) | SDK helper `mcpToTool`, "experimental" ([src](https://github.com/googleapis/js-genai/blob/v3.9.0/README.md#L680-L683)) | not read |
| Open standards | OpenAI-compatible endpoint (limited); JSON Schema for structured outputs; MCP | Its API is the common compat target; open-weight models | OpenAI-compatible endpoint; MCP helper | OpenAI-compatible API |
| Self-host | not applicable (no open weights found) | open-weight `gpt-oss-120b`, `gpt-oss-20b` ([docs](https://developers.openai.com/api/docs/models)) | not checked | not applicable |
| Free tier (read 2026-12-14) | "The Claude API has no free tier or self-serve trial" ([docs](https://platform.claude.com/docs/en/about-claude/pricing)) | Rate-limit tier "Free": "User must be in an allowed geography", "$100 / month" ([docs](https://developers.openai.com/api/docs/guides/rate-limits)) | "Start building free of charge with generous limits"; free tier: "Content used to improve our products" ([docs](https://ai.google.dev/gemini-api/docs/pricing)) | not read |
| Entry paid (read 2026-12-14) | "The minimum purchase is $5 USD." | "Build \| $5 in total credit purchases" | Paid tier, per-token | "5.5% (\$0.80 minimum) fee on card credit purchases"; "no markup on inference pricing" ([docs](https://openrouter.ai/docs/faq)) |
| Price, flagship (read 2026-12-14) | Claude Fable 5.2: "$8 / input MTok, $40 / output MTok" | gpt-6.3-astra: "$8.00" in, "$40.00" out (short context, "≤272K input tokens") | Gemini 4 Carbon: "$4.00" in, "$20.00" out (paid tier); "not available on the Free tier" | pass-through provider price |
| Price, smallest (read 2026-12-14) | Claude Haiku 5.5: "$0.10 / MTok" in, "$0.50 / MTok" out (prompts up to 100,000 tokens) | gpt-6-luna: "$0.10" in, "$0.50" out | Gemini 3.1 Flash-Lite: "$0.25 (text / image / video)" in, "$1.50" out (lowest Flash-Lite entry read) | pass-through |
| Data retention / ZDR | Content "not retained by default", except Covered Models (30 days); Legacy ZDR via sales, per organization ([docs](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)) | Abuse monitoring logs "retained for up to 30 days"; ZDR "subject to prior approval" ([docs](https://developers.openai.com/api/docs/guides/your-data)) | free tier content used to improve products; paid terms not read | "Prompt and completion are not logged by default"; per-request `zdr: true` ([docs](https://openrouter.ai/docs/guides/features/zdr)) |
| Data regions | `inference_geo`: `"global"` (default) or `"us"` (1.1x price); workspace geo `"us"` only ([docs](https://platform.claude.com/docs/en/manage-claude/data-residency)) | 10 residency regions, 6 with regional processing; +10% for models released on or after March 5, 2026 | Gemini platform (Google Cloud) has regional endpoints; Developer API regions not read | `eu.openrouter.ai` EU in-region routing (Business) |
| Clouds | Amazon Bedrock, Claude Platform on AWS, Google Cloud (Google managed and Anthropic managed), Microsoft Foundry ([docs](https://platform.claude.com/docs/en/about-claude/models/overview)) | Azure OpenAI; Amazon Bedrock via OpenAI-compatible `bedrock-mantle` endpoint (README) | Gemini platform, "formerly Vertex AI" ([src](https://github.com/googleapis/js-genai/blob/v3.9.0/README.md#L11-L14)) | routes to providers incl. Google Vertex |
| Compliance (trust page) | trust page not read; docs: HIPAA "With a signed BAA and a HIPAA-enabled organization" | trust page not read; docs mention "OpenAI Business Associate and Healthcare Addendum" | not read | not read; FAQ: "the DPA includes SCCs" |
| Status page | [status.claude.com](https://status.claude.com) (covers all Claude products): the 50 most recent incidents span 2026-09-01 to 2026-12-11; 33 rated major or critical (31 major, 2 critical) | [status.openai.com](https://status.openai.com): the 25 most recent incidents span 2026-11-13 to 2026-12-13; 3 rated major or critical (3 major) | not read | status.openrouter.ai: `/api/v2/incidents.json` returned HTTP 403 headless |
| SDK telemetry defaults | TS SDK depends on `@opentelemetry/api`; spans `enabled` "@default true", `contentMode` "@default 'metadata_only'", trace `propagation` "@default true" ([src](https://github.com/anthropics/anthropic-sdk-typescript/blob/sdk-v1.20.0/src/internal/tracing.ts#L78-L113)); sends `X-Stainless-OS/Arch/Runtime` headers ([src](https://github.com/anthropics/anthropic-sdk-typescript/blob/sdk-v1.20.0/src/internal/detect-platform.ts#L50-L57)) | sends `X-Stainless-*` platform headers ([src](https://github.com/openai/openai-node/blob/v7.74.0/src/internal/detect-platform.ts#L50-L57)); no OTel dependency | not checked | not checked |
| Ownership or license changes | TS SDK 1.0.0 and Go `/v2` v2.0.0 both 2026-10-21, same day as API version `2026-10-21` | `openai` 7.0.0 2026-07-27; Go `/v4` v4.0.0 2026-12-02 | `@google/genai` 3.0.0 2026-07-20 (Node 22+); Vertex AI renamed "Gemini platform" | Go SDK "Built by Speakeasy", beta |
| Deprecations | API version `2026-10-21` removed `temperature`, `top_p`, `top_k`; `claude-opus-4-5-20251101` retires January 22, 2027 ([docs](https://platform.claude.com/docs/en/about-claude/model-deprecations)) | Assistants API shutdown Aug 26, 2026; `gpt-4o`, `gpt-4.1` families shut down Jan 14, 2027 ([docs](https://developers.openai.com/api/docs/deprecations)) | `gemini-4-argon` deprecated; from December 15, 2026 requests "route to `gemini-4-carbon`" ([docs](https://ai.google.dev/gemini-api/docs/deprecations)) | not read |
| Export and lock-in | Compat endpoint "not considered a long-term or production-ready solution" | OpenAI-format endpoints offered by Google, Anthropic, Bedrock, OpenRouter | "accessible using the OpenAI libraries ... by updating three lines of code" | one key, many vendors; OpenAI-compatible |

### SDK layers side by side

| Fact | Vercel AI SDK | Effect AI |
| --- | --- | --- |
| Packages | `ai` 7.1.5 (2026-12-12), 3 deps; `@ai-sdk/anthropic` 4.0.120, `@ai-sdk/openai` 4.0.134, `@ai-sdk/google` 4.0.139 (all 2026-12-12), 2 deps each, peer `zod` | module `effect/ai` inside `effect` 4.2.1 (2026-12-06), 0 deps; `@effect/ai-anthropic`, `@effect/ai-openai`, `@effect/ai-openrouter`, `@effect/ai-amazon-bedrock`, `@effect/ai-openai-compat` 4.2.1, peer `effect ^4.2.1` |
| License | Apache-2.0 (package.json; [LICENSE](https://github.com/vercel/ai/blob/ai@7.1.5/LICENSE); GitHub API reports `NOASSERTION`) | MIT |
| Types | bundled (`types` + `exports` `types`) | no `types` field; `.d.ts` shipped beside `.js` (`/dist/ai/index.d.ts`, per jsDelivr file list) |
| First-party provider packages | 53 provider pages in [`content/providers/01-ai-sdk-providers`](https://github.com/vercel/ai/tree/ai@7.1.5/content/providers/01-ai-sdk-providers) (counted files, minus `index.mdx`), plus `@ai-sdk/openai-compatible` | 7 packages under [`packages/ai`](https://github.com/Effect-TS/effect/tree/effect@4.2.1/packages/ai); 5 expose a LanguageModel (Anthropic, OpenAI, OpenAI-compat, OpenRouter, Bedrock); 2 are "decision" providers (Cloudflare, TypeSafe). No Google package for Effect 4 |
| Stability | semver major 7.0.0 on 2026-06-25 | all `effect/ai` modules `@stability unstable` except AgUi*, McpClient, McpClientError `experimental`; every provider module `unstable` ([src](https://github.com/Effect-TS/effect/blob/effect@4.2.1/packages/effect/src/ai/index.ts#L1-L180)) |
| OpenRouter | community provider `@openrouter/ai-sdk-provider` ([src](https://github.com/vercel/ai/blob/ai@7.1.5/content/docs/02-foundations/02-providers-and-models.mdx#L67)) | first-party `@effect/ai-openrouter` |
| MCP | `@ai-sdk/mcp` package | `McpClient` (experimental), `McpServer` (unstable) |
| Workers | not stated; no `workerd` export condition | not stated; no `workerd` export condition |
| Telemetry | OpenTelemetry via `@ai-sdk/otel`; once registered, "Telemetry is opt-out" ([src](https://github.com/vercel/ai/blob/ai@7.1.5/content/docs/03-ai-sdk-core/60-telemetry.mdx#L140-L152)) | `effect/ai/Telemetry` module; defaults not read |
| Go port | none in `vercel/ai` packages | not applicable |
| Compliance | not applicable (library) | not applicable (library) |

### Notes

#### Anthropic
- Lineup: "start with Claude Opus 5.5 for most workloads. Use Claude Fable 5.2 for demanding reasoning and long-horizon agentic work". Fable 5.2 is the highest-priced current model; Haiku 5.5 is "For high-volume, latency-sensitive tasks". Opus 5.5 is "$4 / input MTok, $20 / output MTok" ([docs](https://platform.claude.com/docs/en/about-claude/models/overview)).
- Covered Models: "Claude Fable 5.2, Claude Mythos 5.2, ... are designated Covered Models. ... They require 30-day data retention. Legacy ZDR is therefore not available for any of them unless expressly authorized by Anthropic." EFS ZDR "is in beta" ([docs](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)).
- OpenAI compat: "This compatibility layer is primarily intended to test and compare model capabilities, and is not considered a long-term or production-ready solution for most use cases." `inference_geo` "is also not available through the OpenAI SDK compatibility endpoint".
- Workspace geo: "Currently, `"us"` is the only available workspace geo."

#### OpenAI
- Models page: "GPT-6.3 Astra, our flagship model"; "GPT-6 Luna for cost-sensitive, high-volume workloads" ([docs](https://developers.openai.com/api/docs/models)).
- Regions with regional processing: United States, Europe (EEA + Switzerland), Australia, Japan, India, United Arab Emirates ("Contact sales"). Storage only: Canada, Singapore, South Korea, United Kingdom. Outside US and Europe, regional processing lists only `gpt-6-luna` (UAE lists older models) ([docs](https://developers.openai.com/api/docs/guides/data-residency)).
- ZDR: "the `store` parameter for `/v1/responses` and `v1/chat/completions` will always be treated as `false`".
- Bedrock: README calls it "Amazon Bedrock's OpenAI-compatible API" and uses `model: 'openai.gpt-5.4'`.

#### Google Gemini
- Gemini 4 Carbon: "Our strongest reasoning model". Neon and Hydrogen are the other Gemini 4 text models ([docs](https://ai.google.dev/gemini-api/docs/models)).
- SDK tip: "`ai.interactions.create()` is the standard interface for Gemini models and agents ... `ai.models.generateContent()` is the legacy API and remains fully supported".
- OpenAI compat page: "If you aren't already using the OpenAI libraries, we recommend that you call the Gemini API directly." ([docs](https://ai.google.dev/gemini-api/docs/openai)).

#### OpenRouter
- Fees: "We pass through the pricing of the underlying model providers without any markup".
- EU: "Requests to `eu.openrouter.ai` are decrypted in the EU and routed only to shared provider endpoints in Europe ... Account and billing data may be stored or processed in the US."
- ZDR page: "Planned update (October 27, 2026): OpenRouter will screen all inference requests, including ZDR traffic, for child sexual abuse material (CSAM) in flight." "Starting October 18, 2026, Google requires Safety Retention for Google models served through Vertex."

#### Effect AI
- Stability ([MIGRATION.md](https://github.com/Effect-TS/effect/blob/effect@4.2.1/MIGRATION.md#L46-L51)): "`@stability unstable` means an API may receive new features in patch releases and breaking changes in minor releases. `@stability experimental` means it may receive new features and breaking changes across patch versions." "Modules in packages other than `effect` are currently `@stability unstable`."
- Path: "replace ... `effect/unstable/ai/LanguageModel` with `effect/ai/LanguageModel`. There are no compatibility exports for the old paths."
- `@effect/ai` 0.37.0 and `@effect/ai-google` 0.16.0 (2026-07-13) target `effect ^3.22.0` (Effect 3 line).

### Facts that stand out
- Anthropic's flagship Fable 5.2 requires 30-day retention; Legacy ZDR is not available for it by default.
- Anthropic shipped TS SDK 1.0.0, Go SDK `/v2` and API version `2026-10-21` on the same day; that version removed `temperature`, `top_p`, `top_k`.
- OpenAI's Go SDK moved to `/v4` on 2026-12-02 while `/v3` still gets releases.
- Effect 4 has no Gemini provider; its AI modules are all `unstable` or `experimental`.
- Only the Anthropic and OpenAI TS SDKs name Cloudflare Workers; no package here has a `workerd` export condition.

### Could not verify
- Trust and compliance pages (SOC 2, ISO 27001/42001, DPA, BAA) for all four vendors: not read (budget).
- Gemini: status page, paid-tier retention and ZDR, Developer API regions, long-context price tiers, Bedrock/Azure availability, telemetry.
- OpenRouter: status history (HTTP 403), MCP and structured output support, free models, deprecations.
- `@openrouter/ai-sdk-provider` 3.1.0 has no matching git tag; linked by npm only.
- License history (changes over time) not checked; current licenses only.

## 10. Managed document, edge-SQL, analytics and search stores

Candidates: MongoDB Atlas (document); Turso and Cloudflare D1 (edge SQL); ClickHouse Cloud (analytics); Elastic Cloud, Meilisearch Cloud, Typesense Cloud and Algolia (search). Algolia is added as the hosted-only search-as-a-service peer: it has no self-host engine, unlike the other three search candidates. No other candidates were added. Cloudflare compliance and status are in job 1. All pages read 2026-12-14.

### Side by side: document, edge SQL and analytics

| Fact | MongoDB Atlas | Turso | Cloudflare D1 | ClickHouse Cloud |
| --- | --- | --- | --- | --- |
| TypeScript SDK | `mongodb` 7.10.0 (2026-12-03), Apache-2.0, types bundled (`types`: `mongodb.d.ts`). Workers: Cloudflare says the driver "uses the `node:net` and `node:tls` modules, which are available in Workers when `nodejs_compat` is enabled" ([docs](https://developers.cloudflare.com/workers/databases/third-party-integrations/mongodb/)) | Remote Turso DB: `@tursodatabase/serverless` 1.4.1 (2026-10-06), MIT, types via `exports` `types`; docs name "edge runtimes (Cloudflare Workers, Vercel Edge, Deno Deploy)" ([docs](https://docs.turso.tech/sdk/ts/quickstart)). Remote libSQL DB: `@libsql/client` 0.18.0 (2026-09-02), MIT, `exports` `types` plus a `workerd` condition. | Workers binding (`env.DB`), typed by `@cloudflare/workers-types` 5.20261210.1 (2026-12-11). REST: `cloudflare` 7.5.0 (2026-12-02), Apache-2.0, `types` | `@clickhouse/client` 1.26.0 (2026-12-10), Apache-2.0, `types`, "Node.js platform only". `@clickhouse/client-web` 1.26.0 (2026-12-10), `exports` `types`: "Compatible with Chrome/Firefox browsers and Cloudflare workers." ([README](https://github.com/ClickHouse/clickhouse-js/blob/client-web-1.26.0/README.md#L38-L42)) |
| Go SDK | `go.mongodb.org/mongo-driver/v2` v2.11.0 (2026-12-10), Apache-2.0. No `/v3`. | `turso.tech/database/tursogo` v0.8.4 (2026-11-20), MIT, no CGO (purego). Remote: `turso.tech/database/tursogo-serverless`, no tag, pseudo-version only (`v0.0.0-20261213164552-5c7b56a292c5`). libSQL: `libsql-client-go` and `go-libsql` (CGO), pseudo-versions only | No Go binding. REST: `github.com/cloudflare/cloudflare-go/v7` v7.16.0 (2026-12-02), Apache-2.0, has a `d1` package | `github.com/ClickHouse/clickhouse-go/v2` v2.52.0 (2026-12-01), Apache-2.0. No `/v3`. |
| Open standards | MongoDB wire protocol ([docs](https://www.mongodb.com/docs/manual/reference/mongodb-wire-protocol/)); BSON | SQLite "SQL dialect, file formats, and the C API" ([README @v0.8.4](https://github.com/tursodatabase/turso/blob/v0.8.4/README.md#L44)); Hrana over WebSocket or HTTP ([spec](https://github.com/tursodatabase/libsql/blob/libsql-server-v0.24.32/docs/HRANA_3_SPEC.md#L14-L20)) | "SQLite's SQL semantics" ([docs](https://developers.cloudflare.com/d1/)) | ClickHouse SQL; HTTP and native TCP protocols; backups to S3 or Azure Blob |
| Self-host | MongoDB Community Server: SSPL-1.0 (GitHub reports `NOASSERTION`) ([README @r9.0.9](https://github.com/mongodb/mongo/blob/r9.0.9/README.md#L88-L95)) | Turso Database MIT ([LICENSE @v0.8.4](https://github.com/tursodatabase/turso/blob/v0.8.4/LICENSE.md)); libSQL MIT ([LICENSE](https://github.com/tursodatabase/libsql/blob/libsql-server-v0.24.32/LICENSE.md)) | None for D1. `workerd` runtime is Apache-2.0 | ClickHouse Apache-2.0 ([LICENSE @v26.9.55.4-stable](https://github.com/ClickHouse/ClickHouse/blob/v26.9.55.4-stable/LICENSE)) |
| Free tier (read 2026-12-14) | Free: "$0 /hour", "Free forever", storage "512 MB" ([pricing](https://www.mongodb.com/pricing)) | Free: "$0/month", 100 databases, "5GB" storage, "500 Million" rows read, "10 Million" rows written per month ([pricing](https://turso.tech/pricing)) | Workers Free: rows read "5 million / day", rows written "100,000 / day", storage "5 GB (total)", 10 databases ([pricing](https://developers.cloudflare.com/d1/platform/pricing/)) | "Start free with $300 in credits for 30 days" ([pricing](https://clickhouse.com/pricing)) |
| Entry paid price (read 2026-12-14) | Flex "$0.011 /hour", "Up to $30/month", storage "5 GB". Dedicated "$0.08 /hour", "Starts at $56.94/month" | Developer "$4.99/month" with the Yearly toggle selected by default ("Save $1/month"); page JSON-LD lists `"price":5.99` | Workers Paid, "minimum charge of $5 USD per month" ([Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)); D1 then "$0.001 / million rows" read, "$1.00 / million rows" written, "$0.75 / GB-mo" | Basic, us-east-1: compute "$0.21811" per unit-hour, storage "$25.30" per TB-month; rates differ per region |
| Data regions | 130 Atlas region codes counted in the provider pages (34 AWS, 41 GCP, 55 Azure; unique region codes) ([AWS](https://www.mongodb.com/docs/atlas/reference/amazon-aws/)) | 12 AWS regions ([blog, 2026-11-04](https://turso.tech/blog/turso-cloud-now-runs-in-singapore-and-frankfurt)) | Location hints ENAM, WNAM, WEUR, EEUR, APAC, OC; jurisdictions `eu`, `fedramp`, `us` ([docs](https://developers.cloudflare.com/d1/configuration/data-location/)) | 22 regions with published rates: 13 AWS, 6 GCP, 3 Azure (rows counted in the pricing tables) |
| Compliance (trust page) | ISO/IEC 27001:2022 listed; "SOC" listed (Type not stated on the page); HIPAA listed; GDPR listed ([trust](https://www.mongodb.com/products/platform/trust)). DPA, BAA wording not seen | "SOC 2" and "HIPAA" listed under Compliance (no Type stated); ISO 27001 not listed ([trust](https://trust.turso.tech/)). Pricing has a "DPA" row; per-plan marks are icons and were not read | Cloudflare programs (job 1) | Pricing, Basic: "SOC 2 Type II, ISO 27001, GDPR"; Enterprise: "HIPAA and PCI DSS compliance" |
| Status page | [status.mongodb.com](https://status.mongodb.com): the 50 most recent incidents span 2026-03-01 to 2026-12-13; 16 rated major or critical | [status.turso.tech](https://status.turso.tech) (Better Stack; history not read) | cloudflarestatus.com (job 1) | [status.clickhouse.com](https://status.clickhouse.com): the 25 most recent incidents span 2026-07-06 to 2026-12-08; 2 rated major or critical |
| Ownership or license changes | AGPL to SSPL in October 2018 (Notes) | Supabase is acquiring Turso, announced 2026-10-02 ([blog](https://turso.tech/blog/turso-is-joining-supabase)) | None recorded | None found in this read |
| Deprecations | Data API and HTTPS Endpoints end of life; Device SDKs removed 2025-09-30; M2, M5 and Serverless ended 2026-01-22 (Notes) | Edge replicas, Multi-DB schemas and `ATTACH` closed to new users 2025-01-21 ([blog](https://turso.tech/blog/upcoming-changes-to-the-turso-platform-and-roadmap)); `libsql-client-go` and `turso-go` (Notes) | Alpha databases deprecated 2024-04-05, stopped queries 2024-08-23, backup access removed 2025-07-01 ([release notes](https://developers.cloudflare.com/d1/platform/release-notes/)) | None found |
| Export and lock-in | "`mongodump` is a utility that creates a binary export of a database's contents." ([docs](https://www.mongodb.com/docs/database-tools/mongodump/)) | "Export a database snapshot from Turso to a SQLite file." (`turso db export`) ([docs](https://docs.turso.tech/cli/db/export)) | `wrangler d1 export` or REST `/export` to `.sql`; "A running export will block other database requests." ([docs](https://developers.cloudflare.com/d1/best-practices/import-export-data/)) | `BACKUP` / `RESTORE` to S3 endpoint, S3 disk or Azure Blob ([docs](https://clickhouse.com/docs/operations/backup)); "Export backups to your own cloud account" on all plans (pricing) |
| Wire protocol or API | MongoDB wire protocol over TCP | Hrana (WebSocket, HTTP); SQL over HTTP for Turso DBs | Workers binding; REST `/query`, `/raw`, `/import`, `/export` ([API](https://developers.cloudflare.com/api/resources/d1/)) | HTTP ([docs](https://clickhouse.com/docs/interfaces/http)) and native TCP ([docs](https://clickhouse.com/docs/interfaces/tcp)) |
| Workers access | TCP via `node:net` / `node:tls`; "~300 ms connection overhead per request"; Hyperdrive "does not support MongoDB" | HTTP (`fetch`). Cloudflare: "`@libsql/client/web` must be imported exactly as shown" ([docs](https://developers.cloudflare.com/workers/databases/third-party-integrations/turso/)) | Native binding | HTTP via `@clickhouse/client-web`; TCP `connect()` not documented by ClickHouse |
| Vector search | MongoDB Vector Search ([docs](https://www.mongodb.com/docs/atlas/atlas-vector-search/vector-search-overview/)) | Native vectors ([docs](https://docs.turso.tech/guides/vector-search)) | Not in D1; Cloudflare's vector product is Vectorize ([docs](https://developers.cloudflare.com/vectorize/)) | Vector indexes ([docs](https://clickhouse.com/docs/engines/table-engines/mergetree-family/annindexes)) |
| Consistency / replication (as documented) | Replica sets ([docs](https://www.mongodb.com/docs/manual/replication/)) | Embedded replicas: "writes are sent to the cloud primary"; "read-your-writes semantics" ([docs](https://docs.turso.tech/features/embedded-replicas/introduction)) | Read replicas are "asynchronously replicated"; Sessions API "ensures sequential consistency"; Sessions API "not yet available via the REST API" ([docs](https://developers.cloudflare.com/d1/best-practices/read-replication/)) | SharedMergeTree ([docs](https://clickhouse.com/docs/cloud/reference/shared-merge-tree)) |
| Size limit at entry price | Free 512 MB; Flex 5 GB | Free 5GB; Developer 9GB then "$0.75 / GB" | "10 GB (Workers Paid) / 500 MB (Free)" per database; "the 10 GB limit of a D1 database cannot be further increased" ([limits](https://developers.cloudflare.com/d1/platform/limits/)) | Basic: "Up to 1 TB storage" |

### Side by side: search

| Fact | Elastic Cloud | Meilisearch Cloud | Typesense Cloud | Algolia |
| --- | --- | --- | --- | --- |
| TypeScript SDK | `@elastic/elasticsearch` 9.6.1 (2026-12-10), Apache-2.0, `exports` `types`. "The official Node.js client" ([README](https://github.com/elastic/elasticsearch-js/blob/v9.6.1/README.md#L3-L7)); Workers not stated | `meilisearch` 0.64.0 (2026-12-10), MIT; types bundled as `dist/index.d.ts` beside the `exports` target (no `types` field or condition). "Other runtimes, like Deno and Bun, aren't tested" ([README](https://github.com/meilisearch/meilisearch-js/blob/v0.64.0/README.md#L73-L74)); Workers not stated | `typesense` 3.3.0 (2026-11-25), Apache-2.0, `types`; "can be used both on the server-side and on the client-side"; Workers not stated | `algoliasearch` 5.67.0 (2026-12-11), MIT, `types` plus `exports` `types`; has a `worker` export condition (`./dist/worker.js`) |
| Go SDK | `github.com/elastic/go-elasticsearch/v9` v9.6.0 (2026-12-07), Apache-2.0. No `/v10`. | `github.com/meilisearch/meilisearch-go` v0.37.0 (2026-11-10), MIT | `github.com/typesense/typesense-go/v3` v3.2.0 (2025-03-27), Apache-2.0; `/v4` has only `v4.0.0-rc.1` (2026-11-30) | `github.com/algolia/algoliasearch-client-go/v4` v4.55.0 (2026-12-11), MIT. No `/v5`. |
| Open standards | REST/JSON | REST/JSON ([docs](https://www.meilisearch.com/docs/reference/api/overview)) | REST/JSON ([docs](https://typesense.org/docs/30.2/api/)) | REST/JSON |
| Self-host | AGPL-3.0, SSPL-1.0 or ELv2 (default triple license) ([LICENSE @v9.6.0](https://github.com/elastic/elasticsearch/blob/v9.6.0/LICENSE.txt#L1-L9)) | Community Edition MIT (+ OpenLDAP for LMDB); Enterprise Edition BUSL-1.1, `SPDX-License-Identifier: MIT AND OpenLDAP AND BUSL-1.1` ([LICENSE @v1.60.1](https://github.com/meilisearch/meilisearch/blob/v1.60.1/LICENSE#L1-L9)) | GPL-3.0 ([LICENSE @v30.2](https://github.com/typesense/typesense/blob/v30.2/LICENSE.txt)) | None (hosted only) |
| Free tier (read 2026-12-14) | Free trial on Serverless and Hosted (length not captured) | "14-day free trial" ([pricing](https://www.meilisearch.com/pricing)) | "Comes with a generous free tier" (page meta); terms render client-side, blocked headless read (2026-12-14) | Free: "10K search requests/month", "50K records included" ([pricing](https://www.algolia.com/pricing)) |
| Entry paid price (read 2026-12-14) | Serverless Search: "As low as $0.09" per VCU-hour for search, "$0.047" per GB retained-month ([pricing](https://www.elastic.co/pricing/serverless-search)). Hosted Standard: "As low as $99 per month", footnote "120 GB storage / 2 zones" ([pricing](https://www.elastic.co/pricing/cloud-hosted)) | "Meilisearch Cloud starts at $20/month for an XS instance (0.5 vCPU, 1 GB RAM) with 32 GiB of disk" | Configurator price renders client-side; blocked headless read (2026-12-14) | Grow: "10K search requests /month included then $0.50 per additional 1K search requests"; "100K records included then $0.40 per additional 1K records" |
| Data regions | AWS, GCP and Azure (not counted) | "9 hosting regions in the US, EU, Asia Pacific and South America" | 26 named locations in the pricing configurator's region list | Not verified |
| Compliance (trust page) | ISO/IEC 27001, SOC 2, SOC 3, HIPAA listed ([trust](https://www.elastic.co/trust)); Type, DPA, BAA wording not seen | "SOC 2 Type II certified" (pricing page). ISO 27001, DPA, BAA not seen; `/trust` returns 404 | Pricing mentions "SOC2 reports" and HIPAA business associate agreements behind support plans; no trust page found | [algolia.com/security](https://www.algolia.com/security): blocked headless read (2026-12-14) |
| Status page | [status.elastic.co](https://status.elastic.co): the 50 most recent incidents span 2026-04-30 to 2026-12-13; 42 rated major or critical | [status.meilisearch.com](https://status.meilisearch.com) (Better Stack; history not read) | Not found | [status.algolia.com](https://status.algolia.com) (custom page; no Statuspage API) |
| Ownership or license changes | Apache-2.0 to SSPL/ELv2 in v7.11.0 (2021-02-10); AGPL-3.0 added in v8.16.0 (2024-11-12) (Notes) | BUSL-1.1 Enterprise Edition added in v1.19.0 (2025-08-25) (Notes) | None found | None found |
| Deprecations | `@elastic/elasticsearch-serverless` deprecated: "This package is deprecated. Please use @elastic/elasticsearch instead." (last 0.10.0, 2025-04-08) | None found | None found | None found |
| Export and lock-in | Snapshot and restore ([docs](https://www.elastic.co/docs/deploy-manage/tools/snapshot-and-restore)) | "Meilisearch Cloud does not support snapshots." ([docs](https://www.meilisearch.com/docs/learn/data_backup/snapshots)); dumps not checked | Cluster snapshot API ([docs](https://typesense.org/docs/30.2/api/cluster-operations.html)); Cloud availability not checked | Not checked |
| Vector search | [docs](https://www.elastic.co/docs/solutions/search/vector) | Hybrid and vector search ([docs](https://www.meilisearch.com/docs/learn/ai_powered_search/getting_started_with_ai_search)); pricing: "Full-text, vector and hybrid search" | [docs](https://typesense.org/docs/30.2/api/vector-search.html) | NeuralSearch ([docs](https://www.algolia.com/doc/guides/getting-started/neuralsearch/)) |

### Notes

#### MongoDB Atlas
- License: "Versions released prior to October 16, 2018 are published under the AGPL. All versions released after October 16, 2018, including patch fixes for prior versions, are published under the Server Side Public License (SSPL) v1" ([README @r9.0.9](https://github.com/mongodb/mongo/blob/r9.0.9/README.md#L88-L95)). `LICENSE-Community.txt` starts "This program is free software: you can redistribute it" at [r4.1.4](https://github.com/mongodb/mongo/blob/r4.1.4/LICENSE-Community.txt) and "Server Side Public License VERSION 1, OCTOBER 16, 2018" at [r4.1.5](https://github.com/mongodb/mongo/blob/r4.1.5/LICENSE-Community.txt) (tagged 2018-11-07).
- Data API: "The Data API has reached its end-of-life status and is no longer actively supported by MongoDB." ([docs](https://www.mongodb.com/docs/atlas/app-services/data-api/)). Device SDKs: "As of September 2024, Atlas Device SDKs are deprecated. Atlas Device SDKs reached end-of-life and were removed on September 30, 2025." ([docs](https://www.mongodb.com/docs/device-sdks-deprecation/)).
- Tiers: "As of January 22, 2026, Atlas no longer supports `M2` and `M5` clusters and Serverless instances. All existing `M2` and `M5` clusters were migrated to Flex clusters." ([docs](https://www.mongodb.com/docs/atlas/flex-migration/))

#### Turso
- Engines: "Rewriting SQLite in Rust started as an unassuming experiment, and due to its incredible success, replaces libSQL as our intended direction." ([README @v0.8.4](https://github.com/tursodatabase/turso/blob/v0.8.4/README.md#L450-L454)). "Turso Database on Turso Cloud is an opt-in beta" ([status](https://docs.turso.tech/feature-status), 2026-11-29).
- Go: `libsql-client-go` README at [9d5d30a](https://github.com/tursodatabase/libsql-client-go/blob/9d5d30a29a601546f95fc0b35573b3adf4878ec7/README.md#L1-L5) says "This repository is deprecated." and points to `go-libsql` and `turso-go`; `turso-go` is archived and "has moved back to the original turso repo" ([README @ea06d13](https://github.com/tursodatabase/turso-go/blob/ea06d135c592ae9a653ebf6ba5e069c8417c030c/README.md)). Turso's Go quickstart still names `libsql-client-go` for remote libSQL databases ([docs](https://docs.turso.tech/sdk/go/quickstart)).
- Supabase: "Turso, pioneers of the many database architecture, is being acquired by Supabase." and "Turso Database remains open source and actively developed."


#### Elastic
- Licenses: [v7.10.2](https://github.com/elastic/elasticsearch/blob/v7.10.2/LICENSE.txt#L1-L5) "The default license throughout the repository is Apache License 2.0"; [v7.11.0](https://github.com/elastic/elasticsearch/blob/v7.11.0/LICENSE.txt#L1-L6) "a dual license under the Server Side Public License, v 1 and the Elastic License 2.0"; [v8.16.0](https://github.com/elastic/elasticsearch/blob/v8.16.0/LICENSE.txt#L1-L6) "a triple license under the "GNU Affero General Public License v3.0 only", "the Server Side Public License, v 1", and the "Elastic License 2.0"".

#### Meilisearch
- EE license: "You may use, modify, and distribute the Licensed Work for non-production purposes only"; "Change License: MIT"; "Change Date: Four years from the date the Licensed Work is published." ([LICENSE-EE @v1.60.1](https://github.com/meilisearch/meilisearch/blob/v1.60.1/LICENSE-EE#L10-L17)). EE features in the README include "Sharding" ([README](https://github.com/meilisearch/meilisearch/blob/v1.60.1/README.md#L213-L219)). First added in commit [8b18ade](https://github.com/meilisearch/meilisearch/commit/8b18adee95b8) (2025-08-19); v1.18.0 does not contain it, v1.19.0 does.

### Facts that stand out
- Supabase announced the acquisition of Turso on 2026-10-02. Turso's site banner: "Turso is now part of Supabase."
- D1 caps each database at 10 GB on Workers Paid, and Cloudflare says this "cannot be further increased"; a running export blocks other requests.
- Of the 50 most recent Elastic Cloud status incidents (2026-04-30 to 2026-12-13), 42 are rated major. MongoDB Cloud: 16 of 50; ClickHouse Cloud: 2 of 25.
- Turso's Go story is split: `tursogo` is tagged v0.8.4, but the remote driver `tursogo-serverless` has no tag, and `libsql-client-go` calls itself deprecated while the docs still name it.
- Meilisearch Cloud does not support snapshots; Meilisearch sharding is in the BUSL-1.1 Enterprise Edition.

### Could not verify
- Typesense Cloud free-tier terms and entry price (client-side configurator), its status page and trust page.
- Algolia security/compliance page (empty headless render) and its data regions.
- Elastic Cloud region count and trial length; Elastic and MongoDB DPA and HIPAA BAA wording; SOC 2 Type on the MongoDB and Turso pages.
- Turso and Meilisearch incident history (Better Stack pages, not read).
- Which Turso plans include DPA, HIPAA and SOC2 (pricing marks are icons).
- Workers support for `@elastic/elasticsearch`, `meilisearch` and `typesense` (not stated in their READMEs).

## 11. Log management

Candidates: Better Stack Telemetry, Axiom, Grafana Cloud Logs (Loki), Datadog Logs, Sentry Logs, Cloudflare Workers Logs (with Logpush), AWS CloudWatch Logs. Tracing and metrics: job 7. Error tracking: job 12. Cloudflare and AWS compliance and status: [job 1](#1-hosting-and-compute). Pages read 2026-12-14.

### Side by side (1 of 2)

| Fact | Better Stack | Axiom | Grafana Cloud Logs | Datadog Logs |
| --- | --- | --- | --- | --- |
| Native non-OTel path | `@logtail/node`; Go `slog` handler; HTTP API; own collector for Docker/K8s | `@axiomhq/js`, `@axiomhq/logging`; Go `axiom-go` + `adapters/slog`; `POST /v1/ingest/<dataset>` | Grafana Alloy (an OTel Collector distribution); Loki push API | Datadog Agent tails files and container stdout; HTTP intake `/api/v2/logs` |
| Plain JSON logs without SDK | HTTP `POST` JSON, NDJSON or MessagePack ([docs](https://betterstack.com/docs/logs/ingesting-data/http/logs/)) | `curl` NDJSON to `/v1/ingest/DATASET_NAME` ([docs](https://axiom.co/docs/send-data/methods)) | Push API takes JSON in Loki stream format, or Alloy tails files ([API](https://grafana.com/docs/loki/latest/reference/loki-http-api/)) | Agent tails a JSON file; "Datadog strongly encourages … JSON" ([Go](https://docs.datadoghq.com/logs/log_collection/go/)) |
| Vendor's stated preference | Own SDK: "Recommended: Better Stack JavaScript client" ([JS](https://betterstack.com/docs/logs/javascript/)) | No stated preference ([methods](https://axiom.co/docs/send-data/methods)) | Alloy: "collecting logs with Grafana Alloy" ([docs](https://grafana.com/docs/grafana-cloud/send-data/logs/)) | Agent: "Datadog recommends you use an Agent to forward your logs" ([Node](https://docs.datadoghq.com/logs/log_collection/nodejs/)) |
| OTLP logs ingest | Yes: `https://$INGESTING_HOST/v1/logs` (HTTP) or gRPC on 443 ([docs](https://betterstack.com/docs/logs/open-telemetry/)) | Yes: `https://AXIOM_DOMAIN/v1/logs`; Protobuf or JSON ([docs](https://axiom.co/docs/send-data/opentelemetry)) | Yes: `…grafana.net/otlp/v1/logs` ([docs](https://grafana.com/docs/grafana-cloud/send-data/otlp/send-data-otlp/)) | Yes: `/v1/logs`, `http/protobuf` ([docs](https://docs.datadoghq.com/opentelemetry/setup/otlp_ingest/)) |
| Retention at entry price | Free: 3 days. Bundles: "30 day logs retention" | Personal: 30 days. Cloud: "Configurable" | Free: 14 days. Pro: 30 days | Standard Indexing: 15 days. Flex: up to 15 months |
| Query language | ClickHouse SQL, PromQL, drag-and-drop ([SQL](https://betterstack.com/docs/logs/dashboards/sql-queries/)) | APL ([docs](https://axiom.co/docs/apl/introduction)) | LogQL ([docs](https://grafana.com/docs/loki/latest/query/)) | Log search syntax ([docs](https://docs.datadoghq.com/logs/explorer/search_syntax/)) |
| Ingest price per GB (read 2026-12-14) | US $0.15, EU $0.10, Singapore $0.35. Retention $0.08 / $0.05 / $0.18 per GB-month | $0.12 after 1,000 GB free (tier 1). Storage $0.03 per GB-month (compressed, 0-60 days) | "$0.050/GB Process", "$0.400/GB Write", "$0.100/GB Retain" | "$0.10 per ingested or scanned GB" plus Standard Indexing "$1.70 per million log events" (annual) |
| PII redaction at ingest | Yes, VRL `redact` ([docs](https://betterstack.com/docs/logs/using-logtail/transforming-ingested-data/logs-vrl/)) | Query-time only: "Masked on read" ([security](https://axiom.co/security)) | Client-side in Alloy only (Notes) | Sensitive Data Scanner, $0.30 per scanned GB to obfuscate ([docs](https://docs.datadoghq.com/security/sensitive_data_scanner/)) |
| From Workers | `@logtail/edge`, OTLP export, Logpush, Tail Worker | OTLP export to `https://api.axiom.co/v1/logs`; `@axiomhq/logging` | OTLP export to `…/otlp/v1/logs` | OTLP export to `cloudflare.integrations.otlp.<DD_SITE>/v1/logs`; Logpush Datadog destination |
| From Node and Go | SDKs below; OTLP | SDKs below; OTLP | Alloy or OTLP SDK | Agent file tail; agentless HTTP; OTLP |
| TypeScript SDK | `@logtail/node` 0.6.1 (2026-11-06), ISC, `types`; `@logtail/edge` 0.6.1 "for edge JS runtime" | `@axiomhq/js` 2.0.0 (2026-08-04), MIT, `types`; `@axiomhq/logging` 0.4.1 (2026-09-09), MIT, `exports` `types` | No official Node SDK; `winston-loki` listed as third-party ([docs](https://grafana.com/docs/loki/latest/send-data/)) | `@datadog/datadog-api-client` 1.65.0 (2026-12-08), Apache-2.0, `types`; general API client; Workers not stated |
| Go SDK | `github.com/BetterStackHQ/slog-betterstack` v1.5.1 (2026-11-03), MIT | `github.com/axiomhq/axiom-go` v0.42.0 (2026-12-10), MIT; needs "Go 1.26 or later"; no `/v2` | No official Go SDK; [`loki-client-go`](https://github.com/grafana-cold-storage/loki-client-go/tree/43add134e84868dfa230604dc9d8ddccce913016) is archived | `github.com/DataDog/datadog-api-client-go/v2` v2.68.0 (2026-12-08), Apache-2.0; no `/v3` |
| Open standards | OTLP, syslog, Vector, S3-compatible bucket | OTLP, Elasticsearch Bulk API, Splunk HEC, Loki, syslog ([methods](https://axiom.co/docs/send-data/methods)) | Loki push API, OTLP | OTLP; archives to S3, Azure, GCS |
| Self-host | No | Not offered in pages read | Loki, AGPL-3.0 ([LICENSE @v3.7.11](https://github.com/grafana/loki/blob/v3.7.11/LICENSE)) | No |
| Free tier (read 2026-12-14) | "3 GB logs retained for 3 days" ([pricing](https://betterstack.com/pricing)) | Personal $0: "500 GB/mo data loading compute", "25 GB storage", "30-day retention" ([pricing](https://axiom.co/pricing)) | "Limited to 50 GB ingested per month", "14 day retention" ([pricing](https://grafana.com/pricing/)) | No free Log Management tier listed ([pricing](https://www.datadoghq.com/pricing/?product=log-management)) |
| Entry paid price (read 2026-12-14) | Nano bundle, Europe: "$25 per month" yearly, "$30 per month" monthly, 40 GB logs | Axiom Cloud "$25 /month", "Platform fee + usage", 1 TB/mo ingest included | Pro "$19/ month + usage", 50 GB included | Usage only (ingest plus indexing) |
| Data regions | Europe, United States, Singapore; custom for enterprise | 2: "US East 1 (AWS)", "EU Central 1 (AWS)" ([docs](https://axiom.co/docs/reference/edge-deployments)) | 29 regions (AWS, GCP, Azure); 1 "temporarily unavailable" ([docs](https://grafana.com/docs/grafana-cloud/security-and-account-management/regional-availability/)) | 9 sites: US1, US3, US5, EU1, US1-FED, US2-FED, AP1, AP2, UK1 ([docs](https://docs.datadoghq.com/getting_started/site/)) |
| Compliance (trust page) | SOC 2 Type II: listed; ISO 27001: "ISO 27001 data centers" only; GDPR DPA: listed; HIPAA BAA: not offered ([security](https://betterstack.com/security)) | SOC 2 Type II: listed; ISO 27001: listed; GDPR DPA: listed; HIPAA BAA: listed ([security](https://axiom.co/security)) | SOC 2 Type 2: listed; ISO 27001: listed; GDPR DPA: listed; HIPAA BAA: not listed ([security](https://grafana.com/security/)) | SOC 2 Type 2: listed; ISO/IEC 27001: listed; GDPR: listed; HIPAA: listed as "HIPAA" ([trust](https://trust.datadoghq.com/)) |
| Status page | [Own page](https://status.betterstack.com/incidents): Oct-Dec 2026 lists 2 incidents (2026-10-21, 2026-11-02) | [incident.io page](https://status.axiom.co) with a Statuspage-style API: the 25 most recent incidents span 2026-02-26 to 2026-12-06; 9 rated major or critical | [Statuspage](https://status.grafana.com): the 50 most recent incidents span 2026-10-05 to 2026-12-13; 15 rated major or critical | [Custom page](https://status.datadoghq.com/history) (US1): the 50 most recent notices span 2026-01-29 to 2026-12-14; 6 labeled "Major Outage" |
| Ownership or license changes | None found | None found | Loki re-licensed to AGPLv3 on 2021-04-20 ([commit](https://github.com/grafana/loki/commit/a9d85de4aa5290cf2f8b2dca5d08645bbd0dc66c)) | None found |
| Deprecations | None found | `@axiomhq/axiom-node`: "Please use @axiomhq/js instead"; `next-axiom`: "Package no longer supported" (npm) | Promtail EOL 2026-03-02 ([docs](https://grafana.com/docs/loki/latest/send-data/promtail/)) | None found |
| Export and lock-in | Own S3 bucket, ClickHouse Native format, $250/month ([docs](https://betterstack.com/docs/logs/host-data-in-your-own-bucket/)) | Download query results as JSON or CSV ([docs](https://axiom.co/docs/query-data/save-export-query)) | Cloud Logs Export to S3, Azure or GCS in Loki chunk format ([docs](https://grafana.com/docs/grafana-cloud/send-data/logs/export/)) | Archives to own storage, with rehydration ([docs](https://docs.datadoghq.com/logs/log_configuration/archives/)) |

### Side by side (2 of 2)

| Fact | Sentry Logs | Cloudflare Workers Logs | AWS CloudWatch Logs |
| --- | --- | --- | --- |
| Native non-OTel path | Sentry SDK: `Sentry.logger` (JS), `sentry.Logger` (Go), `sentry-go/slog` | Platform: Workers Logs stores `console.log` | SDK `PutLogEvents`; CloudWatch agent (not read) |
| Plain JSON logs without SDK | Platform drains only ([docs](https://docs.sentry.io/product/drains/)); no plain-JSON endpoint found | `console.log({...})`: "Workers Logs automatically extracts the fields" ([docs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)) | Not read |
| Vendor's stated preference | No stated preference ([OTLP](https://docs.sentry.io/concepts/otlp/), [Logs](https://docs.sentry.io/product/logs/)) | For third parties: "OpenTelemetry export … (recommended)" | Not read |
| OTLP logs ingest | Yes: `/api/<projectId>/integration/otlp/v1/logs` ([docs](https://docs.sentry.io/concepts/otlp/direct/logs/)) | Exports OTLP over HTTP JSON; does not ingest it | Yes: `https://logs.<region>.amazonaws.com/v1/logs`; SigV4 or bearer token ([docs](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/CloudWatch-OTLPEndpoint.html)) |
| Retention at entry price | 30 days on every plan ([docs](https://docs.sentry.io/security-legal-pii/security/data-retention-periods/)) | 7 days; Cloudflare "plans to add" 30, 90 and 365 days | Billed as storage; default period not read |
| Query language | Sentry search syntax ([docs](https://docs.sentry.io/concepts/search/)) | Filter query language or SQL ([docs](https://developers.cloudflare.com/observability/logs/)) | Logs Insights QL ([docs](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/CWL_QuerySyntax.html)) |
| Ingest price per GB (read 2026-12-14) | "From $0.50 / GB" beyond 5 GB | $0.25 beyond 50 GB; storage $0.10 per GB-month (from 2026-12-01) | Standard $0.50; Essentials $0.25; storage $0.03 per GB-month; Insights $0.005 per GB scanned (us-east-1 price list, 2026-12-11) |
| PII redaction at ingest | Yes: server-side scrubbing applies to logs ([docs](https://docs.sentry.io/security-legal-pii/scrubbing/advanced-datascrubbing/)) | Not documented | Data protection policies mask; $0.12 per GB scanned ([docs](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/mask-sensitive-log-data.html)) |
| From Workers | `@sentry/cloudflare`; drain; OTLP export | Native | Not in Cloudflare's OTLP list; Logpush writes to S3, not CloudWatch |
| From Node and Go | Sentry SDK; OTLP | n/a | SDK `PutLogEvents`; OTLP endpoint |
| TypeScript SDK | `@sentry/node` 11.27.0 (2026-12-11), MIT, `exports` `types` and a `workerd` condition; `@sentry/cloudflare` 11.27.0 | None; platform feature | `@aws-sdk/client-cloudwatch-logs` 3.1189.0 (2026-12-10), Apache-2.0, `types`; Workers not stated |
| Go SDK | `github.com/getsentry/sentry-go` v0.50.1 (2026-12-10), MIT; logs need ≥ v0.33.0; no `/v2` | n/a | `github.com/aws/aws-sdk-go-v2/service/cloudwatchlogs` v1.93.1 (2026-12-10), Apache-2.0 |
| Open standards | OTLP (traces and logs; "does not support OTLP metrics") | OTLP export; Logpush to R2, S3, HTTP and vendors | OTLP; export to S3 |
| Self-host | Self-hosted 26.11.0, FSL-1.1-Apache-2.0 ([LICENSE](https://github.com/getsentry/sentry/blob/26.11.0/LICENSE.md)) | No | No |
| Free tier (read 2026-12-14) | Developer (Free): "Logs 5 GB" ([pricing](https://sentry.io/pricing/)) | Free: "0.5 GB per day", "Seven days of retention" ([pricing](https://developers.cloudflare.com/observability/pricing/)) | "5 GB Data (ingestion, archive storage, and data scanned by Logs Insights queries)" ([pricing](https://aws.amazon.com/cloudwatch/pricing/)) |
| Entry paid price (read 2026-12-14) | Team "$29/mo monthly, $26/mo annual" | Workers Paid "minimum charge of $5 USD per month"; includes 50 GB ingest, 10 GB-month | Pay as you go |
| Data regions | US (Iowa), EU (Frankfurt) ([docs](https://docs.sentry.io/organization/data-storage-location/)) | Customer Metadata Boundary if set; else "core data centers globally" | Every AWS Region (job 1) |
| Compliance (trust page) | SOC 2 Type II: listed; ISO 27001: listed; GDPR DPA: listed; HIPAA BAA: listed, "Business plans or higher" ([security](https://sentry.io/security/)) | See job 1 | See job 1 |
| Status page | [Statuspage](https://status.sentry.io): the 50 most recent incidents span 2026-06-11 to 2026-12-11; 25 rated major or critical | See job 1 | See job 1 |
| Ownership or license changes | Re-licensed to FSL-1.0-Apache-2.0 on 2023-11-17 ([commit](https://github.com/getsentry/sentry/commit/d4d89e2fa93ad99f13d54d06d3e7df3e7753b2dc)); FSL-1.1 on 2024-02-27 ([commit](https://github.com/getsentry/sentry/commit/1760ab3c6bffb86c199bd9eb5a349e95e08d7833)) | New per-GB pricing from 2026-12-01 | None found |
| Deprecations | None found | Workers Logpush: "For new integrations, consider using OpenTelemetry export instead" | None found |
| Export and lock-in | UI export of up to 10,000 lines as CSV or JSONL ([docs](https://docs.sentry.io/product/logs/)) | Logpush to R2 or S3; OTLP export | Export to S3; "can take up to 12 hours" ([docs](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/S3Export.html)) |

### Notes

#### Better Stack
- The Go handler's docs credit its original author, "who created the slog-betterstack library as an MIT-licensed open-source" ([docs](https://betterstack.com/docs/logs/go/)).

#### Axiom
- Billing unit: "$1.00 per compute credit"; query compute is free to 100 GB-hours, then "$0.20" per GB-hour ([rate card](https://axiom.co/pricing/llms.txt)).
- The [Hono guide](https://axiom.co/docs/guides/hono) lists `@axiomhq/logging` for Workers logs: "The OpenTelemetry Node.js SDK doesn’t run on Cloudflare Workers".

#### Grafana Cloud Logs
- PII: "The surest way to keep sensitive information out of your logs is to remove it before you send it." Use Alloy `stage.drop` or `stage.replace` ([docs](https://grafana.com/docs/grafana-cloud/send-data/logs/)).
- Query fair use: "query up to 100X their monthly write (i.e. ingest) volume … billed at $0.003 per GB queried" ([pricing](https://grafana.com/pricing/) FAQ).

#### Datadog Logs
- OTLP logs page: "OpenTelemetry SDK logs support for JavaScript and Python is in development" ([docs](https://docs.datadoghq.com/opentelemetry/setup/otlp_ingest/logs/)).

#### Sentry Logs
- Logs need JS SDK "`9.41.0` and above, and are enabled by default in version `10.71.0` and above" ([Cloudflare guide](https://docs.sentry.io/platforms/javascript/guides/cloudflare/logs/)).

#### Cloudflare Workers Logs
- "To send logs to a third party, use OpenTelemetry export (recommended), Workers Logpush, or Tail Workers." Workers Logpush: "10 million / month, +$0.05/million" ([pricing](https://developers.cloudflare.com/workers/platform/pricing/)).
- OTLP export: "Cloudflare does not support the binary format for OTLP ingestion"; a receiver "must accept OTLP over HTTP with JSON encoding" ([docs](https://developers.cloudflare.com/observability/export/opentelemetry/)).

#### AWS CloudWatch Logs
- OTLP auth: SigV4 is "Recommended for workloads running on AWS"; a bearer token (API key) is "For workloads running outside AWS".
- The price list calls the $0.25 class "Essentials log class". A pricing-page example names the same rate "Infrequent Access log class".

### Facts that stand out
- Cloudflare moved Workers Logs to per-GB billing on 2026-12-01: $0.25 per GB beyond 50 GB on Workers Paid.
- Two vendors state a preference for their own path over OTel: Better Stack (JS client) and Datadog (Agent). Cloudflare recommends OTLP export for third parties. Axiom and Sentry state none.
- Per-GB ingest: Better Stack EU $0.10, Axiom $0.12, Cloudflare $0.25, Sentry and CloudWatch Standard $0.50. Grafana charges process, write and retain separately; Datadog adds per-event indexing.

### Could not verify
- AWS: CloudWatch agent, default retention, stated OTel-or-agent preference.
- Whether self-hosted Sentry supports Logs.
- Datadog BAA wording behind the trust-center "HIPAA" item (not opened).
- Better Stack and Axiom ownership history (no primary source read).
- Workers support of `@axiomhq/js`, `@datadog/datadog-api-client`, `@aws-sdk/client-cloudwatch-logs`: no statement found.

## 12. Error tracking

Snapshot 2026-12-14. Same method as job 7. Sentry rows shared with job 7 (regions, compliance, status, license history, export) are not repeated.

### Side by side

| Fact | Sentry | Highlight (now LaunchDarkly Observability) | Better Stack Errors |
| --- | --- | --- | --- |
| TypeScript SDK | `@sentry/node` 11.27.0 (2026-12-11), MIT, types bundled (job 7) | `@highlight-run/node` 3.12.22 (2025-08-22), Apache-2.0, `types`; npm `repository` is now `launchdarkly/observability-sdk`. Successor `@launchdarkly/observability-node` 1.5.0 (2026-11-17), Apache-2.0, `types` + `exports` `types` | No own SDK. "Keep using your existing Sentry SDK, just send the data to Better Stack." ([docs](https://betterstack.com/docs/errors/start/)) |
| Go SDK | `github.com/getsentry/sentry-go` v0.50.1 (2026-12-10), MIT | `github.com/highlight/highlight/sdk/highlight-go` v0.11.0 (2024-05-13). Successor `github.com/launchdarkly/observability-sdk/go` v1.4.1 (2026-11-17), Apache-2.0 ([LICENSE](https://github.com/launchdarkly/observability-sdk/blob/c219577f901304b22894c637123a4ad658294e65/LICENSE)) | Uses `sentry-go`; minimum "0.1.0" ([docs](https://betterstack.com/docs/errors/collecting-errors/sentry-sdk/)) |
| Workers SDK | `@sentry/cloudflare` 11.27.0 (2026-12-11), MIT; `exports` conditions `types`/`default`/`production`/`development`, no `workerd`. Needs `nodejs_compat` and `compatibility_date` `2024-09-23` or later ([docs](https://docs.sentry.io/platforms/javascript/guides/cloudflare/)) | `@highlight-run/cloudflare` 3.1.0 (2025-03-17), no `license` in npm metadata. No `@launchdarkly/observability-cloudflare` on npm (E404) | Not stated. Sentry JS minimum "7.0.0"; "Sentry JavaScript SDK 11 is supported, including traces." |
| Open standards | Sentry envelope protocol; OTLP traces and logs (job 7) | LaunchDarkly pricing: errors arrive "through the observability SDK or OpenTelemetry"; spans "sent through OpenTelemetry" ([pricing](https://launchdarkly.com/pricing/)) | Sentry SDK protocol via DSN `https://$APPLICATION_TOKEN@$INGESTING_HOST/$APPLICATION_ID` |
| Self-host license | FSL-1.1-Apache-2.0; BSL 1.1 (2019) then FSL (2023) (job 7) | Repo [LICENSE](https://github.com/highlight/highlight/blob/61b2287752997a54d2a48469f64b649883aa9f35/LICENSE#L1-L8): Apache-2.0 outside `highlight.io/` and `enterprise/`; `enterprise/` under "The Highlight Enterprise license". GitHub API: NOASSERTION. Last self-host release `docker-v0.5.6` (2025-08-08) | No self-host. Own-bucket option (job 7) |
| Free tier (read 2026-12-14) | Developer: 1 user, 5,000 errors, 50 replays ([pricing](https://sentry.io/pricing/)) | LaunchDarkly Developer $0: "Errors captured" 5K, "Session replays" 5K, "Trace spans" 10M, "Log lines" 10M per month | "100,000 exceptions per month", "5,000 session replays" ([pricing](https://betterstack.com/pricing)) |
| Event-based price at entry (read 2026-12-14) | Team "$29/mo monthly, $26/mo annual" with 50,000 errors; then "From $0.000363 / error" | Foundation: errors "5K free, then $0.25/1K billed yearly ($0.30/1K billed monthly)" | "Europe: $0.000050 per exception", "United States: $0.000075", "Singapore: $0.000175" |
| Retention | Developer "30-day lookback"; Team "Up to 90-day lookback" | Not stated on pricing page read | Exceptions: "90 days" |
| Data regions | 2 (job 7) | Not read | Europe, United States, Singapore ([pricing](https://betterstack.com/pricing)); listed by `GET https://errors.betterstack.com/api/v4/data-regions` |
| Compliance (trust page) | See job 7 | SOC 2 Type II: listed; ISO 27001: listed; GDPR: "in accordance with privacy laws including GDPR"; HIPAA: "in compliance with HIPAA", no BAA wording ([security](https://launchdarkly.com/security/)) | See job 7 |
| Status page | See job 7 | [status.highlight.io](https://status.highlight.io) (Hyperping): "No recent notice". [status.launchdarkly.com](https://status.launchdarkly.com) (Atlassian): 50 most recent incidents span 2026-03-03 to 2026-12-10; 7 rated major or critical | See job 7 |
| Ownership or license changes | See job 7 | LaunchDarkly acquisition, blog dated 2025-04-21: "Highlight is officially joining the LaunchDarkly team!" ([blog](https://launchdarkly.com/blog/welcome-highlight-to-launchdarkly/)) | None found on pages read |
| Deprecations | sentry-go span processor removed in v0.47.0 (job 7) | Services ended 2026-02-28 (see Notes). `https://highlight.io/` returns 308 to `https://launchdarkly.com/`; `app.highlight.io` returns 200 (curl, 2026-12-14) | None found |
| Export and lock-in | See job 7 | FAQ on data: "Not necessarily. But if you would like to migrate your existing data / configuration, please reach out" ([post](https://github.com/highlight/highlight/blob/61b2287752997a54d2a48469f64b649883aa9f35/blog-content/launchdarkly-migration.md#L106-L108)) | Uses the Sentry SDK and its upload tools, so switching is a DSN change |
| Native non-OTel path | Sentry SDKs | LaunchDarkly observability SDKs (above) | Sentry SDKs; JavaScript tag |
| Plain JSON logs without SDK | Drains only (job 7) | Log lines via "the observability SDK or an OpenTelemetry collector" ([pricing](https://launchdarkly.com/pricing/)) | HTTP JSON endpoint (job 7) |
| Vendor's stated preference | No stated preference (job 7) | "we recommend creating a new account and migrating your SDK snippets to use LaunchDarkly Observability" ([post](https://github.com/highlight/highlight/blob/61b2287752997a54d2a48469f64b649883aa9f35/blog-content/launchdarkly-migration.md#L23)) | Sentry SDKs for errors ([docs](https://betterstack.com/docs/errors/collecting-errors/sentry-sdk/)) |
| Source maps upload | "you need to upload your source maps to Sentry"; Sentry Wizard; `@sentry/cloudflare/vite` plugin ([docs](https://docs.sentry.io/platforms/javascript/guides/cloudflare/sourcemaps/)) | `sdk/highlight-sourcemap-uploader` folder in `launchdarkly/observability-sdk` (tree at `c219577`); docs not read | "Sentry build-system integrations and manual uploads for the platforms listed on this page should work as-is" ([docs](https://betterstack.com/docs/errors/collecting-errors/upload-source-maps/)) |
| Release health | Yes on all plans ([pricing](https://sentry.io/pricing/)). Tracks "user adoption, usage of your application, percentage of crashes, and session data"; "We don't bill for release health sessions." ([docs](https://docs.sentry.io/product/releases/health/)) | Not found | Releases tab: "what version of your application introduced a specific error". No crash-free or session wording on the page ([docs](https://betterstack.com/docs/errors/using-the-product/releases/)) |
| Session replay | Browser SDK; 50 included; "From $0.0037500 / replay" | `highlight.run` 10.8.8 (2026-11-30), Apache-2.0, published from `launchdarkly/observability-sdk`. Foundation: "5K free, then $2.92/1K billed yearly" | 5,000 included; "Europe: $0.00150 per session replay"; "Retention 90 days" |

### Notes

#### Highlight
- Migration post (`createdAt: 2025-11-13`): "Highlight.io will be deprecating services on **February 28, 2026** and moving 100% of our infrastructure and services to LaunchDarkly." and "Customers will need to update their Highlight SDK Snippet to use LaunchDarkly before **March 1, 2026** to avoid any disruption of service." ([post](https://github.com/highlight/highlight/blob/61b2287752997a54d2a48469f64b649883aa9f35/blog-content/launchdarkly-migration.md#L21-L23))
- PR [#10612](https://github.com/highlight/highlight/pull/10612), merged 2026-08-20 (merge commit `5099514e6288713fcdf2b1911cf2ff6c324867fa`): "highlight.io is sunset (the migration deadline was February 28, 2026), so send the landing site to LaunchDarkly."
- PR [#10700](https://github.com/highlight/highlight/pull/10700), "feat: deprecate new Highlight logins", merged 2026-12-09 (merge commit `d7c5ce5f1a3f021a80861c495517feb60a06eb94`).
- The `highlight/highlight` repo is not archived; its last commits (2026-12-10) are CI changes. The Highlight SDK sources (`highlight-node`, `highlight-cloudflare`, `highlight-go`, `highlight-run`) sit under `sdk/` in [`launchdarkly/observability-sdk`](https://github.com/launchdarkly/observability-sdk/tree/c219577f901304b22894c637123a4ad658294e65/sdk).

#### Better Stack
- "You can collect errors by integrating your Sentry SDK with Better Stack. This allows you to **leverage your existing Sentry setup** to send errors to our platform" ([docs](https://betterstack.com/docs/errors/collecting-errors/sentry-sdk/)).
- Minimum Sentry SDK versions table includes JavaScript "7.0.0", Go "0.1.0", Python "2.0.0".

#### Sentry
- Data Forwarding sends "only error events"; "Forwarding of other event types (such as spans or logs) is not supported." ([docs](https://docs.sentry.io/integrations/data-forwarding/))

### Facts that stand out
- Highlight.io ended services on 2026-02-28. Its site redirects to launchdarkly.com, and new logins were deprecated on 2026-12-09.
- Highlight SDKs now ship from `launchdarkly/observability-sdk`; the last `highlight-go` module version is v0.11.0 (2024-05-13).
- Better Stack Errors has no SDK of its own. It takes Sentry SDK payloads and Sentry source map uploads.
- Sentry's server code is FSL-1.1-Apache-2.0; each release converts to Apache-2.0 on its second anniversary.

### Could not verify
- LaunchDarkly Observability data regions and retention (not read).
- Highlight or LaunchDarkly release health and source-map docs (docs redirect to launchdarkly.com; not read).
- Better Stack session replay SDK (Sentry replay or own) and Workers support for Better Stack Errors (not stated).
- `@highlight-run/cloudflare` license (no `license` field in npm metadata).

## 13. Managed Kafka, brokers and queues

Candidates: Confluent Cloud, Amazon MSK (with MSK Serverless), Redpanda Cloud, Aiven for Apache Kafka, Synadia Cloud (NATS), CloudAMQP (RabbitMQ and LavinMQ), Amazon SQS and SNS, Google Cloud Pub/Sub, Cloudflare Queues. None added. Compliance and status for AWS, Google Cloud and Cloudflare are in [job 1](#1-hosting-and-compute). Upstash Kafka: discontinued. Upstash's post of 2024-09-06 says "we've made the difficult decision to discontinue support for Upstash Kafka starting in six months" ([blog](https://upstash.com/blog/workflow-kafka)). Its getting-started page now returns "Page Not Found", npm `@upstash/kafka` 1.3.5 is deprecated, and `upstash/kafka-js` is archived on GitHub.

### Side by side: Kafka

| Fact | Confluent Cloud | Amazon MSK | Redpanda Cloud | Aiven for Apache Kafka |
| --- | --- | --- | --- | --- |
| Protocol and compatibility | Kafka protocol. "Confluent Cloud requires a Java Client version of 2.1.0 or later." Old protocol versions (KIP-896) are rejected "As of February 2026" ([FAQ](https://docs.confluent.io/cloud/current/client-apps/client-faq.html)) | Apache Kafka 3.8.x, 3.9.x ("Recommended"), 4.0.x, 4.1.x and 4.2.x, none with an end date ([versions](https://docs.aws.amazon.com/msk/latest/developerguide/supported-kafka-versions.html)) | "Apache Kafka® clients developed for Kafka protocol version 0.11 or later work with Redpanda with minimal or no changes", with listed exceptions ([docs](https://docs.redpanda.com/redpanda-cloud/develop/kafka-clients/)) | Apache Kafka 3.8.x to 4.3.x in the EOL table. "versions reach EOL one year after they become available on the Aiven Platform" ([docs](https://aiven.io/docs/platform/reference/eol-for-major-versions)) |
| Delivery semantics | Kafka default is at-least-once. Exactly-once via transactions ([docs](https://docs.confluent.io/kafka/design/delivery-semantics.html)). "Exactly Once Semantics" is "Yes" on every cluster type ([regions](https://docs.confluent.io/cloud/current/clusters/regions.html)) | Apache Kafka semantics. Not restated on the pages read | Transactions supported. Kafka 4.x clients "fall back to the original transaction protocol" (KIP-890) | Apache Kafka semantics. Not restated on the pages read |
| Client named in vendor docs (Node, Go) | Officially supported: Java and the librdkafka family, including Go and JavaScript. "Confluent doesn't support community-developed clients, including KafkaJS" | No Kafka client named. IAM signer helpers: `aws-msk-iam-sasl-signer-js`, `aws-msk-iam-sasl-signer-go` | Validated: Go franz-go, confluent-kafka-go, Sarama. Node.js KafkaJS, confluent-kafka-javascript | Not checked |
| TypeScript SDK | `@confluentinc/kafka-javascript` 1.11.1 (2026-12-03), MIT, `types: index.d.ts`. Wraps librdkafka (native addon). Workers: not stated | Control plane: `@aws-sdk/client-kafka` 3.1189.0 (2026-12-10), Apache-2.0, `types` | No Redpanda-published Kafka client | No official Node SDK found |
| Go SDK | `github.com/confluentinc/confluent-kafka-go/v2` v2.16.1 (2026-10-27), Apache-2.0, cgo | Control plane: `github.com/aws/aws-sdk-go-v2/service/kafka` v1.67.0 (2026-12-09), Apache-2.0 | No official Go SDK. Schema Registry helper `github.com/redpanda-data/common-go/rpsr` v0.1.4 (2026-03-09) | Control plane: `github.com/aiven/go-client-codegen` v0.247.0 (2026-12-08), Apache-2.0 |
| Open standards | Kafka protocol. HTTP Kafka REST API v3 | Kafka protocol | Kafka protocol. HTTP Proxy (`pandaproxy`) | Kafka protocol. Karapace REST Proxy |
| Self-host | Apache Kafka, Apache-2.0 ([LICENSE @4.2.0](https://github.com/apache/kafka/blob/4.2.0/LICENSE)). Confluent Platform downloads fall under the "Confluent License Agreement" | Apache Kafka (same) | Redpanda Community Edition License. 50-core limit. Not OSI (see Notes) | Apache Kafka. Karapace is Apache-2.0 (GitHub API) |
| Free tier (read 2026-12-14) | Basic: "First eCKU free, then $0.14" per eCKU-hour. "$0/Month" estimated ([pricing](https://www.confluent.io/confluent-cloud/pricing/)) | None stated on the [MSK pricing page](https://aws.amazon.com/msk/pricing/) | Serverless trial: "$100 (USD) in credits to spend in the first 30 days" ([docs](https://docs.redpanda.com/redpanda-cloud/get-started/cluster-types/serverless/)) | "$0/month". 250 KB/s in and out, "Up to 5, with 2 partitions each", 3 days retention, one per organisation, idle shutdown ([page](https://aiven.io/free-kafka)) |
| Entry paid price (read 2026-12-14) | Standard: "$0.75" per eCKU-hour. Data in/out "$0.035 - $0.050" per GB. Storage "$0.08" per GB-month. "$385/Month" estimated. Basic data in/out is "$0.05" per GB | Standard broker: "$0.0456 per broker hour for Kafka.t3.small". Storage "$0.10 per GB-Mo". Serverless: "$0.75 per cluster-hour", "$0.0015 per partition-hour", "$0.10 per GB data in", "$0.05 per GB data out". AWS price list, us-east-1, published 2026-12-07 | No list price found. `/pricing` redirects to `/try-data-streaming`, which lists Serverless as "Pay as you go" with no rates | Kafka plan prices did not render headless. The page defaults to PostgreSQL |
| Data regions | Region tables list 30 AWS, 30 Azure and 38 Google Cloud regions, plus 2 AWS GovCloud and 2 Jio Cloud (distinct region columns counted) | 36 regional endpoints ([AWS reference](https://docs.aws.amazon.com/general/latest/gr/msk.html), distinct `kafka.<region>` hosts counted). Serverless runs in 14 Regions | Serverless: 7 AWS regions and 1 GCP region (beta). BYOC: 22 AWS, 20 GCP and 16 Azure regions ([docs](https://docs.redpanda.com/redpanda-cloud/reference/tiers/byoc-tiers/)) | 133 cloud-region IDs on the [cloud list](https://aiven.io/docs/platform/reference/list_of_clouds) (aws, google, azure, do, upcloud) |
| Compliance (trust page) | SOC 2 Type 2: listed. ISO 27001: listed. GDPR: "GDPR Readiness", DPA on contracts page. HIPAA BAA: listed ([page](https://www.confluent.io/trust-and-security/)) | See job 1 | SOC 2 Type 2: listed. ISO/IEC 27001:2022: listed, scoped to "Redpanda Agentic Data Plane". HIPAA: listed as a badge, no BAA wording. DPA: listed ([trust](https://trust.redpanda.com/)) | "ISO 27000-series, GDPR, CCPA, HIPAA and PCI-DSS compliant". "ISAE 3000/SOC2 Type II reports". No DPA or BAA wording on the [page](https://aiven.io/security-compliance) |
| Status page | [status.confluent.cloud](https://status.confluent.cloud) (Statuspage). The 50 most recent incidents span 2025-12-16 to 2026-11-18. 28 were rated major, 0 critical | See job 1 | [status.redpanda.com](https://status.redpanda.com/) (incident.io). The 25 most recent incidents span 2025-07-21 to 2026-12-11. 7 were rated major or critical (5 major, 2 critical) | [status.aiven.io](https://status.aiven.io/) (incident.io). The 25 most recent incidents span 2026-03-01 to 2026-12-01. 11 were rated major, 0 critical |
| Ownership or license changes | IBM acquired Confluent. The deal closed 2026-03-17 at "$31.00 in cash" per share ([SEC 8-K](https://www.sec.gov/Archives/edgar/data/1699838/000110465926029071/tm268826d6_8k.htm)) | None | BSL since 2020 ([blog](https://www.redpanda.com/blog/bsl-source-available-license)). Community Edition License "Last updated: November 5, 2026". GitHub repo archived (Notes) | None found in the sources read |
| Deprecations | KIP-896 old-protocol rejection, February 2026 | Kafka 3.6.0 support ended 2026-06-01. 3.7.x ended 2026-09-01 | 26.3 enforces the core limit. The `redpanda` repo is archived | Kafka 3.8.x Aiven EOL 2026-09-30. 4.0.x 2026-09-18 |
| Export and lock-in | Kafka protocol. Cluster Linking is migration-in only: "any Kafka 3.0+ cluster as a source … to a Confluent Cloud destination cluster" | Kafka protocol. MirrorMaker 2 "can migrate between any Apache Kafka clusters regardless of the hosting platform". MSK Replicator replicates into MSK | Kafka protocol. Shadowing (BYOC/Dedicated) replicates into Redpanda from "any Kafka API-compatible cluster" | Kafka protocol. MirrorMaker 2 offered as a service ([docs](https://aiven.io/docs/platform/reference/eol-for-major-versions)) |
| Workers access | HTTP Produce API: `POST …/kafka/v3/clusters/<id>/topics/<topic>/records` ([docs](https://docs.confluent.io/cloud/current/kafka-rest/kafka-rest-cc.html)). TCP `connect()` not documented | No HTTP produce API. TCP not documented. "MSK Serverless requires IAM access control" | HTTP Proxy: "supported for BYOC and Dedicated clusters only" | Karapace REST Proxy: "produce and consume Kafka messages over HTTP" ([docs](https://aiven.io/docs/products/kafka/karapace)) |
| Schema registry | Yes (Confluent Schema Registry) | AWS Glue Schema Registry | Yes (built in) | Karapace |

### Side by side: other brokers and queues

| Fact | Synadia Cloud (NATS) | CloudAMQP | Amazon SQS and SNS | Google Pub/Sub | Cloudflare Queues |
| --- | --- | --- | --- | --- | --- |
| Protocol | NATS and JetStream. The [Cloud page](https://www.synadia.com/cloud) lists "Messaging. Streaming. Pub/Sub. Request/Reply. Queueing. Key/Value. Object Store." | "Default Protocol: AMQP 0.9.1". Also HTTPS, MQTT, WebSockets and Streams. AMQP 1.0 on RabbitMQ only ([plans](https://www.cloudamqp.com/plans.html)) | SQS API. SNS delivers to HTTP/S, SQS and Lambda | Pub/Sub API | Workers binding. HTTP Push API |
| Delivery semantics | Not read | Not read | Standard: "at-least-once message delivery", and messages "may occasionally arrive out of order". FIFO: no duplicates within "the 5-minute deduplication interval" | Exactly-once delivery applies only to the pull subscription type ([docs](https://cloud.google.com/pubsub/docs/exactly-once-delivery)) | "at least once delivery by default" ([docs](https://developers.cloudflare.com/queues/reference/delivery-guarantees/)) |
| TypeScript SDK | `@nats-io/transport-node` and `@nats-io/jetstream` 3.5.0 (2026-11-16), Apache-2.0, `types` plus `exports` types. Workers: not checked | `@cloudamqp/amqp-client` 4.1.2 (2026-10-19), Apache-2.0, `types` plus `exports` types. Workers: not checked | `@aws-sdk/client-sqs` and `@aws-sdk/client-sns` 3.1189.0 (2026-12-10), Apache-2.0, `types` | `@google-cloud/pubsub` 6.5.0 (2026-12-08), Apache-2.0, `types` | Binding in Workers. No npm SDK checked |
| Go SDK | `github.com/nats-io/nats.go` v1.56.0 (2026-11-17), Apache-2.0. No `/v2` | No official Go SDK found. RabbitMQ's `amqp091-go` v1.17.0 (2026-11-17) | `aws-sdk-go-v2/service/sqs` v1.54.1 and `service/sns` v1.49.1 (2026-12-10), Apache-2.0 | `cloud.google.com/go/pubsub/v2` v2.9.0 (2026-11-10), Apache-2.0. v1 (v1.52.0) is marked "Deprecated: Please use cloud.google.com/go/pubsub/v2." | REST client `github.com/cloudflare/cloudflare-go/v7` v7.16.0 (2026-12-02), Apache-2.0 |
| Self-host | `nats-server` v2.15.3, Apache-2.0 ([LICENSE @v2.15.3](https://github.com/nats-io/nats-server/blob/v2.15.3/LICENSE)) | LavinMQ v2.12.1, Apache-2.0 ([LICENSE @v2.12.1](https://github.com/cloudamqp/lavinmq/blob/v2.12.1/LICENSE)). RabbitMQ v4.4.1 core is "licensed under the MPL 2.0" ([LICENSE @v4.4.1](https://github.com/rabbitmq/rabbitmq-server/blob/v4.4.1/LICENSE#L1-L2)) | None | None | None found |
| Free tier (read 2026-12-14) | `/pricing` returns 404 | LavinMQ "Loyal Lemming": "Free". Max 200 queues, max 20 000 queued messages, 2 M messages per month, 40 connections. A RabbitMQ shared plan, "Little Lemur", also exists | SQS: "First 1,000,000 Amazon SQS Requests per month are free". SNS: "First 1,000,000 Amazon SNS API Requests per month are free". AWS price list, 2026-12-10 | "the first 10 GiB of throughput … is free" ([pricing](https://cloud.google.com/pubsub/pricing)) | Workers Free: "10,000 operations/day included" ([pricing](https://developers.cloudflare.com/queues/platform/pricing/)) |
| Entry paid price (read 2026-12-14) | Not found | "Elegant Ermine": "$19 per month" (shared LavinMQ). Dedicated LavinMQ starts at "$49" | "$0.40 per million Amazon SQS standard requests". FIFO "$0.50 per million". SNS "$0.50 per 1,000,000" API requests | "$40 per TiB" | "1,000,000 operations/month included + $0.40/million operations" |
| Data regions | 4 listed: Taipei, Dublin, Ohio, Oregon | Not read | See job 1 | See job 1 | Not read |
| Compliance | `/trust` returns 404 | `/security.html` returns 404 | See job 1 | See job 1 | See job 1 |
| Status page | Not found | [status.cloudamqp.com](https://status.cloudamqp.com) (Statuspage). The 50 most recent incidents span 2025-09-15 to 2026-12-10. 8 were rated major, 0 critical | See job 1 | See job 1 | See job 1 |
| Ownership or license changes | 2025 dispute with CNCF over NATS. Settled 2025-05-01 (Notes) | Not verified | None | None | None |
| Deprecations | npm `nats` is deprecated: "Package moved. Use @nats-io/transport-node" | None found | None found | Pub/Sub Lite: "Effective January 31, 2027, Pub/Sub Lite will be turned down" ([docs](https://cloud.google.com/pubsub/lite/docs)). Go v1 module deprecated | None found |
| Export and lock-in | NATS protocol. The server is self-hostable | AMQP 0-9-1, MQTT and the self-hostable engines | SQS/SNS APIs only | Pub/Sub API only | No export path documented |
| Workers access | Not checked | "Protocol Support: HTTPS" and WebSockets on every plan | HTTPS API signed with SigV4. Use from Workers is not stated | HTTPS REST API. Use from Workers is not stated | Binding. HTTP Push API: `POST https://api.cloudflare.com/client/v4/accounts/<id>/queues/<id>/messages` ([example](https://developers.cloudflare.com/queues/examples/publish-to-a-queue-via-http/)) |
| Schema registry | Not stated | Not stated | No | Pub/Sub schemas (not read) | No |

### Kafka and broker clients

| Client | Language | Version (date) | License | Maintained (last release, archived) | Named by |
| --- | --- | --- | --- | --- | --- |
| `@confluentinc/kafka-javascript` | Node | 1.11.1 (2026-12-03) | MIT | Yes. Not archived | Confluent, Redpanda |
| `kafkajs` | Node | 2.2.4 (2023-02-27) | MIT | Last release 2023-02-27. Last push 2024-08-02. Not archived. Confluent: "KafkaJS is also not maintained." | Redpanda (validated). Confluent: minimum 1.15.0 |
| `@platformatic/kafka` | Node | 2.21.0 (2026-12-07) | Apache-2.0 | Not archived | None of the vendors read |
| `aws-msk-iam-sasl-signer-js` | Node | 1.0.3 (2026-03-02) | Apache-2.0 | Not archived | MSK |
| `github.com/twmb/franz-go` | Go | v1.22.4 (2026-12-02) | BSD-3-Clause | Not archived | Redpanda |
| `github.com/confluentinc/confluent-kafka-go/v2` | Go | v2.16.1 (2026-10-27) | Apache-2.0 | Not archived | Confluent, Redpanda |
| `github.com/IBM/sarama` | Go | v1.62.0 (2026-11-20) | MIT | Not archived | Redpanda. Confluent: minimum 1.29.1 |
| `github.com/segmentio/kafka-go` | Go | v0.4.51 (2026-04-23) | MIT | Not archived | None of the vendors read |
| `github.com/aws/aws-msk-iam-sasl-signer-go` | Go | v1.0.4 (2025-05-19) | Apache-2.0 | Not archived | MSK |
| `@nats-io/transport-node` | Node | 3.5.0 (2026-11-16) | Apache-2.0 | Not archived | Publisher: NATS project |
| `github.com/nats-io/nats.go` | Go | v1.56.0 (2026-11-17) | Apache-2.0 | Not archived | Publisher: NATS project |
| `amqplib` | Node | 2.4.4 (2026-12-11) | MIT (npm) | Not archived | Not checked |
| `@cloudamqp/amqp-client` | Node | 4.1.2 (2026-10-19) | Apache-2.0 | Not archived | Publisher: CloudAMQP |
| `github.com/rabbitmq/amqp091-go` | Go | v1.17.0 (2026-11-17) | GitHub reports NOASSERTION | Not archived | Publisher: RabbitMQ |

### Notes

#### Confluent Cloud
- The [Go client page](https://docs.confluent.io/kafka-clients/go/current/overview.html) (2.16 docs) still says `go get gopkg.in/confluentinc/confluent-kafka-go.v1/kafka` and imports `github.com/confluentinc/confluent-kafka-go/kafka`. The module proxy's latest is `/v2` v2.16.1. v1's latest is v1.9.2 (2022-08-02).

#### Redpanda
- The README at [e6260d2](https://github.com/redpanda-data/redpanda/blob/e6260d267cbc435b1ebb88c0e19de060bef2bdbc/README.md#L3-L19) says: "This repository is archived. It is read-only." It also says: "Redpanda Community Edition is now licensed under the Redpanda Community Edition License". The GitHub API reports `archived: true` and `license: null`. The last push was 2026-11-12. The newest release is v26.2.2, while the docs list v26.3.2.
- From the [license](https://www.redpanda.com/legal/redpanda-community-edition-license):
  - The core limit: "no more than fifty (50) Cores in the aggregate across all instances, clusters, environments, and regions".
  - Restrictions forbid using the software "as a Streaming or Queuing Service".
  - Restrictions also forbid any attempt to "create derivative works of the Software".
- The [docs](https://docs.redpanda.com/streaming/current/get-started/licensing/core-limit/) say an over-limit cluster "keeps running and serving clients", but Redpanda "refuses upgrades to the next feature release".

#### Synadia and NATS
- The [CNCF post](https://www.cncf.io/blog/2025/05/01/protecting-nats-and-the-integrity-of-open-source-cncfs-commitment-to-the-community/) says Synadia planned to "withdraw" NATS and "adopt the Business Source License (BUSL) for the NATS.io server". Its update of May 1, 2025 says: "CNCF and Synadia have come to an agreement to ensure that NATS continues to thrive as a healthy open source project within CNCF". `nats-server` is Apache-2.0 at v2.15.3.

### Facts that stand out
- IBM closed its acquisition of Confluent on 2026-03-17 (SEC 8-K).
- Redpanda archived its GitHub repo. It moved Community Edition to a new license dated 2026-11-05, with a 50-core limit and a ban on offering it as a streaming or queuing service.
- KafkaJS has had no release since 2023-02-27. Confluent's docs call it "not maintained", while Redpanda still lists it as validated.
- Pub/Sub Lite turns down on 2027-01-31. The Go `cloud.google.com/go/pubsub` v1 module is deprecated in favour of `/v2`.
- Of the four Kafka services, HTTP produce is documented on Confluent (all clusters), Aiven (Karapace) and Redpanda (BYOC and Dedicated only). None documents `connect()` from Workers.

### Could not verify
- Redpanda Serverless per-unit prices: the estimator is JavaScript-only. Aiven Kafka plan prices: the page rendered PostgreSQL.
- Synadia Cloud pricing, trust page and status page: `/pricing` and `/trust` return 404.
- CloudAMQP compliance page (404), its regions, and 84codes ownership from a primary source.
- Delivery semantics docs for NATS JetStream and CloudAMQP. Client names in Aiven, Synadia and CloudAMQP docs. Workers support in `@nats-io/*` and `@cloudamqp/amqp-client`.
- Whether Cloudflare Queues offers HTTP pull consumers and an ordering guarantee.

## 14. Managed workflow engines

Candidates: Temporal Cloud, Inngest, Trigger.dev, Restate Cloud. Added: Cloudflare Workflows, because it is the durable-execution product of the Workers runtime the TypeScript kit targets.

### Side by side

| Fact | Temporal Cloud | Inngest | Trigger.dev | Restate Cloud | Cloudflare Workflows |
| --- | --- | --- | --- | --- | --- |
| TypeScript SDK | `@temporalio/client` and `@temporalio/worker` 1.28.0 (2026-12-09), MIT, types bundled (`types`), `engines` `node >= 20.3.0`. Workers: not stated; the client depends on `@grpc/grpc-js`. | `inngest` 4.27.0 (2026-11-23), Apache-2.0, types bundled (`types`), `engines` `>=20`. Workers: the package exports `./cloudflare` and `./hono`. | `@trigger.dev/sdk` 4.9.7 (2026-12-11), MIT, types bundled (`types`), `engines` `>=18.20.0`. Tasks run on Trigger.dev's machines; triggering from Workers is not stated. | `@restatedev/restate-sdk` 1.19.0 (2026-12-04), MIT, types bundled (`types`). Workers: `@restatedev/restate-sdk-cloudflare-workers` 1.19.0; docs page "Run your TypeScript services on Cloudflare Workers" ([docs index](https://docs.restate.dev/llms.txt)). | Runtime API (`WorkflowEntrypoint`, step API) in the Workers runtime; no npm SDK needed. |
| Go SDK | `go.temporal.io/sdk` v1.53.0 (2026-12-08), MIT | `github.com/inngest/inngestgo` v0.16.5 (2026-10-02), Apache-2.0 | No Go SDK found | `github.com/restatedev/sdk-go` v1.2.1 (2026-12-10), MIT | None (Workers runtime only) |
| Self-host and license | Server `temporalio/temporal` v1.32.3 (2026-12-07), MIT | Server `inngest/inngest` v1.56.0: "Server Side Public License, Version 1.0" plus "Apache 2.0 Future License", "effective on the third anniversary of the date we make the Software available" ([LICENSE.md @v1.56.0](https://github.com/inngest/inngest/blob/v1.56.0/LICENSE.md?plain=1#L561-L566)) | `triggerdotdev/trigger.dev` v4.9.7, Apache-2.0 | `restatedev/restate` v1.8.1: "Business Source License 1.1"; may not be used "for a Public Restate Platform Service"; "Change Date: 4 years after release", "Change License: Apache License, Version 2.0" ([LICENSE @v1.8.1](https://github.com/restatedev/restate/blob/v1.8.1/LICENSE#L1-L40)) | Not found |
| Free tier (read 2026-12-14) | "All new accounts receive **$150 in free credits** that expire after 90 days." | "Free $0/mo", "50k executions" | "Free $0/month", "$5 / month free credits", "20 concurrent runs" | "Free", "100k actions included" | Included in Workers Free: "3,000 per day" steps, "1 GB-month" storage |
| Entry paid price (read 2026-12-14) | Pay-as-you-go "starting at $0/month"; actions beyond a plan allocation "First 5M … $50" per million; Business "from $500/month" with "2.5M Actions per month" ([pricing](https://temporal.io/pricing)) | Pro "$99/mo", "1M executions + add-on"; Business "Starting at $499/mo" ([pricing](https://www.inngest.com/pricing)) | Hobby "$10/month" ("$10 / month credits included"); Pro "$50/month" ([pricing](https://trigger.dev/pricing)) | Starter "$75" per month, "5M actions included"; Business "$300", "20M actions included" ([pricing](https://www.restate.dev/pricing)) | Workers Paid: "500,000 included per month + $0.80/ additional 100,000" steps; storage "$0.20/ GB-month". "Billing for Workflows steps and storage will apply starting August 10th, 2026" ([pricing](https://developers.cloudflare.com/workflows/reference/pricing/)) |
| Data regions | 20 region codes on the regions page: 14 `aws-*`, 6 `gcp-*` ([docs](https://docs.temporal.io/evaluate/cloud/regions)) | Not found | Not found | Not found (Cloud, BYOC and self-hosted options compared in [docs](https://docs.restate.dev/hosting/overview)) | Cloudflare network (job 1) |
| Compliance | "Temporal Cloud is SOC 2 Type II certified, and compliant with GDPR and HIPAA regulations."; "Our DPA reflects the requirements of GDPR." ([security](https://temporal.io/security)). ISO 27001 not seen. | "Inngest is **SOC 2 Type II** compliant."; DPA "to customers on paid plans" ([security](https://www.inngest.com/security)). HIPAA and ISO 27001 not seen. | "Trigger.dev is SOC 2 Type II and GDPR compliant. Request a HIPAA Business Associate Agreement as a $500/month add-on" ([security](https://trigger.dev/security)). ISO 27001 not seen. | SOC 2 badge linking to [trust.restate.dev](https://trust.restate.dev/) ([security](https://www.restate.dev/security)); type, ISO, HIPAA and DPA not read | Cloudflare programs (job 1) |
| Status page (incidents API read 2026-12-14) | [status.temporal.io](https://status.temporal.io): 25 most recent incidents span 2026-08-13 to 2026-12-02; 2 major or critical | [status.inngest.com](https://status.inngest.com): 25 span 2026-07-16 to 2026-12-11; 6 major or critical | status.trigger.dev returned no incidents JSON | [status.restate.dev](https://status.restate.dev): 5 incidents, 2025-11-18 to 2026-11-19; all 5 major or critical | cloudflarestatus.com (job 1) |
| Export and lock-in | Open-source MIT server runs the same workflows; Cloud "Export" of "closed workflow histories to external storage generates billable Actions" ([pricing](https://temporal.io/pricing)) | Self-host under SSPL (above) | Self-host under Apache-2.0 | Self-host under BUSL (above) | Workflow code uses the Workers runtime API; no export path found |

### Facts that stand out

- Server licenses differ: Temporal MIT, Trigger.dev Apache-2.0, Inngest SSPL with a three-year delayed Apache-2.0 grant, Restate BUSL 1.1 with a four-year change date.
- Trigger.dev has no Go SDK; Cloudflare Workflows runs only on Workers.
- Cloudflare began billing Workflows steps and storage on 2026-08-10.

### Could not verify

- Data regions for Inngest, Trigger.dev and Restate Cloud.
- Restate's SOC 2 type and the rest of its trust page (not read).
- Whether the Temporal TypeScript client runs on Workers (no statement found).

## 15. Secrets management

Candidates: HashiCorp Vault (and HCP Vault), OpenBao, Infisical, Doppler, 1Password Secrets Automation (service accounts, Connect), AWS Secrets Manager, Google Secret Manager, Cloudflare Secrets Store. Compliance, regions and status pages for AWS, Google Cloud and Cloudflare are in [job 1](#1-hosting-and-compute).

### Side by side: self-hostable engines

| Fact | HashiCorp Vault | OpenBao | Infisical |
| --- | --- | --- | --- |
| Server license | `hashicorp/vault` v2.2.2 (2026-11-12): "Business Source License"; "Licensor: International Business Machines Corporation (IBM)"; "Licensed Work: Vault Version 1.15.0 or later"; "Change Date: Four years from the date the Licensed Work is published."; "Change License: MPL 2.0" ([LICENSE @v2.2.2](https://github.com/hashicorp/vault/blob/v2.2.2/LICENSE#L1-L44)) | `openbao/openbao` v2.7.3 (2026-11-19), MPL-2.0. README points to OpenSSF mailing lists and Linux Foundation chat channels ([README @v2.7.3](https://github.com/openbao/openbao/blob/v2.7.3/README.md?plain=1#L8-L20)) | `Infisical/infisical` v0.167.26 (2026-12-11): "MIT Expat" outside `ee/`; "All content that resides under any "ee/" directory … licensed under the license defined in "ee/LICENSE"" ([LICENSE @v0.167.26](https://github.com/Infisical/infisical/blob/v0.167.26/LICENSE)) |
| TypeScript SDK | No official one found; community `node-vault` 0.13.0 (2026-10-11), MIT, no bundled types | None found | `@infisical/sdk` 5.3.1 (2026-11-13), ISC, types bundled (`types`); Workers not stated |
| Go SDK | `github.com/hashicorp/vault/api` v1.23.0 (2026-03-23). `github.com/hashicorp/vault-client-go` v0.4.3, last release 2023-12-28 | `github.com/openbao/openbao/api/v2` v2.7.1 (2026-10-01) | `github.com/infisical/go-sdk` v0.9.2 (2026-12-01) |
| Kubernetes operator | Vault Secrets Operator v1.6.2 (2026-10-21), Business Source License ([LICENSE @v1.6.2](https://github.com/hashicorp/vault-secrets-operator/blob/v1.6.2/LICENSE)) | `openbao/openbao-secrets-operator`, MPL-2.0, archived on GitHub (last push 2026-02-20) | `Infisical/kubernetes-operator` (GitHub license "Other") |
| CSI driver | `hashicorp/vault-csi-provider` v1.8.0 (2026-11-26), Business Source License ([LICENSE @v1.8.0](https://github.com/hashicorp/vault-csi-provider/blob/v1.8.0/LICENSE)) | `openbao/openbao-csi-provider` v2.0.3 (2026-07-29), MPL-2.0 | `Infisical/infisical-csi-provider` v0.0.10 (2026-10-21), MIT |
| Free tier and entry price (read 2026-12-14) | HCP Vault pricing page: blocked headless read (HTTP 429). The old HCP Vault Secrets docs URL redirects to `/vault/cloud` (HCP Vault Dedicated). | Self-host only | Free: "$0 forever", "5 identities, unlimited projects, 3 environments, 10 secret syncs". Pro: "$20/identity/month annual, $23 monthly". "An identity is any principal that authenticates to Infisical, human or machine." ([pricing](https://infisical.com/pricing)) |
| Compliance | Not read (pricing and trust pages returned 429) | Not applicable (project) | Not found on the pages read |
| Ownership or license changes | BUSL since Vault 1.15.0; licensor is now IBM (LICENSE above) | Fork under MPL-2.0 (README) | Open core (`ee/`) |

### Side by side: hosted services

| Fact | Doppler | 1Password Secrets Automation | AWS Secrets Manager | Google Secret Manager | Cloudflare Secrets Store |
| --- | --- | --- | --- | --- | --- |
| TypeScript SDK | `@dopplerhq/node-sdk` 1.3.0 (2024-04-08), MIT, types bundled (`types`) | `@1password/sdk` 0.6.0 (2026-12-01), MIT, types bundled (`types`) | `@aws-sdk/client-secrets-manager` 3.1189.0 (2026-12-10), Apache-2.0, types bundled | `@google-cloud/secret-manager` 8.1.0 (2026-12-08), Apache-2.0, types bundled | Workers binding; "Secrets Store is currently compatible with Cloudflare Workers and AI Gateway" ([docs](https://developers.cloudflare.com/secrets-store/)) |
| Go SDK | None in the DopplerHQ GitHub organization (it has `cli`, `node-sdk`, `python-sdk`, `kubernetes-operator`, `terraform-provider-doppler`) | `github.com/1password/onepassword-sdk-go` v0.5.0 (2026-12-01) | `github.com/aws/aws-sdk-go-v2/service/secretsmanager` v1.52.1 (2026-12-10) | `cloud.google.com/go/secretmanager` v1.25.0 (2026-12-03) | None |
| Kubernetes operator or CSI | `DopplerHQ/kubernetes-operator` v1.7.6 (2026-11-17), Apache-2.0 | `1Password/onepassword-operator` v1.12.1 (2026-10-21), MIT; also a "Kubernetes Secrets Injector" and Helm charts ([docs](https://developer.1password.com/docs/k8s/)) | CSI: `aws/secrets-store-csi-driver-provider-aws` 3.2.0 (2026-11-18), Apache-2.0 | CSI: `GoogleCloudPlatform/secrets-store-csi-driver-provider-gcp` v1.22.0 (2026-12-07), Apache-2.0 | Not applicable |
| Free tier and entry price (read 2026-12-14) | Developer: "Free for 3 users", "$8/mo per additional user"; Team: "$21/mo per user"; "AI agents and non-human identities ride free." ([pricing](https://www.doppler.com/pricing)) | Not read | "$0.40 / secret / month" and "$0.05/10,000" API calls (pricing examples, [pricing](https://aws.amazon.com/secrets-manager/pricing/)) | Active secret versions: first 6 free, then "$0.06" per version per month; access operations "$0.03 / 10,000" after 10,000 free ([pricing](https://cloud.google.com/secret-manager/pricing)) | "Available in open beta"; "up to 100 secrets per account" and "only be one store per account" ([docs](https://developers.cloudflare.com/secrets-store/manage-secrets/)) |
| Compliance | "Doppler is SOC 2 certified"; "We've achieved ISO 27001 certification"; DPA linked ([security](https://www.doppler.com/security)). HIPAA not seen. | "1Password is SOC 2 type 2 certified" ([security](https://1password.com/security)) | AWS programs (job 1) | Google Cloud programs (job 1) | Cloudflare programs (job 1) |

### Facts that stand out

- HashiCorp's Vault Secrets Operator and Vault CSI provider are under the Business Source License, like Vault itself; the licensor named in Vault's LICENSE is IBM.
- OpenBao's server and CSI provider are MPL-2.0, but its secrets operator repository is archived.
- Cloudflare Secrets Store is in open beta with one store and 100 secrets per account.
- Doppler has no Go SDK; its Node SDK was last published 2024-04-08.

### Could not verify

- HCP Vault prices and HashiCorp's trust page (HTTP 429 on 2026-12-14).
- 1Password Secrets Automation pricing and Infisical's compliance attestations.
- Whether HCP Vault Secrets has an announced end-of-life (only a docs redirect was seen).

## 16. Object storage and CDN

Candidates: Cloudflare R2, Amazon S3, Backblaze B2, Tigris. Amazon CloudFront is listed as the CDN in front of S3, because S3's internet egress is priced separately from CloudFront's plans. Compliance and status pages for Cloudflare and AWS are in [job 1](#1-hosting-and-compute).

### Side by side

| Fact | Cloudflare R2 | Amazon S3 | Backblaze B2 | Tigris |
| --- | --- | --- | --- | --- |
| Own SDK or binding | Workers binding (`env.BUCKET.get/put/...`). Cloudflare's docs send S3-style needs to S3 clients: "The R2 Workers API binding cannot generate presigned URLs, so you must sign them with an S3 client. Inside a Worker, you can use `aws4fetch` … or the AWS SDK for JavaScript v3 with `nodejs_compat` enabled." ([docs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)) | `@aws-sdk/client-s3` 3.1189.0 (2026-12-10), Apache-2.0, types bundled (`types`). Go: `github.com/aws/aws-sdk-go-v2/service/s3` v1.118.1 (2026-12-10). | No official TypeScript SDK found on npm (`backblaze-b2` 1.7.1 is a community package, 2025-05-26). Go: `github.com/Backblaze/blazer` v0.11.0 (2026-12-02), Apache-2.0, "maintained by Backblaze"; "Blazer targets the B2 Native API. If you do not need the Native API, you should use the MinIO Go Client SDK with B2's S3 Compatible API." ([README @v0.11.0](https://github.com/Backblaze/blazer/blob/v0.11.0/README.md?plain=1#L14-L23)) | `@tigrisdata/storage` 3.27.0 (2026-12-08), MIT, types bundled (`exports` `types`, entries `.` and `./client`); Workers support not stated. Go: `github.com/tigrisdata/storage-go` v0.8.0 (2026-08-11), MIT. |
| Open standards | S3 API (partial; see the compatibility row) | S3 API (origin) | S3 Compatible API and the B2 Native API | S3 API: "You can use the standard AWS S3 SDKs, tools, and libraries with Tigris." ([docs](https://www.tigrisdata.com/docs/api/s3/)) |
| Free tier (read 2026-12-14) | Standard storage: "10 GB-month / month"; Class A "1 million requests / month"; Class B "10 million requests / month" ([pricing](https://developers.cloudflare.com/r2/pricing/)) | AWS-wide: "$0 for 100GB of data transfer out to the internet, aggregated globally, each month" (AWS price list, us-east-1, published 2026-12-10) | "First 10GB storage is always free." ([pricing](https://www.backblaze.com/cloud-storage/pricing)) | "First 5 GB of Standard storage free. First 10,000 Class A and 100,000 Class B requests free." ([pricing](https://www.tigrisdata.com/pricing/)) |
| Storage price (read 2026-12-14) | Standard "$0.0185 / GB-month" in the table. The page also says: "R2 Standard storage pricing is changing from $0.015 / GB-month to $0.0185 / GB-month" for new subscriptions "on or after January 1, 2027"; existing ones "keep the $0.015 / GB-month rate until March 15, 2027". Infrequent Access "$0.01 / GB-month". | "$0.023 per GB - first 50 TB / month of storage used" (S3 Standard, us-east-1, AWS price list API) | "$6.95 / TB / mo" (pay-as-you-go) | Standard "$0.02/GB/month"; Infrequent Access "$0.01/GB/month"; Archive "$0.004/GB/month". "Tigris pricing is the same across all geographies." |
| Requests (read 2026-12-14) | Class A "$4.50 / million requests"; Class B "$0.36 / million requests" | "$0.005 per 1,000 PUT, COPY, POST, or LIST requests"; "$0.004 per 10,000 GET and all other requests" | "Class A, B, and C API calls are free for pay-as-you-go customers. Class D transactions cost $0.004 per 10,000 calls plus the first 2,500 calls per day are free." | Class A "$0.005/1000 requests"; Class B "$0.0005/1000 requests" |
| Egress to internet (read 2026-12-14) | "There are no charges for egress for any storage class." Footnote: egress through the Workers API, S3 API and `r2.dev` "is free" | After the 100 GB free tier: "$0.090 per GB - first 10 TB / month data transfer out beyond the global free tier", then $0.085, $0.070 and $0.050 per GB by volume (AWS price list, us-east-1) | "Up to 3x of average monthly data stored, then $0.01/GB for additional egress"; "Egress above 3x monthly average storage is also free through many CDN and compute partners" | "Egress: Free" for every storage class |
| CDN | Cloudflare's network (job 1) | CloudFront flat-rate plans: "$0/month" (1M requests, 100GB transfer, 5GB S3 storage) and "$15/month" (10M requests, 50TB, 50GB S3), "No overage charges" ([pricing](https://aws.amazon.com/cloudfront/pricing/)) | Through CDN partners (quote above) | Data placement follows access with the default "Global" location type ([docs](https://www.tigrisdata.com/docs/concepts/regions/)) |
| Data regions | Location hints `wnam`, `enam`, `weur`, `eeur`, `apac`, `oc`; jurisdictions `eu`, `fedramp`, `us` ([docs](https://developers.cloudflare.com/r2/reference/data-location/)) | Every AWS Region (job 1) | "US East", "US West", "EU Central" and "CA East" (Toronto); the region is chosen per account and "you cannot change your selected region" ([docs](https://www.backblaze.com/docs/cloud-storage-data-regions)) | 8 regions: `sjc`, `ord`, `iad`, `ams`, `fra`, `lhr`, `sin`, `nrt`; one endpoint `t3.storage.dev` ([docs](https://www.tigrisdata.com/docs/concepts/regions/)) |
| Compliance | Cloudflare programs (job 1) | AWS programs (job 1) | "Backblaze, and our data centers, have received SOC 2 Type 2 certification by an independent third-party auditing firm"; the page also says its data centers sign business associate agreements with HIPAA covered entities ([security](https://www.backblaze.com/cloud-storage/security)). ISO 27001 and DPA not seen on that page. | Docs index entry for the MinIO migration guide: "HIPAA and SOC 2 Type II compliant." ([llms.txt](https://www.tigrisdata.com/docs/llms.txt)). No trust page found. |
| Status page | [cloudflarestatus.com](https://www.cloudflarestatus.com/) (job 1) | AWS Health Dashboard (job 1) | [status.backblaze.com](https://status.backblaze.com/) (not an Atlassian Statuspage API) | Not found |
| Export and lock-in | S3 API reads; migration in with Super Slurper and Sippy, both "free to use" apart from Class A operations ([pricing](https://developers.cloudflare.com/r2/pricing/)) | S3 API | S3 Compatible API | S3 API |

### S3 compatibility as measured by one vendor

Tigris publishes a test suite run "against every provider on 2026-12-08" with the AWS Go SDK v2 ([docs](https://www.tigrisdata.com/docs/api/s3/), suite [tigrisdata-community/s3-api-compat-tests @e50fe2d](https://github.com/tigrisdata-community/s3-api-compat-tests/tree/e50fe2d2e20d86704deaeb93dee7a4f74cb21b55)). The page is Tigris's own.

| Provider | Passed | Failed | Skipped | Total | Score |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tigris | 120 | 10 | 0 | 130 | 92% |
| Cloudflare R2 | 53 | 32 | 45 | 130 | 41% |
| Google Cloud Storage | 49 | 64 | 17 | 130 | 38% |

The page says the Object Lock and STS tests "are skipped on Cloudflare R2 and Google Cloud Storage, which have no AWS STS endpoint."

### Facts that stand out

- R2 Standard storage goes from $0.015 to $0.0185 per GB-month on 2027-01-01 for new subscriptions and 2027-03-15 for existing ones; egress stays free.
- The R2 Workers binding cannot sign presigned URLs; Cloudflare's docs point to `aws4fetch` or the AWS SDK v3 for that.
- B2 has no official TypeScript SDK; its Go library says to use the MinIO client with the S3 API unless the Native API is needed.

### Could not verify

- Tigris's trust page, ISO 27001 or DPA, and its status page URL.
- B2 ISO 27001 and DPA (not on the security page read).
- The S3 compatibility percentages come from one vendor's suite and were not re-run.

## 17. DNS, domains and container registries

Candidates: DNS and domains: Cloudflare (DNS and Registrar), Amazon Route 53. Container registries: GitHub Container Registry (GHCR), Amazon ECR, Google Artifact Registry, Docker Hub. Compliance, regions and status pages for Cloudflare, AWS and Google Cloud are in [job 1](#1-hosting-and-compute).

### DNS and domains side by side

| Fact | Cloudflare DNS and Registrar | Amazon Route 53 |
| --- | --- | --- |
| TypeScript SDK | `cloudflare` (see job 1) | `@aws-sdk/client-route-53` 3.1189.0 (2026-12-10), Apache-2.0, types bundled (`types`: `./dist-types/index.d.ts`) |
| Go SDK | `github.com/cloudflare/cloudflare-go` (see job 1) | `github.com/aws/aws-sdk-go-v2/service/route53` v1.74.0 (2026-12-09), tag `service/route53/v1.74.0` |
| Price (read 2026-12-14) | DNS: "Available on all plans" ([DNS docs](https://developers.cloudflare.com/dns/)). Registrar: "will only charge you what is paid to the registry for your domain. No markup. No surprise fees." ([Registrar docs](https://developers.cloudflare.com/registrar/)) | "$0.50 per hosted zone per month for the first 25 hosted zones", "$0.10 per hosted zone per month for additional hosted zones". Standard queries: "$0.40 per million queries (first 1 billion queries per month)" ([pricing](https://aws.amazon.com/route53/pricing/)) |
| Zone file import and export | "Import and export DNS records using zone files" (BIND format); "The zone file size limit is 256 KiB (262144 bytes)." ([docs](https://developers.cloudflare.com/dns/manage-dns-records/how-to/import-and-export/)) | Import: "you can quickly create all the records for an Amazon Route 53 hosted zone by importing that zone file" ([docs](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-creating-import.html)). Export: the migration guide uses `aws route53 list-resource-record-sets --hosted-zone-id hosted-zone-id > path-to-output-file` ([docs](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/hosted-zones-migrating.html)); no zone-file export is described there. |
| Secondary DNS (AXFR/IXFR) | "Zone transfers are only available to customers on an Enterprise plan." ([docs](https://developers.cloudflare.com/dns/zone-setups/zone-transfers/)) | Not covered in this file. |
| Registrar lock-in | Registrar domains must use Cloudflare nameservers: "If you still need to use different nameservers, you will have to move your domain to another Registrar." ([FAQ](https://developers.cloudflare.com/registrar/faq/)) | Not covered in this file. |

### Container registries side by side

| Fact | GHCR | Amazon ECR | Google Artifact Registry | Docker Hub |
| --- | --- | --- | --- | --- |
| Formats | "Docker Image Manifest V2, Schema 2" and "Open Container Initiative (OCI) Specifications" ([docs](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)) | "Docker Image Manifest V2 Schema 2" and "Open Container Initiative (OCI) Specifications (v1.0 and v1.1)" ([docs](https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-manifest-formats.html)) | "Docker Image Manifest V2, Schema 2" and "Open Container Initiative (OCI) Image Format Specifications"; also Helm charts "packaged in OCI format" ([docs](https://docs.cloud.google.com/artifact-registry/docs/supported-formats)) | OCI image manifests; "A pull for a normal image makes one pull for a single manifest." ([docs](https://docs.docker.com/docker-hub/usage/pulls/)) |
| Price (read 2026-12-14) | "Container image storage and bandwidth for the Container registry is currently free. If you use Container registry, you'll be informed at least one month in advance of any change to this policy." ([billing](https://docs.github.com/en/billing/concepts/product-billing/github-packages)) | Private: the pricing example charges "for storage at $0.10 per GB". Public: "50 GB per month of always-free storage"; anonymous transfer "500 GB of data to the Internet from a public repository each month for free"; with an AWS account, 5 TB. ([pricing](https://aws.amazon.com/ecr/pricing/)) | Storage: "0 gibibyte month to 0.5 gibibyte month $0.00 (Free)", then "$0.000136986 / 1 gibibyte hour". Transfer inside one location free; "us-east1 to us-west1 … $0.01 / 1 gibibyte". ([pricing](https://cloud.google.com/artifact-registry/pricing)) | Personal $0; Pro "$9 per user/mo"; Team "$15 per user/mo"; Business "$24 per user/mo" (annual) ([pricing](https://www.docker.com/pricing/)) |
| Pull limits | None stated for public images; "You can also access public container images anonymously." ([docs](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)) | Public anonymous: "limited by source IP when an AWS account is not used" ([pricing](https://aws.amazon.com/ecr/pricing/)) | None stated on the pricing page | Docs table, "Pull rate limit per 6 hours": "Personal (authenticated) 200"; "Unauthenticated users 100 per IPv4 address or IPv6 /64 subnet"; Pro, Team and Business "Unlimited" ([docs](https://docs.docker.com/docker-hub/usage/)). The pricing page FAQ says instead: "Free accounts get 100 Docker Hub pulls an hour. Pulls pause until the hour resets. Teams and Custom plans remove the limit entirely." ([pricing](https://www.docker.com/pricing/)) |
| Compliance | GitHub lists "SOC 1, Type 2", "SOC 2, Type 2", "ISO/IEC 27001:2022 certification" ([docs](https://docs.github.com/en/enterprise-cloud@latest/organizations/keeping-your-organization-secure/managing-security-settings-for-your-organization/accessing-compliance-reports-for-your-organization)) | AWS programs (job 1) | Google Cloud programs (job 1) | "SOC 2, ISO 27001, ISO 27701, GDPR and CCPA" ([trust](https://www.docker.com/trust/)) |
| Deprecations | None found | None found | The old Container Registry deprecation URL now answers HTTP 301 to the Artifact Registry overview (checked 2026-12-14) | Pull-limit wording differs between docs and pricing page (above) |
| Export and lock-in | All four accept OCI image manifests (Formats row), so the same image can be pushed to any of them. No export procedure was read. | Same | Same | Same |

### Facts that stand out

- Docker Hub states two different free pull limits on 2026-12-14: 200 per 6 hours for authenticated Personal users in the docs, and "100 Docker Hub pulls an hour" for free accounts on the pricing page.
- GHCR storage and bandwidth for container images are "currently free", with one month's notice promised before a change.
- Cloudflare Registrar domains cannot use third-party nameservers; secondary DNS by zone transfer is Enterprise only.

### Could not verify

- Route 53 domain registration prices per TLD (published per TLD; not read).
- Whether GHCR or Artifact Registry apply any pull rate limit beyond the abuse limits; none is stated on the pages read.

## 18. Search as a service

Covered in [job 10](#10-managed-document-edge-sql-analytics-and-search-stores): Elastic Cloud, Meilisearch Cloud, Typesense Cloud and Algolia.

## 19. Managed vector and graph databases

Candidates, vector: Pinecone, Qdrant Cloud, Weaviate Cloud, Zilliz Cloud (Milvus), turbopuffer, Cloudflare Vectorize, Postgres with pgvector on Neon or Supabase. Graph: Neo4j AuraDB, Memgraph Cloud, FalkorDB Cloud, Amazon Neptune (Database and Analytics). No candidate added. Neon and Supabase pricing, compliance and status are in [job 2](#2-managed-postgresql); Cloudflare and AWS compliance and status are in [job 1](#1-hosting-and-compute). Versions: `npm view` (`dist-tags.latest`) and `proxy.golang.org`, read 2026-12-14. Status counts: `/api/v2/incidents.json` (50 most recent at most), `impact` field.

### Side by side: vector

| Fact | Pinecone | Qdrant Cloud | Weaviate Cloud | Zilliz Cloud |
| --- | --- | --- | --- | --- |
| TypeScript SDK | `@pinecone-database/pinecone` 10.0.0 (2026-12-11), Apache-2.0, types bundled (`types`). Workers not stated; README requires "Node.js >=22.0.0" ([README@v10.0.0](https://github.com/pinecone-io/pinecone-ts-client/blob/v10.0.0/README.md?plain=1#L45)) | `@qdrant/js-client-rest` 1.20.0 (2026-10-22), Apache-2.0, types bundled (`exports` `types`; also a `browser` condition). Workers not stated; README: fetch "is available in Deno and Node.js" ([README@v1.20.0](https://github.com/qdrant/qdrant-js/blob/v1.20.0/packages/js-client-rest/README.md?plain=1#L87)). gRPC variant `@qdrant/js-client-grpc` 1.20.0 | `weaviate-client` 3.15.4 (2026-12-08), BSD-3-Clause, types bundled (`exports` `types`). Workers not stated | `@zilliz/milvus2-sdk-node` 3.0.11 (2026-11-23), Apache-2.0, types bundled (`types`). Workers not stated |
| Go SDK | `github.com/pinecone-io/go-pinecone/v8` v8.0.0 (2026-12-10), Apache-2.0 | `github.com/qdrant/go-client` v1.20.5 (2026-12-13), Apache-2.0; "uses a low-level gRPC client" ([README@v1.20.5](https://github.com/qdrant/go-client/blob/v1.20.5/README.md?plain=1#L52-L53)) | `github.com/weaviate/weaviate-go-client/v6` v6.0.1 (2026-11-18), BSD-3-Clause; `/v5` still patched (v5.7.5, 2026-11-27) | `github.com/milvus-io/milvus/client/v3` v3.0.1 (2026-11-18), Apache-2.0; `/client/v2` last v2.6.5 |
| Open standards | REST API (OpenAPI spec not checked) | REST and gRPC | Not verified | Not verified |
| Self-host | No self-hosted server. [`pg_pinecone`](https://github.com/pinecone-io/pg_pinecone/blob/v0.14.0/README.md?plain=1#L6-L8) (Apache-2.0, v0.14.0) runs Pinecone's engine inside Postgres; BYOC in your AWS, GCP or Azure account | Engine Apache-2.0 ([LICENSE@v1.20.3](https://github.com/qdrant/qdrant/blob/v1.20.3/LICENSE#L189)); Hybrid Cloud and Private Cloud run in your Kubernetes | BSD-3-Clause outside the `wl` directory; `wl` is enterprise-only (see Notes) | Milvus, Apache-2.0 ([LICENSE@v3.0.7](https://github.com/milvus-io/milvus/blob/v3.0.7/LICENSE#L1-L2)) |
| Free tier (read 2026-12-14) | Starter "Free": storage "Up to 2 GB", write units "Up to 2M/mo", read units "Up to 1M/mo", region `us-east-1` only ([pricing](https://www.pinecone.io/pricing/)) | "Free forever", "0.5 vCPU / 1GB RAM/ 4 GB Disk." ([pricing](https://qdrant.tech/pricing/)); "A free cluster is suspended after one week without use." ([billing](https://qdrant.tech/documentation/cloud-pricing-payments/)) | "$0 /mo": "100,000 objects · 1 GB memory · 10 GB disk.", "1 collection, up to 3 tenants." ([pricing](https://weaviate.io/pricing)) | "$0": "5 GB storage", "2.5M vCUs per month included", "Up to 5 collections" ([pricing](https://zilliz.com/pricing)) |
| Entry paid price (read 2026-12-14) | Builder "$20/month flat"; Standard "$50/month min. usage"; storage "$0.33/GB/mo" | Standard "Usage-based pricing" with "99.5% Uptime SLA"; no unit price on the page (calculator only) | Flex "Starts at $45 /mo"; storage "from $0.12 / GiB" | Standard "From $0 /month (Serverless)", "From $126/month (Dedicated)"; Enterprise "From $197 /month (Dedicated)" |
| Data regions | 8: AWS `us-east-1`, `us-west-2`, `eu-west-1`, `eu-central-1`, `ap-southeast-1`; GCP `us-central1`, `europe-west4`; Azure `eastus2` ([docs](https://docs.pinecone.io/guides/indexes/index-configuration.md)) | AWS, GCP, Azure: "a broad choice of regions"; no list in docs ([docs](https://qdrant.tech/documentation/cloud/create-cluster/)) | Free "Limited (2)", Flex "Limited (7)", top tier "All (\~40)"; Azure only on the top tier ([pricing](https://weaviate.io/pricing)) | Not verified |
| Compliance (trust page) | Pricing table: SOC 2 all plans; GDPR and ISO 27001 from Builder; HIPAA "$190/mo" on Standard. Trust page [trust.pinecone.io](https://trust.pinecone.io/) (Vanta): blocked headless read (2026-12-14). Type II not stated | SOC 2 Type II listed, HIPAA listed, GDPR DPA listed, ISO 27001 not listed ([docs](https://qdrant.tech/documentation/cloud-security/)) | "SOC 2, HIPAA" listed ([security](https://weaviate.io/security)); HIPAA only on the top pricing tier; ISO 27001 and DPA not seen; [trust.weaviate.io](https://trust.weaviate.io/) not read | Not verified |
| Status page | [status.pinecone.io](https://status.pinecone.io): 50 most recent incidents span 2025-09-10 to 2026-12-13; 30 major or critical (29 major, 1 critical) | [status.qdrant.io](https://status.qdrant.io) (Better Stack, no `impact` field): RSS has 69 items, 2024-02-12 to 2026-12-06; 25 have "maintenance" in the title | [status.weaviate.cloud](https://status.weaviate.cloud) (incident.io): API returned `"page":null`; headless read shows "We couldn’t find that page" | [status.zilliz.com](https://status.zilliz.com): 4 incidents, 2023-12-07 to 2026-07-22; 3 major |
| Ownership or license changes | None found | None: LICENSE history shows only a 2026-09-03 copyright line | Open-core split from v1.40.0 (2026-10-06), see Notes | None in LICENSE history since 2021 |
| Deprecations | Pinecone Local end of life (2026-10-07); pod-based index creation removed in Go v7 and Node v9; vector and integrated indexes now "legacy" ([changelog](https://docs.pinecone.io/release-notes/2026.md)) | None found | Not verified | Old Go module `github.com/milvus-io/milvus-sdk-go/v2` (last v2.4.2, 2024-10-24): repo archived |
| Export and lock-in | List IDs ("supported only for serverless indexes") then fetch by ID ([docs](https://docs.pinecone.io/guides/data/list-record-ids.md)); backups at "$0.10/GB/mo" | Snapshots: "`tar` archive files that contain data and configuration of a specific collection on a specific node" ([docs](https://qdrant.tech/documentation/snapshots/)) | Not verified | Not verified |
| Max dimensions | Dense "20,000"; sparse "4.2 billion", "2048" non-zero ([limits](https://docs.pinecone.io/reference/api/database-limits/operation-limits.md)) | "up to 65,535 dimensions" ([FAQ](https://qdrant.tech/documentation/faq/qdrant-fundamentals/)) | Not verified | Not verified |
| Hybrid search | Full-text (BM25) and dense fields in one document index; "Filter, then rank" or "Client-side fusion" with RRF ([docs](https://docs.pinecone.io/guides/search/hybrid-search.md)) | Hybrid queries via the Query API ([llms.txt](https://qdrant.tech/llms.txt)) | Not verified | Not verified |
| Workers access | HTTP (SDK on Workers not stated) | HTTP (REST client uses `fetch`) | Not verified | Not verified |

| Fact | turbopuffer | Cloudflare Vectorize | pgvector (Neon, Supabase) |
| --- | --- | --- | --- |
| TypeScript SDK | `@turbopuffer/turbopuffer` 2.14.0 (2026-10-29), MIT, types bundled (`types` and `exports` `types`). Workers not stated | Workers binding (`env.<BINDING>`), no npm client needed | `pgvector` 0.3.1 (2026-11-04), MIT, types via `exports` `types`; a helper for `pg`, `knex`, `kysely`. Connection drivers are job 2 |
| Go SDK | `github.com/turbopuffer/turbopuffer-go/v2` v2.10.0 (2026-10-21), MIT | `github.com/cloudflare/cloudflare-go/v7` v7.16.0 (2026-12-02), Apache-2.0 (account API; Vectorize coverage not checked) | `github.com/pgvector/pgvector-go` v0.4.1 (2026-07-30), MIT |
| Open standards | Not verified | Not verified | SQL (Postgres extension) |
| Self-host | None found | None | pgvector v1.0.0 (2026-12-08), PostgreSQL License ([LICENSE@v1.0.0](https://github.com/pgvector/pgvector/blob/v1.0.0/LICENSE#L1-L8)); supports "Postgres 15+" |
| Free tier (read 2026-12-14) | None seen; minimum "$16/month" (launch) ([pricing](https://turbopuffer.com/pricing)) | Workers Free: "30 million queried vector dimensions / month", "5 million stored vector dimensions", 100 indexes ([pricing](https://developers.cloudflare.com/vectorize/platform/pricing/)) | Job 2 |
| Entry paid price (read 2026-12-14) | launch "$16/month", scale "$256/month", enterprise ">=$4,096/month" ("Minimum Usage"); storage "≤ $0.33" per GB | Workers Paid: "First 50 million queried vector dimensions / month included + $0.01 per million"; "First 10 million stored vector dimensions + $0.05 per 100 million" | Job 2 |
| Data regions | Not verified | Cloudflare network (job 1) | Job 2 |
| Compliance (trust page) | Pricing page: "SOC2 report, GDPR-ready DPA" ([pricing](https://turbopuffer.com/pricing)); ISO 27001 and HIPAA not seen | See job 1 | Job 2 |
| Status page | [status.turbopuffer.com](https://status.turbopuffer.com): 25 incidents span 2025-10-20 to 2026-12-07; 15 major or critical (8 major, 7 critical) | See job 1 | Job 2 |
| Ownership or license changes | None found | None | None: LICENSE history shows only year updates since 2021 |
| Deprecations | None found | Not verified | v1.0.0 "Dropped support for Postgres 13 and 14" ([CHANGELOG@v1.0.0](https://github.com/pgvector/pgvector/blob/v1.0.0/CHANGELOG.md?plain=1#L29)) |
| Export and lock-in | Not verified | Not verified | Plain Postgres tables (`pg_dump`) |
| Max dimensions | Not verified | "1536 dimensions, 32 bits precision"; "20,000,000" vectors per index ([limits](https://developers.cloudflare.com/vectorize/platform/limits/)) | Store "up to 16,000"; index (HNSW, IVFFlat): `vector` 2,000, `halfvec` 4,000, `bit` 64,000 ([README@v1.0.0](https://github.com/pgvector/pgvector/blob/v1.0.0/README.md?plain=1#L252-L255)) |
| Hybrid search | Not verified | Not verified | "Use together with Postgres full-text search for hybrid search" ([README@v1.0.0](https://github.com/pgvector/pgvector/blob/v1.0.0/README.md?plain=1#L577-L586)) |
| Workers access | HTTP | Binding | Through a Postgres driver or Hyperdrive (job 2) |
| Version on host | n/a | n/a | Neon: 0.8.7 on PG14 to PG19 ([docs](https://neon.com/docs/extensions/pg-extensions), updated 2026-12-11). Supabase docs state no version; its image build lists 0.8.2 as newest ([versions.json@f401c51](https://github.com/supabase/postgres/blob/f401c5198dbb5cf12188fe274af78d5ea40394ac/nix/ext/versions.json#L436)) |

### Side by side: graph

| Fact | Neo4j AuraDB | Memgraph Cloud | FalkorDB Cloud | Amazon Neptune |
| --- | --- | --- | --- | --- |
| TypeScript SDK | `neo4j-driver` 6.3.2 (2026-11-11), Apache-2.0, types bundled (`types`). Workers not stated | `@memgraph/client` 0.1.3 (2023-02-26), Apache-2.0, "Node.js mgclient Bindings"; repo last pushed 2023-07-19 | `falkordb` 7.1.1 (2026-11-27), MIT, types bundled (`types`). Workers not stated | `@aws-sdk/client-neptunedata` and `@aws-sdk/client-neptune-graph` 3.1189.0 (2026-12-10), Apache-2.0, types bundled (`types`). TinkerPop `gremlin`: `latest` tag is 4.0.0-beta.4 (2026-11-30) |
| Go SDK | `github.com/neo4j/neo4j-go-driver/v6` v6.4.0 (2026-10-29), Apache-2.0; `/v5` still patched (v5.28.7, 2026-12-07) | No official Go SDK found | `github.com/FalkorDB/falkordb-go/v2` v2.2.1 (2026-11-15), BSD-3-Clause | `aws-sdk-go-v2/service/neptunedata` v1.28.0 and `service/neptunegraph` v1.33.0 (2026-12-09), Apache-2.0; `gremlin-go/v3` v3.8.3 (2026-11-23) |
| Query languages and standards | Cypher: "Cypher is Neo4j’s declarative graph query language. It was created in 2011 by Neo4j engineers" ([Cypher manual](https://neo4j.com/docs/cypher-manual/current/introduction/cypher-overview/)). GQL not checked | "To query the database, Memgraph uses **Cypher**" ([docs](https://memgraph.com/docs/querying)) | "OpenCypher Support"; "You can call FalkorDB's commands from any Redis client." ([README@v6.2.1](https://github.com/FalkorDB/FalkorDB/blob/v6.2.1/README.md?plain=1#L54)) | "Apache TinkerPop Gremlin and Neo4j's openCypher, and the W3C's RDF query language, SPARQL" ([docs](https://docs.aws.amazon.com/neptune/latest/userguide/intro.html)) |
| Self-host | Community: GPL-3.0 ([LICENSE.txt@2026.11.0](https://github.com/neo4j/neo4j/blob/2026.11.0/LICENSE.txt#L1-L2)); Enterprise is commercial | BSL 1.1 and Memgraph Enterprise License ([LICENSE@v3.15.0](https://github.com/memgraph/memgraph/blob/v3.15.0/LICENSE#L1-L5)) | SSPL-1.0 or AGPL-3.0-only, your choice ([LICENSE@v6.2.1](https://github.com/FalkorDB/FalkorDB/blob/v6.2.1/LICENSE#L1-L6)) | None |
| Free tier (read 2026-12-14) | AuraDB Free "$0", "No credit card or other payment method required" ([pricing](https://neo4j.com/pricing/)) | "Start free trial"; no price on the page ([pricing](https://memgraph.com/pricing)) | "FREE": TLS, HA and clustering not included ([plans](https://www.falkordb.com/plans/)) | Not verified |
| Entry paid price (read 2026-12-14) | AuraDB Professional "Starting at $0.09/GB/hour\*"; next tier "$0.20/GB/hour\*" | Not published | Startup "From $73/1GB/Month"; next "From $350/8GB/Month" | Serverless "$0.1608 per NCU-hr"; Analytics "$0.48 per Hrs for MemoryOptimizedGraphUsage:16-m-NCU" (us-east-1, price list published 2026-11-27) |
| Data regions | "over 60 global cloud regions" on AWS, Azure, Google Cloud | "AWS hosted (6 regions)", "1 GB to 32 GB RAM instances" | Not verified | AWS Regions (job 1) |
| Compliance (trust page) | Not verified | Not verified | Not verified | See job 1 |
| Status page | [status.neo4j.io](https://status.neo4j.io) ("Neo4j Aura"): 50 most recent incidents span 2024-10-21 to 2026-11-23; 15 major or critical (12 major, 3 critical) | Not found (`status.memgraph.com` does not resolve) | [status.falkordb.cloud](https://status.falkordb.cloud) (Better Stack): RSS feed has 0 items | See job 1 |
| Ownership or license changes | GPLv3 file added 2020-06-24 ([69b5fa8](https://github.com/neo4j/neo4j/commit/69b5fa8472ab3bda40c2b268697b057b9144c239)) | BSL change date moves every release (see Notes) | Five license regimes since 2018 (see Notes) | None |
| Deprecations | Not verified | Not verified | Default branch moved to a Rust engine, 2026-08-02 ([1665fbd](https://github.com/FalkorDB/FalkorDB/commit/1665fbd98eaf264f13a0891c913345984429d201)) | Not verified |
| Export and lock-in | Not verified | Not verified | Not verified | Not verified |
| Vector support | Not verified | Enterprise: "vector indexes are unlimited and don't count toward your license" ([pricing](https://memgraph.com/pricing)) | Not verified | Analytics: "With one openCypher query, you can find similar items and then follow their connections" ([docs](https://docs.aws.amazon.com/neptune-analytics/latest/userguide/what-is-neptune-analytics.html)) |
| Workers access | Not stated | Not stated | Not stated | HTTP via the AWS SDK clients (Workers not stated) |

### Notes

#### Weaviate
- Since v1.40.0 (tag commit 2026-10-06) the root LICENSE reads: "Outside of the "wl" directory, source code in a given file is licensed under the BSD-3-Clause License" and "Within the "wl" directory and all its sub-directories, source code is Copyright Weaviate BV 2026-present, all rights reserved, and is only available under a separate enterprise license." Also: "Enterprise features are enabled via license key." ([LICENSE@v1.41.3](https://github.com/weaviate/weaviate/blob/v1.41.3/LICENSE#L1-L16)). Introduced by [8677d32](https://github.com/weaviate/weaviate/commit/8677d32e173ca5154ce5346b61f3f366e498aeaf) "add Weaviate license and license switch" (2026-08-26). v1.39.0 has no `LICENSE-BSD`. GitHub reports the repo license as `NOASSERTION`.

#### Memgraph
- BSL text at v3.15.0: "LICENSED WORK: MEMGRAPH COMMUNITY EDITION (MCE) version 2.0"; the grant excludes making it "available to third parties on a ‘database-as-a-service’"; "CHANGE DATE: 2030-21-10"; "CHANGE LICENSE: Apache License, Version 2.0" ([BSL.txt@v3.15.0](https://github.com/memgraph/memgraph/blob/v3.15.0/licenses/BSL.txt#L1-L25)). The change date is rewritten each release (the 8 most recent commits span 2026-05-15 to 2026-12-09, e.g. [4755cd3](https://github.com/memgraph/memgraph/commit/4755cd386cd441e727ca9b695df3e7bf085ef6d1) "Update BSL change date to 2030-09-12").
- The BSL and MEL split dates from [9e678f8](https://github.com/memgraph/memgraph/commit/9e678f8cbe767ec86f38a446cf3176345916457e) (2021-10-03). Pricing page: Community Edition "Free, forever, source-available."

#### FalkorDB
- License history from LICENSE commits: "Apache 2.0 with Commons Clause" ([0bcb957](https://github.com/FalkorDB/FalkorDB/commit/0bcb957f75955bef3dbcf920dae57bd741b6c472), 2018-07-16); "REDIS SOURCE AVAILABLE LICENSE AGREEMENT" v1 ([7c1c912](https://github.com/FalkorDB/FalkorDB/commit/7c1c912d2bb0970032e5b211e8a83ce4d875036d), 2019-02-21); RSALv2 and SSPLv1 files ([3baad61](https://github.com/FalkorDB/FalkorDB/commit/3baad6179a1408ccd406236077ce0e0c0f9e86a4), 2022-11-15); SSPL only by v6.0.4; "Dual-license FalkorDB under SSPLv1 and AGPLv3" ([898c0b5](https://github.com/FalkorDB/FalkorDB/commit/898c0b5a7d37e6f2f68aa93e87f965fd8979dcac), 2026-11-22, first in v6.2.0).

#### Pinecone
- 2026-12-12 changelog: Node.js v10.0.0 and Go v8.0.0 "fix ways an API key or secret could end up in logs or error messages"; "If a key or secret may have reached logs you collect, rotate it." ([changelog](https://docs.pinecone.io/release-notes/2026.md))
- Pinecone Local: "has reached end of life and is no longer available. Its documentation has been removed." (2026-10-07)

#### Neon
- Neon also ships `lakebase_vector`: "a drop-in companion to `pgvector`: the same `vector` types, distance operators, and query syntax work unchanged; only the index type changes." ([docs](https://neon.com/docs/extensions/lakebase-vector), updated 2026-11-21)

### Facts that stand out
- Weaviate moved from plain BSD-3-Clause to open-core in v1.40.0 (2026-10-06): code under `wl/` is "only available under a separate enterprise license".
- FalkorDB added AGPL-3.0-only as an alternative to SSPL on 2026-11-22 (v6.2.0).
- pgvector 1.0.0 shipped 2026-12-08. Neon documents 0.8.7; Supabase's image build lists 0.8.2 as newest.
- Indexable dimensions differ: Vectorize 1,536; pgvector `vector` 2,000 (halfvec 4,000); Pinecone 20,000; Qdrant 65,535.
- The npm `gremlin` package's `latest` dist-tag points at a beta (4.0.0-beta.4).

### Could not verify
- Zilliz, turbopuffer, Neo4j Aura, Memgraph Cloud and FalkorDB Cloud trust pages; Pinecone's trust page blocked a headless read.
- Weaviate incident history (status page served no data headless) and Memgraph Cloud's status page.
- Max dimensions, hybrid search and export paths for Weaviate, Zilliz, turbopuffer and Vectorize. Graph query-language claims for Neo4j and Memgraph, the Bolt protocol, GQL (ISO/IEC 39075), and Neo4j dump or Neptune export were not read from sources in this pass.
- Workers compatibility of every SDK beyond the README text quoted.
- Neptune free tier, and Neo4j's Enterprise license terms and history.

## Platform SDKs and CLIs

Context for this section: a rule under consideration says that on a platform, a project uses that platform's own SDK, binding and CLI rather than a compatibility layer (for example the R2 binding rather than an S3 SDK against R2). This section records what each platform ships. Versions are from npm, the Go module proxy and GitHub, read 2026-12-14.

### Cloudflare

| Tool | Version (date) | License | Size or deps | Workers | Auth | Telemetry default and opt-out |
| --- | --- | --- | --- | --- | --- | --- |
| `cf` (npm `cf`, "The Cloudflare CLI") | 1.1.0 (2026-12-10); 1.0.0 was 2026-12-08; repo created 2026-09-21 | npm: `MIT OR Apache-2.0`; GitHub API: Apache-2.0 | 21.0 MB unpacked, 4 deps (incl. `miniflare`) | CLI, n/a | `cf auth login` (link plus one-time code, own credentials, "does not reuse a Wrangler login"); CI: `CLOUDFLARE_API_TOKEN` ([get started](https://developers.cloudflare.com/cf/get-started/)) | On: `CF_SEND_TELEMETRY` "Unset; a saved preference or the default applies"; off with `CF_SEND_TELEMETRY=false` or `DO_NOT_TRACK=1` ([env vars](https://developers.cloudflare.com/cf/environment-variables/), [CI](https://developers.cloudflare.com/cf/ci/)) |
| `wrangler` | 4.173.1 (2026-12-10) | `MIT OR Apache-2.0` | 9.3 MB unpacked, 14 deps (incl. `workerd`, `miniflare`, `cloudflare` 5.2.0) | CLI, n/a | `wrangler login` (interactive); CI: API token plus account ID ([GitHub Actions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)) | On; `wrangler telemetry disable`, `send_metrics=false`, `WRANGLER_SEND_METRICS=false`, `DO_NOT_TRACK=1` ([telemetry.md](https://github.com/cloudflare/workers-sdk/blob/8ec5f3dd6ed1492198b961ce5ebe51b269fecb86/packages/wrangler/telemetry.md#L62-L84)) |
| `cloudflare` (TS SDK) | 7.5.0 (2026-12-02) | Apache-2.0 | 77.2 MB unpacked, 0 deps | Listed: "Cloudflare Workers." ([README](https://github.com/cloudflare/cloudflare-typescript/blob/v7.5.0/README.md#L500-L517)) | `apiToken`, default `CLOUDFLARE_API_TOKEN` ([README](https://github.com/cloudflare/cloudflare-typescript/blob/v7.5.0/README.md#L29)) | None stated |
| `github.com/cloudflare/cloudflare-go/v7` | v7.16.0 (2026-12-02) | Apache-2.0 | `go 1.26`; 2 direct + 2 indirect requires ([go.mod](https://github.com/cloudflare/cloudflare-go/blob/v7.16.0/go.mod)) | n/a | `option.WithAPIToken`, default `CLOUDFLARE_API_TOKEN` ([README](https://github.com/cloudflare/cloudflare-go/blob/v7.16.0/README.md#L54)) | None stated |

OIDC from CI into the Cloudflare API: not found. The `cf` CI page and the Workers GitHub Actions page both use a stored API token. Docs search for "OIDC GitHub Actions Wrangler" returned "No results found."

#### `cf` and wrangler command coverage

Sources: [cf overview](https://developers.cloudflare.com/cf/), [cf for Wrangler users](https://developers.cloudflare.com/cf/wrangler/), [reference](https://developers.cloudflare.com/cf/wrangler/reference/), [projects](https://developers.cloudflare.com/cf/projects/).

| Job | `cf` | wrangler |
| --- | --- | --- |
| Coverage | "The public Cloudflare API, with more than 2,900 commands" | "Workers and a subset of Cloudflare products" |
| Project config | `cloudflare.config.ts` | `wrangler.jsonc` or `wrangler.toml` |
| Dev, build, deploy | `cf dev`, `cf build`, `cf deploy`; they run the framework's command, the Cloudflare Vite plugin, or Wrangler | `wrangler dev`, `wrangler deploy` |
| Types | `cf workers types` writes `.cloudflare/types/index.d.ts` | Not read |
| Secrets | `cf workers secrets update <NAME> --worker <W>` | `wrangler secret put` |
| Logs | `cf observability tail --worker <W>` (needs Workers Logs) | `wrangler tail <W>` |
| D1 query | `cf d1 query <DATABASE_ID> --sql …` (takes IDs) | `wrangler d1 execute <name> --remote --command …` |
| Local data | Remote by default; `--local` only for KV keys, D1 (`raw`, `migrations`) and R2 objects | "Some commands default to local data" |
| R2 CORS, lifecycle | `cf r2 buckets cors replace`, `cf r2 buckets lifecycle replace` | `wrangler r2 bucket cors set`, `r2 bucket lifecycle set` |

What `cf` leaves to Wrangler, or to hand:
- An unmigrated project. `cf dev`, `cf build` and `cf deploy` "do not read `wrangler.jsonc` or `wrangler.toml` directly". "Until you migrate the project, keep using Wrangler for development and deployment". `cf migrate` converts the config.
- After `cf migrate`, by hand in `cloudflare.config.ts`: "Some settings need manual work afterwards, such as Durable Object migrations, Workflows, Containers, and package scripts. `cf migrate` lists each item and marks it in the generated file" ([cf and Wrangler](https://developers.cloudflare.com/cf/wrangler/)). Once written, `cf` deploys them; none needs Wrangler. Durable Object migrations become `worker.exports`, which "replaces the ordered `migrations` history" ([reference](https://developers.cloudflare.com/cf/wrangler/reference/#convert-durable-object-migrations)). `site` is "Not supported".
- Plain Workers keep Wrangler's bundler through `cf`. Its `wrangler.config.ts` "is experimental and can change."

The R2 docs show both CLIs and say: "Use `cf` for new projects. In an existing project, use the CLI that the project already uses." ([R2 CORS](https://developers.cloudflare.com/r2/buckets/cors/))

#### Workers bindings

Status is the badge on each product's home page. The [Workers betas page](https://developers.cloudflare.com/workers/platform/betas/) lists none of these nine. REST endpoints are from the TS SDK's `api.md` files at [v7.5.0](https://github.com/cloudflare/cloudflare-typescript/tree/v7.5.0/src/resources). Cloudflare: bindings give "better performance and less restrictions … than the REST APIs which are intended for non-Workers applications" ([bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/)).

| Binding | Docs | Status | REST API outside Workers |
| --- | --- | --- | --- |
| R2 | [Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) | No badge or beta label | Yes. Buckets, CORS, lifecycle, and object list/get/upload/delete; R2 docs add "Rate limits apply". Also the S3-compatible API |
| KV | [KV API](https://developers.cloudflare.com/kv/api/) | "Available on Free and Paid plans" | Yes. Values get/put/delete, bulk, keys list |
| D1 | [Worker API](https://developers.cloudflare.com/d1/worker-api/) | Same badge | Yes. `/d1/database/{id}/query` and `/raw`, export/import |
| Queues | [JavaScript APIs](https://developers.cloudflare.com/queues/configuration/javascript-apis/) | Same badge | Yes. Send, batch, pull, ack messages |
| Durable Objects | [API](https://developers.cloudflare.com/durable-objects/api/) | Same badge | List only: namespaces and objects |
| Hyperdrive | [Hyperdrive](https://developers.cloudflare.com/hyperdrive/) | Same badge | Config management only (create, list, restart) |
| Vectorize | [Client API](https://developers.cloudflare.com/vectorize/reference/client-api/) | "Vectorize is now Generally Available" | Yes. insert, upsert, query, get/delete by IDs |
| Workflows | [Workers API](https://developers.cloudflare.com/workflows/build/workers-api/) | "Available on Free and Paid plans" | Yes. Create instances, status, events |
| Secrets Store | [Workers](https://developers.cloudflare.com/secrets-store/integrations/workers/) | "Available in open beta" | Yes. Stores and secrets create, list, patch, delete |

#### R2: binding API and S3-compatible API

R2 has three surfaces: the Workers API, an S3-compatible API at `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`, and the Cloudflare REST API ([R2 API](https://developers.cloudflare.com/r2/api/)).

| Capability | Binding | S3-compatible API |
| --- | --- | --- |
| Presigned URLs | No: "cannot generate presigned URLs, so you must sign them with an S3 client" (`aws4fetch`, or AWS SDK v3 "with `nodejs_compat` enabled") ([presigned](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)) | Yes: GET, PUT, HEAD or DELETE, expiry 1 s to 7 days. Temporary credentials also exist |
| Multipart upload | `createMultipartUpload`, `resumeMultipartUpload`, `complete`, `abort` | `CreateMultipartUpload`, `UploadPart`, `UploadPartCopy`, `CompleteMultipartUpload` ✅ |
| Conditional writes | `onlyIf` (`R2Conditional` or `Headers`) on `get` and `put`; "All conditional headers aside from `If-Range` are supported" | `If-Match` and `If-None-Match` on `PutObject` and `CompleteMultipartUpload`, "evaluated atomically" ([S3 API](https://developers.cloudflare.com/r2/api/s3/api/)) |
| Listing | `list()` with `prefix`, `cursor`, `delimiter`, `include`, `limit` | `ListObjectsV2` ✅ (also `ListObjects`) |
| CORS, lifecycle config | Not in the binding (methods: `head`, `get`, `put`, `delete`, `list`, multipart) | `PutBucketCors`, `PutBucketLifecycleConfiguration` ✅. Also dashboard, `cf`, wrangler, REST |
| S3 gaps | Binding has "extensions and semantic differences from the S3 API" | ❌ on ACLs, tagging, object lock headers, SSE-KMS; region is `auto` |
| R2-specific SDK | None found | None. The R2 docs' examples are AWS SDKs (Go, Java, JS v3, Kotlin, .NET, PHP, Ruby, Rust), `aws4fetch`, boto3, s3mini, rclone ([llms.txt](https://developers.cloudflare.com/r2/llms.txt)) |

### AWS

| Tool | Version (date) | License | Size or deps | Workers | Auth | Telemetry default and opt-out |
| --- | --- | --- | --- | --- | --- | --- |
| `@aws-sdk/client-s3` (SDK for JS v3, one modular client per service) | 3.1189.0 (2026-12-10) | Apache-2.0 | 3.4 MB unpacked, 11 deps; Node >=20 | Not stated by AWS. README names "Node.js, browser and react-native" ([L25](https://github.com/aws/aws-sdk-js-v3/blob/v3.1189.0/README.md#L25)); package has `browser` and `react-native` fields, no `workerd` condition. Browser builds need `DOMParser` or a swap ([L119-L123](https://github.com/aws/aws-sdk-js-v3/blob/v3.1189.0/README.md#L119-L123)). Cloudflare documents it in Workers "with `nodejs_compat` enabled" | Credential provider chain; GitHub OIDC to an IAM role via `aws-actions/configure-aws-credentials` ([README v6.3.2](https://github.com/aws-actions/configure-aws-credentials/blob/v6.3.2/README.md#L8-L23)) | None stated |
| `github.com/aws/aws-sdk-go-v2` | v1.49.1 (2026-12-08); `service/s3` v1.118.1 (2026-12-10) | Apache-2.0 | `go 1.24`; root 1 require; `service/s3` 10 direct, 0 indirect | n/a | Same chain | None stated |
| AWS CLI v2 | 2.43.7 (tag commit 2026-12-10) | Apache 2.0 per `LICENSE.txt` (GitHub API: NOASSERTION) | macOS `.pkg`, Linux x86-64 and arm64 zip, Windows MSI ([README](https://github.com/aws/aws-cli/blob/2.43.7/README.rst#L49-L57)) | n/a | Same chain, SSO profiles, OIDC role in CI | Adds a session ID (`sid`) to the User-Agent; off with `AWS_CLI_SESSION_ID_DISABLED=true` ([telemetry.py](https://github.com/aws/aws-cli/blob/2.43.7/awscli/telemetry.py#L314-L336)) |

### Google Cloud

| Tool | Version (date) | License | Size or deps | Workers | Auth | Telemetry default and opt-out |
| --- | --- | --- | --- | --- | --- | --- |
| `@google-cloud/storage` | 9.0.0 (2026-11-12) | Apache-2.0 | 1.6 MB unpacked, 9 deps (incl. `google-auth-library`, `gaxios`); Node >=22 | Not stated; README lists only "Supported Node.js Versions" ([README](https://github.com/googleapis/google-cloud-node/blob/storage-v9.0.0/handwritten/storage/README.md#L239)) | ADC; Workload Identity Federation uses "OIDC tokens to obtain short-lived Google Cloud credentials", GitHub Actions included ([WIF](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines)) | None stated |
| `cloud.google.com/go/storage` | v1.71.1 (2026-11-26) | Apache-2.0 | `go 1.26.0`; 25 direct + 25 indirect requires | n/a | Same | None stated |
| `gcloud` | 595.0.0 (2026-12-08) ([notes](https://cloud.google.com/sdk/docs/release-notes)) | Apache 2.0 per `LICENSE` in the archive | Tarball per OS and arch ([install](https://cloud.google.com/sdk/docs/install-sdk)) | n/a | Same | Off: "Unless you opt-in during Google Cloud CLI installation, gcloud CLI software does not collect usage statistics." `gcloud config set disable_usage_reporting true` ([usage](https://cloud.google.com/sdk/docs/usage-statistics)) |

### Vercel, Fly.io, Hetzner

| Tool | Version (date) | License | Size or deps | Workers | Auth | Telemetry default and opt-out |
| --- | --- | --- | --- | --- | --- | --- |
| `vercel` CLI | 69.1.0 (2026-12-11) | Apache-2.0 | 1.4 MB unpacked, 0 deps (bundled); Node >=22 | n/a | `--token` or `VERCEL_TOKEN` ([options](https://vercel.com/docs/cli/global-options)); inbound OIDC from "GitHub Actions" ([OIDC](https://vercel.com/docs/oidc)) | On: "Participation in this program is optional, and you may opt-out". `vercel telemetry disable` or `VERCEL_TELEMETRY_DISABLED=1` ([telemetry](https://vercel.com/docs/cli/about-telemetry)) |
| `@vercel/sdk` | 1.28.75 (2026-12-11) | Apache-2.0 | 53.3 MB unpacked, 1 dep (`zod`) | Not listed. Listed: browsers, Node, Bun, Deno ([RUNTIMES.md](https://github.com/vercel/sdk/blob/v1.28.75/RUNTIMES.md#L13-L19)); uses Web Fetch and Streams | `bearerToken` ([README](https://github.com/vercel/sdk/blob/v1.28.75/README.md#L124-L131)) | None stated |
| `flyctl` | v0.5.33 (2026-12-13) | Apache-2.0 | Go `1.27.3`; builds on `fly-go` | n/a | Macaroon tokens scoped to app or org via `fly tokens` ([tokens](https://fly.io/docs/security/tokens/)); `FLY_API_TOKEN`, `FLY_ACCESS_TOKEN` | On: "Analytics are on by default." `fly settings analytics disable` or `FLY_SEND_METRICS` ([analytics](https://fly.io/docs/flyctl/settings-analytics/)) |
| `github.com/superfly/fly-go` | v0.12.20 (2026-12-10) | Apache-2.0 | `go 1.26.0`; 14 direct + 36 indirect requires | n/a | Bearer token | None stated |
| `hcloud` CLI | v1.72.1 (2026-12-03) | MIT | Go binary | n/a | API token; `HCLOUD_TOKEN` ([configuration](https://github.com/hetznercloud/cli/blob/v1.72.1/docs/reference/configuration.md#L36)) | No telemetry in README |
| `github.com/hetznercloud/hcloud-go/v2` | v2.54.0 (2026-12-02) | MIT | 5 direct + 10 indirect requires | n/a | `hcloud.WithToken` ([README](https://github.com/hetznercloud/hcloud-go/blob/v2.54.0/README.md#L43)) | None stated |
| `hcloud-js` | 1.4.1 (2021-03-06) | MIT | 2 deps (`axios` ^0.21.1) | Not stated | Token | Not official: repo is `dennisbruner/hcloud-js`, not `hetznercloud` |

Fly.io's Machines API is REST with a bearer token and an OpenAPI 3.0 spec. Fly lists one official client, `fly-go`: "Other languages: generate a client from the OpenAPI spec" ([Machines API](https://fly.io/docs/machines/api/)). No official JS or TS Machines client is listed; `@fly/sprites` is for the separate Sprites API.

### Facts that stand out

- `cf` reached 1.0.0 on 2026-12-08. Its docs say "Use `cf` for new projects", but its `dev`, `build` and `deploy` need `cloudflare.config.ts`. Unmigrated wrangler projects stay on wrangler for dev and deploy.
- Cloudflare publishes no R2 SDK. Presigned URLs need an S3 signer (`aws4fetch` or AWS SDK v3), because the binding cannot sign. Cloudflare's REST API also has R2 object get/put/list/delete, with rate limits.
- Telemetry is on by default in `cf`, wrangler, the Vercel CLI and flyctl. gcloud is opt-in. AWS CLI adds a session ID to the User-Agent.
- AWS does not state Workers support for SDK v3. Of the SDKs here, only `cloudflare` lists Workers.

### Could not verify

- GA dates for R2, KV, D1, Queues, Durable Objects, Hyperdrive and Workflows. Their pages show a plan badge, not a GA statement.
- The wrangler `types` command page (not read).
- OIDC from CI into the Cloudflare API, Fly.io and Hetzner: not found in the pages read.
- Telemetry in the AWS SDKs, Google client libraries and `hcloud`: no doc found either way.
- AWS CLI v2 docs page on install (README used instead). AWS docs on non-Node runtimes: none found in the SDK repo's Markdown.

## Method

- **Scope.** One section per job. Each section lists the candidates it was given and any candidate added as a clear peer, with the reason.
- **Versions and dates.** npm: `dist-tags.latest` and `time[<version>]` from `npm view <package> --json`. Go: `https://proxy.golang.org/<module>/@latest` and `@v/<version>.info`, with higher `/vN` major paths checked. GitHub releases: `gh api repos/<owner>/<repo>/releases/latest`. A script re-checked the 262 claims of the form `` `name` version (date) `` in this file against these registries (and the Terraform Registry) on 2026-12-14. The 17 that use a shortened name, such as `service/s3`, were checked by hand. All matched. Claims written in other shapes, such as table columns, were spot-checked.
- **Licenses.** `gh api repos/<owner>/<repo> --jq .license.spdx_id`. Where GitHub reports `NOASSERTION` or "Other", the LICENSE file was read at the release tag and quoted.
- **Bundled types.** The `types` or `typings` field of the published `package.json`, or a `types` condition in its `exports` map.
- **Workers compatibility.** A quote from the vendor's docs or README, or a `workerd` or `worker` condition in the package's `exports`. No package was run on Workers.
- **Prices.** Read from each vendor's pricing page on 2026-12-14, headless, with `lightpanda fetch --dump markdown` or `curl`. AWS prices for S3 and data transfer come from the public AWS Price List API (`pricing.us-east-1.amazonaws.com/offers/v1.0/aws/<service>/current/us-east-1/index.json`, publication dates 2026-12-10).
- **Compliance.** What each vendor's trust or security page lists, quoted. Audit reports were not read.
- **Status pages.** For Atlassian Statuspage and compatible pages, `GET <status host>/api/v2/incidents.json`. The API returns only the most recent incidents (50 on Statuspage, 25 on some other hosts), so each count names how many incidents it covers, the date range, and how many have `impact` `major` or `critical`.
- **Links.** GitHub links are pinned to a tag or a full commit SHA. Other links were read on 2026-12-14.
- **How the file was built.** Each job was researched separately with the same brief and rules, then assembled into this file. Headless reads only; no account was created and no form was submitted.
- **Spot checks after assembly.** Re-read on 2026-12-14: the Confluent merger 8-K, Anthropic's pricing and model pages, Statsig's acquisition post, the Unleash v8.0.0 and Weaviate v1.41.3 LICENSE files, the Redpanda repository's archived flag, KafkaJS's last npm release, and the npm versions of `cf`, `wrangler`, `cloudflare`, `vercel`, `@vercel/sdk` and `@google-cloud/storage`. All matched.

## Coverage limits

- Prices, free tiers and plan names change often. Every price here is as read on 2026-12-14.
- Several pricing and trust pages render their numbers with JavaScript or block automated reads. Each section says where a page was blocked and what was not verified.
- Compliance entries are the vendors' own statements on their pages. Missing entries mean the page read did not list them, not that the vendor lacks them.
- Incident counts are not comparable across vendors: each vendor decides what it posts and how it rates impact.
- Workers compatibility comes from documentation and package metadata, not from running code.
- Facts visible only in a signed-in dashboard (quotas, actual region lists for an account, contract terms) are not covered.
- Trust pages for the four LLM API vendors, and for several vector, graph and search vendors, were not read. Those cells say "Not verified" or name the gap.
- Each section lists its own unverified items under "Could not verify".
