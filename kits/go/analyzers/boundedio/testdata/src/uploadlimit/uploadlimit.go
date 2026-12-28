// Package uploadlimit has its limit in front of the handler.
package uploadlimit

import "net/http"

func server() http.Handler { return http.MaxBytesHandler(http.HandlerFunc(upload), 1<<20) }

func upload(w http.ResponseWriter, r *http.Request) { _, _, _ = r.FormFile("photo") }
