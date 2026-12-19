package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
)

type FulfillmentRequest struct {
	PIN     string `json:"pin,omitempty"`
	Address string `json:"address,omitempty"`
	Coupon  string `json:"coupon,omitempty"`
}

type OrderPricing struct {
	FulfillmentRequest
	Subtotal        int64  `json:"subtotal"`
	Discount        int64  `json:"discount"`
	PremiumDiscount int64  `json:"premiumDiscount,omitempty"`
	DeliveryFee     int64  `json:"deliveryFee"`
	DeliveryDays    int    `json:"deliveryDays,omitempty"`
	Recipient       string `json:"recipient,omitempty"`
	Mobile          string `json:"mobile,omitempty"`
}

var pinPattern = regexp.MustCompile(`^[1-9][0-9]{5}$`)
var zonePattern = regexp.MustCompile(`^[1-9][0-9]{2,5}$`)
var couponPattern = regexp.MustCompile(`^[A-Z0-9][A-Z0-9-]{2,23}$`)

func (f *FulfillmentRequest) normalize() {
	f.PIN = strings.TrimSpace(f.PIN)
	f.Address = strings.TrimSpace(f.Address)
	f.Coupon = strings.ToUpper(strings.TrimSpace(f.Coupon))
}

func orderPricing(ctx context.Context, q Querier, request FulfillmentRequest, subtotal int64) (OrderPricing, error) {
	request.normalize()
	pricing := OrderPricing{FulfillmentRequest: request, Subtotal: subtotal}
	if request.PIN != "" {
		if !pinPattern.MatchString(request.PIN) {
			return pricing, problem(400, "Enter a valid six-digit delivery PIN.")
		}
		err := q.QueryRowContext(ctx, `SELECT fee,days FROM delivery_zones
			WHERE active=1 AND $1 LIKE prefix || '%' ORDER BY length(prefix) DESC LIMIT 1`, request.PIN).Scan(&pricing.DeliveryFee, &pricing.DeliveryDays)
		if errors.Is(err, sql.ErrNoRows) {
			return pricing, problem(400, "Delivery is unavailable for this PIN. Choose pickup or try another PIN.")
		}
		if err != nil {
			return pricing, err
		}
	}
	if request.Coupon != "" {
		var offer Coupon
		if !couponPattern.MatchString(request.Coupon) {
			return pricing, problem(400, "That coupon is unavailable.")
		}
		err := q.QueryRowContext(ctx, `SELECT kind,value,minimum FROM market_coupons WHERE code=$1 AND active=1`, request.Coupon).Scan(&offer.Kind, &offer.Value, &offer.Minimum)
		if errors.Is(err, sql.ErrNoRows) {
			return pricing, problem(400, "That coupon is unavailable.")
		}
		if err != nil {
			return pricing, err
		}
		if subtotal < offer.Minimum {
			return pricing, problem(400, fmt.Sprintf("This coupon requires a merchandise subtotal of ₹%.2f.", float64(offer.Minimum)/100))
		}
		discount := offer.Value
		if offer.Kind == "percent" {
			discount = subtotal * offer.Value / 100
		}
		pricing.Discount = min(subtotal, discount)
	}
	return pricing, nil
}

type DeliveryZone struct {
	Prefix string `json:"prefix"`
	Fee    int64  `json:"fee"`
	Days   int    `json:"days"`
	Active bool   `json:"active"`
}

type Coupon struct {
	Code    string `json:"code"`
	Kind    string `json:"kind"`
	Value   int64  `json:"value"`
	Minimum int64  `json:"minimum"`
	Active  bool   `json:"active"`
}

func (a app) addFulfillmentRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /market-api/delivery/check", func(w http.ResponseWriter, r *http.Request) {
		var request struct {
			PIN string `json:"pin"`
		}
		if err := decode(w, r, &request); err != nil {
			apiError(w, err)
			return
		}
		pin := strings.TrimSpace(request.PIN)
		if !pinPattern.MatchString(pin) {
			apiError(w, problem(400, "Enter a valid six-digit delivery PIN."))
			return
		}
		pricing, err := orderPricing(r.Context(), a.store.db, FulfillmentRequest{PIN: pin}, 0)
		if err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, http.StatusOK, map[string]any{
			"deliveryFee": pricing.DeliveryFee, "deliveryDays": pricing.DeliveryDays,
		})
	})
	mux.HandleFunc("GET /market-api/operator/fulfillment", a.operatorRequired(a.listFulfillment))
	mux.HandleFunc("PUT /market-api/operator/delivery-zones", a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
		var zone DeliveryZone
		if err := decode(w, r, &zone); err != nil {
			apiError(w, err)
			return
		}
		if !zonePattern.MatchString(zone.Prefix) || zone.Fee < 0 || zone.Fee > 1_000_000 || zone.Days < 1 || zone.Days > 60 {
			apiError(w, problem(400, "Enter a PIN prefix of three to six digits, a fee from ₹0 to ₹10,000, and an estimate of 1 to 60 days."))
			return
		}
		_, err := a.store.db.ExecContext(r.Context(), `INSERT INTO delivery_zones (prefix,fee,days,active) VALUES ($1,$2,$3,$4)
			ON CONFLICT(prefix) DO UPDATE SET fee=excluded.fee,days=excluded.days,active=excluded.active`, zone.Prefix, zone.Fee, zone.Days, flag(zone.Active))
		if err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 200, zone)
	}))
	mux.HandleFunc("PUT /market-api/operator/coupons", a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
		var offer Coupon
		if err := decode(w, r, &offer); err != nil {
			apiError(w, err)
			return
		}
		offer.Code = strings.ToUpper(strings.TrimSpace(offer.Code))
		validValue := (offer.Kind == "percent" && offer.Value <= 100) || (offer.Kind == "fixed" && offer.Value <= 1_000_000)
		if !couponPattern.MatchString(offer.Code) || !validValue || offer.Value <= 0 || offer.Minimum < 0 || offer.Minimum > 1_000_000_000 {
			apiError(w, problem(400, "Enter a valid coupon code, discount and minimum merchandise subtotal."))
			return
		}
		_, err := a.store.db.ExecContext(r.Context(), `INSERT INTO market_coupons (code,kind,value,minimum,active) VALUES ($1,$2,$3,$4,$5)
			ON CONFLICT(code) DO UPDATE SET kind=excluded.kind,value=excluded.value,minimum=excluded.minimum,active=excluded.active`, offer.Code, offer.Kind, offer.Value, offer.Minimum, flag(offer.Active))
		if err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 200, offer)
	}))
	mux.HandleFunc("PATCH /market-api/operator/orders/{id}/delivery", a.operatorRequired(a.advanceDelivery))
}

func flag(active bool) int {
	if active {
		return 1
	}
	return 0
}

func (a app) listFulfillment(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	zones := []DeliveryZone{}
	rows, err := a.store.db.QueryContext(ctx, "SELECT prefix,fee,days,active FROM delivery_zones ORDER BY prefix")
	if err != nil {
		apiError(w, err)
		return
	}
	for rows.Next() {
		var z DeliveryZone
		if err = rows.Scan(&z.Prefix, &z.Fee, &z.Days, &z.Active); err != nil {
			rows.Close()
			apiError(w, err)
			return
		}
		zones = append(zones, z)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		apiError(w, err)
		return
	}
	coupons := []Coupon{}
	rows, err = a.store.db.QueryContext(ctx, "SELECT code,kind,value,minimum,active FROM market_coupons ORDER BY code")
	if err != nil {
		apiError(w, err)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var c Coupon
		if err = rows.Scan(&c.Code, &c.Kind, &c.Value, &c.Minimum, &c.Active); err != nil {
			apiError(w, err)
			return
		}
		coupons = append(coupons, c)
	}
	if err = rows.Err(); err != nil {
		apiError(w, err)
		return
	}
	jsonResponse(w, 200, map[string]any{"zones": zones, "coupons": coupons})
}

func (a app) advanceDelivery(w http.ResponseWriter, r *http.Request) {
	var in struct{ Status string }
	if err := decode(w, r, &in); err != nil {
		apiError(w, err)
		return
	}
	prev := map[string]string{"packed": "pending", "out_for_delivery": "packed", "delivered": "out_for_delivery"}[in.Status]
	if prev == "" {
		apiError(w, problem(400, "Choose a valid delivery status."))
		return
	}
	result, err := a.store.db.ExecContext(r.Context(), `UPDATE orders SET delivery_status=$1
		WHERE id=$2 AND method='cod' AND delivery_status=$3 AND ($1<>'delivered' OR paid_at IS NOT NULL)`, in.Status, r.PathValue("id"), prev)
	if err != nil {
		apiError(w, err)
		return
	}
	changed, err := result.RowsAffected()
	if err != nil {
		apiError(w, err)
		return
	}
	if changed == 0 {
		apiError(w, problem(409, "Refresh the order before advancing delivery. Confirm cash payment before marking it delivered."))
		return
	}
	jsonResponse(w, 200, map[string]string{"status": in.Status})
}
