# Kubernetes kit

Decided offline checks for Kubernetes manifests and Helm charts targeting Kubernetes `v1.38.0`, plus a Go test template for Helm drain budgets and value safety.
The one rule: fix what a check reports in the manifest or chart rather than adding inline suppression annotations.

## Quick start

Render your Helm charts and run `helm lint`, `kubeconform`, and `kube-linter` directly in CI and locally:

```sh
# 1. Lint Helm chart metadata, dependencies, and templates strictly
helm lint --strict deploy/chart

# 2. Render each environment values overlay and validate against strict Kubernetes v1.38.0 schemas
helm template shop deploy/chart -f deploy/values-prod.yaml \
  | kubeconform -strict -kubernetes-version 1.38.0 -summary

# 3. Run kube-linter with the 18 checks enabled in decisions.yaml
helm template shop deploy/chart -f deploy/values-prod.yaml \
  | kube-linter lint --config kube-linter.yaml -
```

Copy [kube-linter.yaml](kube-linter.yaml) into your repository first: it turns on exactly the 18 checks that are on in [decisions.yaml](decisions.yaml), with `doNotAutoAddDefaults: true`, and the kit's tests keep the two equal.

### Helm drain budget & safety test template

Copy [templates/helm_drain_test.go.tmpl](templates/helm_drain_test.go.tmpl) into your chart folder (for example `deploy/chart/helm_drain_test.go`) and run `go test ./...`. It validates `values.yaml` and every `values-*.yaml` environment override merged on top to enforce:

- **Graceful shutdown / drain budget:** `terminationGracePeriodSeconds >= lifecycle.preStopSleepSeconds + shutdown.drainTimeoutSeconds + 5s` so endpoint removal and in-flight request draining complete before `SIGKILL`.
- **No dangerous values:** refuses `hostNetwork`, `hostPID`, `hostIPC`, `privileged`, `allowPrivilegeEscalation`, `insecureSkipVerify`, `runAsUser: 0`, `runAsNonRoot: false`, `readOnlyRootFilesystem: false`, `:latest` image tags, and forbidden custom keys (`dockerSocket`, `disableAuth`).

## What is decided

| Layer | Tool | What it catches |
| --- | --- | --- |
| Render | Helm `v4.3.3` | `helm template` renders each chart per environment values file and fails on template errors. |
| Chart lint | `helm lint --strict` | Invalid `Chart.yaml`, non-SemVer versions, missing vendored dependencies in `charts/`, and invalid object names. |
| Schemas | `kubeconform` `v0.8.0` | Every manifest and rendered object against strict Kubernetes `v1.38.0` schemas (and repo CRDs): misspelt or unknown fields, wrong types, removed API versions. |
| Policy lint | `kube-linter` `v0.8.3` | The 18 checks turned on in [decisions.yaml](decisions.yaml) with `doNotAutoAddDefaults: true`. |
| Pod Security | `k8s.io/pod-security-admission` `v0.37.4` | The `restricted` Pod Security Standard evaluated by the API server's own admission code. |
| Kit checks | this package | Inline suppressions, Services targeting pods without readiness probes, unstated `automountServiceAccountToken`, missing strict `values.schema.json`, dependency version ranges, and duplicate objects. Committed Secrets are caught by `gitleaks`. |

Every check is decided in [decisions.yaml](decisions.yaml): all 63 `kube-linter` checks, all 19 Pod Security checks, and 7 kit checks, each on or off with a reason. `go test ./kits/kubernetes/...` fails whenever `kube-linter` or `k8s.io/pod-security-admission` gains or drops a check.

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
| `hostNamespaces`, `hostPorts`, `privileged`, `restrictedVolumes`, `runAsUser`, `windowsHostProcess` | Node exporters and log shippers intentionally read the host. | Finding notes the node-agent exception case. |
| `no-read-only-root-fs` | `ingress-nginx` writes runtime config. | Finding recommends mounting an `emptyDir` for writable paths. |
| `runAsNonRoot` | Images with a root default user fail to start. | Finding asks to set `runAsUser` as well. |
| `capabilities_restricted` | Servers binding port 80 need `NET_BIND_SERVICE`. | Finding notes adding `NET_BIND_SERVICE` back when required. |
| `latest-tag` | Demo manifests tagged at deploy time. | Finding notes the deploy-time tagging exception. |
| `duplicate-object` | Multi-cloud examples kept in one folder. | Finding recommends separating alternatives into distinct folders. |
| `kubeconform`, no schema | `ServiceMonitor` whose CRD another chart installs. | Finding notes documenting the external CRD schema. |

## Limits

- Pod templates inside custom resources (such as an Argo Rollout) are validated by their CRD schema alone, not by Pod Security or `kube-linter`.
- Images are not required to be pinned by digest: application images are commonly tagged at deploy time (only 16 of 171 surveyed repositories pin images by digest).
- Liveness probes are not required: Kubernetes docs warn they should be used with caution because a misconfigured probe restarts healthy containers.
- `yannh/kubernetes-json-schema` has no schema for `CustomResourceDefinition` itself ([yannh/kubernetes-json-schema#39](https://github.com/yannh/kubernetes-json-schema/issues/39)): CRDs are read for their custom resource schemas and not schema-validated themselves.
- `helm dependency update` needs network access: vendor dependencies into `charts/` for offline rendering.

## Upgrading a pin

1. Update the version in [decisions.yaml](decisions.yaml) (and the commit/folder of [yannh/kubernetes-json-schema](https://github.com/yannh/kubernetes-json-schema) for schemas).
2. Install the pinned `kube-linter`, then run `go run ./cmd/refresh` inside `kits/kubernetes/` to regenerate [testdata/kube-linter-checks.json](testdata/kube-linter-checks.json) and the schema archive reproducibly.
3. Run `go test ./kits/kubernetes/...`: any added or removed check fails until decided. For Pod Security, bump `k8s.io/pod-security-admission` in root `go.mod`.
4. Update the pins in [tools/tools.tsv](../../tools/tools.tsv).
