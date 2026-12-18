package main

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestStaffPasswordSession(t *testing.T) {
	store, err := openStore(filepath.Join(t.TempDir(), "staff.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.db.Close()
	origin, _ := parsePublicOrigin("https://shop.example")
	a := app{store: store, publicOrigin: origin, adminUsername: "market-admin", adminPassword: "test-only-staff-password"}
	handler := a.handler()
	send := func(h http.Handler, method, path, body string, cookie *http.Cookie, want int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, "https://shop.example/market-api/operator/"+path, strings.NewReader(body))
		r.Header.Set("Origin", "https://shop.example")
		r.Header.Set("Content-Type", "application/json")
		if cookie != nil {
			r.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s got %d, want %d", method, path, w.Code, want)
		}
		return w
	}
	send(handler, "GET", "orders", "", nil, 401)
	send(handler, "POST", "session", `{"username":"market-admin","password":"wrong"}`, nil, 401)
	login := send(handler, "POST", "session", `{"username":"market-admin","password":"test-only-staff-password"}`, nil, 200)
	cookies := login.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Name != operatorCookie || !cookies[0].HttpOnly || !cookies[0].Secure ||
		cookies[0].SameSite != http.SameSiteStrictMode || cookies[0].Path != "/market-api/operator" {
		t.Fatal("staff login did not set the scoped secure cookie")
	}
	send(handler, "GET", "orders", "", &http.Cookie{Name: sessionCookie, Value: cookies[0].Value}, 401)
	send(handler, "GET", "orders", "", cookies[0], 200)
	rotated := a
	rotated.adminPassword = "test-only-new-staff-password"
	send(rotated.handler(), "GET", "orders", "", cookies[0], 401)
	send(handler, "DELETE", "session", "", cookies[0], 200)
	send(handler, "GET", "orders", "", cookies[0], 401)
}
