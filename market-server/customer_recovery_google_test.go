package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

type recoveryRoundTrip func(*http.Request) (*http.Response, error)

func (f recoveryRoundTrip) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

func TestGoogleRecoveryRelay(t *testing.T) {
	const endpoint = "https://script.google.com/macros/s/test-deployment/exec"
	const secret = "local-test-shared-secret-for-signed-recovery"
	const email = "customer@example.test"
	const link = "https://market.example/profile#reset=test-link"
	for _, tc := range []struct {
		name        string
		redirect    string
		body        string
		wantError   string
		wantFollows int
	}{
		{"sent", "https://script.googleusercontent.com/macros/echo?test=1", "{\"ok\":true}", "", 1},
		{"relay rejection", "", "{\"ok\":false,\"error\":\"mail_quota\"}", "mail_quota", 0},
		{"external redirect", "https://unrelated.example/", "", "HTTP 302", 0},
		{"Google sign-in page", "", "<html>Sign in</html>", "did not return JSON", 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			followed := 0
			client := googleScriptRecoveryClient()
			client.Transport = recoveryRoundTrip(func(req *http.Request) (*http.Response, error) {
				response := &http.Response{
					StatusCode: http.StatusOK, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(tc.body)),
				}
				if req.URL.String() != endpoint {
					followed++
					if req.Method != http.MethodGet || req.Body != nil || req.Header.Get("Referer") != "" {
						t.Fatal("redirect retained details from the signed POST")
					}
					return response, nil
				}
				if req.Method != http.MethodPost || req.Header.Get("Content-Type") != "application/json" {
					t.Fatal("expected a JSON POST")
				}
				var signed struct{ Payload, Signature string }
				if err := json.NewDecoder(req.Body).Decode(&signed); err != nil {
					t.Fatal(err)
				}
				mac := hmac.New(sha256.New, []byte(secret))
				mac.Write([]byte(signed.Payload))
				if signed.Signature != hex.EncodeToString(mac.Sum(nil)) {
					t.Fatal("relay payload signature did not match")
				}
				var payload struct {
					Email, ResetURL, Nonce string
					IssuedAt               int64
				}
				if err := json.Unmarshal([]byte(signed.Payload), &payload); err != nil {
					t.Fatal(err)
				}
				if payload.Email != email || payload.ResetURL != link || len(payload.Nonce) != 32 ||
					time.Since(time.Unix(payload.IssuedAt, 0)) > 10*time.Second {
					t.Fatal("unexpected recovery payload")
				}
				if tc.redirect != "" {
					response.StatusCode = http.StatusFound
					response.Header.Set("Location", tc.redirect)
				}
				return response, nil
			})
			mailer := googleScriptCustomerMailer(endpoint, secret, client)
			if mailer == nil {
				t.Fatal("valid Google deployment URL was rejected")
			}
			err := mailer(context.Background(), customerMail{Email: email, ResetURL: link})
			if (tc.wantError == "" && err != nil) || (tc.wantError != "" && (err == nil || !strings.Contains(err.Error(), tc.wantError))) {
				t.Fatalf("send error = %v, want %q", err, tc.wantError)
			}
			if followed != tc.wantFollows {
				t.Fatalf("followed %d redirects, want %d", followed, tc.wantFollows)
			}
		})
	}
	if googleScriptCustomerMailer("https://script.google.com/macros/s/script-id/dev", secret, nil) != nil ||
		googleScriptCustomerMailer(endpoint, "too short", nil) != nil {
		t.Fatal("invalid Google relay configuration accepted")
	}
}
