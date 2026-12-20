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

func TestOrderUpdates(t *testing.T) {
	store, err := openStore(filepath.Join(t.TempDir(), "order-updates.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.db.Close()
	ctx := t.Context()
	if _, err := store.db.Exec(`INSERT INTO customers(id,name,email,mobile,salt,password_hash)
		VALUES('buyer','Buyer','buyer@example.test','',X'01',X'01')`); err != nil {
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
	a := app{store: store, operator: "test-staff"}
	handler := a.handler()
	request := func(method, path, body, identity string, want int) []byte {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		switch identity {
		case "staff":
			req.Header.Set("Authorization", "Bearer test-staff")
		case "buyer":
			req.Header.Set("Cookie", sessionCookie+"="+session)

		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w.Body.Bytes()
	}
	order := func(key string) Receipt {
		t.Helper()
		var receipt Receipt
		body := `{"key":"` + key + `","items":[{"productId":"in-toor-dal","quantity":1}],"expectedTotal":15900,"method":"counter"}`
		if err := json.Unmarshal(request("POST", "/market-api/orders", body, "buyer", 201), &receipt); err != nil {
			t.Fatal(err)
		}
		return receipt
	}
	first := order("a7fd85e7-a2e1-47dc-a7b0-db1b9047b160")
	operator := "/market-api/operator/orders/" + first.ID
	request("POST", operator+"/cancel", "", "buyer", 401)
	request("POST", operator+"/cancel", "", "staff", 200)
	request("POST", operator+"/cancel", "", "staff", 200)
	request("POST", operator+"/paid", "", "staff", 404)
	var returned int
	if err := store.db.QueryRow("SELECT count(*) FROM inventory_movements WHERE order_id=$1 AND change_count=1", first.ID).Scan(&returned); err != nil || returned != 1 {
		t.Fatalf("stock should be returned exactly once: %d, %v", returned, err)
	}
	second := order("58c56613-55be-48bd-b986-cfd57fa2041a")
	operator = "/market-api/operator/orders/" + second.ID
	request("POST", operator+"/paid", "", "staff", 200)
	request("POST", operator+"/paid", "", "staff", 200)
	request("POST", operator+"/cancel", "", "staff", 409)
	request("PATCH", operator+"/pickup", `{"status":"ready"}`, "staff", 200)
	request("PATCH", operator+"/pickup", `{"status":"collected"}`, "staff", 200)
	request("GET", "/market-api/operator/inventory", "", "staff", 200)
	got := map[string]int{}
	send := func(_ context.Context, message customerMail) error { got[message.Status]++; return nil }
	for range 2 {
		if err := a.processEmailQueue(ctx, send); err != nil {
			t.Fatal(err)
		}
	}
	for _, status := range []string{"cancelled", "paid", "ready", "collected"} {
		if got[status] != 1 {
			t.Fatalf("expected one email for %s, got %v", status, got)
		}
	}
}

func TestRenewalAndExpiryReminder(t *testing.T) {
	store, err := openStore(filepath.Join(t.TempDir(), "renewal.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.db.Close()
	ctx := t.Context()
	expiry := time.Now().UTC().Truncate(time.Second).Add(4 * 24 * time.Hour)
	if _, err := store.db.Exec(`INSERT INTO customers(id,name,email,mobile,salt,password_hash)
		VALUES('buyer','Buyer','buyer@example.test','',X'01',X'01')`); err != nil {
		t.Fatal(err)
	}
	if _, err := store.db.Exec(`INSERT INTO premium_orders(reference,customer_id,plan,amount,paid_at,ends_at)
		VALUES('old','buyer','30-days',9900,$1,$2)`, expiry.AddDate(0, 0, -30).Format(time.RFC3339), expiry.Unix()); err != nil {
		t.Fatal(err)
	}
	a := app{store: store}
	reminders := 0
	send := func(_ context.Context, message customerMail) error {
		if message.Kind != "premium_expiry" || message.ExpiresAt != expiry.Unix() {
			t.Fatalf("unexpected email: %+v", message)
		}
		reminders++
		return nil
	}
	for range 2 {
		if err := a.processEmailQueue(ctx, send); err != nil {
			t.Fatal(err)
		}
	}
	if reminders != 1 {
		t.Fatalf("sent %d reminders, want one", reminders)
	}
	renewal, err := a.requestPremiumOrder(ctx, "buyer", premiumPlans()[0])
	if err != nil {
		t.Fatal(err)
	}
	if err := a.confirmPremiumOrder(ctx, renewal.Reference); err != nil {
		t.Fatal(err)
	}
	orders, err := a.listPremiumOrders(ctx, "buyer")
	if err != nil {
		t.Fatal(err)
	}
	if len(orders) != 2 || orders[0].Status != "scheduled" || orders[0].StartsAt != expiry.Format(time.RFC3339) ||
		orders[0].EndsAt != expiry.AddDate(0, 0, 30).Format(time.RFC3339) || orders[1].Status != "active" {
		t.Fatalf("renewal should begin when the current term ends: %+v", orders)
	}
	if _, err := a.requestPremiumOrder(ctx, "buyer", premiumPlans()[0]); err == nil {
		t.Fatal("scheduled renewal should prevent a second renewal request")
	}
}
