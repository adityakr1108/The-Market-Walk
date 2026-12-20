package main

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

const premiumAccess = `(c.premium=1 OR EXISTS (SELECT 1 FROM premium_orders p
	WHERE p.customer_id=c.id AND p.paid_at IS NOT NULL AND p.ends_at>$2))`

type premiumPlan struct {
	ID     string `json:"id"`
	Label  string `json:"label"`
	Amount int    `json:"amount"`
}

type premiumOrder struct {
	Reference   string `json:"reference"`
	Plan        string `json:"plan"`
	Amount      int    `json:"amount"`
	Status      string `json:"status"`
	RequestedAt string `json:"requestedAt,omitempty"`
	StartsAt    string `json:"startsAt,omitempty"`
	EndsAt      string `json:"endsAt,omitempty"`
	Name        string `json:"name,omitempty"`
}

func premiumPlans() []premiumPlan {
	plans := []premiumPlan{{"30-days", "30 days", 9900}}
	for _, config := range []struct {
		plan premiumPlan
		env  string
	}{
		{premiumPlan{"6-months", "6 months", 49900}, "MARKET_PREMIUM_6_MONTHS_PRICE_PAISE"},
		{premiumPlan{"1-year", "1 year", 89900}, "MARKET_PREMIUM_1_YEAR_PRICE_PAISE"},
	} {
		plan := config.plan
		if price, err := strconv.ParseInt(strings.TrimSpace(os.Getenv(config.env)), 10, 32); err == nil && price > 0 {
			plan.Amount = int(price)
		}
		plans = append(plans, plan)
	}
	return plans
}

func premiumEnd(plan string, start time.Time) time.Time {
	switch plan {
	case "30-days":
		return start.AddDate(0, 0, 30)
	case "6-months", "1-year":
		months := 6
		if plan == "1-year" {
			months = 12
		}
		first := time.Date(start.Year(), start.Month(), 1, start.Hour(), start.Minute(), start.Second(), 0, time.UTC).AddDate(0, months, 0)
		lastDay := first.AddDate(0, 1, -1).Day()
		return first.AddDate(0, 0, min(start.Day(), lastDay)-1)
	default:
		return time.Time{}
	}
}

func backfillPremiumOrders(ctx context.Context, tx *sql.Tx) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO premium_orders (reference,customer_id,plan,amount,paid_at)
		SELECT reference,customer_id,'legacy',amount,paid_at FROM memberships WHERE 1=1
		ON CONFLICT DO NOTHING`)
	return err
}

const premiumOrderColumns = `p.reference,p.plan,p.amount,COALESCE(p.requested_at,''),COALESCE(p.starts_at,p.paid_at,''),p.ends_at`

func readPremiumOrder(row interface{ Scan(...any) error }, now time.Time, staff bool) (premiumOrder, error) {
	var order premiumOrder
	var end sql.NullInt64
	fields := []any{&order.Reference, &order.Plan, &order.Amount, &order.RequestedAt, &order.StartsAt, &end}
	if staff {
		fields = append(fields, &order.Name)
	}
	if err := row.Scan(fields...); err != nil {
		return order, err
	}
	order.Status = "pending"
	if order.StartsAt != "" {
		order.Status = "active"
		if start, err := time.Parse(time.RFC3339, order.StartsAt); err == nil && start.After(now) {
			order.Status = "scheduled"
		}
	}
	if end.Valid {
		expiry := time.Unix(end.Int64, 0).UTC()
		order.EndsAt = expiry.Format(time.RFC3339)
		if !now.Before(expiry) {
			order.Status = "expired"
		}
	}
	return order, nil
}

func (a app) listPremiumOrders(ctx context.Context, customerID string) ([]premiumOrder, error) {
	staff := customerID == ""
	query := `SELECT ` + premiumOrderColumns + ` FROM premium_orders p WHERE p.customer_id=$1`
	args := []any{customerID}
	if staff {
		query = `SELECT ` + premiumOrderColumns + `,c.name FROM premium_orders p JOIN customers c ON c.id=p.customer_id`
		args = nil
	}
	rows, err := a.store.db.QueryContext(ctx, query+
		` ORDER BY CASE WHEN p.paid_at IS NULL THEN 0 ELSE 1 END, COALESCE(p.paid_at,p.requested_at,'') DESC,p.reference`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	orders := []premiumOrder{}
	now := time.Now()
	for rows.Next() {
		order, err := readPremiumOrder(rows, now, staff)
		if err != nil {
			return nil, err
		}
		orders = append(orders, order)
	}
	return orders, rows.Err()
}

func lockPremiumCustomer(ctx context.Context, tx *sql.Tx, id string) error {
	// Serialize requests and confirmations against the same account in either database.
	_, err := tx.ExecContext(ctx, `UPDATE customers SET premium=premium WHERE id=$1`, id)
	return err
}

func (a app) requestPremiumOrder(ctx context.Context, id string, plan premiumPlan) (premiumOrder, error) {
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		return premiumOrder{}, err
	}
	defer tx.Rollback()
	if err := lockPremiumCustomer(ctx, tx, id); err != nil {
		return premiumOrder{}, err
	}
	now := time.Now().UTC()
	query := `SELECT ` + premiumOrderColumns + ` FROM premium_orders p WHERE p.customer_id=$1 AND p.paid_at IS NULL`
	order, err := readPremiumOrder(tx.QueryRowContext(ctx, query, id), now, false)
	if err == nil {
		if order.Plan != plan.ID && order.Plan != "legacy" {
			return order, problem(409, "You already have a Premium order awaiting payment.")
		}
		return order, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return order, err
	}
	var active bool
	if err := tx.QueryRowContext(ctx, `SELECT c.premium=1 OR EXISTS (SELECT 1 FROM premium_orders p
		WHERE p.customer_id=c.id AND p.paid_at IS NOT NULL AND p.starts_at>$2 AND p.ends_at>$3)
		FROM customers c WHERE c.id=$1`, id, now.Truncate(time.Second).Format(time.RFC3339), now.Unix()).Scan(&active); err != nil {
		return order, err
	}
	if active {
		return order, problem(409, "You already have lifetime Premium or a scheduled renewal.")
	}
	reference, err := newID()
	if err != nil {
		return order, err
	}
	requested := now.Format(time.RFC3339Nano)
	_, err = tx.ExecContext(ctx, `INSERT INTO premium_orders(reference,customer_id,plan,amount,requested_at) VALUES ($1,$2,$3,$4,$5)`,
		reference, id, plan.ID, plan.Amount, requested)
	if err == nil {
		err = tx.Commit()
	}
	return premiumOrder{Reference: reference, Plan: plan.ID, Amount: plan.Amount, RequestedAt: requested, Status: "pending"}, err
}

func (a app) confirmPremiumOrder(ctx context.Context, reference string) error {
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var customerID string
	// Begin with a write so concurrent SQLite confirmations can acquire the write lock before reading.
	err = tx.QueryRowContext(ctx, `UPDATE customers SET premium=premium WHERE id=(SELECT customer_id FROM premium_orders WHERE reference=$1) RETURNING id`, reference).Scan(&customerID)
	if errors.Is(err, sql.ErrNoRows) {
		return problem(404, "Payment reference not found.")
	}
	if err != nil {
		return err
	}
	var plan string
	var paid sql.NullString
	if err := tx.QueryRowContext(ctx, `SELECT plan,paid_at FROM premium_orders WHERE reference=$1`, reference).Scan(&plan, &paid); err != nil {
		return err
	}
	if paid.Valid {
		return nil
	}
	paidAt := time.Now().UTC().Truncate(time.Second)
	start := paidAt
	if plan != "legacy" {
		var priorEnd sql.NullInt64
		if err := tx.QueryRowContext(ctx, "SELECT MAX(ends_at) FROM premium_orders WHERE customer_id=$1 AND paid_at IS NOT NULL", customerID).Scan(&priorEnd); err != nil {
			return err
		}
		if priorEnd.Valid && priorEnd.Int64 > start.Unix() {
			start = time.Unix(priorEnd.Int64, 0).UTC()
		}
	}
	var end any
	if expiry := premiumEnd(plan, start); !expiry.IsZero() {
		end = expiry.Unix()
	}
	if _, err = tx.ExecContext(ctx, `UPDATE premium_orders SET paid_at=$1,ends_at=$2,starts_at=$3 WHERE reference=$4`,
		paidAt.Format(time.RFC3339), end, start.Format(time.RFC3339), reference); err != nil {
		return err
	}
	if plan == "legacy" {
		if _, err = tx.ExecContext(ctx, `UPDATE customers SET premium=1 WHERE id=$1`, customerID); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (a app) addPremiumRoutes(mux *http.ServeMux) {
	plans := premiumPlans()
	mux.HandleFunc("GET /market-api/customer/premium", func(w http.ResponseWriter, r *http.Request) {
		customer, err := a.customer(r)
		if err != nil {
			apiError(w, err)
			return
		}
		orders, err := a.listPremiumOrders(r.Context(), customer.ID)
		if err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 200, map[string]any{"plans": plans, "orders": orders})
	})
	mux.HandleFunc("POST /market-api/customer/premium", func(w http.ResponseWriter, r *http.Request) {
		customer, err := a.customer(r)
		if err != nil {
			apiError(w, err)
			return
		}
		var input struct{ Plan string }
		if err = decode(w, r, &input); err != nil {
			apiError(w, err)
			return
		}
		if input.Plan == "" {
			input.Plan = "30-days"
		}
		for _, plan := range plans {
			if plan.ID == input.Plan {
				order, err := a.requestPremiumOrder(r.Context(), customer.ID, plan)
				if err != nil {
					apiError(w, err)
					return
				}
				jsonResponse(w, 200, order)
				return
			}
		}
		apiError(w, problem(400, "This Premium plan is unavailable."))
	})
	mux.HandleFunc("GET /market-api/operator/memberships", a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
		orders, err := a.listPremiumOrders(r.Context(), "")
		if err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 200, orders)
	}))
	mux.HandleFunc("POST /market-api/operator/memberships/{id}/paid", a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
		if err := a.confirmPremiumOrder(r.Context(), r.PathValue("id")); err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 200, map[string]bool{"paid": true})
	}))
}
