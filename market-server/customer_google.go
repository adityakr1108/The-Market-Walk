package main

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"errors"
	"net/http"
	"net/mail"
	"os"
	"regexp"
	"strings"
	"time"

	"google.golang.org/api/idtoken"
)

type googleProof struct {
	Credential string
	Verifier   string
}

type googleAccount struct {
	subject, email, name, nonce string
	authoritativeEmail          bool
}

var googleVerifierFormat = regexp.MustCompile(`^[a-f0-9]{64}$`)
var googleSubjectFormat = regexp.MustCompile(`^[A-Za-z0-9_-]{1,255}$`)

func configuredGoogleVerifier() func(context.Context, googleProof) (googleAccount, error) {
	clientID := strings.TrimSpace(os.Getenv("MARKET_GOOGLE_CLIENT_ID"))
	if clientID == "" && (strings.TrimRight(strings.TrimSpace(os.Getenv("MARKET_PUBLIC_ORIGIN")), "/") == "https://marketwalk.adityakr1108.tech" ||
		os.Getenv("RENDER_EXTERNAL_HOSTNAME") == "the-market-walk.onrender.com") {
		clientID = "865849062860-h0jlpuadja0g6e0ov041sovj1gut06qg.apps.googleusercontent.com"
	}
	if clientID == "" {
		return nil
	}
	return func(ctx context.Context, proof googleProof) (googleAccount, error) {
		invalid := problem(401, "Google sign-in could not be verified. Try again.")
		if len(proof.Credential) == 0 || len(proof.Credential) > 8192 || !googleVerifierFormat.MatchString(proof.Verifier) {
			return googleAccount{}, invalid
		}
		ctx, cancel := context.WithTimeout(ctx, 6*time.Second)
		defer cancel()
		payload, err := idtoken.Validate(ctx, proof.Credential, clientID)
		if err != nil {
			return googleAccount{}, invalid
		}
		digest := sha256.Sum256([]byte(proof.Verifier))
		nonce := hex.EncodeToString(digest[:])
		claimNonce, _ := payload.Claims["nonce"].(string)
		email, _ := payload.Claims["email"].(string)
		name, _ := payload.Claims["name"].(string)
		domain, _ := payload.Claims["hd"].(string)
		verified, _ := payload.Claims["email_verified"].(bool)
		email = strings.ToLower(strings.TrimSpace(email))
		address, err := mail.ParseAddress(email)
		now := time.Now().Unix()
		if (payload.Issuer != "accounts.google.com" && payload.Issuer != "https://accounts.google.com") ||
			payload.IssuedAt < now-600 || payload.IssuedAt > now ||
			!googleSubjectFormat.MatchString(payload.Subject) || !verified || len(email) > 254 ||
			err != nil || address.Address != email || subtle.ConstantTimeCompare([]byte(claimNonce), []byte(nonce)) != 1 {
			return googleAccount{}, invalid
		}
		name = strings.TrimSpace(name)
		if len(name) < 2 || len(name) > 120 {
			name = "Market shopper"
		}
		return googleAccount{
			subject: payload.Subject, email: email, name: name, nonce: nonce,
			authoritativeEmail: strings.HasSuffix(email, "@gmail.com") || domain != "",
		}, nil
	}
}

func useGoogleNonce(ctx context.Context, tx *sql.Tx, nonce string) error {
	now := time.Now().Unix()
	if _, err := tx.ExecContext(ctx, "DELETE FROM customer_google_nonces WHERE expires<=$1", now); err != nil {
		return err
	}
	result, err := tx.ExecContext(ctx, "INSERT INTO customer_google_nonces VALUES ($1,$2) ON CONFLICT DO NOTHING", nonce, now+600)
	if err != nil {
		return err
	}
	count, err := result.RowsAffected()
	if err == nil && count == 0 {
		return problem(401, "This Google sign-in was already used. Try again.")
	}
	return err
}

func (a app) addGoogleRoutes(mux *http.ServeMux, limited func(http.ResponseWriter, *http.Request) bool) {
	handle := func(operation func(http.ResponseWriter, *http.Request, googleAccount) error) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if limited(w, r) {
				return
			}
			if a.verifyGoogle == nil {
				apiError(w, problem(503, "Google sign-in is unavailable."))
				return
			}
			var proof googleProof
			if err := decode(w, r, &proof); err != nil {
				apiError(w, err)
				return
			}
			account, err := a.verifyGoogle(r.Context(), proof)
			if err == nil {
				err = operation(w, r, account)
			}
			if err != nil {
				apiError(w, err)
			}
		}
	}
	mux.HandleFunc("POST /market-api/customer/google", handle(a.signInWithGoogle))
	mux.HandleFunc("POST /market-api/customer/google/link", handle(a.linkGoogle))
}

func (a app) signInWithGoogle(w http.ResponseWriter, r *http.Request, account googleAccount) error {
	ctx := r.Context()
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var c Customer
	err = tx.QueryRowContext(ctx, "SELECT "+customerFields+" FROM customers c JOIN customer_google_identities g ON g.customer_id=c.id WHERE g.subject=$1", account.subject, time.Now().Unix()).
		Scan(&c.ID, &c.Name, &c.Email, &c.Mobile, &c.Premium, &c.PaidOrders, &c.GoogleLinked)
	creating := errors.Is(err, sql.ErrNoRows)
	if err != nil && !creating {
		return err
	}
	if creating {
		var existing bool
		if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM customers WHERE email=$1)", account.email).Scan(&existing); err != nil {
			return err
		}
		if existing {
			return problem(409, "This email already has a password account. Sign in with your password once, then connect Google from your profile.")
		}
		if !account.authoritativeEmail {
			return problem(400, "Use a Gmail or Google Workspace account, or create an account with email first.")
		}
		id, err := newID()
		if err != nil {
			return err
		}
		c = Customer{ID: id, Name: account.name, Email: account.email, GoogleLinked: true}
	}

	if err := useGoogleNonce(ctx, tx, account.nonce); err != nil {
		return err
	}
	if creating {
		// Google-created accounts have no password until the owner sets one through recovery.
		result, err := tx.ExecContext(ctx, "INSERT INTO customers(id,name,email,mobile,salt,password_hash) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(email) DO NOTHING",
			c.ID, c.Name, c.Email, c.Mobile, randBytes(16), randBytes(32))
		if err != nil {
			return err
		}
		count, err := result.RowsAffected()
		if err != nil {
			return err
		}
		if count != 1 {
			return problem(409, "An account already uses this email. Sign in to continue.")
		}
		if err := saveGoogleIdentity(ctx, tx, account.subject, c.ID); err != nil {
			return err
		}
	}
	previous, _ := r.Cookie(sessionCookie)
	session, err := rotateSession(ctx, tx, c.ID, previous)
	if err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	a.sendCustomerSession(w, r, session, c.ID, previous)
	if creating && a.notifyCustomer != nil {
		a.notifyCustomer(customerMail{Kind: "welcome", Email: c.Email})
	}
	jsonResponse(w, 200, map[string]any{"customer": c})
	return nil
}

func saveGoogleIdentity(ctx context.Context, tx *sql.Tx, subject, customerID string) error {
	if _, err := tx.ExecContext(ctx, "INSERT INTO customer_google_identities VALUES ($1,$2) ON CONFLICT DO NOTHING", subject, customerID); err != nil {
		return err
	}
	var id string
	err := tx.QueryRowContext(ctx, "SELECT customer_id FROM customer_google_identities WHERE subject=$1", subject).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) || err == nil && id != customerID {
		return problem(409, "This Google account or customer already has a different sign-in linked.")
	}
	return err
}

func (a app) linkGoogle(w http.ResponseWriter, r *http.Request, account googleAccount) error {
	c, err := a.customer(r)
	if err != nil {
		return err
	}
	if strings.ToLower(c.Email) != account.email {
		return problem(400, "Choose a Google account with the same email as your Market Walk account.")
	}
	ctx := r.Context()
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := useGoogleNonce(ctx, tx, account.nonce); err != nil {
		return err
	}
	if err := saveGoogleIdentity(ctx, tx, account.subject, c.ID); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	jsonResponse(w, 200, map[string]string{"message": "Google sign-in linked."})
	return nil
}
