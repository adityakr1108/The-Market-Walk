package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
)

func TestPostgresImportAndCheckout(t *testing.T) {
	dsn := os.Getenv("MARKET_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set MARKET_TEST_DATABASE_URL to an empty local PostgreSQL database")
	}
	config, err := pgx.ParseConfig(dsn)
	if err != nil || (config.Host != "127.0.0.1" && config.Host != "localhost") {
		t.Fatal("the PostgreSQL integration test requires a local database")
	}
	path := filepath.Join(t.TempDir(), "market.sqlite")
	source, err := openStore(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { source.db.Close() })
	origin, _ := parsePublicOrigin("https://shop.example")
	handler := app{store: source, publicOrigin: origin, operator: "operator-test"}.handler()

	send := func(h http.Handler, method, path string, payload any, session *http.Cookie) *httptest.ResponseRecorder {
		body, _ := json.Marshal(payload)
		request := httptest.NewRequest(method, "http://backend.example"+path, strings.NewReader(string(body)))
		request.Header.Set("Origin", origin.String())
		request.Header.Set("Sec-Fetch-Site", "same-origin")
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Authorization", "Bearer operator-test")
		if session != nil {
			request.AddCookie(session)
		}
		res := httptest.NewRecorder()
		h.ServeHTTP(res, request)
		return res
	}
	requireStatus := func(r *httptest.ResponseRecorder, status int) {
		t.Helper()
		if r.Code != status {
			t.Fatalf("HTTP %d, want %d", r.Code, status)
		}
	}
	const email = "migration-check@example.invalid"
	register := send(handler, "POST", "/market-api/customer/register", map[string]string{"name": "Migration Check", "email": email, "mobile": "9876543210"}, nil)
	requireStatus(register, 201)
	var account struct{ Password string }
	if err := json.Unmarshal(register.Body.Bytes(), &account); err != nil || account.Password == "" {
		t.Fatal("missing test password")
	}
	products, err := source.products(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	var product Product
	for _, p := range products {
		if p.Stock > 2 && p.RoomID != "premium" {
			product = p
			break
		}
	}
	if product.ID == "" {
		t.Fatal("no seeded product in stock")
	}
	total := product.Price
	basket := Basket{Key: "00000000-0000-4000-8000-000000000001", Items: []BasketItem{{ProductID: product.ID, Quantity: 1}}, ExpectedTotal: &total, Method: "counter"}
	order := send(handler, "POST", "/market-api/orders", basket, register.Result().Cookies()[0])
	requireStatus(order, 201)
	var old Receipt
	if err := json.Unmarshal(order.Body.Bytes(), &old); err != nil {
		t.Fatal(err)
	}

	dest, err := openPostgres(dsn, false)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { dest.db.Close() })
	if err := importSQLite(path, dest.db); err != nil {
		t.Fatal(err)
	}
	if err := importSQLite(path, dest.db); err == nil {
		t.Fatal("repeat import should refuse an existing store")
	}
	if err := dest.migrate(true); err != nil {
		t.Fatal(err)
	}
	handler = app{store: dest, publicOrigin: origin, operator: "operator-test"}.handler()
	login := send(handler, "POST", "/market-api/customer/login", map[string]string{"email": email, "password": account.Password}, nil)
	requireStatus(login, 200)
	cookie := login.Result().Cookies()[0]
	if !cookie.Secure || !cookie.HttpOnly || cookie.SameSite != http.SameSiteStrictMode {
		t.Fatal("unexpected storefront session cookie")
	}
	requireStatus(send(handler, "GET", "/market-api/orders/"+old.ID, nil, cookie), 200)
	requireStatus(send(handler, "POST", "/market-api/quote", basket, cookie), 200)
	requireStatus(send(handler, "POST", "/market-api/orders", basket, cookie), 200)
	basket.Key = "00000000-0000-4000-8000-000000000002"
	responses := make(chan *httptest.ResponseRecorder, 2)
	for range 2 {
		go func() { responses <- send(handler, "POST", "/market-api/orders", basket, cookie) }()
	}
	first, second := <-responses, <-responses
	if first.Code > second.Code {
		first, second = second, first
	}
	requireStatus(first, 200)
	requireStatus(second, 201)
	var newOrder Receipt
	if err := json.Unmarshal(second.Body.Bytes(), &newOrder); err != nil || old.Number == newOrder.Number {
		t.Fatal("receipt sequence did not advance after migration")
	}
	var stock int64
	if err := dest.db.QueryRowContext(t.Context(), "SELECT stock FROM products WHERE id=$1", product.ID).Scan(&stock); err != nil || stock != product.Stock-2 {
		t.Fatalf("expected exactly two purchases to decrement stock, got stock %d (error %v)", stock, err)
	}
	requireStatus(send(handler, "POST", "/market-api/operator/orders/"+old.ID+"/paid", nil, nil), 200)
	requireStatus(send(handler, "POST", "/market-api/operator/orders/"+newOrder.ID+"/paid", nil, nil), 200)
	c := send(handler, "GET", "/market-api/customer", nil, cookie)
	requireStatus(c, 200)
	var customer Customer
	if err := json.Unmarshal(c.Body.Bytes(), &customer); err != nil || !customer.Premium {
		t.Fatal("two paid PostgreSQL orders did not unlock Premium")
	}
	exerciseDelivery(t, dest)
}
