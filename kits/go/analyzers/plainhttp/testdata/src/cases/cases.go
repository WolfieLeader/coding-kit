// Package cases holds forms that a first version of the rule missed, or reported though they are right.
package cases

import (
	"context"
	"fmt"
	"net/http"

	"github.com/coder/websocket"
)

const apiBase = "http://api.partner.com"

var apiVar = "http://api.partner.com"

func basic() { http.Get("http://api.partner.com/x") } // want `everyone between here and api\.partner\.com can `

func constConcat() { http.Get(apiBase + "/x") } // want `everyone between here and api\.partner\.com can `

func constSprintf(id string) { http.Get(fmt.Sprintf("%s/users/%s", apiBase, id)) } // want `everyone between here and api\.partner\.com can `

func packageVar() { http.Get(apiVar + "/x") } // want `everyone between here and api\.partner\.com can `

func localVar(c *http.Client) { u := "http://api.partner.com/x"; c.Get(u) } // want `everyone between here and api\.partner\.com can `

func ws(ctx context.Context) { websocket.Dial(ctx, "ws://feed.partner.com/s", nil) } // want `everyone between here and feed\.partner\.com can`

func subdomainFmt(t string) { http.Get(fmt.Sprintf("http://%s.partner.com/x", t)) } // want `everyone between here and \*\.partner\.com can re`

func publicIpv6() { http.Get("http://[2606:4700:4700::1111]/x") } // want `everyone between here and \[2606:4700:4700::111`

func publicIpv4() { http.Get("http://8.8.8.8/x") } // want `everyone between here and 8\.8\.8\.8 can read and`

func plusEqual(id string) { u := "http://api.partner.com/x"; u += "?id=" + id; http.Get(u) } // want `everyone between here and api\.partner\.com can `

func k8sName() { http.Get("http://prometheus.monitoring:9090/api") }

func consul() { http.Get("http://vault.service.consul:8200/v1") }

func svc() { http.Get("http://billing.pay.svc.cluster.local:80/") }

func docker() { http.Get("http://host.docker.internal:80/") }

func cgnat() { http.Get("http://100.100.100.200/latest/meta-data/") }

func host172() { http.Get("http://172.20.0.3/") }
