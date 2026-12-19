package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/mail"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

type recoveryMailer func(context.Context, string, string) error

func resendRecoveryMailer(apiKey, from string) recoveryMailer {
	if strings.TrimSpace(apiKey) == "" || strings.TrimSpace(from) == "" {
		return nil
	}
	client := &http.Client{
		Timeout:       10 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	return func(ctx context.Context, email, link string) error {
		body, err := json.Marshal(map[string]any{
			"from": from, "to": []string{email}, "subject": "Reset your Market Walk password",
			"text": "Use this link within 30 minutes to choose a new password for The Market Walk:\n\n" + link +
				"\n\nIf you did not request this, you can ignore this email.",
		})
		if err != nil {
			return err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.resend.com/emails", bytes.NewReader(body))
		if err != nil {
			return err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+apiKey)
		response, err := client.Do(req)
		if err != nil {
			return err
		}
		defer response.Body.Close()
		if response.StatusCode < 200 || response.StatusCode >= 300 {
			return fmt.Errorf("email provider returned HTTP %d", response.StatusCode)
		}
		return nil
	}
}

func (a app) addRecoveryRoutes(mux *http.ServeMux, limited func(http.ResponseWriter, *http.Request) bool) {
	// Bound concurrent mail requests, including requests for unknown accounts.
	slots := make(chan struct{}, 8)
	mux.HandleFunc("POST /market-api/customer/recovery", func(w http.ResponseWriter, r *http.Request) {
		if limited(w, r) {
			return
		}
		if a.sendRecoveryEmail == nil || a.publicOrigin == nil || a.publicOrigin.Scheme != "https" {
			apiError(w, problem(503, "Email recovery is currently unavailable."))
			return
		}
		var in struct{ Email string }
		if err := decode(w, r, &in); err != nil {
			apiError(w, err)
			return
		}
		email := strings.ToLower(strings.TrimSpace(in.Email))
		if addr, err := mail.ParseAddress(email); len(email) > 254 || err != nil || addr.Address != email {
			apiError(w, problem(400, "Enter a valid email address."))
			return
		}
		select {
		case slots <- struct{}{}:
			go func() {
				defer func() { <-slots }()
				ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
				defer cancel()
				if err := a.sendPasswordReset(ctx, email); err != nil {
					log.Printf("could not send customer password reset: %v", err)
				}
			}()
		default:
			apiError(w, problem(503, "Email recovery is busy. Try again shortly."))
			return
		}
		jsonResponse(w, http.StatusAccepted, map[string]string{"message": "If an account uses that email, you’ll receive a password reset link."})
	})

	mux.HandleFunc("POST /market-api/customer/recovery/complete", func(w http.ResponseWriter, r *http.Request) {
		if limited(w, r) {
			return
		}
		var in struct{ Token, Password string }
		if err := decode(w, r, &in); err != nil {
			apiError(w, err)
			return
		}
		token, err := base64.RawURLEncoding.Strict().DecodeString(in.Token)
		if err != nil || len(token) != 32 {
			apiError(w, problem(400, "This reset link is invalid or expired. Request a new link."))
			return
		}
		if err := validateNewCustomerPassword(in.Password); err != nil {
			apiError(w, err)
			return
		}
		if err := a.resetCustomerPassword(r.Context(), sha256.Sum256(token), in.Password); err != nil {
			apiError(w, err)
			return
		}
		a.setCustomerCookie(w, r, "", -1)
		jsonResponse(w, http.StatusOK, map[string]bool{"passwordChanged": true})
	})
}

func validateNewCustomerPassword(password string) error {
	switch resetPasswordScore(password) {
	case 0:
		return problem(400, "Use a password with 8 to 16 characters.")
	case 1:
		return problem(400, "Choose a moderate or strong password. Avoid common words and repeated characters.")
	default:
		return nil
	}
}

// Keep this estimate in sync with resetPasswordScore in CustomerAccess.tsx.
func resetPasswordScore(password string) int {
	length := utf8.RuneCountInString(password)
	if length < 8 || length > 16 {
		return 0
	}
	// Common choices and simple keyboard or number patterns stay weak.
	folded := strings.ToLower(password)
	for _, pattern := range []string{"password", "passw0rd", "qwerty", "123456", "letmein", "changeme", "welcome"} {
		if strings.Contains(folded, pattern) {
			return 1
		}
	}

	unique := make(map[rune]struct{}, length)
	var letter, upper, number, symbol bool
	for _, character := range password {
		unique[character] = struct{}{}
		letter = letter || unicode.Is(unicode.Ll, character) || unicode.Is(unicode.Lo, character)
		upper = upper || unicode.Is(unicode.Lu, character)
		number = number || unicode.IsNumber(character)
		symbol = symbol || unicode.IsPunct(character) || unicode.IsSymbol(character)
	}
	groups := 0
	for _, present := range []bool{letter, upper, number, symbol} {
		if present {
			groups++
		}
	}
	switch {
	case length >= 12 && len(unique) >= 8 && groups >= 3:
		return 3
	case len(unique) >= 6 && (groups >= 2 || length >= 12):
		return 2
	default:
		return 1
	}
}

func (a app) sendPasswordReset(ctx context.Context, email string) error {
	token := randBytes(32)
	hash := sha256.Sum256(token)
	now := time.Now()
	result, err := a.store.db.ExecContext(ctx, "INSERT INTO customer_password_resets (customer_id, token_hash, expires, retry_at) "+
		"SELECT id, $1, $2, $3 FROM customers WHERE email=$4 "+
		"ON CONFLICT (customer_id) DO UPDATE SET token_hash=excluded.token_hash, expires=excluded.expires, retry_at=excluded.retry_at "+
		"WHERE customer_password_resets.retry_at<=$5", hash[:], now.Add(30*time.Minute).Unix(), now.Add(time.Minute).Unix(), email, now.Unix())
	if err != nil {
		return err
	}
	changed, err := result.RowsAffected()
	if err != nil || changed == 0 {
		return err
	}
	origin := *a.publicOrigin
	origin.Path = "/profile"
	origin.Fragment = "reset=" + base64.RawURLEncoding.EncodeToString(token)
	return a.sendRecoveryEmail(ctx, email, origin.String())
}

func (a app) resetCustomerPassword(ctx context.Context, hash [32]byte, password string) error {
	invalid := problem(400, "This reset link is invalid or expired. Request a new link.")
	now := time.Now().Unix()
	var id string
	err := a.store.db.QueryRowContext(ctx, "SELECT customer_id FROM customer_password_resets WHERE token_hash=$1 AND expires>$2", hash[:], now).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return invalid
	}
	if err != nil {
		return err
	}
	salt := randBytes(16)
	digest := passwordHash(password, salt)
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	err = tx.QueryRowContext(ctx, "DELETE FROM customer_password_resets WHERE token_hash=$1 AND expires>$2 RETURNING customer_id", hash[:], time.Now().Unix()).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return invalid
	}
	if err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE customers SET salt=$1, password_hash=$2 WHERE id=$3", salt, digest, id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM customer_sessions WHERE customer_id=$1", id); err != nil {
		return err
	}
	return tx.Commit()
}
