package main

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestPremiumOrderHistoryAndExpiry(t *testing.T) {
	t.Setenv("MARKET_PREMIUM_6_MONTHS_PRICE_PAISE", "")
	t.Setenv("MARKET_PREMIUM_1_YEAR_PRICE_PAISE", "")
	store, err := openStore(filepath.Join(t.TempDir(), "premium.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.db.Close()
	ctx := context.Background()
	if _, err := store.db.Exec(`INSERT INTO customers (id,name,email,mobile,salt,password_hash) VALUES ('buyer','Buyer','buyer@example.test','',X'01',X'01'),('legacy','Legacy','legacy@example.test','',X'01',X'01')`); err != nil {
		t.Fatal(err)
	}
	if _, err := store.db.Exec(`INSERT INTO memberships(customer_id,reference,amount) VALUES ('legacy','old-reference',9900)`); err != nil {
		t.Fatal(err)
	}
	if err := store.migrate(false); err != nil {
		t.Fatal(err)
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	session, err := rotateSession(ctx, tx, "buyer", nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	handler := app{store: store, operator: "test-staff"}.handler()
	request := func(method, path, payload, token string, want int, result any) {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(payload))
		if payload != "" {
			r.Header.Set("Content-Type", "application/json")
		}
		if token == "staff" {
			r.Header.Set("Authorization", "Bearer test-staff")
		} else if token == "buyer" {
			r.Header.Set("Cookie", sessionCookie+"="+session)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s returned %d, want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		if result != nil {
			if err := json.Unmarshal(w.Body.Bytes(), result); err != nil {
				t.Fatal(err)
			}
		}
	}
	const buyer = "/market-api/customer/premium"
	const staff = "/market-api/operator/memberships"
	const quotePath = "/market-api/quote"
	const items = `"key":"03ca1df9-ffe7-46c8-bc83-d1e14a441e8b","items":[{"productId":"in-toor-dal","quantity":1}]`
	var basketQuote Quote
	request("POST", quotePath, "{"+items+"}", "buyer", 200, &basketQuote)
	if basketQuote.Pricing.PremiumDiscount != 0 || basketQuote.Total != 15900 {
		t.Fatalf("new shopper should pay full price: %+v", basketQuote)
	}
	request("GET", buyer, "", "", 401, nil)
	request("POST", buyer, `{"plan":"unknown"}`, "buyer", 400, nil)
	var pending, retry premiumOrder
	request("POST", buyer, `{"plan":"6-months"}`, "buyer", 200, &pending)
	request("POST", buyer, `{"plan":"6-months"}`, "buyer", 200, &retry)
	request("POST", buyer, `{"plan":"30-days"}`, "buyer", 409, nil)
	if pending.Reference != retry.Reference || pending.Amount != 49900 || pending.Plan != "6-months" ||
		pending.Status != "pending" || pending.RequestedAt == "" || pending.StartsAt != "" || pending.EndsAt != "" {
		t.Fatalf("incorrect pending order or retry: %+v / %+v", pending, retry)
	}
	var info struct {
		Plans  []premiumPlan
		Orders []premiumOrder
	}
	request("GET", buyer, "", "buyer", 200, &info)
	if len(info.Orders) != 1 || info.Orders[0].Reference != pending.Reference || len(info.Plans) != 3 || info.Plans[0].Amount != 9900 || info.Plans[1].Amount != 49900 || info.Plans[2].Amount != 89900 {
		t.Fatalf("wrong customer history or plans: %+v", info)
	}
	var queue []premiumOrder
	request("GET", staff, "", "staff", 200, &queue)
	if len(queue) != 2 || queue[1].Reference != "old-reference" || queue[1].RequestedAt != "" {
		t.Fatalf("legacy request missing or date fabricated: %+v", queue)
	}
	path := staff + "/" + pending.Reference + "/paid"
	request("POST", path, "", "buyer", 401, nil)
	request("POST", path, "", "staff", 200, nil)
	request("GET", buyer, "", "buyer", 200, &info)
	active := info.Orders[0]
	start, err := time.Parse(time.RFC3339, active.StartsAt)
	if err != nil || active.Status != "active" || active.EndsAt != premiumEnd("6-months", start).Format(time.RFC3339) {
		t.Fatalf("wrong activation dates: %+v (%v)", active, err)
	}
	request("POST", path, "", "staff", 200, nil)
	request("GET", staff, "", "staff", 200, &queue)
	if len(queue) != 2 || queue[1] != (premiumOrder{
		Reference: active.Reference, Plan: active.Plan, Amount: active.Amount, Status: active.Status,
		RequestedAt: active.RequestedAt, StartsAt: active.StartsAt, EndsAt: active.EndsAt, Name: "Buyer",
	}) {
		t.Fatalf("payment retry changed the order or staff history: %+v", queue)
	}
	var customer Customer
	request("GET", "/market-api/customer", "", "buyer", 200, &customer)
	if !customer.Premium {
		t.Fatal("active membership did not grant Premium")
	}
	basketQuote = Quote{}
	request("POST", quotePath, "{"+items+"}", "buyer", 200, &basketQuote)
	if basketQuote.Pricing.PremiumDiscount != 1590 || basketQuote.Total != 14310 {
		t.Fatalf("missing automatic discount on the first product order: %+v", basketQuote)
	}
	request("PUT", "/market-api/operator/coupons", `{"code":"MEMBERSTACK","kind":"percent","value":10,"active":true}`, "staff", 200, nil)
	request("PUT", "/market-api/operator/delivery-zones", `{"prefix":"110001","fee":4500,"days":2,"active":true}`, "staff", 200, nil)
	const fulfillment = `"fulfillment":{"pin":"110001","address":"12 Market Lane, New Delhi","coupon":"MEMBERSTACK"}`
	basketQuote = Quote{}
	request("POST", quotePath, "{"+items+","+fulfillment+"}", "buyer", 200, &basketQuote)
	if basketQuote.Pricing.Discount != 1590 || basketQuote.Pricing.PremiumDiscount != 1431 ||
		basketQuote.Pricing.DeliveryFee != 4500 || basketQuote.Total != 17379 {
		t.Fatalf("coupon, Premium, and delivery were not combined correctly: %+v", basketQuote)
	}
	var receipt Receipt
	request("POST", "/market-api/orders", "{"+items+","+fulfillment+`,"method":"cod","expectedTotal":18810}`, "buyer", 409, nil)
	request("POST", "/market-api/orders", "{"+items+","+fulfillment+`,"method":"cod","expectedTotal":17379}`, "buyer", 201, &receipt)
	if receipt.Pricing.PremiumDiscount != 1431 || receipt.Total != 17379 {
		t.Fatalf("receipt does not preserve the member discount: %+v", receipt)
	}
	if _, err = store.db.Exec(`UPDATE premium_orders SET ends_at=$1 WHERE reference=$2`, time.Now().Unix()-1, active.Reference); err != nil {
		t.Fatal(err)
	}
	request("GET", "/market-api/customer", "", "buyer", 200, &customer)
	if customer.Premium {
		t.Fatal("expired membership retained Premium")
	}
	basketQuote = Quote{}
	request("POST", quotePath, "{"+items+","+fulfillment+"}", "buyer", 200, &basketQuote)
	if basketQuote.Pricing.PremiumDiscount != 0 || basketQuote.Total != 18810 {
		t.Fatalf("expired membership still reduced price: %+v", basketQuote)
	}
	request("GET", "/market-api/orders/"+receipt.ID, "", "buyer", 200, &receipt)
	if receipt.Pricing.PremiumDiscount != 1431 || receipt.Total != 17379 {
		t.Fatalf("expiration changed an existing receipt: %+v", receipt)
	}
	request("POST", buyer, `{"plan":"1-year"}`, "buyer", 200, &retry)
	if retry.Plan != "1-year" || retry.Amount != 89900 {
		t.Fatalf("wrong annual plan price: %+v", retry)
	}
	request("GET", buyer, "", "buyer", 200, &info)
	if len(info.Orders) != 2 || info.Orders[0].Reference == active.Reference || info.Orders[1].Status != "expired" {
		t.Fatalf("renewal did not preserve history: %+v", info)
	}
	request("POST", staff+"/old-reference/paid", "", "staff", 200, nil)
	request("GET", staff, "", "staff", 200, &queue)
	for _, item := range queue {
		if item.Reference == "old-reference" && (item.Status != "active" || item.StartsAt == "" || item.EndsAt != "") {
			t.Fatalf("legacy access was not preserved: %+v", item)
		}
	}
}

func TestPremiumCalendarTerms(t *testing.T) {
	start := time.Date(2026, time.August, 31, 12, 30, 0, 0, time.UTC)
	if end := premiumEnd("6-months", start); end != time.Date(2027, time.February, 28, 12, 30, 0, 0, time.UTC) {
		t.Fatal(end)
	}
	start = time.Date(2028, time.February, 29, 12, 30, 0, 0, time.UTC)
	if end := premiumEnd("1-year", start); end != time.Date(2029, time.February, 28, 12, 30, 0, 0, time.UTC) {
		t.Fatal(end)
	}
}
