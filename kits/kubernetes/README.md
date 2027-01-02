# Kubernetes kit

Decided offline checks for Kubernetes manifests and Helm charts targeting Kubernetes `v1.38.0`: `helm lint`, `kubeconform` and `kube-linter` run as they are, and a Go test template runs the `restricted` Pod Security Standard and the kit's own checks. A second Go test template checks Helm drain budgets and value safety.
The one rule: fix what a check reports in the manifest or chart rather than adding inline suppression annotations.

| File | What it is |
| --- | --- |
| [`decisions.yaml`](decisions.yaml)                                       | The 63 `kube-linter` checks, 19 Pod Security checks, and 15 kit checks, on or off with reasons, and the pinned releases.                                                                                                                                                                                                                                            |
| [`kube-linter.yaml`](kube-linter.yaml) | Copyable `kube-linter` config matching [`decisions.yaml`](decisions.yaml): `doNotAutoAddDefaults: true`, the 15 built-in checks that are on, and 2 custom checks (`rbac-escalation`, `nodes-proxy`). |
| [`schemas/`](schemas) | The strict schemas of every Kubernetes `v1.38.0` kind for `kubeconform`, so it asks no network. |
| [`templates/kubernetes_test.go.tmpl`](templates/kubernetes_test.go.tmpl) | Copyable Go test: renders each chart with `helm template` per values file, reads plain manifests, fails on a manifest or values file it would not read, and runs the Pod Security `restricted` checks and the kit checks. Each finding fails the test as `file: Kind/name: check: message`. Its header lists the checks, the `go.mod` requirements, and its limits. |
| [`templates/helm_drain_test.go.tmpl`](templates/helm_drain_test.go.tmpl) | Copyable Go test for drain budgets and dangerous values. |
| [`testdata/fixtures/`](testdata/fixtures) | A flagged and a clean project. `go test ./kits/kubernetes/...` runs the quick start over each, with the copied template in a Go module of its own. |

## Quick start

Copy [`kube-linter.yaml`](kube-linter.yaml) and [`schemas/v1.38.0-standalone-strict.tar.gz`](schemas) to the top of your repository, and [`templates/kubernetes_test.go.tmpl`](templates/kubernetes_test.go.tmpl) to `deploy/kubernetes_test.go` beside your charts and manifests (set `chartDirs`, `manifestDirs` and, for values files outside a chart, `valuesFiles` at its top, and add the `go.mod` requirements its header names). Then run, in CI and locally, for each chart and values file:

```sh
# 1. Lint the chart's metadata, dependencies, and templates strictly
helm lint --strict --kube-version v1.38.0 deploy/chart -f deploy/chart/values-prod.yaml

# 2. Validate the render and the plain manifests against the strict Kubernetes v1.38.0 schemas,
#    offline (.schemas/ is a build folder: keep it out of Git)
mkdir -p .schemas && tar -xzf v1.38.0-standalone-strict.tar.gz -C .schemas
helm template shop deploy/chart --kube-version v1.38.0 -f deploy/chart/values-prod.yaml \
  | kubeconform -strict -skip CustomResourceDefinition -schema-location '.schemas/{{ .ResourceKind }}{{ .KindSuffix }}.json'
kubeconform -strict -skip CustomResourceDefinition -schema-location '.schemas/{{ .ResourceKind }}{{ .KindSuffix }}.json' deploy/manifests

# 3. Run kube-linter with the 15 built-in checks on in decisions.yaml and 2 custom checks
helm template shop deploy/chart --kube-version v1.38.0 -f deploy/chart/values-prod.yaml \
  | kube-linter lint --config kube-linter.yaml -
kube-linter lint --config kube-linter.yaml deploy/manifests

# 4. Pod Security restricted and the kit checks, over every chart, values file and manifest folder
go test ./deploy/
```

A check that is wrong for your project is turned off in your copy, with the reason: a `kube-linter` check in `kube-linter.yaml`, a Pod Security or kit check in `off` at the top of `deploy/kubernetes_test.go`.

### Helm drain budget & safety test template

Copy [templates/helm_drain_test.go.tmpl](templates/helm_drain_test.go.tmpl) into your chart folder (for example `deploy/chart/helm_drain_test.go`) and run `go test ./...`. It validates `values.yaml` and every `values-*.yaml` environment override merged on top to enforce:

- **Graceful shutdown / drain budget:** `terminationGracePeriodSeconds >= lifecycle.preStopSleepSeconds + shutdown.drainTimeoutSeconds + 5s` so endpoint removal and in-flight request draining complete before `SIGKILL`.
- **No dangerous values:** refuses `hostNetwork`, `hostPID`, `hostIPC`, `privileged`, `allowPrivilegeEscalation`, `insecureSkipVerify`, `runAsUser: 0`, `runAsNonRoot: false`, `readOnlyRootFilesystem: false`, `:latest` image tags, and forbidden custom keys (`dockerSocket`, `disableAuth`).

## What is decided

| Layer | Tool | What it catches |
| --- | --- | --- |
| Render | Helm `v4.3.3` | `helm template` renders each chart per environment values file and fails on template errors. |
| Chart lint | `helm lint --strict` | Invalid `Chart.yaml`, non-SemVer versions, missing vendored dependencies in `charts/`, and invalid object names. |
| Schemas | `kubeconform` `v0.8.0` | Every manifest and rendered object against strict Kubernetes `v1.38.0` schemas: misspelt or unknown fields, wrong types, removed API versions. |
| Policy lint | `kube-linter` `v0.8.3` | The 15 built-in checks turned on in [decisions.yaml](decisions.yaml) with `doNotAutoAddDefaults: true`, plus 2 custom checks (`rbac-escalation`, `nodes-proxy`). |
| Pod Security | `k8s.io/pod-security-admission` `v0.38.0`, in the template | The `restricted` Pod Security Standard evaluated by the API server's own admission code. |
| Kit checks   | the template                                               | Inline suppressions ([`suppression`](RULES.md#suppression)), Services targeting pods without readiness probes ([`service-readiness-probe`](RULES.md#service-readiness-probe)), probes of a port that the container does not have ([`probe-port`](RULES.md#probe-port)), `spec.replicas` beside an autoscaler ([`autoscaled-replicas`](RULES.md#autoscaled-replicas)), unstated `automountServiceAccountToken` ([`service-account-token`](RULES.md#service-account-token)), missing strict `values.schema.json` ([`values-schema`](RULES.md#values-schema)), version ranges of a chart, in `Chart.yaml`, Argo CD or Flux ([`chart-dependency-version`](RULES.md#chart-dependency-version)), a values file outside its chart that no render uses ([`outside-values`](RULES.md#outside-values)), duplicate objects ([`duplicate-object`](RULES.md#duplicate-object)), anonymous RBAC bindings ([`anonymous-binding`](RULES.md#anonymous-binding)), namespace `cluster-admin` RoleBindings ([`namespace-cluster-admin`](RULES.md#namespace-cluster-admin)), privileged Pod Security enforcement labels ([`privileged-namespace`](RULES.md#privileged-namespace)), RBAC privilege-escalation verbs ([`rbac-escalation`](RULES.md#rbac-escalation)), and `nodes/proxy` access ([`nodes-proxy`](RULES.md#nodes-proxy)). [RULES.md](RULES.md) shows bad and good code for each. Committed Secrets are caught by `betterleaks`. |

Every check is decided in [decisions.yaml](decisions.yaml): all 63 `kube-linter` checks, all 19 Pod Security checks, and 15 kit checks, each on or off with a reason. `go test ./kits/kubernetes/...` fails whenever `kube-linter` or `k8s.io/pod-security-admission` gains or drops a check, when [kube-linter.yaml](kube-linter.yaml) strays from the decisions, and when the flagged fixture misses a check that is on or reports one that is off.

## Picks

| Job | Pick | Not used, and why |
| --- | --- | --- |
| Packaging | Helm charts and plain manifests | Kustomize: commit rendered manifests or use a chart instead. |
| Schema validation | `kubeconform`, with vendored schemas in [schemas/](schemas) | `kube-linter`'s `schema-validation` skips unknown kinds and fetches schemas over the network. `kubeval` is unmaintained. |
| Policy lint | `kube-linter` | `kube-score`, Polaris, Kubescape, Trivy, and Checkov overlap it and honor inline suppressions that cannot all be disabled (atlas [tools.md](../../atlases/kubernetes/tools.md)). |
| Pod security | API server `k8s.io/pod-security-admission` | `kube-linter`'s overlapping security checks split the same fields differently and are kept off. |

## How the checks were tried

Each active check was run across 67 charts and manifest folders from 9 public repositories (`podinfo`, Prometheus community charts, `ingress-nginx`, `metrics-server`, `external-secrets`, Traefik, Grafana charts, microservices demo, Kubernetes examples). 12 did not render due to missing vendored dependencies or required values.

| Finding | What the naive fix broke | What changed |
| --- | --- | --- |
| `hostNamespaces`, `hostPorts`, `privileged`, `restrictedVolumes`, `runAsUser`, `windowsHostProcess` | Node exporters and log shippers intentionally read the host. | Finding says a node agent turns the check off in its copy, with the reason. |
| `no-read-only-root-fs` | `ingress-nginx` writes runtime config. | Mount an `emptyDir` volume where the container writes. |
| `runAsNonRoot` | Images with a root default user fail to start. | Finding asks to set `runAsUser` as well. |
| `capabilities_restricted` | Servers binding port 80 need `NET_BIND_SERVICE`. | Finding notes adding `NET_BIND_SERVICE` back when required. |
| `latest-tag` | Demo manifests tagged at deploy time. | A project that tags at deploy time turns the check off in its `kube-linter.yaml`, with the reason. |
| `duplicate-object` | Multi-cloud examples kept in one folder. | Finding recommends separating alternatives into distinct folders. |
| `kubeconform`, no schema | `ServiceMonitor` whose CRD another chart installs. | Add a `-schema-location` for the CRD's schema (see Limits). |

## Limits

- Pod templates inside custom resources (such as an Argo Rollout) are not checked by Pod Security or `kube-linter`, only by their CRD's schema when `kubeconform` has one.
- Images are not required to be pinned by digest: application images are commonly tagged at deploy time (only 16 of 171 surveyed repositories pin images by digest).
- Liveness probes are not required: Kubernetes docs warn they should be used with caution because a misconfigured probe restarts healthy containers.
- `kubeconform` validates a custom resource only against its CRD's schema: add a `-schema-location` for it, from [datreeio/CRDs-catalog](https://github.com/datreeio/CRDs-catalog) or converted from the CRD with `kubeconform`'s `openapi2jsonschema` ([kubeconform v0.8.0 README, CRD support](https://github.com/yannh/kubeconform/blob/v0.8.0/Readme.md#customresourcedefinition-crd-support)). Without one it reports `could not find schema`.
- `yannh/kubernetes-json-schema` has no schema for `CustomResourceDefinition` itself ([yannh/kubernetes-json-schema#39](https://github.com/yannh/kubernetes-json-schema/issues/39)), so the quick start skips that kind.
- The template renders `values.yaml`, each `values-*.yaml` beside it, and what `valuesFiles` lists. It finds a values file outside the chart only below its own folder, also through a link, and [by its keys and its path](RULES.md#outside-values). `helm lint`, `kubeconform` and `kube-linter` get the same files from the quick start: run it for each.
- The template's header lists its own limits: it matches a Service to its pods, and a pod to its ServiceAccount, within one manifest folder or render.
- `helm dependency update` needs network access: vendor dependencies into `charts/` for offline rendering.

## Upgrading a pin

1. Update the version in [decisions.yaml](decisions.yaml) (and the commit/folder of [yannh/kubernetes-json-schema](https://github.com/yannh/kubernetes-json-schema) for schemas).
2. Install the pinned `kube-linter`, then run `go run ./cmd/refresh` inside `kits/kubernetes/` to regenerate [testdata/kube-linter-checks.json](testdata/kube-linter-checks.json) and the schema archive reproducibly.
3. Run `go test ./kits/kubernetes/...`: any added or removed check fails until decided. For Pod Security, bump `k8s.io/pod-security-admission` in root `go.mod`, and the versions in the header of [templates/kubernetes_test.go.tmpl](templates/kubernetes_test.go.tmpl); for Kubernetes, its `kubernetesVersion` and the quick start's `--kube-version`.
4. Update the pins in [kits/repo/tools/tools.tsv](../repo/tools/tools.tsv).
