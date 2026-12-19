package main

import (
	"context"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"errors"
	"net"
	"net/http"
	"net/mail"
	"regexp"
	"strings"
	"sync"
	"time"
)

type Customer struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Email        string `json:"email"`
	Mobile       string `json:"mobile"`
	Premium      bool   `json:"premium"`
	PaidOrders   int    `json:"paidOrders"`
	GoogleLinked bool   `json:"googleLinked"`
}

const sessionCookie = "market_customer"
const customerAPIPath = "/market-api"

const customerFields = `c.id,c.name,c.email,c.mobile,c.premium,
 (SELECT COUNT(*) FROM (SELECT paid_at FROM orders WHERE customer_id=c.id ORDER BY order_seq DESC LIMIT 2) AS recent WHERE paid_at IS NOT NULL), EXISTS(SELECT 1 FROM customer_google_identities WHERE customer_id=c.id)`
const premiumPrice = 9900

var indiaMobile = regexp.MustCompile(`^(\+91)?[6-9][0-9]{9}$`)

func normalizeCustomerMobile(value string) (string, error) {
	mobile := strings.NewReplacer(" ", "", "-", "").Replace(value)
	if !indiaMobile.MatchString(mobile) {
		return "", problem(400, "Enter a valid Indian mobile number.")
	}
	if !strings.HasPrefix(mobile, "+") {
		mobile = "+91" + mobile
	}
	return mobile, nil
}

func (a app) customer(r *http.Request) (Customer, error) {
	var c Customer
	cookie, err := r.Cookie(sessionCookie)
	if err != nil || len(cookie.Value) != 43 {
		return c, problem(401, "Sign in to continue.")
	}
	key := sha256.Sum256([]byte(cookie.Value))
	query := "SELECT " + customerFields + ",s.expires FROM customers c JOIN customer_sessions s ON s.customer_id=c.id WHERE s.hash=$1 AND s.expires>$2"
	var expires int64
	if r.URL.Path == "/market-api/customer" && a.redis != nil {
		var customerID string
		// PostgreSQL confirms expiry and revocation even when Redis has a matching entry.
		if a.redis.command(r.Context(), &customerID, "GET", sessionCacheKey(key)) == nil && customerID != "" {
			err = a.store.db.QueryRowContext(r.Context(), query+" AND c.id=$3", key[:], time.Now().Unix(), customerID).
				Scan(&c.ID, &c.Name, &c.Email, &c.Mobile, &c.Premium, &c.PaidOrders, &c.GoogleLinked, &expires)
			if !errors.Is(err, sql.ErrNoRows) {
				return c, err
			}
		}
	}
	err = a.store.db.QueryRowContext(r.Context(), query, key[:], time.Now().Unix()).
		Scan(&c.ID, &c.Name, &c.Email, &c.Mobile, &c.Premium, &c.PaidOrders, &c.GoogleLinked, &expires)
	if err == nil && r.URL.Path == "/market-api/customer" {
		a.cacheCustomerSession(r.Context(), key, c.ID, expires)
	}
	if errors.Is(err, sql.ErrNoRows) {
		err = problem(401, "Sign in to continue.")
	}
	return c, err
}

func (a app) setCustomerCookie(w http.ResponseWriter, r *http.Request, value string, maxAge int) {
	cookie := http.Cookie{Name: sessionCookie, Value: value, Path: customerAPIPath, HttpOnly: true, SameSite: http.SameSiteStrictMode, Secure: a.secureRequest(r), MaxAge: maxAge}
	http.SetCookie(w, &cookie)
	// Remove the old root-scoped cookie after sign-in or logout.
	cookie.Path, cookie.Value, cookie.MaxAge = "/", "", -1
	http.SetCookie(w, &cookie)
}

const sessionDuration = 24 * 60 * 60

func rotateSession(ctx context.Context, tx *sql.Tx, id string, previous *http.Cookie) (string, error) {
	raw := base64.RawURLEncoding.EncodeToString(randBytes(32))
	sum := sha256.Sum256([]byte(raw))
	now := time.Now().Unix()
	if _, err := tx.ExecContext(ctx, "DELETE FROM customer_sessions WHERE expires<=$1", now); err != nil {
		return "", err
	}
	if previous != nil && len(previous.Value) == 43 {
		old := sha256.Sum256([]byte(previous.Value))
		if _, err := tx.ExecContext(ctx, "DELETE FROM customer_sessions WHERE hash=$1", old[:]); err != nil {
			return "", err
		}
	}
	_, err := tx.ExecContext(ctx, "INSERT INTO customer_sessions VALUES ($1,$2,$3)", sum[:], id, now+sessionDuration)
	return raw, err
}
func randBytes(n int) []byte { b := make([]byte, n); rand.Read(b); return b }
func passwordHash(value string, salt []byte) []byte {
	digest, err := pbkdf2.Key(sha256.New, value, salt, 600000, 32)
	if err != nil {
		panic(err)
	}
	return digest
}

type membership struct {
	Reference string `json:"reference"`
	Amount    int    `json:"amount"`
	PaidAt    string `json:"paidAt,omitempty"`
	Name      string `json:"name,omitempty"`
}

func (a app) addCustomerRoutes(mux *http.ServeMux) {
	type attempts struct {
		until time.Time
		count int
	}
	limits := make(map[string]attempts)
	var limitLock sync.Mutex
	nextSweep := time.Now()
	limited := func(w http.ResponseWriter, r *http.Request) bool {
		host, _, err := net.SplitHostPort(r.RemoteAddr)
		if err != nil {
			host = r.RemoteAddr
		}
		now := time.Now()
		limitLock.Lock()
		defer limitLock.Unlock()
		if now.After(nextSweep) {
			for key, value := range limits {
				if now.After(value.until) {
					delete(limits, key)
				}
			}
			nextSweep = now.Add(time.Minute)
		}
		entry := limits[host]
		if now.After(entry.until) {
			entry = attempts{until: now.Add(time.Minute)}
		}
		if entry.count >= 12 {
			w.Header().Set("Retry-After", "60")
			apiError(w, problem(429, "Too many account attempts. Try again in a minute."))
			return true
		}
		entry.count++
		limits[host] = entry
		return false
	}
	a.addRecoveryRoutes(mux, limited)
	a.addGoogleRoutes(mux, limited)
	mux.HandleFunc("POST /market-api/customer/register", func(w http.ResponseWriter, r *http.Request) {
		if limited(w, r) {
			return
		}
		var in struct{ Name, Email, Mobile, Password string }
		if err := decode(w, r, &in); err != nil {
			apiError(w, err)
			return
		}
		in.Name = strings.TrimSpace(in.Name)
		in.Email = strings.ToLower(strings.TrimSpace(in.Email))
		mobile, phoneErr := normalizeCustomerMobile(in.Mobile)
		email, err := mail.ParseAddress(in.Email)
		if len(in.Name) < 2 || len(in.Name) > 120 || len(in.Email) > 254 || err != nil || email.Address != in.Email || phoneErr != nil {
			apiError(w, problem(400, "Enter your name, a valid email, and an Indian mobile number."))
			return
		}
		in.Mobile = mobile
		if err := validateNewCustomerPassword(in.Password); err != nil {
			apiError(w, err)
			return
		}
		id, err := newID()
		if err != nil {
			apiError(w, err)
			return
		}
		salt := randBytes(16)
		hash := passwordHash(in.Password, salt)
		tx, err := a.store.db.BeginTx(r.Context(), nil)
		if err != nil {
			apiError(w, err)
			return
		}
		defer tx.Rollback()
		result, err := tx.ExecContext(r.Context(), "INSERT INTO customers(id,name,email,mobile,salt,password_hash) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(email) DO NOTHING", id, in.Name, in.Email, in.Mobile, salt, hash)
		if err == nil {
			count, e := result.RowsAffected()
			err = e
			if count == 0 && err == nil {
				err = problem(409, "An account already uses this email. Sign in to continue.")
			}
		}
		if err != nil {
			apiError(w, err)
			return
		}
		previous, _ := r.Cookie(sessionCookie)
		session, err := rotateSession(r.Context(), tx, id, previous)
		if err == nil {
			err = tx.Commit()
		}
		if err != nil {
			apiError(w, err)
			return
		}
		a.sendCustomerSession(w, r, session, id, previous)
		if a.notifyCustomer != nil {
			a.notifyCustomer(customerMail{Kind: "welcome", Email: in.Email})
		}
		jsonResponse(w, 201, map[string]any{"customer": Customer{ID: id, Name: in.Name, Email: in.Email, Mobile: in.Mobile}})
	})
	mux.HandleFunc("POST /market-api/customer/login", func(w http.ResponseWriter, r *http.Request) {
		if limited(w, r) {
			return
		}
		var in struct{ Email, Password string }
		if err := decode(w, r, &in); err != nil {
			apiError(w, err)
			return
		}
		if len(in.Password) > 128 {
			apiError(w, problem(401, "Email or password is incorrect."))
			return
		}
		var c Customer
		salt, hash := make([]byte, 16), make([]byte, 32)
		err := a.store.db.QueryRowContext(r.Context(), "SELECT "+customerFields+",c.salt,c.password_hash FROM customers c WHERE c.email=$1", strings.ToLower(strings.TrimSpace(in.Email))).
			Scan(&c.ID, &c.Name, &c.Email, &c.Mobile, &c.Premium, &c.PaidOrders, &c.GoogleLinked, &salt, &hash)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			apiError(w, err)
			return
		}
		if subtle.ConstantTimeCompare(passwordHash(in.Password, salt), hash) != 1 || c.ID == "" {
			apiError(w, problem(401, "Email or password is incorrect."))
			return
		}
		tx, err := a.store.db.BeginTx(r.Context(), nil)
		if err != nil {
			apiError(w, err)
			return
		}
		defer tx.Rollback()
		previous, _ := r.Cookie(sessionCookie)
		// Serialize with a password reset and reject a password verified before the reset.
		var currentID string
		err = tx.QueryRowContext(r.Context(), "UPDATE customers SET password_hash=password_hash WHERE id=$1 AND password_hash=$2 RETURNING id", c.ID, hash).Scan(&currentID)
		if errors.Is(err, sql.ErrNoRows) {
			err = problem(401, "Email or password is incorrect.")
		}
		if err != nil {
			apiError(w, err)
			return
		}
		session, err := rotateSession(r.Context(), tx, currentID, previous)
		if err == nil {
			err = tx.Commit()
		}
		if err != nil {
			apiError(w, err)
			return
		}
		a.sendCustomerSession(w, r, session, c.ID, previous)
		jsonResponse(w, 200, map[string]any{"signedIn": true, "customer": c})
	})
	mux.HandleFunc("GET /market-api/customer", func(w http.ResponseWriter, r *http.Request) {
		c, err := a.customer(r)
		if err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 200, c)
	})
	mux.HandleFunc("POST /market-api/customer/logout", func(w http.ResponseWriter, r *http.Request) {
		if cookie, err := r.Cookie(sessionCookie); err == nil {
			sum := sha256.Sum256([]byte(cookie.Value))
			if _, err = a.store.db.ExecContext(r.Context(), "DELETE FROM customer_sessions WHERE hash=$1", sum[:]); err != nil {
				apiError(w, err)
				return
			}
			if a.redis != nil && len(cookie.Value) == 43 {
				var count int
				_ = a.redis.command(r.Context(), &count, "DEL", sessionCacheKey(sum))
			}
		}
		a.setCustomerCookie(w, r, "", -1)
		jsonResponse(w, 200, map[string]bool{"signedOut": true})
	})
	mux.HandleFunc("GET /market-api/customer/orders", func(w http.ResponseWriter, r *http.Request) {
		c, err := a.customer(r)
		if err != nil {
			apiError(w, err)
			return
		}
		rows, err := a.store.db.QueryContext(r.Context(), "SELECT "+receiptFields+" FROM orders WHERE customer_id=$1 ORDER BY order_seq DESC LIMIT 100", c.ID)
		if err != nil {
			apiError(w, err)
			return
		}
		receipts := []Receipt{}
		for rows.Next() {
			order, e := readReceipt(rows)
			if e != nil {
				rows.Close()
				apiError(w, e)
				return
			}
			receipts = append(receipts, order)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			apiError(w, err)
			return
		}
		for i := range receipts {
			receipts[i].Items, err = getLines(r.Context(), a.store.db, receipts[i].ID)
			if err != nil {
				apiError(w, err)
				return
			}
		}
		jsonResponse(w, 200, receipts)
	})
	mux.HandleFunc("POST /market-api/customer/premium", func(w http.ResponseWriter, r *http.Request) {
		c, err := a.customer(r)
		if err != nil {
			apiError(w, err)
			return
		}
		if c.Premium {
			apiError(w, problem(409, "Premium is already active."))
			return
		}
		ref, err := newID()
		if err != nil {
			apiError(w, err)
			return
		}
		_, err = a.store.db.ExecContext(r.Context(), "INSERT INTO memberships(customer_id,reference,amount) VALUES ($1,$2,$3) ON CONFLICT(customer_id) DO NOTHING", c.ID, ref, premiumPrice)
		if err != nil {
			apiError(w, err)
			return
		}
		var m membership
		err = a.store.db.QueryRowContext(r.Context(), "SELECT reference,amount,COALESCE(paid_at,'') FROM memberships WHERE customer_id=$1", c.ID).Scan(&m.Reference, &m.Amount, &m.PaidAt)
		if err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 200, m)
	})
	mux.HandleFunc("GET /market-api/operator/memberships", a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
		rows, err := a.store.db.QueryContext(r.Context(), "SELECT reference,amount,c.name FROM memberships m JOIN customers c ON c.id=m.customer_id WHERE m.paid_at IS NULL AND c.premium=0")
		if err != nil {
			apiError(w, err)
			return
		}
		defer rows.Close()
		values := []membership{}
		for rows.Next() {
			var m membership
			if err = rows.Scan(&m.Reference, &m.Amount, &m.Name); err != nil {
				apiError(w, err)
				return
			}
			values = append(values, m)
		}
		if err = rows.Err(); err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 200, values)
	}))
	mux.HandleFunc("POST /market-api/operator/orders/{id}/paid", a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
		a.confirmPayment(w, r, false)
	}))
	mux.HandleFunc("POST /market-api/operator/memberships/{id}/paid", a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
		a.confirmPayment(w, r, true)
	}))
}

func (a app) confirmPayment(w http.ResponseWriter, r *http.Request, subscription bool) {
	ctx, id := r.Context(), r.PathValue("id")
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		apiError(w, err)
		return
	}
	defer tx.Rollback()
	now := time.Now().UTC().Format(time.RFC3339Nano)
	var customer string
	if a.store.postgres {
		// Serialize payment confirmations for one customer before evaluating their latest paid orders.
		account := "SELECT customer_id FROM orders WHERE id=$1"
		if subscription {
			account = "SELECT customer_id FROM memberships WHERE reference=$1"
		}
		err := tx.QueryRowContext(ctx, "SELECT id FROM customers WHERE id=("+account+") FOR NO KEY UPDATE", id).Scan(&customer)
		if errors.Is(err, sql.ErrNoRows) {
			err = problem(404, "Payment reference not found.")
		}
		if err != nil {
			apiError(w, err)
			return
		}
	}
	query := "UPDATE orders SET paid_at=COALESCE(paid_at,$1) WHERE id=$2 AND customer_id IS NOT NULL AND (method<>'cod' OR delivery_status IN ('out_for_delivery','delivered')) RETURNING customer_id"
	if subscription {
		query = "UPDATE memberships SET paid_at=COALESCE(paid_at,$1) WHERE reference=$2 RETURNING customer_id"
	}
	err = tx.QueryRowContext(ctx, query, now, id).Scan(&customer)
	if errors.Is(err, sql.ErrNoRows) {
		err = problem(404, "Payment reference not found.")
	}
	if err == nil {
		if subscription {
			_, err = tx.ExecContext(ctx, "UPDATE customers SET premium=1 WHERE id=$1", customer)
		} else {
			_, err = tx.ExecContext(ctx, `UPDATE customers SET premium=1 WHERE id=$1 AND 2=(
    SELECT COUNT(*) FROM (SELECT paid_at FROM orders WHERE customer_id=$2 ORDER BY order_seq DESC LIMIT 2) AS recent WHERE paid_at IS NOT NULL)`, customer, customer)
		}
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		apiError(w, err)
		return
	}
	jsonResponse(w, 200, map[string]bool{"paid": true})
}
