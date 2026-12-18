package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"
)

const operatorCookie = "market_operator_session"
const operatorSessionSeconds = 8 * 60 * 60

func (a app) adminLoginConfigured() bool {
	return a.adminUsername != "" && len(a.adminPassword) >= 16
}

func matchesCredential(input, expected string) bool {
	left, right := sha256.Sum256([]byte(input)), sha256.Sum256([]byte(expected))
	return subtle.ConstantTimeCompare(left[:], right[:]) == 1
}

func (a app) operatorSessionHash(value string) []byte {
	// Including the configured credentials invalidates outstanding sessions on credential rotation.
	mac := hmac.New(sha256.New, []byte(a.adminPassword))
	mac.Write([]byte("market-operator-session:" + a.adminUsername + "\x00" + value))
	return mac.Sum(nil)
}

func (a app) setOperatorCookie(w http.ResponseWriter, r *http.Request, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: operatorCookie, Value: value, Path: "/market-api/operator",
		HttpOnly: true, Secure: a.secureRequest(r), SameSite: http.SameSiteStrictMode, MaxAge: age})
}

func (a app) operatorRequired(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if a.operator != "" && matchesCredential(r.Header.Get("Authorization"), "Bearer "+a.operator) {
			next(w, r)
			return
		}
		if cookie, err := r.Cookie(operatorCookie); err == nil && len(cookie.Value) == 43 && a.adminLoginConfigured() {
			var authorized int
			err = a.store.db.QueryRowContext(r.Context(),
				"SELECT 1 FROM operator_sessions WHERE hash=$1 AND expires>$2", a.operatorSessionHash(cookie.Value), time.Now().Unix()).Scan(&authorized)
			if err == nil {
				next(w, r)
				return
			}
			if !errors.Is(err, sql.ErrNoRows) {
				apiError(w, err)
				return
			}
		}
		apiError(w, problem(http.StatusUnauthorized, "Sign in as a staff member to continue."))
	}
}

func (a app) addOperatorAuthRoutes(mux *http.ServeMux) {
	var lock sync.Mutex
	var window time.Time
	var attempts int
	mux.HandleFunc("POST /market-api/operator/session", func(w http.ResponseWriter, r *http.Request) {
		if !a.adminLoginConfigured() {
			apiError(w, problem(503, "Staff sign-in is not configured on the server."))
			return
		}
		var credentials struct{ Username, Password string }
		if err := decode(w, r, &credentials); err != nil {
			apiError(w, err)
			return
		}
		lock.Lock()
		now := time.Now()
		if !now.Before(window) {
			window = now.Add(time.Minute)
			attempts = 0
		}
		if attempts >= 12 {
			lock.Unlock()
			w.Header().Set("Retry-After", "60")
			apiError(w, problem(429, "Too many sign-in attempts. Try again in a minute."))
			return
		}
		usernameOK := matchesCredential(strings.TrimSpace(credentials.Username), a.adminUsername)
		passwordOK := matchesCredential(credentials.Password, a.adminPassword)
		if !usernameOK || !passwordOK {
			attempts++
		} else {
			attempts = 0
		}
		lock.Unlock()
		if !usernameOK || !passwordOK {
			apiError(w, problem(401, "Username or password is incorrect."))
			return
		}
		ctx := r.Context()
		tx, err := a.store.db.BeginTx(ctx, nil)
		if err != nil {
			apiError(w, err)
			return
		}
		defer tx.Rollback()
		if _, err := tx.ExecContext(ctx, "DELETE FROM operator_sessions WHERE expires<=$1", now.Unix()); err != nil {
			apiError(w, err)
			return
		}
		if previous, err := r.Cookie(operatorCookie); err == nil && len(previous.Value) == 43 {
			if _, err := tx.ExecContext(ctx, "DELETE FROM operator_sessions WHERE hash=$1", a.operatorSessionHash(previous.Value)); err != nil {
				apiError(w, err)
				return
			}
		}
		value := base64.RawURLEncoding.EncodeToString(randBytes(32))
		if _, err := tx.ExecContext(ctx, "INSERT INTO operator_sessions (hash,expires) VALUES ($1,$2)", a.operatorSessionHash(value), now.Unix()+operatorSessionSeconds); err != nil {
			apiError(w, err)
			return
		}
		if err := tx.Commit(); err != nil {
			apiError(w, err)
			return
		}
		a.setOperatorCookie(w, r, value, operatorSessionSeconds)
		jsonResponse(w, 200, map[string]bool{"signedIn": true})
	})
	mux.HandleFunc("GET /market-api/operator/session", a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
		jsonResponse(w, 200, map[string]bool{"signedIn": true})
	}))
	mux.HandleFunc("DELETE /market-api/operator/session", func(w http.ResponseWriter, r *http.Request) {
		if cookie, err := r.Cookie(operatorCookie); err == nil && len(cookie.Value) == 43 {
			if _, err := a.store.db.ExecContext(r.Context(), "DELETE FROM operator_sessions WHERE hash=$1", a.operatorSessionHash(cookie.Value)); err != nil {
				apiError(w, err)
				return
			}
		}
		a.setOperatorCookie(w, r, "", -1)
		jsonResponse(w, 200, map[string]bool{"signedOut": true})
	})
}
