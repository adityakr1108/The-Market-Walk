package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
)

func TestDeliveryAndCoupons(t *testing.T) {
	store, err := openStore(filepath.Join(t.TempDir(), "market.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.db.Close()
	exerciseDelivery(t, store)
}

func exerciseDelivery(t *testing.T, store *StoreDB) {
	t.Helper()
	handler := app{store: store, operator: "test-token"}.handler()
	request := func(method, path string, value any, cookie *http.Cookie, admin bool, status int) []byte {
		t.Helper()
		body, err := json.Marshal(value)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, "http://localhost/market-api/"+path, bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if cookie != nil {
			req.AddCookie(cookie)
		}
		if admin {
			req.Header.Set("Authorization", "Bearer test-token")
		}
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		if res.Code != status {
			t.Fatalf("%s %s = %d, want %d (%s)", method, path, res.Code, status, res.Body.String())
		}
		return res.Body.Bytes()
	}

	reg := httptest.NewRequest("POST", "http://localhost/market-api/customer/register", bytes.NewBufferString(`{"name":"Delivery Test","email":"delivery-test@example.invalid","mobile":"9876543210","password":"River!7q"}`))
	reg.Header.Set("Content-Type", "application/json")
	regRes := httptest.NewRecorder()
	handler.ServeHTTP(regRes, reg)
	if regRes.Code != 201 {
		t.Fatalf("register status %d", regRes.Code)
	}
	session := regRes.Result().Cookies()[0]
	request("PUT", "operator/delivery-zones", DeliveryZone{Prefix: "110", Fee: 7500, Days: 4, Active: true}, nil, false, 401)
	request("PUT", "operator/delivery-zones", DeliveryZone{Prefix: "110", Fee: 7500, Days: 4, Active: true}, nil, true, 200)
	request("PUT", "operator/delivery-zones", DeliveryZone{Prefix: "110001", Fee: 4500, Days: 2, Active: true}, nil, true, 200)
	request("PUT", "operator/coupons", Coupon{Code: "SAVE10", Kind: "percent", Value: 10, Active: true}, nil, true, 200)
	settings := request("GET", "operator/fulfillment", nil, nil, true, 200)
	if !bytes.Contains(settings, []byte("SAVE10")) || !bytes.Contains(settings, []byte("110001")) {
		t.Fatal("operator rules were not returned")
	}

	pin := func(value string) map[string]string { return map[string]string{"pin": value} }
	request("POST", "delivery/check", pin("1100"), nil, false, 400)
	request("POST", "delivery/check", pin("999999"), nil, false, 400)
	var availability struct {
		DeliveryFee  int
		DeliveryDays int
	}
	if err := json.Unmarshal(request("POST", "delivery/check", pin("110001"), nil, false, 200), &availability); err != nil {
		t.Fatal(err)
	}
	if availability.DeliveryFee != 4500 || availability.DeliveryDays != 2 {
		t.Fatalf("incorrect delivery availability: %+v", availability)
	}

	products, err := store.products(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	var product Product
	for _, p := range products {
		if p.Stock > 0 && p.RoomID != "premium" {
			product = p
			break
		}
	}
	if product.ID == "" {
		t.Fatal("no seeded products available")
	}
	basket := Basket{Key: "94db9588-bf60-47bd-a984-b29de8acaf00", Method: "cod", Items: []BasketItem{{ProductID: product.ID, Quantity: 1}}, Fulfillment: FulfillmentRequest{PIN: "999999", Address: "11 Test Street, New Delhi", Coupon: "save10"}}
	request("POST", "quote", basket, session, false, 400)
	basket.Fulfillment.PIN = "110001"
	var q Quote
	if err := json.Unmarshal(request("POST", "quote", basket, session, false, 200), &q); err != nil {
		t.Fatal(err)
	}
	if q.Pricing.DeliveryFee != 4500 || q.Pricing.Discount != product.Price/10 || q.Total != product.Price-product.Price/10+4500 {
		t.Fatalf("incorrect pricing: %+v", q)
	}
	basket.ExpectedTotal = &q.Total
	var order Receipt
	if err := json.Unmarshal(request("POST", "orders", basket, session, false, 201), &order); err != nil {
		t.Fatal(err)
	}
	if order.DeliveryStatus != "pending" || order.Pricing.Recipient != "Delivery Test" {
		t.Fatal("delivery details were not recorded")
	}
	request("POST", "orders", basket, session, false, 200)
	basket.Fulfillment.Address = "12 Different Street, New Delhi"
	request("POST", "orders", basket, session, false, 409)

	path := "operator/orders/" + order.ID
	request("PATCH", path+"/delivery", map[string]string{"status": "packed"}, nil, false, 401)
	request("PATCH", path+"/delivery", map[string]string{"status": "out_for_delivery"}, nil, true, 409)
	request("PATCH", path+"/delivery", map[string]string{"status": "packed"}, nil, true, 200)
	request("PATCH", path+"/delivery", map[string]string{"status": "out_for_delivery"}, nil, true, 200)
	request("PATCH", path+"/delivery", map[string]string{"status": "delivered"}, nil, true, 409)
	request("POST", path+"/paid", nil, nil, true, 200)
	request("PATCH", path+"/delivery", map[string]string{"status": "delivered"}, nil, true, 200)
	if err := json.Unmarshal(request("GET", "orders/"+order.ID, nil, session, false, 200), &order); err != nil {
		t.Fatal(err)
	}
	if order.DeliveryStatus != "delivered" || order.PaidAt == "" || order.Pricing.DeliveryFee != 4500 {
		t.Fatal("customer receipt is missing final fulfillment or pricing")
	}
}
