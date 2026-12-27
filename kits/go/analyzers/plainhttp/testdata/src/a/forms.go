package a

import "net/http"

// The names of services in a cluster.
func cluster() {
	_, _ = http.Get("http://billing.default.svc:8080/")
	_, _ = http.Get("http://billing.default.svc.cluster.local/")
}

// The dot at the end of a full name changes nothing about where it leads.
func rooted() {
	_, _ = http.Get("http://localhost.:8080/")
	_, _ = http.Get("http://billing.default.svc.cluster.local./")
	_, _ = http.Get("http://api.example.com./") // want `api\.example\.com`
}

// An IPv4 address in the form of IPv6 is that address.
func mapped() {
	_, _ = http.Get("http://[::ffff:0.0.0.0]:8080/")
	_, _ = http.Get("http://[::ffff:127.0.0.1]:8080/")
	_, _ = http.Get("http://[::ffff:10.0.0.1]:8080/")
	_, _ = http.Get("http://[::ffff:169.254.169.254]/")
	_, _ = http.Get("http://[::ffff:100.64.0.1]/")
	_, _ = http.Get("http://[::ffff:8.8.8.8]/") // want `8\.8\.8\.8`
}
