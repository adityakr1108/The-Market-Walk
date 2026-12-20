package main

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"net/url"
	"strings"
)

type catalogEdit struct {
	Name          string `json:"name"`
	Description   string `json:"description"`
	Brand         string `json:"brand"`
	Image         string `json:"image"`
	RoomID        string `json:"roomId"`
	Price         *int64 `json:"price"`
	Stock         *int64 `json:"stock"`
	ExpectedStock *int64 `json:"expectedStock"`
}

func (s *StoreDB) saveCatalogProduct(ctx context.Context, id string, edit catalogEdit) (Product, error) {
	edit.Name = strings.TrimSpace(edit.Name)
	edit.Description = strings.TrimSpace(edit.Description)
	edit.Brand = strings.TrimSpace(edit.Brand)
	edit.Image = strings.TrimSpace(edit.Image)
	image, imageErr := url.Parse(edit.Image)
	if edit.Name == "" || len(edit.Name) > 160 || edit.Description == "" || len(edit.Description) > 3000 ||
		edit.Brand == "" || len(edit.Brand) > 120 || edit.Price == nil || *edit.Price < 0 || *edit.Price > 1_000_000_000 ||
		(id == "" && edit.Stock == nil) || (edit.Stock != nil && (*edit.Stock < 0 || *edit.Stock > 100_000)) ||
		(edit.ExpectedStock != nil && (id == "" || edit.Stock == nil || *edit.ExpectedStock < 0 || *edit.ExpectedStock > 100_000)) {
		return Product{}, problem(http.StatusBadRequest, "Provide a name, description, brand, valid INR price and stock count.")
	}
	if imageErr != nil || len(edit.Image) > 2000 || image.User != nil || !(image.Scheme == "https" && image.Hostname() != "" ||
		image.Scheme == "" && image.Host == "" && ((strings.HasPrefix(image.Path, "/mall-photos/") && !strings.Contains(image.Path, "..")) ||
			photoID.MatchString(strings.TrimPrefix(image.Path, "/market-api/photos/")) && strings.HasPrefix(image.Path, "/market-api/photos/"))) {
		return Product{}, problem(http.StatusBadRequest, "Provide an HTTPS image URL or a local /mall-photos/ path.")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Product{}, err
	}
	defer tx.Rollback()
	if strings.HasPrefix(image.Path, "/market-api/photos/") && image.Host == "" {
		var present int
		if err = tx.QueryRowContext(ctx, "SELECT count(*) FROM product_photos WHERE id=$1", strings.TrimPrefix(image.Path, "/market-api/photos/")).Scan(&present); err != nil {
			return Product{}, err
		}
		if present == 0 {
			return Product{}, problem(http.StatusBadRequest, "Upload the product photo first.")
		}
	}
	var category string
	if err = tx.QueryRowContext(ctx, "SELECT label FROM rooms WHERE id=$1", edit.RoomID).Scan(&category); errors.Is(err, sql.ErrNoRows) {
		return Product{}, problem(http.StatusBadRequest, "Choose an existing department.")
	}
	if err != nil {
		return Product{}, err
	}
	p := Product{ID: id, Name: edit.Name, Description: edit.Description, Category: category, Brand: edit.Brand,
		Image: edit.Image, RoomID: edit.RoomID, Price: *edit.Price}
	var previous int64
	if id == "" {
		p.Stock = *edit.Stock
		p.ID, err = newID()
		if err != nil {
			return Product{}, err
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO products (name,description,category,brand,image,price,stock,room_id,id,catalog_edited)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,1)`, p.Name, p.Description, p.Category, p.Brand, p.Image, p.Price, p.Stock, p.RoomID, p.ID)
	} else {
		if edit.Stock != nil {
			previous, err = s.lockProductStock(ctx, tx, id)
			if err != nil {
				return Product{}, err
			}
		}
		err = tx.QueryRowContext(ctx, `UPDATE products SET name=$1,description=$2,category=$3,brand=$4,image=$5,price=$6,stock=COALESCE($7,stock),room_id=$8,catalog_edited=1
			WHERE id=$9 AND room_id IS NOT NULL AND archived=0 AND stock=COALESCE($10,stock)
			RETURNING stock`, p.Name, p.Description, p.Category, p.Brand, p.Image, p.Price, edit.Stock, p.RoomID, p.ID, edit.ExpectedStock).Scan(&p.Stock)
		if errors.Is(err, sql.ErrNoRows) {
			if edit.ExpectedStock != nil {
				return Product{}, problem(http.StatusConflict, "Stock changed while you were editing. Refresh the catalog and reopen this product.")
			}
			return Product{}, problem(http.StatusNotFound, "Product not found.")
		}
	}
	if err != nil {
		return Product{}, err
	}
	if edit.Stock != nil {
		if err := recordInventory(ctx, tx, p.ID, p.Stock-previous, p.Stock, "admin", ""); err != nil {
			return Product{}, err
		}
	}
	return p, tx.Commit()
}

func (s *StoreDB) lockProductStock(ctx context.Context, tx *sql.Tx, id string) (int64, error) {
	// Take the write lock before reading stock and preserve it through the ledger insert.
	var stock int64
	err := tx.QueryRowContext(ctx, "UPDATE products SET stock=stock WHERE id=$1 AND room_id IS NOT NULL AND archived=0 RETURNING stock", id).Scan(&stock)
	if errors.Is(err, sql.ErrNoRows) {
		err = problem(http.StatusNotFound, "Product not found.")
	}
	return stock, err
}

func requireCatalogRow(result sql.Result) error {
	count, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if count == 0 {
		return problem(http.StatusNotFound, "Product not found.")
	}
	return nil
}

func (a app) addCatalogRoutes(mux *http.ServeMux) {
	save := a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
		var edit catalogEdit
		if err := decode(w, r, &edit); err != nil {
			apiError(w, err)
			return
		}
		id := r.PathValue("id")
		p, err := a.store.saveCatalogProduct(r.Context(), id, edit)
		if err != nil {
			apiError(w, err)
			return
		}
		a.catalogChanged(r.Context())
		status := http.StatusOK
		if id == "" {
			status = http.StatusCreated
		}
		jsonResponse(w, status, p)
	})
	mux.HandleFunc("POST /market-api/operator/products", save)
	mux.HandleFunc("PUT /market-api/operator/products/{id}", save)
	setArchived := func(archived bool) http.HandlerFunc {
		return a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
			result, err := a.store.db.ExecContext(r.Context(), "UPDATE products SET archived=$1 WHERE id=$2 AND room_id IS NOT NULL", archived, r.PathValue("id"))
			if err == nil {
				err = requireCatalogRow(result)
			}
			if err != nil {
				apiError(w, err)
				return
			}
			a.catalogChanged(r.Context())
			jsonResponse(w, http.StatusOK, map[string]bool{"archived": archived})
		})
	}
	mux.HandleFunc("DELETE /market-api/operator/products/{id}", setArchived(true))
	mux.HandleFunc("POST /market-api/operator/products/{id}/restore", setArchived(false))
	mux.HandleFunc("GET /market-api/operator/products/archived", a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
		rows, err := a.store.db.QueryContext(r.Context(), "SELECT "+productFields+" FROM products WHERE room_id IS NOT NULL AND archived=1 ORDER BY name")
		if err != nil {
			apiError(w, err)
			return
		}
		defer rows.Close()
		products := []Product{}
		for rows.Next() {
			p, err := readProduct(rows)
			if err != nil {
				apiError(w, err)
				return
			}
			products = append(products, p)
		}
		if err := rows.Err(); err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, http.StatusOK, products)
	}))
}
