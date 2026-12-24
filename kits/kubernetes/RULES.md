# Kubernetes rules

Each check of the kit's own, in [`kubernetes_test.go`](templates/kubernetes_test.go.tmpl): why it's there, what it reports, and what to write instead. [Pod Security and the other tools' rules](#rules-of-other-tools) are at the end.

`go test ./kits/kubernetes/` runs every example. Each shows only the lines that matter, and leaves out the `securityContext` that Pod Security asks for.

## service-readiness-probe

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

## service-account-token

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

## duplicate-object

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

## Rules of other tools

| Tool | On or off, and why | What each rule means |
| --- | --- | --- |
| Pod Security | [`pod-security`](decisions.yaml) | [Pod Security Standards, restricted](https://kubernetes.io/docs/concepts/security/pod-security-standards/#restricted) |
| kube-linter | [`kube-linter-checks`](decisions.yaml) | [kube-linter's checks](https://github.com/stackrox/kube-linter/blob/v0.8.3/docs/generated/checks.md) |
