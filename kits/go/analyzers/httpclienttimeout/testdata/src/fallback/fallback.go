// Package fallback sends each request with the caller's context.
package fallback

import (
	"context"
	"net/http"
)

type api struct{ http *http.Client }

func (a *api) client() *http.Client {
	if a.http == nil {
		return &http.Client{}
	}

	return a.http
}

func fresh() *http.Client {
	return &http.Client{} // want "http.Client literal has no Timeout"
}

func (a *api) get(ctx context.Context, url string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}

	return a.client().Do(req)
}
