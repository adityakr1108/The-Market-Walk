package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"
)

var scriptDeploymentPath = regexp.MustCompile("^/macros/s/[A-Za-z0-9_-]+/exec$")

type customerMail struct {
	Kind           string `json:"kind,omitempty"`
	Email          string `json:"email"`
	ResetURL       string `json:"resetUrl,omitempty"`
	OrderNumber    string `json:"orderNumber,omitempty"`
	OrderTotal     string `json:"orderTotal,omitempty"`
	PaymentMethod  string `json:"paymentMethod,omitempty"`
	Status         string `json:"status,omitempty"`
	ExpiresAt      int64  `json:"expiresAt,omitempty"`
	IdempotencyKey string `json:"idempotencyKey,omitempty"`
}

func configuredCustomerMailers(publicOrigin *url.URL) (recoveryMailer, func(customerMail)) {
	recovery, notify, _ := configuredMarketMail(publicOrigin)
	return recovery, notify
}

func configuredMarketMail(publicOrigin *url.URL) (recoveryMailer, func(customerMail), func(context.Context, customerMail) error) {
	apiKey := strings.TrimSpace(os.Getenv("MARKET_RESEND_API_KEY"))
	from := strings.TrimSpace(os.Getenv("MARKET_RESEND_FROM"))
	client := &http.Client{
		Timeout:       10 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	mailer := resendCustomerMailer(apiKey, from, publicOrigin, client)
	if mailer == nil {
		if from != "" && apiKey == "" {
			log.Print("Resend customer email requires MARKET_RESEND_API_KEY and MARKET_RESEND_FROM.")
		}
		endpoint := strings.TrimSpace(os.Getenv("MARKET_GOOGLE_SCRIPT_URL"))
		secret := strings.TrimSpace(os.Getenv("MARKET_GOOGLE_SCRIPT_SECRET"))
		if endpoint == "" && secret == "" {
			legacyFrom := strings.TrimSpace(os.Getenv("MARKET_RECOVERY_FROM"))
			if legacyMailer := resendCustomerMailer(apiKey, legacyFrom, publicOrigin, client); legacyMailer != nil {
				return func(ctx context.Context, email, link string) error {
					return legacyMailer(ctx, customerMail{Email: email, ResetURL: link})
				}, nil, nil
			}
		}
		mailer = googleScriptCustomerMailer(endpoint, secret, googleScriptRecoveryClient())
		if mailer == nil {
			if endpoint != "" || secret != "" {
				log.Print("Google Apps Script customer email is disabled: check the deployment URL and shared secret.")
			}
			return nil, nil, nil
		}
	}
	recovery := func(ctx context.Context, email, link string) error {
		return mailer(ctx, customerMail{Email: email, ResetURL: link})
	}
	slots := make(chan struct{}, 8)
	notify := func(message customerMail) {
		select {
		case slots <- struct{}{}:
			go func() {
				defer func() { <-slots }()
				ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
				defer cancel()
				if err := mailer(ctx, message); err != nil {
					log.Printf("could not send customer %s email: %v", message.Kind, err)
				}
			}()
		default:
			log.Printf("could not send customer %s email: mail relay is busy", message.Kind)
		}
	}
	return recovery, notify, mailer
}

func googleScriptRecoveryClient() *http.Client {
	return &http.Client{
		Timeout: 10 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			// Content Service redirects its response to Google. The signed POST stays at script.google.com.
			if len(via) != 1 || req.Method != http.MethodGet ||
				req.URL.Scheme != "https" || req.URL.Host != "script.googleusercontent.com" || req.URL.User != nil {
				return http.ErrUseLastResponse
			}
			req.Header.Del("Referer")
			return nil
		},
	}
}

func googleScriptCustomerMailer(endpoint, secret string, client *http.Client) func(context.Context, customerMail) error {
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme != "https" || u.Host != "script.google.com" || u.User != nil ||
		u.Fragment != "" || u.RawQuery != "" || u.ForceQuery || !scriptDeploymentPath.MatchString(u.EscapedPath()) ||
		len(secret) < 32 {
		return nil
	}
	return func(ctx context.Context, message customerMail) error {
		payload, err := json.Marshal(struct {
			customerMail
			IssuedAt int64  `json:"issuedAt"`
			Nonce    string `json:"nonce"`
		}{message, time.Now().Unix(), hex.EncodeToString(randBytes(16))})
		if err != nil {
			return err
		}
		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write(payload)
		body, err := json.Marshal(map[string]string{
			"payload": string(payload), "signature": hex.EncodeToString(mac.Sum(nil)),
		})
		if err != nil {
			return err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
		if err != nil {
			return err
		}
		req.Header.Set("Content-Type", "application/json")
		res, err := client.Do(req)
		if err != nil {
			return errors.New("could not reach the Google Apps Script recovery relay")
		}
		defer res.Body.Close()
		if res.StatusCode != http.StatusOK {
			return fmt.Errorf("Google Apps Script recovery relay returned HTTP %d", res.StatusCode)
		}
		var result struct {
			OK    bool
			Error string
		}
		if err := json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&result); err != nil {
			return errors.New("Google Apps Script recovery relay did not return JSON")
		}
		if result.OK {
			return nil
		}
		switch result.Error {
		case "unauthorized", "misconfigured", "bad_request", "duplicate", "relay_busy", "mail_quota", "mail_failed":
			return fmt.Errorf("Google Apps Script recovery relay refused the request (%s)", result.Error)
		default:
			return errors.New("Google Apps Script recovery relay refused the request")
		}
	}
}
