package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestCustomerSessionRedisAndRefresh(t *testing.T) {
	store, err := openStore(filepath.Join(t.TempDir(), "sessions.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.db.Close() })

	var cacheKey, cachedCustomer string
	var expiresIn float64
	redis := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var command []any
		if err := json.NewDecoder(r.Body).Decode(&command); err != nil {
			t.Error(err)
			w.WriteHeader(400)
			return
		}
		var result any
		switch command[0] {
		case "SET":
			cacheKey, cachedCustomer = command[1].(string), command[2].(string)
			expiresIn = command[4].(float64)
			result = "OK"
		case "GET":
			result = cachedCustomer
		case "DEL":
			// Deliberately keep a stale Redis value and verify that it cannot revive a revoked session.
			result = 0
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"result": result})
	}))
	t.Cleanup(redis.Close)
	handler := app{store: store, redis: &redisREST{endpoint: redis.URL, client: redis.Client()}}.handler()

	request := func(method, path, body string, cookie *http.Cookie) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, "http://market.example/market-api/customer"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if cookie != nil {
			req.AddCookie(cookie)
		}
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		return res
	}
	registration := request("POST", "/register",
		`{"name":"Test shopper","email":"session@example.test","mobile":"9876543210","password":"River!7q"}`, nil)
	if registration.Code != 201 {
		t.Fatalf("registration failed: %d %s", registration.Code, registration.Body.String())
	}
	cookie := registration.Result().Cookies()[0]
	if !cookie.HttpOnly || cookie.MaxAge != sessionDuration || sessionDuration != 86400 {
		t.Fatalf("unexpected session cookie: %+v", cookie)
	}
	hash := sha256.Sum256([]byte(cookie.Value))
	if cacheKey != sessionCacheKey(hash) || strings.Contains(cacheKey, cookie.Value) || cachedCustomer == "" || (expiresIn < 86398 || expiresIn > 86400) {
		t.Fatal("session index did not receive the expected fingerprint, customer and 24-hour TTL")
	}
	if got := request("GET", "", "", cookie); got.Code != 200 {
		t.Fatalf("refresh failed: %d %s", got.Code, got.Body.String())
	}

	if _, err := store.db.ExecContext(context.Background(), "UPDATE customer_sessions SET expires=$1 WHERE hash=$2", time.Now().Unix()-1, hash[:]); err != nil {
		t.Fatal(err)
	}
	if got := request("GET", "", "", cookie); got.Code != 401 {
		t.Fatalf("expired session was restored from Redis: %d", got.Code)
	}
	if got := request("POST", "/logout", "", cookie); got.Code != 200 {
		t.Fatalf("sign-out failed: %d", got.Code)
	}
	if got := request("GET", "", "", cookie); got.Code != 401 {
		t.Fatalf("revoked session was restored from Redis: %d", got.Code)
	}
}
