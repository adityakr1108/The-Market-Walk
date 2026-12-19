package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestGoogleCustomerFlow(t *testing.T) {
	store, err := openStore(filepath.Join(t.TempDir(), "market.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.db.Close() })

	handler := app{
		store: store,
		verifyGoogle: func(_ context.Context, proof googleProof) (googleAccount, error) {
			if proof.Credential == "invalid" {
				return googleAccount{}, problem(401, "Invalid credential.")
			}
			return googleAccount{
				subject: proof.Credential, email: proof.Credential + "@gmail.com", name: "Test shopper",
				nonce: proof.Verifier, authoritativeEmail: true,
			}, nil
		},
	}.handler()

	post := func(path string, body any, cookie *http.Cookie, want int) *httptest.ResponseRecorder {
		t.Helper()
		payload, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest("POST", "http://market.example/market-api/customer/"+path, strings.NewReader(string(payload)))
		req.Header.Set("Content-Type", "application/json")
		if cookie != nil {
			req.RemoteAddr = "192.0.2.2:1234"
			req.AddCookie(cookie)
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != want {
			t.Fatalf("%s: status %d, want %d: %s", path, rec.Code, want, rec.Body.String())
		}
		return rec
	}

	signup := googleProof{Credential: "new", Verifier: "nonce-1"}
	created := post("google", signup, nil, 200)
	if len(created.Result().Cookies()) == 0 || !strings.Contains(created.Body.String(), `"mobile":""`) {
		t.Fatal("Google signup did not create a session with an empty mobile number")
	}
	post("google", signup, nil, 401)
	post("google", googleProof{Credential: "invalid", Verifier: "nonce-x"}, nil, 401)
	post("google", googleProof{Credential: "new", Verifier: "nonce-2"}, nil, 200)

	post("register", map[string]string{
		"name": "Form shopper", "email": "form@example.com", "password": "River!7q",
	}, nil, 400)
	existing := post("register", map[string]string{
		"name": "Existing shopper", "email": "existing@gmail.com", "mobile": "9876543210", "password": "River!7q",
	}, nil, 201)
	var before struct{ Customer Customer }
	if err := json.Unmarshal(existing.Body.Bytes(), &before); err != nil {
		t.Fatal(err)
	}
	cookie := existing.Result().Cookies()[0]
	link := googleProof{Credential: "existing", Verifier: "nonce-3"}
	post("google", link, nil, 409)
	post("google/link", link, nil, 401)
	post("google/link", googleProof{Credential: "different", Verifier: "nonce-4"}, cookie, 400)
	post("google/link", link, cookie, 200)
	post("google/link", link, cookie, 401)

	returning := post("google", googleProof{Credential: "existing", Verifier: "nonce-5"}, nil, 200)
	var after struct{ Customer Customer }
	if err := json.Unmarshal(returning.Body.Bytes(), &after); err != nil {
		t.Fatal(err)
	}
	if before.Customer.ID == "" || before.Customer.ID != after.Customer.ID {
		t.Fatal("Google sign-in must preserve the customer's existing account")
	}
}
