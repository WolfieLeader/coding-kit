package kubernetes

import (
	"encoding/json/v2"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"

	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/pod-security-admission/api"
	"k8s.io/pod-security-admission/policy"
)

// podTemplatePath is where each kind that makes pods keeps its pod template:
// the pod's metadata is the path's metadata, its spec the path's spec.
var podTemplatePath = map[string][]string{
	"Pod":                   nil,
	"PodTemplate":           {"template"},
	"Deployment":            {"spec", "template"},
	"StatefulSet":           {"spec", "template"},
	"DaemonSet":             {"spec", "template"},
	"ReplicaSet":            {"spec", "template"},
	"ReplicationController": {"spec", "template"},
	"Job":                   {"spec", "template"},
	"CronJob":               {"spec", "jobTemplate", "spec", "template"},
}

// pod is the pod an object makes.
type pod struct {
	meta metav1.ObjectMeta
	spec corev1.PodSpec
}

// makesPods reports whether an object is of a kind that makes pods, of the
// core group or apps or batch.
func makesPods(o *object) bool {
	_, makes := podTemplatePath[o.kind]

	return makes && slices.Contains([]string{"", "apps", "batch"}, o.group())
}

// podOf reads the pod template of an object that makes pods.
func podOf(o *object) (*pod, error) {
	at := podTemplatePath[o.kind]

	template, _ := lookup(o.data, at...).(map[string]any)
	if at == nil {
		template = o.data
	}

	var p pod

	for into, key := range map[any]string{&p.meta: "metadata", &p.spec: "spec"} {
		data, err := json.Marshal(template[key])
		if err != nil {
			return nil, err
		}

		if err = json.Unmarshal(data, into); err != nil {
			return nil, fmt.Errorf("%s: read the pod %s of %s: %w", o.path, key, o.id(), err)
		}
	}

	return &p, nil
}

// podSecurityVersion is the Pod Security Standards version of the pinned
// Kubernetes release: its major and minor.
func podSecurityVersion(release string) (api.Version, error) {
	major, minor, _ := strings.Cut(strings.TrimPrefix(release, "v"), ".")
	minor, _, _ = strings.Cut(minor, ".")

	return api.ParseVersion("v" + major + "." + minor)
}

// podSecurityChecks returns the checks the restricted level runs at the
// version, by their ID, as the API server's admission runs them: each
// check's newest revision for the version, less the baseline checks a
// restricted one overrides (k8s.io/pod-security-admission/policy/registry.go).
func podSecurityChecks(version api.Version) map[string]policy.CheckPodFn {
	checks := map[string]policy.CheckPodFn{}

	var overridden []policy.CheckID

	for _, check := range policy.DefaultChecks() {
		var chosen *policy.VersionedCheck

		for i := range check.Versions {
			if !version.Older(check.Versions[i].MinimumVersion) {
				chosen = &check.Versions[i]
			}
		}

		if chosen == nil {
			continue
		}

		checks[string(check.ID)] = chosen.CheckPod
		overridden = append(overridden, chosen.OverrideCheckIDs...)
	}

	for _, id := range overridden {
		delete(checks, string(id))
	}

	return checks
}

// podSecurity reports what the restricted Pod Security Standard forbids in
// the pod an object makes.
func podSecurity(o *object, p *pod, checks map[string]policy.CheckPodFn, on []string) []Finding {
	var found []Finding

	for _, id := range on {
		check := checks[id]
		if check == nil {
			continue
		}

		if result := check(&p.meta, &p.spec); !result.Allowed {
			found = append(found, o.finding(podSecurityPrefix+id, result.ForbiddenReason+": "+result.ForbiddenDetail))
		}
	}

	return found
}

// serviceReadiness reports a container that a Service of its unit sends
// traffic to and that has no readiness probe: without one the pod is ready
// as soon as its containers start, before the server listens.
func serviceReadiness(objects []*object, pods map[*object]*pod) []Finding {
	var found []Finding

	for _, service := range objects {
		if service.kind != "Service" || service.group() != "" {
			continue
		}

		// A Service that publishes pods before they are ready, such as the
		// headless Service of a StatefulSet's peers, does not wait for one.
		if publish, _ := lookup(service.data, "spec", "publishNotReadyAddresses").(bool); publish {
			continue
		}

		selector, _ := lookup(service.data, "spec", "selector").(map[string]any)
		if len(selector) == 0 {
			continue
		}

		for _, workload := range objects {
			if p := pods[workload]; p != nil && workload.unit == service.unit && workload.namespace == service.namespace && selects(selector, p.meta.Labels) {
				found = append(found, unready(service, workload, p)...)
			}
		}
	}

	return found
}

// unready reports each container of a pod the Service selects that serves
// one of its ports and has no readiness probe.
func unready(service, workload *object, p *pod) []Finding {
	var found []Finding

	ports, _ := lookup(service.data, "spec", "ports").([]any)

	for _, c := range p.spec.Containers {
		if c.ReadinessProbe != nil {
			continue
		}

		if port := servedPort(ports, c); port != "" {
			found = append(found, workload.finding("service-readiness-probe", fmt.Sprintf(
				"container %q receives the traffic of Service %s on port %s and has no readinessProbe: add one that succeeds once the container serves",
				c.Name, service.name, port)))
		}
	}

	return found
}

// selects reports whether a Service's selector matches a pod's labels.
func selects(selector map[string]any, labels map[string]string) bool {
	for key, value := range selector {
		if label, has := labels[key]; !has || fmt.Sprint(value) != label {
			return false
		}
	}

	return true
}

// servedPort returns the first port of a Service whose target the container
// declares, by number or by name, or "".
func servedPort(ports []any, c corev1.Container) string {
	for _, entry := range ports {
		port, _ := entry.(map[string]any)

		target := port["targetPort"]
		if target == nil {
			target = port["port"]
		}

		for _, declared := range c.Ports {
			if fmt.Sprint(target) == strconv.Itoa(int(declared.ContainerPort)) || declared.Name != "" && fmt.Sprint(target) == declared.Name {
				return fmt.Sprint(target)
			}
		}
	}

	return ""
}

// serviceAccountToken reports a pod that leaves the mount of its service
// account token to the default, which mounts it: the pod or its service
// account in the same unit must say whether the pod gets one.
func serviceAccountToken(objects []*object, pods map[*object]*pod) []Finding {
	var found []Finding

	for _, workload := range objects {
		p := pods[workload]
		if p == nil || p.spec.AutomountServiceAccountToken != nil {
			continue
		}

		//nolint:staticcheck // The API server still runs the pod as serviceAccount when serviceAccountName is empty.
		account := cmpOr(p.spec.ServiceAccountName, p.spec.DeprecatedServiceAccount, "default")
		decided := slices.ContainsFunc(objects, func(o *object) bool {
			_, set := lookup(o.data, "automountServiceAccountToken").(bool)

			return set && o.kind == "ServiceAccount" && o.unit == workload.unit && o.namespace == workload.namespace && o.name == account
		})

		if !decided {
			found = append(found, workload.finding("service-account-token", fmt.Sprintf(
				"the pod gets a token of service account %s because nothing says otherwise: set automountServiceAccountToken: false on the pod, "+
					"or true when it calls the Kubernetes API", account)))
		}
	}

	return found
}

func cmpOr(values ...string) string {
	for _, v := range values {
		if v != "" {
			return v
		}
	}

	return ""
}

// duplicates reports a second object of the same group, kind, namespace and
// name in one unit: applying both keeps one.
func duplicates(objects []*object) []Finding {
	var found []Finding

	first := map[string]*object{}

	for _, o := range objects {
		key := strings.Join([]string{o.unit, o.render, o.group(), o.kind, o.namespace, o.name}, "\x00")
		if prior, seen := first[key]; seen {
			at := prior.path
			if prior.line > 0 {
				at += ":" + strconv.Itoa(prior.line)
			}

			found = append(found, o.finding("duplicate-object", "an object of the same kind, namespace and name is at "+at+": applying both keeps one; rename or remove one"))

			continue
		}

		first[key] = o
	}

	return found
}

// suppressions are the inline ways of the Kubernetes linters to hide a
// finding (atlases/kubernetes/tools.md). They are refused wherever they
// stand: a manifest, a template, a values file.
var suppressions = regexp.MustCompile(`(?i)` + strings.Join([]string{
	`ignore-check\.kube-linter\.io/`,           // kube-linter pkg/ignore/ignore.go:9-12
	`kube-linter\.io/ignore-all`,               // kube-linter pkg/ignore/ignore.go:9-12
	`kube-score/ignore`,                        // kube-score scorecard/scorecard.go:12
	`polaris\.fairwinds\.com/[a-z0-9-]*exempt`, // Polaris pkg/validator/schema.go:154-166
	`kubescape\.io/skip-controls`,              // Kubescape processorhandlerutils.go:231
	`(checkov|bridgecrew|cortex)\.io/skip`,     // Checkov kubernetes_utils.py:27
	`#.*\b(checkov|bridgecrew|cortex):skip=`,   // Checkov common/comment/enum.py:3
	`#.*\b(trivy|tfsec):ignore:`,               // Trivy pkg/iac/ignore/parse.go:75-84
}, "|"))

// suppressed reports each line of a file that holds an inline suppression.
func suppressed(path string, data []byte) []Finding {
	var found []Finding

	for i, line := range strings.Split(string(data), "\n") {
		if match := suppressions.FindString(line); match != "" {
			found = append(found, Finding{Path: path, Line: i + 1, Check: "suppression", Message: fmt.Sprintf(
				"%q hides a finding where no reviewer looks: remove it, fix the cause, or write an exception with its reason under kubernetes: exceptions: in agentic-kit.yaml",
				match)})
		}
	}

	return found
}

// exactVersion is a SemVer 2 version, with an optional leading v as Helm
// takes it.
var exactVersion = regexp.MustCompile(`^v?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$`)
