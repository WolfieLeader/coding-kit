package a

import (
	"net/http"
	"time"
)

func bad() {
	_ = &http.Client{}           // want "http.Client literal has no Timeout"
	_ = http.Client{}            // want "http.Client literal has no Timeout"
	_ = &http.Client{Timeout: 0} // want "http.Client sets Timeout: 0"
	_ = new(http.Client)         // want `new\(http\.Client\) has no Timeout`

	var c http.Client // want "zero-value http.Client c has no Timeout"
	_ = c
}

func good() {
	_ = &http.Client{Timeout: 10 * time.Second}
	_ = &http.Client{Transport: &http.Transport{ResponseHeaderTimeout: 5 * time.Second}}

	var c http.Client
	c.Timeout = 5 * time.Second
	_ = c

	c2 := new(http.Client)
	c2.Timeout = 3 * time.Second
	_ = c2

	c3 := &http.Client{}
	c3.Timeout = time.Second
	_ = c3
}
