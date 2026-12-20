package main

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"time"
)

func recordInventory(ctx context.Context, tx *sql.Tx, product string, change, stock int64, reason, order string) error {
	if change == 0 {
		return nil
	}
	id, err := newID()
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO inventory_movements(id,product_id,change_count,stock_after,reason,order_id,recorded_at)
		VALUES($1,$2,$3,$4,$5,NULLIF($6,''),$7)`, id, product, change, stock, reason, order, time.Now().UTC().Format(time.RFC3339Nano))
	return err
}

func (a app) addOrderUpdateRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /market-api/operator/orders/{id}/cancel", a.operatorRequired(a.cancelOrder))
	mux.HandleFunc("PATCH /market-api/operator/orders/{id}/pickup", a.operatorRequired(a.advancePickup))
	mux.HandleFunc("GET /market-api/operator/inventory", a.operatorRequired(a.inventoryHistory))
}

func recordOrderPayment(ctx context.Context, tx *sql.Tx, customer, id, reference string) error {
	_, err := tx.ExecContext(ctx, `UPDATE customers SET premium=1 WHERE id=$1 AND 2=(
		SELECT COUNT(*) FROM (SELECT paid_at FROM orders WHERE customer_id=$2 AND cancelled_at IS NULL ORDER BY order_seq DESC LIMIT 2) AS recent WHERE paid_at IS NOT NULL)`, customer, customer)
	if err != nil {
		return err
	}
	return queueOrderStatus(ctx, tx, customer, id, reference, "paid")
}

func (a app) cancelOrder(w http.ResponseWriter, r *http.Request) {
	ctx, id := r.Context(), r.PathValue("id")
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		apiError(w, err)
		return
	}
	defer tx.Rollback()
	var number, customer string
	err = tx.QueryRowContext(ctx, `UPDATE orders SET cancelled_at=$1
		WHERE id=$2 AND cancelled_at IS NULL AND paid_at IS NULL AND customer_id IS NOT NULL
		AND delivery_status NOT IN ('out_for_delivery','delivered') AND pickup_status=''
		RETURNING COALESCE(receipt_no,''),customer_id`,
		time.Now().UTC().Format(time.RFC3339), id).Scan(&number, &customer)
	if errors.Is(err, sql.ErrNoRows) {
		var cancelled bool
		err = tx.QueryRowContext(ctx, "SELECT cancelled_at IS NOT NULL FROM orders WHERE id=$1", id).Scan(&cancelled)
		if err == nil && cancelled {
			jsonResponse(w, 200, map[string]bool{"cancelled": true})
			return
		}
		if err == nil || errors.Is(err, sql.ErrNoRows) {
			err = problem(409, "Only unpaid orders that have not left the store can be cancelled.")
		}
	}
	if err == nil {
		var lines []Line
		lines, err = getLines(ctx, tx, id)
		for _, line := range lines {
			var stock int64
			err = tx.QueryRowContext(ctx, "UPDATE products SET stock=stock+$1 WHERE id=$2 RETURNING stock", line.Quantity, line.ProductID).Scan(&stock)
			if err == nil {
				err = recordInventory(ctx, tx, line.ProductID, line.Quantity, stock, "cancellation", id)
			}
			if err != nil {
				break
			}
		}
	}
	if err == nil {
		err = queueOrderStatus(ctx, tx, customer, id, number, "cancelled")
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		apiError(w, err)
		return
	}
	a.catalogChanged(ctx)
	jsonResponse(w, 200, map[string]bool{"cancelled": true})
}

func (a app) advancePickup(w http.ResponseWriter, r *http.Request) {
	var in struct{ Status string }
	if err := decode(w, r, &in); err != nil {
		apiError(w, err)
		return
	}
	previous := "ready"
	switch in.Status {
	case "ready":
		previous = ""
	case "collected":
	default:
		apiError(w, problem(400, "Choose a valid pickup status."))
		return
	}
	a.updateFulfillment(w, r, `UPDATE orders SET pickup_status=$1
		WHERE id=$2 AND method='counter' AND pickup_status=$3 AND paid_at IS NOT NULL AND cancelled_at IS NULL`,
		in.Status, previous)
}

func (a app) updateFulfillment(w http.ResponseWriter, r *http.Request, query, status, previous string) {
	ctx, id := r.Context(), r.PathValue("id")
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		apiError(w, err)
		return
	}
	defer tx.Rollback()
	var number, customer string
	err = tx.QueryRowContext(ctx, query+" RETURNING COALESCE(receipt_no,''),customer_id", status, id, previous).Scan(&number, &customer)
	if errors.Is(err, sql.ErrNoRows) {
		err = problem(409, "Refresh the order and confirm payment before completing fulfillment.")
	}
	if err == nil {
		err = queueOrderStatus(ctx, tx, customer, id, number, status)
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		apiError(w, err)
		return
	}
	jsonResponse(w, 200, map[string]string{"status": status})
}

func (a app) inventoryHistory(w http.ResponseWriter, r *http.Request) {
	type movement struct {
		ID         string `json:"id"`
		Product    string `json:"product"`
		Change     int64  `json:"change"`
		Stock      int64  `json:"stock"`
		Reason     string `json:"reason"`
		Order      string `json:"order,omitempty"`
		RecordedAt string `json:"recordedAt"`
	}
	rows, err := a.store.db.QueryContext(r.Context(), `SELECT m.id,p.name,m.change_count,m.stock_after,m.reason,
		COALESCE(o.receipt_no,''),m.recorded_at FROM inventory_movements m JOIN products p ON p.id=m.product_id
		LEFT JOIN orders o ON o.id=m.order_id ORDER BY m.recorded_at DESC,m.id LIMIT 100`)
	if err != nil {
		apiError(w, err)
		return
	}
	defer rows.Close()
	changes := []movement{}
	for rows.Next() {
		var change movement
		if err := rows.Scan(&change.ID, &change.Product, &change.Change, &change.Stock, &change.Reason, &change.Order, &change.RecordedAt); err != nil {
			apiError(w, err)
			return
		}
		changes = append(changes, change)
	}
	if err := rows.Err(); err != nil {
		apiError(w, err)
		return
	}
	jsonResponse(w, 200, changes)
}
