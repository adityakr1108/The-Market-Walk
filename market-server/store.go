package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"time"

	_ "modernc.org/sqlite"
)

//go:embed catalog.json
var seedJSON []byte

const currency = "INR"

type Room struct {
	ID       string  `json:"id"`
	Label    string  `json:"label"`
	Subtitle string  `json:"subtitle"`
	Color    string  `json:"color"`
	Visual   string  `json:"visual"`
	X        float64 `json:"x"`
	Z        float64 `json:"z"`
}

type Product struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Category    string `json:"category"`
	Brand       string `json:"brand"`
	Image       string `json:"image"`
	RoomID      string `json:"roomId"`
	Price       int64  `json:"price"`
	Stock       int64  `json:"stock"`
}

type BasketItem struct {
	ProductID string `json:"productId"`
	Quantity  int64  `json:"quantity"`
}

type Basket struct {
	Key           string             `json:"key"`
	Items         []BasketItem       `json:"items"`
	ExpectedTotal *int64             `json:"expectedTotal,omitempty"`
	Method        string             `json:"method,omitempty"`
	Tendered      *int64             `json:"tendered,omitempty"`
	CustomerID    string             `json:"-"`
	Premium       bool               `json:"-"`
	Fulfillment   FulfillmentRequest `json:"fulfillment"`
	Recipient     string             `json:"-"`
	Mobile        string             `json:"-"`
}

type Line struct {
	ProductID string `json:"productId"`
	Name      string `json:"name"`
	Quantity  int64  `json:"quantity"`
	UnitPrice int64  `json:"unitPrice"`
	Subtotal  int64  `json:"subtotal"`
	Stock     int64  `json:"stock,omitempty"`
}

type Quote struct {
	Key      string       `json:"key"`
	Total    int64        `json:"total"`
	Currency string       `json:"currency"`
	Items    []Line       `json:"items"`
	Pricing  OrderPricing `json:"pricing"`
}

type Receipt struct {
	ID             string       `json:"id"`
	Number         string       `json:"number,omitempty"`
	Total          int64        `json:"total"`
	Currency       string       `json:"currency"`
	CreatedAt      string       `json:"createdAt"`
	Method         string       `json:"method,omitempty"`
	Tendered       int64        `json:"tendered"`
	Change         int64        `json:"change"`
	Items          []Line       `json:"items"`
	PaidAt         string       `json:"paidAt,omitempty"`
	CustomerOrder  bool         `json:"customerOrder,omitempty"`
	Pricing        OrderPricing `json:"pricing"`
	DeliveryStatus string       `json:"deliveryStatus,omitempty"`
	CancelledAt    string       `json:"cancelledAt,omitempty"`
	PickupStatus   string       `json:"pickupStatus,omitempty"`
}

type StoreDB struct {
	db       *sql.DB
	postgres bool
}

type Querier interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

type requestError struct {
	status  int
	message string
}

func (e requestError) Error() string           { return e.message }
func problem(status int, message string) error { return requestError{status, message} }

func openStore(path string) (*StoreDB, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0750); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	for _, command := range []string{"PRAGMA journal_mode=WAL", "PRAGMA foreign_keys=ON", "PRAGMA busy_timeout=5000"} {
		if _, err = db.Exec(command); err != nil {
			db.Close()
			return nil, err
		}
	}
	s := &StoreDB{db: db}
	if err := s.migrate(true); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

func (s *StoreDB) migrate(seedCatalog bool) error {
	var seed struct {
		Rooms    []Room
		Products []Product
	}
	if err := json.Unmarshal(seedJSON, &seed); err != nil {
		return err
	}
	if len(seed.Rooms) == 0 || len(seed.Products) == 0 {
		return errors.New("empty shop seed")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if s.postgres {
		if err := lockMarketSchema(ctx, tx); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, "CREATE SCHEMA IF NOT EXISTS market_walk"); err != nil {
			return err
		}
	}
	_, err = tx.Exec(`
	CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, label TEXT NOT NULL, subtitle TEXT NOT NULL, color TEXT NOT NULL, x REAL NOT NULL, z REAL NOT NULL, visual TEXT NOT NULL, position INTEGER NOT NULL);
	CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL, brand TEXT NOT NULL, image TEXT NOT NULL, price INTEGER NOT NULL CHECK(price>=0), stock INTEGER NOT NULL CHECK(stock>=0));
	CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, checkout_key TEXT NOT NULL UNIQUE, basket TEXT NOT NULL, total BIGINT NOT NULL CHECK(total>=0), created_at TEXT NOT NULL);
	CREATE TABLE IF NOT EXISTS order_items (order_id TEXT NOT NULL REFERENCES orders(id), product_id TEXT NOT NULL REFERENCES products(id), name TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0), unit_price INTEGER NOT NULL CHECK(unit_price>=0), PRIMARY KEY(order_id,product_id));
	CREATE TABLE IF NOT EXISTS customers (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, mobile TEXT NOT NULL, salt BYTEA NOT NULL, password_hash BYTEA NOT NULL, premium INTEGER NOT NULL DEFAULT 0);
	CREATE TABLE IF NOT EXISTS customer_google_identities (subject TEXT PRIMARY KEY, customer_id TEXT NOT NULL UNIQUE REFERENCES customers(id) ON DELETE CASCADE);
	CREATE TABLE IF NOT EXISTS customer_google_nonces (nonce TEXT PRIMARY KEY, expires BIGINT NOT NULL);
	CREATE INDEX IF NOT EXISTS market_google_nonce_expiry ON customer_google_nonces(expires);
	CREATE TABLE IF NOT EXISTS customer_sessions (hash BYTEA PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id), expires BIGINT NOT NULL);
	CREATE TABLE IF NOT EXISTS customer_password_resets (customer_id TEXT PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE, token_hash BYTEA NOT NULL UNIQUE, expires BIGINT NOT NULL, retry_at BIGINT NOT NULL);
	CREATE TABLE IF NOT EXISTS operator_sessions (hash BYTEA PRIMARY KEY, expires BIGINT NOT NULL);
	CREATE TABLE IF NOT EXISTS memberships (customer_id TEXT PRIMARY KEY REFERENCES customers(id), reference TEXT NOT NULL UNIQUE, amount INTEGER NOT NULL, paid_at TEXT);
	CREATE TABLE IF NOT EXISTS premium_orders (reference TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id), plan TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0), requested_at TEXT, paid_at TEXT, ends_at BIGINT);
	CREATE UNIQUE INDEX IF NOT EXISTS one_pending_premium_order ON premium_orders(customer_id) WHERE paid_at IS NULL;
	CREATE INDEX IF NOT EXISTS premium_orders_by_customer ON premium_orders(customer_id,ends_at);
	CREATE TABLE IF NOT EXISTS product_photos (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BYTEA NOT NULL);
	CREATE TABLE IF NOT EXISTS market_counters (name TEXT PRIMARY KEY, value BIGINT NOT NULL);
	CREATE TABLE IF NOT EXISTS delivery_zones (prefix TEXT PRIMARY KEY, fee BIGINT NOT NULL, days INTEGER NOT NULL, active INTEGER NOT NULL);
	CREATE TABLE IF NOT EXISTS market_coupons (code TEXT PRIMARY KEY, kind TEXT NOT NULL, value BIGINT NOT NULL, minimum BIGINT NOT NULL, active INTEGER NOT NULL);
	CREATE TABLE IF NOT EXISTS inventory_movements (id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), change_count BIGINT NOT NULL, stock_after BIGINT NOT NULL, reason TEXT NOT NULL, order_id TEXT, recorded_at TEXT NOT NULL);
	CREATE INDEX IF NOT EXISTS market_inventory_recent ON inventory_movements(recorded_at DESC);
	CREATE TABLE IF NOT EXISTS market_email_queue (id TEXT PRIMARY KEY, payload TEXT NOT NULL, next_attempt BIGINT NOT NULL, sent_at BIGINT);
	`)
	if err != nil {
		return err
	}
	for _, column := range []struct{ table, name, kind string }{
		{"products", "room_id", "TEXT REFERENCES rooms(id)"},
		{"products", "archived", "INTEGER NOT NULL DEFAULT 0"},
		{"products", "catalog_edited", "INTEGER NOT NULL DEFAULT 0"},
		{"orders", "currency", "TEXT NOT NULL DEFAULT 'USD'"},
		{"orders", "receipt_no", "TEXT"},
		{"orders", "method", "TEXT NOT NULL DEFAULT ''"},
		{"orders", "tendered", "BIGINT NOT NULL DEFAULT 0"},
		{"orders", "cash_change", "BIGINT NOT NULL DEFAULT 0"},
		{"orders", "customer_id", "TEXT REFERENCES customers(id)"},
		{"orders", "paid_at", "TEXT"},
		{"orders", "order_seq", "BIGINT"},
		{"orders", "order_pricing", "TEXT NOT NULL DEFAULT '{}'"},
		{"orders", "delivery_status", "TEXT NOT NULL DEFAULT ''"},
		{"orders", "cancelled_at", "TEXT"},
		{"orders", "pickup_status", "TEXT NOT NULL DEFAULT ''"},
		{"premium_orders", "starts_at", "TEXT"},
	} {
		if s.postgres {
			if _, err := tx.Exec("ALTER TABLE " + column.table + " ADD COLUMN IF NOT EXISTS " + column.name + " " + column.kind); err != nil {
				return err
			}
			continue
		}
		var found int
		if err := tx.QueryRow("SELECT count(*) FROM pragma_table_info($1) WHERE name=$2", column.table, column.name).Scan(&found); err != nil {
			return err
		}
		if found == 0 {
			if _, err := tx.Exec("ALTER TABLE " + column.table + " ADD COLUMN " + column.name + " " + column.kind); err != nil {
				return err
			}
		}
	}
	if !s.postgres {
		if _, err := tx.Exec("UPDATE orders SET order_seq=rowid WHERE order_seq IS NULL"); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`INSERT INTO market_counters (name,value)
		VALUES ('receipt', (SELECT COALESCE(MAX(order_seq),0) FROM orders))
		ON CONFLICT (name) DO UPDATE SET value=excluded.value WHERE market_counters.value<excluded.value`); err != nil {
		return err
	}
	if _, err := tx.Exec("CREATE INDEX IF NOT EXISTS market_customer_orders ON orders(customer_id, order_seq DESC)"); err != nil {
		return err
	}
	if _, err := tx.Exec("CREATE UNIQUE INDEX IF NOT EXISTS market_receipt_numbers ON orders(receipt_no)"); err != nil {
		return err
	}
	if err := backfillPremiumOrders(ctx, tx); err != nil {
		return err
	}
	if !seedCatalog {
		return tx.Commit()
	}
	for index, room := range seed.Rooms {
		_, err := tx.Exec(`INSERT INTO rooms VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO UPDATE SET
			label=excluded.label, subtitle=excluded.subtitle, color=excluded.color, x=excluded.x, z=excluded.z, visual=excluded.visual, position=excluded.position`,
			room.ID, room.Label, room.Subtitle, room.Color, room.X, room.Z, room.Visual, index)
		if err != nil {
			return err
		}
	}
	for _, p := range seed.Products {
		// Update default merchandising without replacing an operator's edits or resurrecting archived products.
		_, err := tx.Exec(`INSERT INTO products (id,name,description,category,brand,image,price,stock,room_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
			ON CONFLICT(id) DO UPDATE SET image=excluded.image, room_id=excluded.room_id, category=excluded.category
			WHERE products.catalog_edited=0 AND products.archived=0`,
			p.ID, p.Name, p.Description, p.Category, p.Brand, p.Image, p.Price, p.Stock, p.RoomID)
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}

const productFields = "id,name,description,category,brand,image,price,stock,room_id"

type scanner interface{ Scan(...any) error }

func readProduct(row scanner) (p Product, err error) {
	err = row.Scan(&p.ID, &p.Name, &p.Description, &p.Category, &p.Brand, &p.Image, &p.Price, &p.Stock, &p.RoomID)
	return
}

func (s *StoreDB) products(ctx context.Context) ([]Product, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT "+productFields+" FROM products WHERE room_id IS NOT NULL AND archived=0 ORDER BY category,name")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Product{}
	for rows.Next() {
		p, err := readProduct(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, p)
	}
	return items, rows.Err()
}

func (s *StoreDB) rooms(ctx context.Context) ([]Room, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT id,label,subtitle,color,x,z,visual FROM rooms ORDER BY position")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Room{}
	for rows.Next() {
		var room Room
		if err := rows.Scan(&room.ID, &room.Label, &room.Subtitle, &room.Color, &room.X, &room.Z, &room.Visual); err != nil {
			return nil, err
		}
		items = append(items, room)
	}
	return items, rows.Err()
}

var idPattern = regexp.MustCompile("^[a-z0-9-]{1,100}$")
var keyPattern = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

func validateBasket(b Basket) error {
	if !keyPattern.MatchString(b.Key) || len(b.Items) < 1 || len(b.Items) > 60 {
		return problem(http.StatusBadRequest, "A checkout key and a basket of 1–60 products are required.")
	}
	found := make(map[string]bool, len(b.Items))
	for _, item := range b.Items {
		if !idPattern.MatchString(item.ProductID) || item.Quantity < 1 || item.Quantity > 20 || found[item.ProductID] {
			return problem(http.StatusBadRequest, "Each product must appear once with a quantity from 1 to 20.")
		}
		found[item.ProductID] = true
	}
	return nil
}

func quote(ctx context.Context, q Querier, b Basket, lockProducts bool) (Quote, error) {
	result := Quote{Key: b.Key, Currency: currency, Items: make([]Line, 0, len(b.Items))}
	query := "SELECT " + productFields + " FROM products WHERE id=$1 AND room_id IS NOT NULL AND archived=0"
	if lockProducts {
		query += " FOR UPDATE"
	}
	for _, item := range b.Items {
		p, err := readProduct(q.QueryRowContext(ctx, query, item.ProductID))
		if errors.Is(err, sql.ErrNoRows) {
			return Quote{}, problem(http.StatusNotFound, "A product is no longer in the market.")
		}
		if err != nil {
			return Quote{}, err
		}
		if p.RoomID == "premium" && !b.Premium {
			return Quote{}, problem(http.StatusForbidden, "Premium is required to purchase this item.")
		}
		subtotal := p.Price * item.Quantity
		result.Total += subtotal
		result.Items = append(result.Items, Line{p.ID, p.Name, item.Quantity, p.Price, subtotal, p.Stock})
	}
	pricing, err := orderPricing(ctx, q, b.Fulfillment, result.Total)
	if err != nil {
		return Quote{}, err
	}
	merchandiseDue := pricing.Subtotal - pricing.Discount
	if b.Premium {
		pricing.PremiumDiscount = merchandiseDue / 10
	}
	result.Pricing = pricing
	result.Total = merchandiseDue - pricing.PremiumDiscount + pricing.DeliveryFee
	return result, nil
}

const receiptFields = "id,COALESCE(receipt_no,''),total,currency,created_at,method,tendered,cash_change,COALESCE(paid_at,''),customer_id IS NOT NULL,order_pricing,delivery_status,COALESCE(cancelled_at,''),pickup_status"

func readReceipt(row scanner) (r Receipt, err error) {
	var details string
	err = row.Scan(&r.ID, &r.Number, &r.Total, &r.Currency, &r.CreatedAt, &r.Method, &r.Tendered, &r.Change, &r.PaidAt, &r.CustomerOrder, &details, &r.DeliveryStatus, &r.CancelledAt, &r.PickupStatus)
	if err == nil {
		err = json.Unmarshal([]byte(details), &r.Pricing)
	}
	if details == "{}" {
		r.Pricing.Subtotal = r.Total
	}
	return
}

func getLines(ctx context.Context, q Querier, id string) ([]Line, error) {
	rows, err := q.QueryContext(ctx, "SELECT product_id,name,quantity,unit_price FROM order_items WHERE order_id=$1 ORDER BY name", id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Line{}
	for rows.Next() {
		var line Line
		if err := rows.Scan(&line.ProductID, &line.Name, &line.Quantity, &line.UnitPrice); err != nil {
			return nil, err
		}
		line.Subtotal = line.Quantity * line.UnitPrice
		items = append(items, line)
	}
	return items, rows.Err()
}

func newID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	b[6] = (b[6] & 15) | 64
	b[8] = (b[8] & 63) | 128
	h := hex.EncodeToString(b[:])
	return h[:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:], nil
}

func (s *StoreDB) checkout(ctx context.Context, b Basket) (Receipt, bool, error) {
	if err := validateBasket(b); err != nil {
		return Receipt{}, false, err
	}
	b.Fulfillment.normalize()
	if b.Method == "cod" {
		if !pinPattern.MatchString(b.Fulfillment.PIN) || len(b.Fulfillment.Address) < 10 || len(b.Fulfillment.Address) > 400 {
			return Receipt{}, false, problem(400, "Enter a complete delivery address and a valid PIN.")
		}
	} else if b.Fulfillment.PIN != "" || b.Fulfillment.Address != "" {
		return Receipt{}, false, problem(400, "Choose delivery to use a delivery address.")
	}
	sort.Slice(b.Items, func(i, j int) bool { return b.Items[i].ProductID < b.Items[j].ProductID })
	// Use the existing pair format so checkout keys also survive the server migration.
	items := make([][2]any, 0, len(b.Items))
	for _, item := range b.Items {
		items = append(items, [2]any{item.ProductID, item.Quantity})
	}
	snapshot, err := json.Marshal(items)
	if err != nil {
		return Receipt{}, false, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Receipt{}, false, err
	}
	defer tx.Rollback()
	if s.postgres {
		// Serialize retries of the same checkout key before checking for its receipt.
		if _, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(116877330, hashtext($1))", b.Key); err != nil {
			return Receipt{}, false, err
		}
	}
	var previousBasket string
	var previousOwner string
	err = tx.QueryRowContext(ctx, "SELECT basket,COALESCE(customer_id,'') FROM orders WHERE checkout_key=$1", b.Key).Scan(&previousBasket, &previousOwner)
	if err == nil {
		if previousBasket != string(snapshot) || previousOwner != b.CustomerID {
			return Receipt{}, false, problem(http.StatusConflict, "That checkout was already used for another basket.")
		}
		r, err := readReceipt(tx.QueryRowContext(ctx, "SELECT "+receiptFields+" FROM orders WHERE checkout_key=$1", b.Key))
		if err != nil {
			return Receipt{}, false, err
		}
		if r.Pricing.FulfillmentRequest != b.Fulfillment || r.Method != b.Method {
			return Receipt{}, false, problem(409, "That checkout key already has different delivery or discount details.")
		}
		r.Items, err = getLines(ctx, tx, r.ID)
		return r, false, err
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return Receipt{}, false, err
	}

	q, err := quote(ctx, tx, b, s.postgres)
	if err != nil {
		return Receipt{}, false, err
	}
	if b.ExpectedTotal == nil || *b.ExpectedTotal != q.Total {
		return Receipt{}, false, problem(http.StatusConflict, "Review the current total before completing billing.")
	}
	for _, line := range q.Items {
		if line.Quantity > line.Stock {
			return Receipt{}, false, problem(http.StatusConflict, fmt.Sprintf("Only %d available for %s.", line.Stock, line.Name))
		}
	}
	var tendered, change int64
	switch b.Method {
	case "counter", "cod":
		if b.Tendered != nil {
			return Receipt{}, false, problem(http.StatusBadRequest, "Amount received is only used for cash.")
		}
	case "cash":
		if b.Tendered == nil || *b.Tendered < q.Total || *b.Tendered > 1_000_000_000_000 {
			return Receipt{}, false, problem(http.StatusBadRequest, "Enter a cash amount that covers the total.")
		}
		tendered = *b.Tendered
		change = tendered - q.Total
	default:
		return Receipt{}, false, problem(http.StatusBadRequest, "Choose cash or pay at the counter.")
	}
	id, err := newID()
	if err != nil {
		return Receipt{}, false, err
	}
	now := time.Now().UTC()
	utc := now.Format(time.RFC3339Nano)
	var index int64
	if err := tx.QueryRowContext(ctx, "UPDATE market_counters SET value=value+1 WHERE name='receipt' RETURNING value").Scan(&index); err != nil {
		return Receipt{}, false, err
	}
	number := fmt.Sprintf("MW-%s-%06d", now.In(time.FixedZone("IST", 19800)).Format("20060102"), index)
	status := ""
	if b.Method == "cod" {
		status = "pending"
		q.Pricing.Recipient, q.Pricing.Mobile = b.Recipient, b.Mobile
	}
	pricing, err := json.Marshal(q.Pricing)
	if err != nil {
		return Receipt{}, false, err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO orders(id,checkout_key,basket,total,created_at,currency,method,tendered,cash_change,customer_id,order_seq,receipt_no,order_pricing,delivery_status)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, id, b.Key, string(snapshot), q.Total, utc, currency, b.Method, tendered, change, b.CustomerID, index, number, string(pricing), status); err != nil {
		return Receipt{}, false, err
	}
	for _, line := range q.Items {
		var remaining int64
		err := tx.QueryRowContext(ctx, "UPDATE products SET stock=stock-$1 WHERE id=$2 AND stock>=$3 RETURNING stock", line.Quantity, line.ProductID, line.Quantity).Scan(&remaining)
		if errors.Is(err, sql.ErrNoRows) {
			return Receipt{}, false, problem(http.StatusConflict, "Stock changed. Review your basket.")
		}
		if err != nil {
			return Receipt{}, false, err
		}
		if err := recordInventory(ctx, tx, line.ProductID, -line.Quantity, remaining, "purchase", id); err != nil {
			return Receipt{}, false, err
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO order_items VALUES ($1,$2,$3,$4,$5)", id, line.ProductID, line.Name, line.Quantity, line.UnitPrice); err != nil {
			return Receipt{}, false, err
		}
	}
	lines, err := getLines(ctx, tx, id)
	if err != nil {
		return Receipt{}, false, err
	}
	if err = tx.Commit(); err != nil {
		return Receipt{}, false, err
	}
	return Receipt{ID: id, Number: number, Total: q.Total, Currency: currency, CreatedAt: utc, Method: b.Method, Tendered: tendered, Change: change, Items: lines, Pricing: q.Pricing, DeliveryStatus: status}, true, nil
}
