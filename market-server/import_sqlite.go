package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"os"
	"strings"
	"time"
)

func runImportCommand(args []string) bool {
	if len(args) == 0 || args[0] != "import-sqlite" {
		return false
	}
	dsn := os.Getenv("DATABASE_URL")
	if len(args) != 2 || dsn == "" {
		log.Fatal("Usage: set DATABASE_URL, then run market-server import-sqlite <sqlite-file>")
	}
	info, err := os.Stat(args[1])
	if err != nil || !info.Mode().IsRegular() {
		log.Fatal("The existing SQLite database file could not be opened.")
	}
	destination, err := openPostgres(dsn, false)
	if err != nil {
		log.Fatal("Could not initialize the PostgreSQL destination. Check DATABASE_URL and schema permissions.")
	}
	defer destination.db.Close()
	if err := importSQLite(args[1], destination.db); err != nil {
		log.Fatal(err)
	}
	log.Print("SQLite data imported. Existing customers can sign in again with their current passwords.")
	return true
}

// Import from a consistent SQLite snapshot into a new Market Walk schema.
func importSQLite(path string, destination *sql.DB) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	source, err := sql.Open("sqlite", path)
	if err != nil {
		return errors.New("could not open SQLite source")
	}
	defer source.Close()
	source.SetMaxOpenConns(1)
	if _, err := source.ExecContext(ctx, "PRAGMA query_only=ON"); err != nil {
		return err
	}
	snapshot, err := source.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer snapshot.Rollback()
	tx, err := destination.BeginTx(ctx, nil)
	if err != nil {
		return errors.New("could not start PostgreSQL import")
	}
	defer tx.Rollback()
	if err := lockMarketSchema(ctx, tx); err != nil {
		return errors.New("could not lock PostgreSQL import")
	}

	tables := []struct{ name, fields string }{
		{"rooms", "id,label,subtitle,color,x,z,visual,position"},
		{"products", "id,name,description,category,brand,image,price,stock,room_id,archived,catalog_edited"},
		{"customers", "id,name,email,mobile,salt,password_hash,premium"},
		{"customer_google_identities", "subject,customer_id"},
		{"orders", "id,checkout_key,basket,total,created_at,currency,receipt_no,method,tendered,cash_change,customer_id,paid_at,order_seq,order_pricing,delivery_status,cancelled_at,pickup_status"},
		{"order_items", "order_id,product_id,name,quantity,unit_price"},
		{"memberships", "customer_id,reference,amount,paid_at"},
		{"premium_orders", "reference,customer_id,plan,amount,requested_at,paid_at,ends_at,starts_at"},
		{"inventory_movements", "id,product_id,change_count,stock_after,reason,order_id,recorded_at"},
		{"market_email_queue", "id,payload,next_attempt,sent_at"},
		{"product_photos", "id,mime,data"},
		{"delivery_zones", "prefix,fee,days,active"},
		{"market_coupons", "code,kind,value,minimum,active"},
	}
	for _, table := range tables {
		var exists bool
		if err := tx.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM "+table.name+")").Scan(&exists); err != nil {
			return fmt.Errorf("could not check the PostgreSQL %s table", table.name)
		}
		if exists {
			return errors.New("the PostgreSQL Market Walk schema already contains data; import into a new project before first startup")
		}
	}
	for _, table := range tables {
		fields := table.fields
		switch table.name {
		case "delivery_zones", "market_coupons", "customer_google_identities", "premium_orders", "inventory_movements", "market_email_queue":
			var present bool
			if err := snapshot.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=$1)", table.name).Scan(&present); err != nil {
				return err
			}
			if !present {
				continue
			}
		}
		var optional []struct{ name, present, missing string }
		switch table.name {
		case "orders":
			optional = []struct{ name, present, missing string }{
				{"order_seq", "COALESCE(order_seq,rowid)", "rowid"},
				{"order_pricing", "order_pricing", "'{}'"},
				{"delivery_status", "delivery_status", "''"},
				{"cancelled_at", "cancelled_at", "NULL"}, {"pickup_status", "pickup_status", "''"},
			}
		case "premium_orders":
			optional = []struct{ name, present, missing string }{{"starts_at", "starts_at", "NULL"}}
		}
		for _, column := range optional {
			var present bool
			if err := snapshot.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM pragma_table_info($1) WHERE name=$2)", table.name, column.name).Scan(&present); err != nil {
				return err
			}
			expr := column.missing
			if present {
				expr = column.present
			}
			fields = strings.Replace(fields, column.name, expr, 1)
		}
		if err := copyTable(ctx, snapshot, tx, table.name, fields, table.fields); err != nil {
			return err
		}
	}
	if err := backfillPremiumOrders(ctx, tx); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE market_counters SET value=(SELECT COALESCE(MAX(order_seq),0) FROM orders) WHERE name='receipt'"); err != nil {
		return errors.New("could not initialize the receipt counter")
	}
	if err := tx.Commit(); err != nil {
		return errors.New("could not commit PostgreSQL import")
	}
	return nil
}

func copyTable(ctx context.Context, source, target *sql.Tx, table, sourceFields, targetFields string) error {
	rows, err := source.QueryContext(ctx, "SELECT "+sourceFields+" FROM "+table)
	if err != nil {
		return fmt.Errorf("could not read SQLite %s", table)
	}
	defer rows.Close()
	count := 1 + strings.Count(targetFields, ",")
	// The order sequence expression may contain an extra comma only on the source side.
	values, pointers, params := make([]any, count), make([]any, count), make([]string, count)
	for i := range values {
		pointers[i], params[i] = &values[i], fmt.Sprintf("$%d", i+1)
	}
	statement := "INSERT INTO " + table + " (" + targetFields + ") VALUES (" + strings.Join(params, ",") + ")"
	for rows.Next() {
		if err := rows.Scan(pointers...); err != nil {
			return fmt.Errorf("could not read a row from SQLite %s", table)
		}
		if _, err := target.ExecContext(ctx, statement, values...); err != nil {
			return fmt.Errorf("could not copy a row into PostgreSQL %s", table)
		}
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("could not finish reading SQLite %s", table)
	}
	return nil
}
