package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestStorefrontBrowserAndCheckoutGuards(t *testing.T) {
	store, err := openStore(filepath.Join(t.TempDir(), "market.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.db.Close() })
	origin, err := parsePublicOrigin("https://market.example")
	if err != nil {
		t.Fatal(err)
	}
	previews, err := parsePreviewOrigins("https://preview.market.example")
	if err != nil {
		t.Fatal(err)
	}
	for _, value := range []string{"https://*.pages.dev", "http://preview.market.example", "https://preview.market.example/path"} {
		if _, err := parsePreviewOrigins(value); err == nil {
			t.Fatalf("accepted invalid preview origin %q", value)
		}
	}
	var emails []customerMail
	handler := app{store: store, dist: t.TempDir(), operator: "test-staff-key", publicOrigin: origin, previewOrigins: previews,
		notifyCustomer: func(message customerMail) { emails = append(emails, message) }}.handler()

	request := func(method, path, body, origin, fetchSite string, cookie *http.Cookie, expected int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, "http://internal-service"+path, strings.NewReader(body))
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		if fetchSite != "" {
			req.Header.Set("Sec-Fetch-Site", fetchSite)
		}
		if cookie != nil {
			req.AddCookie(cookie)
		}
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		if res.Code != expected {
			t.Fatalf("%s %s: got %d, want %d, response %s", method, path, res.Code, expected, res.Body.String())
		}
		return res
	}
	const public = "https://market.example"
	health := request("GET", "/market-api/health", "", "", "", nil, 200)
	for _, part := range []string{"frame-ancestors 'none'", "object-src 'none'", "script-src 'self'"} {
		if !strings.Contains(health.Header().Get("Content-Security-Policy"), part) {
			t.Fatalf("missing policy %s", part)
		}
	}

	const register = "/market-api/customer/register"
	const credentials = `{"name":"Test buyer","email":"test@example.test","mobile":"9876543210","password":"River!7q"}`
	request("POST", register, credentials, "http://market.example", "", nil, 403)
	request("POST", register, credentials, "https://other.example", "", nil, 403)
	request("POST", register, credentials, "", "same-site", nil, 403)
	created := request("POST", register, credentials, public, "same-origin", nil, 201)
	if len(emails) != 1 || emails[0] != (customerMail{Kind: "welcome", Email: "test@example.test"}) {
		t.Fatal("successful registration must generate one welcome email")
	}
	request("POST", register, credentials, public, "same-origin", nil, 409)
	cookies := created.Result().Cookies()
	if len(cookies) != 2 || cookies[1].Path != "/" || cookies[1].MaxAge >= 0 {
		t.Fatal("registration did not clear the legacy root cookie")
	}
	cookie := cookies[0]
	if cookie.Path != "/market-api" || !cookie.Secure || !cookie.HttpOnly || cookie.SameSite != http.SameSiteStrictMode {
		t.Fatal("insecure customer cookie attributes")
	}

	if strings.Contains(created.Body.String(), "River!7q") {
		t.Fatal("registration returned the chosen password")
	}
	loginBody, _ := json.Marshal(map[string]string{"email": "test@example.test", "password": "River!7q"})
	loggedIn := request("POST", "/market-api/customer/login", string(loginBody), public, "same-origin", cookie, 200)
	var authenticated struct {
		Customer Customer
	}
	if err := json.Unmarshal(loggedIn.Body.Bytes(), &authenticated); err != nil {
		t.Fatal(err)
	}
	if authenticated.Customer.ID == "" || authenticated.Customer.Email != "test@example.test" {
		t.Fatal("login did not return the validated customer")
	}
	if strings.Contains(loggedIn.Body.String(), "River!7q") || loggedIn.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("login response must omit credentials and prevent caching")
	}
	next := loggedIn.Result().Cookies()[0]
	if next.Value == cookie.Value {
		t.Fatal("session was not rotated")
	}
	request("GET", "/market-api/customer", "", "", "", cookie, 401)
	request("GET", "/market-api/customer", "", "", "", next, 200)

	const basket = `"key":"95870954-af58-494b-be1b-24586288bc47","items":[{"productId":"in-toor-dal","quantity":1}]`
	const preview = "https://preview.market.example"
	request("POST", "/market-api/quote", "{"+basket+"}", preview, "same-origin", nil, 200)
	blocked := request("POST", "/market-api/quote", "{"+basket+"}", preview, "same-site", nil, 403)
	if !strings.Contains(blocked.Body.String(), "storefront_origin") {
		t.Fatal("storefront rejection lacks a machine-readable code")
	}
	request("POST", "/market-api/quote", "{"+basket+"}", "https://another.market.example", "same-origin", nil, 403)
	const order = "{" + basket + `,"expectedTotal":15900,"method":"counter"}`
	const wrong = "{" + basket + `,"expectedTotal":1,"method":"counter"}`
	stock := func() int64 {
		t.Helper()
		var quantity int64
		if err := store.db.QueryRowContext(t.Context(), "SELECT stock FROM products WHERE id='in-toor-dal'").Scan(&quantity); err != nil {
			t.Fatal(err)
		}
		return quantity
	}
	before := stock()
	request("POST", "/market-api/orders", order, public, "same-origin", nil, 401)
	request("POST", "/market-api/orders", wrong, public, "same-origin", next, 409)
	if got := stock(); got != before {
		t.Fatalf("failed checkout changed stock from %d to %d", before, got)
	}
	orderResponse := request("POST", "/market-api/orders", order, public, "same-origin", next, 201)
	var receipt Receipt
	if err := json.Unmarshal(orderResponse.Body.Bytes(), &receipt); err != nil {
		t.Fatal(err)
	}
	if receipt.PaidAt != "" || receipt.Total != 15900 {
		t.Fatal("incorrect counter receipt")
	}
	replay := request("POST", "/market-api/orders", order, public, "same-origin", next, 200)
	expectedEmail := customerMail{Kind: "order", Email: "test@example.test", OrderNumber: receipt.Number,
		OrderTotal: "INR 159.00", PaymentMethod: "counter"}
	if len(emails) != 2 || emails[1] != expectedEmail {
		t.Fatalf("completed checkout and replay must generate only one order email, got %v", emails)
	}
	var again Receipt
	if err := json.Unmarshal(replay.Body.Bytes(), &again); err != nil || again.ID != receipt.ID {
		t.Fatal("checkout replay created a different receipt")
	}
	if got := stock(); got != before-1 {
		t.Fatalf("checkout and replay left stock at %d, want %d", got, before-1)
	}
	product, err := readProduct(store.db.QueryRowContext(t.Context(), "SELECT "+productFields+" FROM products WHERE id='in-toor-dal'"))
	if err != nil {
		t.Fatal(err)
	}
	edit := catalogEdit{Name: product.Name, Description: product.Description, Brand: product.Brand,
		Image: product.Image, RoomID: product.RoomID, Price: &product.Price}
	saved, err := store.saveCatalogProduct(t.Context(), product.ID, edit)
	if err != nil || saved.Stock != before-1 {
		t.Fatalf("product edit did not preserve current stock, got %d and %v", saved.Stock, err)
	}
	restock := before + 8
	edit.Stock, edit.ExpectedStock = &restock, &before
	if _, err := store.saveCatalogProduct(t.Context(), product.ID, edit); err == nil || stock() != before-1 {
		t.Fatalf("stale admin edit should leave stock at %d, got %d and %v", before-1, stock(), err)
	}
	edit.ExpectedStock = &saved.Stock
	saved, err = store.saveCatalogProduct(t.Context(), product.ID, edit)
	if err != nil || saved.Stock != restock || stock() != restock {
		t.Fatalf("restock should set stock to %d, got %d and %v", restock, saved.Stock, err)
	}

	second := request("POST", register, `{"name":"Second buyer","email":"second@example.test","mobile":"9876543211","password":"River!7q"}`, public, "same-origin", nil, 201)
	request("GET", "/market-api/orders/"+receipt.ID, "", "", "", second.Result().Cookies()[0], 404)
	request("POST", "/market-api/operator/orders/"+receipt.ID+"/paid", "", public, "same-origin", next, 401)
	request("POST", "/market-api/customer/logout", "", public, "same-origin", next, 200)
	request("GET", "/market-api/customer", "", "", "", next, 401)
}
