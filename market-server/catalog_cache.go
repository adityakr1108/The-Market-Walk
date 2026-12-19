package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

const catalogRevisionKey = "market-walk:public:v1:catalog:revision"

func configuredCatalogNotifier() func(context.Context) {
	endpoint := strings.TrimSpace(os.Getenv("UPSTASH_REDIS_REST_URL"))
	token := strings.TrimSpace(os.Getenv("UPSTASH_REDIS_REST_TOKEN"))
	if endpoint == "" && token == "" {
		return nil
	}
	parsed, err := url.Parse(endpoint)
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" || parsed.User != nil ||
		(parsed.Path != "" && parsed.Path != "/") || parsed.ForceQuery || parsed.RawQuery != "" ||
		parsed.Fragment != "" || token == "" {
		log.Print("Catalog change notifications require a Redis REST HTTPS origin and token.")
		return nil
	}

	client := &http.Client{
		Timeout:       time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	return func(ctx context.Context) {
		// Publish after the database commits, even if the original client has disconnected.
		body := strings.NewReader(`["INCR","` + catalogRevisionKey + `"]`)
		request, err := http.NewRequestWithContext(context.WithoutCancel(ctx), http.MethodPost, endpoint, body)
		if err != nil {
			log.Print("Could not create the catalog change notification.")
			return
		}
		request.Header.Set("Authorization", "Bearer "+token)
		request.Header.Set("Content-Type", "application/json")
		response, err := client.Do(request)
		if err != nil {
			log.Print("Could not publish the catalog change notification.")
			return
		}
		defer response.Body.Close()

		var result struct {
			Result *int64 `json:"result"`
		}
		if response.StatusCode != http.StatusOK || json.NewDecoder(response.Body).Decode(&result) != nil || result.Result == nil {
			log.Printf("Catalog change notification failed (Redis HTTP %d).", response.StatusCode)
		}
	}
}

func (a app) catalogChanged(ctx context.Context) {
	if a.notifyCatalog != nil {
		a.notifyCatalog(ctx)
	}
}
