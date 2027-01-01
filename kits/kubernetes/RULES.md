# Kubernetes rules

Each check of the kit's own, in [`kubernetes_test.go`](templates/kubernetes_test.go.tmpl): why it's there, what it reports, and what to write instead. [Pod Security and the other tools' rules](#rules-of-other-tools) are at the end.

`go test ./kits/kubernetes/` runs every example. Each shows only the lines that matter, and leaves out the `securityContext` that Pod Security asks for.

## service-readiness-probe

**Severity:** 🟡 Medium

Without a readiness probe, a pod gets requests as soon as its process starts. Each deploy then fails the requests that come before the server listens.

❌ Traffic comes before the app is ready:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: api
spec:
  selector: { app: api }
  ports: [{ port: 80, targetPort: 8080 }]
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  selector: { matchLabels: { app: api } }
  template:
    metadata: { labels: { app: api } }
    spec:
      automountServiceAccountToken: false
      containers:
        - name: api
          image: ghcr.io/acme/api:1.4.0
          ports: [{ containerPort: 8080 }]
```

❌ A port that the container doesn't list gets the traffic too:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: api
spec:
  selector: { app: api }
  ports: [{ port: 80, targetPort: 8080 }]
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  selector: { matchLabels: { app: api } }
  template:
    metadata: { labels: { app: api } }
    spec:
      automountServiceAccountToken: false
      containers:
        - name: api
          image: ghcr.io/acme/api:1.4.0
```

✅ Kubernetes waits for the first good answer:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: api
spec:
  selector: { app: api }
  ports: [{ port: 80, targetPort: 8080 }]
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  selector: { matchLabels: { app: api } }
  template:
    metadata: { labels: { app: api } }
    spec:
      automountServiceAccountToken: false
      containers:
        - name: api
          image: ghcr.io/acme/api:1.4.0
          ports: [{ containerPort: 8080 }]
          readinessProbe:
            httpGet: { path: /ready, port: 8080 }
```

## probe-port

**Severity:** 🟠 High

The kubelet looks up the name of a probe's port in the `ports` of the same container. When it isn't there, the kubelet drops the result: a liveness probe then never restarts a container that hangs, and a readiness or startup probe never lets a pod get ready. The API server and every schema take the misspelt name.

❌ The liveness probe never runs, and nothing says so but an event:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: worker
spec:
  automountServiceAccountToken: false
  containers:
    - name: worker
      image: ghcr.io/acme/worker:1.4.0
      ports: [{ name: http, containerPort: 8080 }]
      livenessProbe:
        httpGet: { path: /health, port: htpp }
```

✅ The name is in `ports`:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: worker
spec:
  automountServiceAccountToken: false
  containers:
    - name: worker
      image: ghcr.io/acme/worker:1.4.0
      ports: [{ name: http, containerPort: 8080 }]
      livenessProbe:
        httpGet: { path: /health, port: http }
```

A number always passes, because a container also listens on ports that it doesn't list: NGINX's ingress controller, CoreDNS and most operators serve their health there. So try a number before you ship it. A wrong one in a liveness probe restarts a healthy container in a loop.

## autoscaled-replicas

**Severity:** 🟠 High

`spec.replicas` and an autoscaler both set the number of pods. Each `kubectl apply`, `helm upgrade` or sync sets it back to the number in the file. At peak load, a deploy then takes 40 pods down to 2, and the 2 get all the traffic. The [Kubernetes docs](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/#migrating-deployments-and-statefulsets-to-horizontal-autoscaling) recommend to remove the field. The check reads a `HorizontalPodAutoscaler` and KEDA's `ScaledObject`.

`replicas: 0` passes beside a `HorizontalPodAutoscaler` whose `minReplicas` is higher, because that [pauses the autoscaler](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/#implicit-maintenance-mode-deactivation). It is reported beside a `ScaledObject`: KEDA [scales it up to its `minReplicaCount`](https://github.com/kedacore/keda/blob/v2.21.2/pkg/scaling/executor/scale_scaledobjects.go) again.

❌ Every deploy goes back to 2 pods:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 2
  selector: { matchLabels: { app: api } }
  template:
    metadata: { labels: { app: api } }
    spec:
      automountServiceAccountToken: false
      containers: [{ name: api, image: "ghcr.io/acme/api:1.4.0" }]
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: api
spec:
  scaleTargetRef: { apiVersion: apps/v1, kind: Deployment, name: api }
  minReplicas: 4
  maxReplicas: 40
```

❌ KEDA makes such an autoscaler, for a `Deployment` unless it says another kind:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: worker
spec:
  replicas: 1
  selector: { matchLabels: { app: worker } }
  template:
    metadata: { labels: { app: worker } }
    spec:
      automountServiceAccountToken: false
      containers: [{ name: worker, image: "ghcr.io/acme/worker:1.4.0" }]
---
apiVersion: keda.sh/v1alpha1
kind: ScaledObject
metadata:
  name: worker
spec:
  scaleTargetRef: { name: worker }
  triggers: [{ type: cpu, metricType: Utilization, metadata: { value: "70" } }]
```

✅ Only the autoscaler sets it. In a chart, write `replicas` only when autoscaling is off:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  selector: { matchLabels: { app: api } }
  template:
    metadata: { labels: { app: api } }
    spec:
      automountServiceAccountToken: false
      containers: [{ name: api, image: "ghcr.io/acme/api:1.4.0" }]
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: api
spec:
  scaleTargetRef: { apiVersion: apps/v1, kind: Deployment, name: api }
  minReplicas: 4
  maxReplicas: 40
```

⚠️ **The first apply without the field goes to 1 pod**, the default, until the autoscaler adds them back. To keep them on a live Deployment, first take `spec.replicas` out of what `kubectl apply` remembers: run `kubectl apply edit-last-applied deployment/api`, remove the line and save. Then remove it from the file. With Helm, or at any other time, do it when the load is low.

## service-account-token

**Severity:** 🟠 High

Every pod gets a token for the cluster's API unless you say no. Whoever breaks into the pod gets it too, and most apps never use it.

❌ Nobody decided:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: api
spec:
  containers:
    - name: api
      image: ghcr.io/acme/api:1.4.0
```

✅ Say no. Write `true` when the app calls the Kubernetes API:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: api
spec:
  automountServiceAccountToken: false
  containers:
    - name: api
      image: ghcr.io/acme/api:1.4.0
```

## values-schema

**Severity:** 🟡 Medium

Helm takes any key in a values file. A misspelled one does nothing, and says nothing.

❌ `replicaCount` in production is dropped, and one pod runs:

```yaml
# Chart.yaml
apiVersion: v2
name: api
version: 1.0.0
# values.yaml
replicas: 1
```

✅ List the values, and refuse the rest:

```yaml
# Chart.yaml
apiVersion: v2
name: api
version: 1.0.0
# values.yaml
replicas: 1
# values.schema.json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "additionalProperties": false,
  "properties": { "replicas": { "type": "integer", "minimum": 1 } }
}
```

## chart-dependency-version

**Severity:** 🟡 Medium

A range gets another release when someone builds the lock again, and nobody reviewed that release.

❌ Any 21.2:

```yaml
# Chart.yaml
apiVersion: v2
name: api
version: 1.0.0
dependencies:
  - name: redis
    version: ~21.2.0
    repository: oci://registry.example.com/charts
```

✅ One release:

```yaml
# Chart.yaml
apiVersion: v2
name: api
version: 1.0.0
dependencies:
  - name: redis
    version: 21.2.6
    repository: oci://registry.example.com/charts
```

❌ Argo CD takes each new 9.x by itself. An `ApplicationSet`, and a Flux `HelmRelease` or `HelmChart` with a range or with no `version`, do too:

```yaml
# app.yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: valkey
  namespace: argocd
spec:
  project: shop
  source:
    repoURL: https://charts.example.com
    chart: valkey
    targetRevision: 9.x
  destination:
    server: https://kubernetes.default.svc
    namespace: shop
```

✅ One release of the chart, and the project's own chart at the branch that is deployed:

```yaml
# app.yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: shop
  namespace: argocd
spec:
  project: shop
  sources:
    - repoURL: https://charts.example.com
      chart: valkey
      targetRevision: 9.0.0
    - repoURL: https://example.com/shop.git
      path: deploy/chart
      targetRevision: main
  destination:
    server: https://kubernetes.default.svc
    namespace: shop
```

## outside-values

**Severity:** 🟠 High

A values file beside the chart, such as `envs/prod.yaml`, is what production runs. No check here renders it, so `replicas: 0` or an image with no tag passes. The check knows such a file by its keys: they are keys of the chart's own `values.yaml`, or `global`. One key alone counts where the path says `values`, `envs` or an environment, so `config/image.yaml` passes. A file in the folder of another chart, one with a `Chart.yaml`, is that chart's, and passes. In `prod.yaml` half of the keys are enough, since a misspelt key is one that Helm drops without a word.

❌ `envs/prod.yaml` reaches the cluster unread:

```yaml
# shop/Chart.yaml
apiVersion: v2
name: shop
version: 1.0.0
# shop/values.yaml
image: registry.example.com/shop:1.0.0
# shop/values.schema.json
{"additionalProperties": false, "properties": {"image": {"type": "string"}}}
# envs/prod.yaml
image: registry.example.com/shop
```

✅ Beside `values.yaml` it's rendered and checked. When it has to stay outside, list it in `valuesFiles` at the top of the test:

```yaml
# shop/Chart.yaml
apiVersion: v2
name: shop
version: 1.0.0
# shop/values.yaml
image: registry.example.com/shop:1.0.0
# shop/values.schema.json
{"additionalProperties": false, "properties": {"image": {"type": "string"}}}
# shop/values-prod.yaml
image: registry.example.com/shop:1.0.1
```

## duplicate-object

**Severity:** 🟡 Medium

With two objects of the same kind and name, the last one wins, and the first is gone with no error.

❌ `LOG_LEVEL` never arrives:

```yaml
# logging.yaml
apiVersion: v1
kind: ConfigMap
metadata: { name: api }
data: { LOG_LEVEL: info }
# limits.yaml
apiVersion: v1
kind: ConfigMap
metadata: { name: api }
data: { MAX_UPLOAD_MB: "20" }
```

✅ A name for each:

```yaml
# logging.yaml
apiVersion: v1
kind: ConfigMap
metadata: { name: api-logging }
data: { LOG_LEVEL: info }
# limits.yaml
apiVersion: v1
kind: ConfigMap
metadata: { name: api-limits }
data: { MAX_UPLOAD_MB: "20" }
```

## suppression

**Severity:** 🟠 High

A comment or an annotation hides a report from everyone who reads the file later. A check that is wrong for you goes off in your copy of the test or of `kube-linter.yaml`, with the reason.

❌ Nobody knows why this one is fine:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: api
  annotations:
    ignore-check.kube-linter.io/latest-tag: "it's fine"
spec:
  automountServiceAccountToken: false
  containers:
    - name: api
      image: ghcr.io/acme/api:latest
```

✅ Do what the check asks:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: api
spec:
  automountServiceAccountToken: false
  containers:
    - name: api
      image: ghcr.io/acme/api:1.4.0
```

## anonymous-binding

**Severity:** 🔴 Critical

Binding a role to `system:unauthenticated` or `system:anonymous` grants those permissions to callers that have not authenticated.

❌ Any unauthenticated caller gets access:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: orders
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: orders
subjects:
  - kind: Group
    name: system:unauthenticated
```

❌ The anonymous user is unauthenticated too:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata:
  name: api
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: ClusterRole
  name: api
subjects:
  - kind: User
    name: system:anonymous
```

✅ Bind an authenticated ServiceAccount, User or Group:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: orders
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: orders
subjects:
  - kind: ServiceAccount
    name: api
    namespace: orders
```

## namespace-cluster-admin

**Severity:** 🔴 Critical

`kube-linter`'s `cluster-admin-role-binding` checks only `ClusterRoleBinding`. Binding `cluster-admin` in a `RoleBinding` still grants full control of the namespace, including its Secrets and RBAC.

❌ Full admin rights over the namespace:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: admin
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: ClusterRole
  name: cluster-admin
subjects:
  - kind: ServiceAccount
    name: api
    namespace: orders
```

✅ Bind a Role with only the permissions the workload needs:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: orders
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: orders
subjects:
  - kind: ServiceAccount
    name: api
    namespace: orders
```

## privileged-namespace

**Severity:** 🔴 Critical

Setting `pod-security.kubernetes.io/enforce: privileged` on a Namespace turns off Pod Security enforcement there: no pod is rejected. The `warn` and `audit` labels still apply, but they only report. A namespace of node agents that read the host on purpose is the exception: turn the check off and say why.

❌ Pod Security enforcement is turned off:

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: orders
  labels:
    pod-security.kubernetes.io/enforce: privileged
```

✅ Enforce `restricted` or `baseline`:

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: orders
  labels:
    pod-security.kubernetes.io/enforce: restricted
```

## rbac-escalation

**Severity:** 🔴 Critical

The `bind`, `escalate` and `impersonate` verbs let a subject bypass Kubernetes RBAC privilege-escalation checks or act as another identity. `bind` and `escalate` count only where `apiGroups` has `rbac.authorization.k8s.io` or `*`, because another API can use the same words. A controller that needs one is the exception: limit the rule to named objects with `resourceNames`, turn the check off and say why. `kube-linter`'s custom check flags bindings to these roles, and this check also catches unbound `Role` and `ClusterRole` objects.

❌ `escalate` lets a subject grant permissions it does not hold:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: api
rules:
  - apiGroups: [rbac.authorization.k8s.io]
    resources: [clusterroles]
    verbs: [escalate]
```

❌ `impersonate` lets a subject act as another user or group:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: api
rules:
  - apiGroups: [""]
    resources: [users]
    verbs: [impersonate]
```

✅ Grant only read or scoped resource verbs:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: orders
rules:
  - apiGroups: [""]
    resources: [configmaps]
    verbs: [get, list]
```

## nodes-proxy

**Severity:** 🔴 Critical

Access to the `nodes/proxy` subresource reaches the kubelet API directly, bypassing pod exec authorization and admission controls. `*/proxy` includes it, and `services/proxy` does not. `kube-linter`'s custom check flags bindings to these roles, and this check also catches unbound `Role` and `ClusterRole` objects.

❌ Direct access to the kubelet proxy:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: api
rules:
  - apiGroups: [""]
    resources: [nodes/proxy]
    verbs: [get]
```

✅ Grant only the specific read-only node subresources needed:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: api
rules:
  - apiGroups: [""]
    resources: [nodes, nodes/metrics]
    verbs: [get]
```

## Rules of other tools

| Tool | On or off, and why | What each rule means |
| --- | --- | --- |
| Pod Security | [`pod-security`](decisions.yaml) | [Pod Security Standards, restricted](https://kubernetes.io/docs/concepts/security/pod-security-standards/#restricted) |
| kube-linter | [`kube-linter-checks`](decisions.yaml) | [kube-linter's checks](https://github.com/stackrox/kube-linter/blob/v0.8.3/docs/generated/checks.md) |
