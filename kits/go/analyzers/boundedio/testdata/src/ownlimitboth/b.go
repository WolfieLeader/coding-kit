package ownlimitboth

import "net/http"

func handler() http.Handler { return http.MaxBytesHandler(http.HandlerFunc(route), 1<<20) }
