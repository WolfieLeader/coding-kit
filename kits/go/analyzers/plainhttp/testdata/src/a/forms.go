package a

import "net/http"

// The names of services in a cluster.
func cluster() {
	_, _ = http.Get("http://billing.default.svc:8080/")
	_, _ = http.Get("http://billing.default.svc.cluster.local/")
}
