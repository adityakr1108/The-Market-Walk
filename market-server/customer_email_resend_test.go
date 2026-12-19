package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
)

type resendTestTransport func(*http.Request) (*http.Response, error)

func (f resendTestTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	return f(request)
}

func TestResendMarketCustomerEmails(t *testing.T) {
	origin, _ := url.Parse("https://market.example.test")
	from := "The Market Walk <market@mail.example.test>"
	for _, tc := range []struct {
		name          string
		message       customerMail
		subject, link string
	}{
		{"reset", customerMail{ResetURL: origin.String() + "/profile#reset=fixture"}, "Reset your Market Walk password", "/profile#reset=fixture"},
		{"welcome", customerMail{Kind: "welcome"}, "Welcome to The Market Walk", "/profile"},
		{"order", customerMail{Kind: "order", OrderNumber: "MW-test", OrderTotal: "INR 10.00", PaymentMethod: "cod"}, "Market Walk order confirmed", "/orders"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			tc.message.Email = "buyer@example.test"
			client := &http.Client{Transport: resendTestTransport(func(req *http.Request) (*http.Response, error) {
				if req.Method != http.MethodPost || req.URL.String() != "https://api.resend.com/emails" || req.Header.Get("Authorization") != "Bearer fixture" {
					t.Fatalf("unexpected Resend request: %s %s", req.Method, req.URL)
				}
				var payload struct {
					From, Subject, Text, HTML string
					ReplyTo                   string `json:"reply_to"`
					To                        []string
				}
				if err := json.NewDecoder(req.Body).Decode(&payload); err != nil {
					t.Fatal(err)
				}
				if payload.From != from || payload.ReplyTo != "support@adityakr1108.tech" || len(payload.To) != 1 || payload.To[0] != tc.message.Email || !strings.HasPrefix(payload.Subject, tc.subject) {
					t.Fatal("unexpected envelope")
				}
				for _, body := range []string{payload.Text, payload.HTML} {
					if !strings.Contains(body, origin.String()+tc.link) {
						t.Fatal("email body is missing the expected link")
					}
					if tc.name == "order" && (!strings.Contains(body, tc.message.OrderNumber) || !strings.Contains(body, tc.message.OrderTotal) || !strings.Contains(body, "Pay on delivery.")) {
						t.Fatal("order body is missing receipt details")
					}
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"id":"fixture"}`))}, nil
			})}
			if err := resendCustomerMailer("fixture", from, origin, client)(context.Background(), tc.message); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestResendMarketConfigurationPrecedence(t *testing.T) {
	t.Setenv("MARKET_RESEND_API_KEY", "fixture")
	t.Setenv("MARKET_RECOVERY_FROM", "legacy@example.test")
	t.Setenv("MARKET_RESEND_FROM", "")
	t.Setenv("MARKET_GOOGLE_SCRIPT_URL", "")
	t.Setenv("MARKET_GOOGLE_SCRIPT_SECRET", "")
	reset, notify := configuredCustomerMailers(nil)
	if reset == nil || notify != nil {
		t.Fatal("legacy Resend settings must remain reset-only")
	}
	t.Setenv("MARKET_RESEND_FROM", "market@mail.example.test")
	t.Setenv("MARKET_GOOGLE_SCRIPT_URL", "invalid-google-url")
	reset, notify = configuredCustomerMailers(nil)
	if reset == nil || notify == nil {
		t.Fatal("complete Resend configuration must enable all emails regardless of relay settings")
	}
}
