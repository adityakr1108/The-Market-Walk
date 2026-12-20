package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"time"
)

func queueEmail(ctx context.Context, db interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}, id string, message customerMail) error {
	data, err := json.Marshal(message)
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx, `INSERT INTO market_email_queue(id,payload,next_attempt) VALUES($1,$2,0) ON CONFLICT(id) DO NOTHING`, id, string(data))
	return err
}

func queueOrderStatus(ctx context.Context, tx *sql.Tx, customer, id, reference, status string) error {
	if status == "packed" {
		return nil
	}
	var email string
	if err := tx.QueryRowContext(ctx, "SELECT email FROM customers WHERE id=$1", customer).Scan(&email); err != nil {
		return err
	}
	return queueEmail(ctx, tx, "order-"+id+"-"+status, customerMail{Kind: "order_status", Email: email, OrderNumber: reference, Status: status})
}

func (a app) processEmailQueue(ctx context.Context, send func(context.Context, customerMail) error) error {
	now := time.Now().UTC()
	rows, err := a.store.db.QueryContext(ctx, `SELECT p.reference,c.email,p.ends_at FROM premium_orders p
		JOIN customers c ON c.id=p.customer_id WHERE p.paid_at IS NOT NULL AND p.ends_at>$1 AND p.ends_at<=$2 AND c.premium=0
		AND NOT EXISTS (SELECT 1 FROM market_email_queue q WHERE q.id='premium-' || p.reference)
		AND NOT EXISTS (SELECT 1 FROM premium_orders r WHERE r.customer_id=c.id AND r.paid_at IS NOT NULL AND r.ends_at>p.ends_at)
		LIMIT 100`, now.Unix(), now.AddDate(0, 0, 7).Unix())
	if err != nil {
		return err
	}
	type reminder struct {
		id, email string
		expiry    int64
	}
	var reminders []reminder
	for rows.Next() {
		var item reminder
		if err := rows.Scan(&item.id, &item.email, &item.expiry); err != nil {
			rows.Close()
			return err
		}
		reminders = append(reminders, item)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, item := range reminders {
		message := customerMail{Kind: "premium_expiry", Email: item.email, ExpiresAt: item.expiry}
		if err := queueEmail(ctx, a.store.db, "premium-"+item.id, message); err != nil {
			return err
		}
	}
	for range 20 {
		var id, payload string
		now = time.Now()
		err := a.store.db.QueryRowContext(ctx, `UPDATE market_email_queue SET next_attempt=$1
			WHERE id=(SELECT id FROM market_email_queue WHERE sent_at IS NULL AND next_attempt<=$2 ORDER BY next_attempt,id LIMIT 1)
			AND sent_at IS NULL AND next_attempt<=$2 RETURNING id,payload`, now.Add(15*time.Minute).Unix(), now.Unix()).Scan(&id, &payload)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		var message customerMail
		if err := json.Unmarshal([]byte(payload), &message); err != nil {
			return err
		}
		message.IdempotencyKey = id
		if message.ExpiresAt == 0 || message.ExpiresAt > now.Unix() {
			if err := send(ctx, message); err != nil {
				log.Printf("could not send queued Market Walk %s email: %v", message.Kind, err)
				continue
			}
		}
		if _, err := a.store.db.ExecContext(ctx, "UPDATE market_email_queue SET sent_at=$1,payload='{}' WHERE id=$2", time.Now().Unix(), id); err != nil {
			return err
		}
	}
	return nil
}
