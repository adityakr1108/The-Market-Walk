package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"time"
)

type app struct {
	store             *StoreDB
	operator          string
	adminUsername     string
	adminPassword     string
	dist              string
	publicOrigin      *url.URL
	previewOrigins    []*url.URL
	secureCookies     bool
	sendRecoveryEmail recoveryMailer
	notifyCustomer    func(customerMail)
	redis             *redisREST
	verifyGoogle      func(context.Context, googleProof) (googleAccount, error)
}

func jsonResponse(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(data); err != nil {
		log.Printf("response failed: %v", err)
	}
}

func apiError(w http.ResponseWriter, err error) {
	var known requestError
	if errors.As(err, &known) {
		jsonResponse(w, known.status, map[string]string{"error": known.message})
		return
	}
	log.Printf("market request failed: %v", err)
	jsonResponse(w, http.StatusInternalServerError, map[string]string{"error": "The market could not complete that request."})
}

func decode(w http.ResponseWriter, r *http.Request, out any) error {
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if kind != "application/json" {
		return problem(http.StatusUnsupportedMediaType, "Send a JSON request.")
	}
	body := http.MaxBytesReader(w, r.Body, 24_000)
	defer body.Close()
	parser := json.NewDecoder(body)
	parser.DisallowUnknownFields()
	if err := parser.Decode(out); err != nil {
		var max *http.MaxBytesError
		if errors.As(err, &max) {
			return problem(http.StatusRequestEntityTooLarge, "Request is too large.")
		}
		return problem(http.StatusBadRequest, "The request is not valid JSON.")
	}
	if err := parser.Decode(new(any)); !errors.Is(err, io.EOF) {
		return problem(http.StatusBadRequest, "Send a single JSON object.")
	}
	return nil
}

func (a app) handler() http.Handler {
	mux := http.NewServeMux()
	a.addOperatorAuthRoutes(mux)
	a.addCatalogRoutes(mux)
	a.addCustomerRoutes(mux)
	a.addPremiumRoutes(mux)
	a.addPhotoRoutes(mux)
	a.addFulfillmentRoutes(mux)
	a.addOrderUpdateRoutes(mux)
	mux.HandleFunc("GET /market-api/health", func(w http.ResponseWriter, r *http.Request) {
		if err := a.store.db.PingContext(r.Context()); err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 200, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /market-api/store", func(w http.ResponseWriter, r *http.Request) {
		rooms, err := a.store.rooms(r.Context())
		if err != nil {
			apiError(w, err)
			return
		}
		products, err := a.store.products(r.Context())
		if err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 200, map[string]any{"name": "The Market Walk", "currency": currency, "locale": "en-IN",
			"billingPoint": map[string]float64{"x": 0, "z": -10.3}, "rooms": rooms, "products": products})
	})
	mux.HandleFunc("GET /market-api/products", func(w http.ResponseWriter, r *http.Request) {
		items, err := a.store.products(r.Context())
		if err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 200, items)
	})
	mux.HandleFunc("POST /market-api/quote", func(w http.ResponseWriter, r *http.Request) {
		var b Basket
		if err := decode(w, r, &b); err != nil {
			apiError(w, err)
			return
		}
		if err := validateBasket(b); err != nil {
			apiError(w, err)
			return
		}
		if customer, err := a.customer(r); err == nil {
			b.Premium = customer.Premium
		}
		q, err := quote(r.Context(), a.store.db, b, false)
		if err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 200, q)
	})
	mux.HandleFunc("POST /market-api/orders", func(w http.ResponseWriter, r *http.Request) {
		var b Basket
		if err := decode(w, r, &b); err != nil {
			apiError(w, err)
			return
		}
		customer, err := a.customer(r)
		if err != nil {
			apiError(w, err)
			return
		}
		b.CustomerID, b.Premium = customer.ID, customer.Premium
		b.Recipient, b.Mobile = customer.Name, customer.Mobile
		if b.Method != "counter" && b.Method != "cod" {
			apiError(w, problem(http.StatusBadRequest, "Choose pay at the counter or cash on delivery."))
			return
		}
		receipt, created, err := a.store.checkout(r.Context(), b)
		if err != nil {
			apiError(w, err)
			return
		}
		status := http.StatusOK
		if created {
			a.catalogChanged(r.Context())
			status = http.StatusCreated
			if a.notifyCustomer != nil {
				a.notifyCustomer(customerMail{Kind: "order", Email: customer.Email,
					OrderNumber: receipt.Number, OrderTotal: fmt.Sprintf("%s %d.%02d", receipt.Currency, receipt.Total/100, receipt.Total%100),
					PaymentMethod: receipt.Method})
			}
		}
		jsonResponse(w, status, receipt)
	})
	mux.HandleFunc("GET /market-api/orders/{id}", func(w http.ResponseWriter, r *http.Request) {
		customer, err := a.customer(r)
		if err != nil {
			apiError(w, err)
			return
		}
		receipt, err := readReceipt(a.store.db.QueryRowContext(r.Context(), "SELECT "+receiptFields+" FROM orders WHERE id=$1 AND customer_id=$2", r.PathValue("id"), customer.ID))
		if errors.Is(err, sql.ErrNoRows) {
			err = problem(http.StatusNotFound, "Receipt not found.")
		}
		if err != nil {
			apiError(w, err)
			return
		}
		receipt.Items, err = getLines(r.Context(), a.store.db, receipt.ID)
		if err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 200, receipt)
	})
	mux.HandleFunc("GET /market-api/operator/orders", a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
		rows, err := a.store.db.QueryContext(r.Context(), "SELECT "+receiptFields+" FROM orders ORDER BY created_at DESC LIMIT 100")
		if err != nil {
			apiError(w, err)
			return
		}
		receipts := []Receipt{}
		for rows.Next() {
			receipt, e := readReceipt(rows)
			if e != nil {
				rows.Close()
				apiError(w, e)
				return
			}
			receipts = append(receipts, receipt)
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
	}))
	mux.HandleFunc("PATCH /market-api/operator/products/{id}", a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
		var edit struct{ Stock, Price *int64 }
		if err := decode(w, r, &edit); err != nil {
			apiError(w, err)
			return
		}
		if (edit.Stock == nil && edit.Price == nil) || (edit.Stock != nil && (*edit.Stock < 0 || *edit.Stock > 100000)) || (edit.Price != nil && (*edit.Price < 0 || *edit.Price > 1_000_000_000)) {
			apiError(w, problem(http.StatusBadRequest, "Provide a valid stock count or price in paise."))
			return
		}
		id := r.PathValue("id")
		ctx := r.Context()
		tx, err := a.store.db.BeginTx(ctx, nil)
		if err != nil {
			apiError(w, err)
			return
		}
		defer tx.Rollback()
		previous, err := a.store.lockProductStock(ctx, tx, id)
		if err != nil {
			apiError(w, err)
			return
		}
		product, err := readProduct(tx.QueryRowContext(ctx, "UPDATE products SET stock=COALESCE($1,stock), price=COALESCE($2,price) WHERE id=$3 RETURNING "+productFields, edit.Stock, edit.Price, id))
		if err == nil {
			err = recordInventory(ctx, tx, id, product.Stock-previous, product.Stock, "admin", "")
		}
		if err == nil {
			err = tx.Commit()
		}
		if err != nil {
			apiError(w, err)
			return
		}
		a.catalogChanged(ctx)
		jsonResponse(w, 200, product)
	}))
	mux.HandleFunc("/market-api/", func(w http.ResponseWriter, r *http.Request) {
		apiError(w, problem(http.StatusNotFound, "Endpoint not found."))
	})
	if a.dist != "" {
		mux.HandleFunc("/", a.serveStatic)
	}
	return a.browserSecurity(mux)
}

func (a app) serveStatic(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "Method not allowed", 405)
		return
	}
	path := strings.TrimPrefix(r.URL.Path, "/")
	name := filepath.Join(a.dist, filepath.FromSlash(path))
	relative, err := filepath.Rel(a.dist, name)
	if err != nil || !filepath.IsLocal(relative) {
		http.NotFound(w, r)
		return
	}
	info, err := os.Stat(name)
	if err != nil || !info.Mode().IsRegular() {
		if filepath.Ext(path) != "" {
			http.NotFound(w, r)
			return
		}
		name = filepath.Join(a.dist, "index.html")
	}
	file, err := os.Open(name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer file.Close()
	info, err = file.Stat()
	if err != nil {
		http.NotFound(w, r)
		return
	}
	if strings.HasPrefix(path, "assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	if filepath.Ext(name) == ".webp" {
		w.Header().Set("Content-Type", "image/webp")
	}
	http.ServeContent(w, r, filepath.Base(name), info.ModTime(), file)
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	if runImportCommand(os.Args[1:]) {
		return
	}
	publicOrigin, err := parsePublicOrigin(os.Getenv("MARKET_PUBLIC_ORIGIN"))
	if err != nil {
		log.Fatal(err)
	}
	previewOrigins, err := parsePreviewOrigins(os.Getenv("MARKET_PREVIEW_ORIGINS"))
	if err != nil {
		log.Fatal(err)
	}
	dsn := os.Getenv("DATABASE_URL")
	dist := env("MARKET_DIST", "dist")
	if os.Getenv("MARKET_API_ONLY") == "1" {
		var invalid []string
		if strings.TrimSpace(dsn) == "" {
			invalid = append(invalid, "DATABASE_URL is missing or empty")
		}
		if publicOrigin == nil || publicOrigin.Scheme != "https" {
			invalid = append(invalid, "MARKET_PUBLIC_ORIGIN must be an HTTPS origin")
		}
		if len(invalid) > 0 {
			log.Fatal("Invalid API-only configuration: " + strings.Join(invalid, ". "))
		}
		dist = ""
	}
	var store *StoreDB
	if dsn != "" {
		store, err = openPostgres(dsn, true)
	} else {
		store, err = openStore(env("MARKET_DATABASE", filepath.Join("market-data", "galaxy.sqlite")))
	}
	if err != nil && dsn != "" {
		log.Fatal("Could not initialize PostgreSQL. Check the connection, TLS settings, and market_walk schema permissions.")
	}
	if err != nil {
		log.Fatal(err)
	}
	defer store.db.Close()
	recoveryMailer, notifyCustomer, queuedMailer := configuredMarketMail(publicOrigin)
	market := app{store: store, operator: os.Getenv("MARKET_OPERATOR_TOKEN"), adminUsername: strings.TrimSpace(os.Getenv("MARKET_ADMIN_USERNAME")), adminPassword: os.Getenv("MARKET_ADMIN_PASSWORD"), dist: dist, publicOrigin: publicOrigin, previewOrigins: previewOrigins, secureCookies: os.Getenv("MARKET_SECURE_COOKIES") == "1", sendRecoveryEmail: recoveryMailer, notifyCustomer: notifyCustomer, redis: configuredRedis(), verifyGoogle: configuredGoogleVerifier()}
	server := &http.Server{Addr: net.JoinHostPort(env("HOST", "127.0.0.1"), env("PORT", "4070")),
		Handler:           market.handler(),
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 12 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 45 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	if queuedMailer != nil {
		go func() {
			ticker := time.NewTicker(time.Minute)
			defer ticker.Stop()
			for {
				batch, cancel := context.WithTimeout(ctx, 45*time.Second)
				if err := market.processEmailQueue(batch, queuedMailer); err != nil && ctx.Err() == nil {
					log.Printf("could not process Market Walk email queue: %v", err)
				}
				cancel()
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
				}
			}
		}()
	}
	go func() {
		<-ctx.Done()
		c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := server.Shutdown(c); err != nil {
			log.Print(err)
		}
	}()
	log.Printf("The Market Walk running at http://%s", server.Addr)
	if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
