package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

const catalogRevisionKey = "market-walk:public:v1:catalog:revision"

type redisREST struct {
	endpoint string
	token    string
	client   *http.Client
}

func configuredRedis() *redisREST {
	endpoint := strings.TrimSpace(os.Getenv("UPSTASH_REDIS_REST_URL"))
	token := strings.TrimSpace(os.Getenv("UPSTASH_REDIS_REST_TOKEN"))
	if endpoint == "" && token == "" {
		return nil
	}
	parsed, err := url.Parse(endpoint)
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" || parsed.User != nil ||
		(parsed.Path != "" && parsed.Path != "/") || parsed.ForceQuery || parsed.RawQuery != "" ||
		parsed.Fragment != "" || token == "" {
		log.Print("Redis requires an HTTPS REST origin and token.")
		return nil
	}
	return &redisREST{endpoint: endpoint, token: token, client: &http.Client{
		Timeout:       time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

func (cache *redisREST) command(ctx context.Context, result any, args ...any) error {
	body, err := json.Marshal(args)
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, cache.endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+cache.token)
	request.Header.Set("Content-Type", "application/json")
	response, err := cache.client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return errors.New("Redis request failed")
	}

	var reply struct {
		Result json.RawMessage
		Error  string
	}
	if err := json.NewDecoder(response.Body).Decode(&reply); err != nil {
		return err
	}
	if reply.Error != "" || len(reply.Result) == 0 {
		return errors.New("Redis rejected the command")
	}
	return json.Unmarshal(reply.Result, result)
}

func (a app) catalogChanged(ctx context.Context) {
	if a.redis != nil {
		var revision *int64
		if err := a.redis.command(context.WithoutCancel(ctx), &revision, "INCR", catalogRevisionKey); err != nil || revision == nil {
			log.Print("Could not publish the catalog change notification.")
		}
	}
}
