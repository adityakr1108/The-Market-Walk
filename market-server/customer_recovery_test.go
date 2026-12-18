package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestCustomerEmailRecovery(t *testing.T) {
	store, err := openStore(filepath.Join(t.TempDir(), "market.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.db.Close()
	origin, err := url.Parse("https://market.example")
	if err != nil {
		t.Fatal(err)
	}
	type emailMessage struct{ to, link string }
	sent := make(chan emailMessage, 1)
	a := app{store: store, publicOrigin: origin, sendRecoveryEmail: func(_ context.Context, to, link string) error {
		sent <- emailMessage{to, link}
		return nil
	}}
	handler := a.handler()
	request := func(method, path string, body any, cookie *http.Cookie, want int) *httptest.ResponseRecorder {
		t.Helper()
		payload, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, path, strings.NewReader(string(payload)))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", origin.String())
		if cookie != nil {
			req.AddCookie(cookie)
		}
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		if res.Code != want {
			t.Fatalf("%s %s: HTTP %d, want %d, body %s", method, path, res.Code, want, res.Body)
		}
		return res
	}
	const address = "buyer@example.test"
	const customer = "/market-api/customer"
	account := request("POST", customer+"/register", map[string]string{"email": address, "name": "Market buyer", "mobile": "9876543210"}, nil, 201)
	cookie := account.Result().Cookies()[0]
	var signup struct{ Password string }
	if err := json.Unmarshal(account.Body.Bytes(), &signup); err != nil {
		t.Fatal(err)
	}

	unknown := request("POST", customer+"/recovery", map[string]string{"email": "unknown@example.test"}, nil, 202)
	known := request("POST", customer+"/recovery", map[string]string{"email": address}, nil, 202)
	if known.Body.String() != unknown.Body.String() {
		t.Fatal("recovery response disclosed account existence")
	}
	select {
	case message := <-sent:
		link, err := url.Parse(message.link)
		if err != nil || message.to != address || link.Host != origin.Host || link.Path != "/profile" || link.RawQuery != "" {
			t.Fatal("reset was not delivered to the account inbox with the storefront fragment link")
		}
		token := strings.TrimPrefix(link.Fragment, "reset=")
		for _, weak := range []string{"AB3!xyz", "password12!", "Market@12WalkXYZq"} {
			request("POST", customer+"/recovery/complete", map[string]string{"token": token, "password": weak}, cookie, 400)
		}
		const newPassword = "River!7q"
		reset := map[string]string{"token": token, "password": newPassword}
		request("POST", customer+"/recovery/complete", reset, cookie, 200)
		request("POST", customer+"/recovery/complete", reset, nil, 400)
		request("GET", customer, nil, cookie, 401)
		request("POST", customer+"/login", map[string]string{"email": address, "password": signup.Password}, nil, 401)
		request("POST", customer+"/login", map[string]string{"email": address, "password": newPassword}, nil, 200)
	case <-time.After(3 * time.Second):
		t.Fatal("no recovery email delivered to test inbox")
	}
}
