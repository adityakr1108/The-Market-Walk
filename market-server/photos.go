package main

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"image"
	"image/jpeg"
	_ "image/png"
	"net/http"
	"regexp"
)

var photoID = regexp.MustCompile(`^[a-f0-9]{64}$`)

func (a app) addPhotoRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /market-api/operator/photos", a.operatorRequired(func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 8<<20)
		if err := r.ParseMultipartForm(8 << 20); err != nil {
			apiError(w, problem(400, "Upload one JPEG or PNG image under 8 MB."))
			return
		}
		defer r.MultipartForm.RemoveAll()
		file, _, err := r.FormFile("photo")
		if err != nil {
			apiError(w, problem(400, "Select a photo."))
			return
		}
		defer file.Close()
		config, format, err := image.DecodeConfig(file)
		if err != nil || (format != "jpeg" && format != "png") || config.Width < 1 || config.Height < 1 || config.Width > 5000 || config.Height > 5000 || config.Width*config.Height > 16_000_000 {
			apiError(w, problem(400, "Use a JPEG or PNG photo up to 16 megapixels."))
			return
		}
		if _, err = file.Seek(0, 0); err != nil {
			apiError(w, err)
			return
		}
		img, _, err := image.Decode(file)
		if err != nil {
			apiError(w, problem(400, "This image could not be read."))
			return
		}
		if config.Width > 1200 || config.Height > 1200 {
			w, h := config.Width, config.Height
			if w >= h {
				h = max(1, h*1200/w)
				w = 1200
			} else {
				w = max(1, w*1200/h)
				h = 1200
			}
			scaled := image.NewRGBA(image.Rect(0, 0, w, h))
			for y := 0; y < h; y++ {
				for x := 0; x < w; x++ {
					scaled.Set(x, y, img.At(x*config.Width/w+img.Bounds().Min.X, y*config.Height/h+img.Bounds().Min.Y))
				}
			}
			img = scaled
		}
		var output bytes.Buffer
		if err = jpeg.Encode(&output, img, &jpeg.Options{Quality: 86}); err != nil {
			apiError(w, err)
			return
		}
		hash := sha256.Sum256(output.Bytes())
		id := hex.EncodeToString(hash[:])
		_, err = a.store.db.ExecContext(r.Context(), "INSERT INTO product_photos VALUES ($1,'image/jpeg',$2) ON CONFLICT(id) DO NOTHING", id, output.Bytes())
		if err != nil {
			apiError(w, err)
			return
		}
		jsonResponse(w, 201, map[string]string{"image": "/market-api/photos/" + id})
	}))
	mux.HandleFunc("GET /market-api/photos/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if !photoID.MatchString(id) {
			http.NotFound(w, r)
			return
		}
		var data []byte
		var mime string
		err := a.store.db.QueryRowContext(r.Context(), "SELECT mime,data FROM product_photos WHERE id=$1", id).Scan(&mime, &data)
		if errors.Is(err, sql.ErrNoRows) {
			http.NotFound(w, r)
			return
		}
		if err != nil {
			apiError(w, err)
			return
		}
		w.Header().Set("Content-Type", mime)
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		w.Write(data)
	})
}
