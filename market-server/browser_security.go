package main

import (
	"errors"
	"net/http"
	"net/url"
	"strings"
)

func parsePublicOrigin(value string) (*url.URL, error) {
	if value == "" {
		return nil, nil
	}
	origin, err := url.Parse(value)
	if err != nil || (origin.Scheme != "http" && origin.Scheme != "https") || origin.Hostname() == "" ||
		origin.User != nil || origin.RawQuery != "" || origin.ForceQuery || origin.Fragment != "" ||
		(origin.Path != "" && origin.Path != "/") {
		return nil, errors.New("MARKET_PUBLIC_ORIGIN must be an HTTP(S) origin without a path")
	}
	return origin, nil
}

func parsePreviewOrigins(value string) ([]*url.URL, error) {
	var origins []*url.URL
	for _, item := range strings.Split(value, ",") {
		item = strings.TrimSpace(item)
		if item == "" {
			continue
		}
		origin, err := parsePublicOrigin(item)
		if err != nil || origin.Scheme != "https" || strings.Contains(origin.Hostname(), "*") {
			return nil, errors.New("MARKET_PREVIEW_ORIGINS must list exact HTTPS storefront origins")
		}
		origins = append(origins, origin)
	}
	return origins, nil
}

func originAuthority(origin *url.URL) string {
	host := strings.ToLower(origin.Hostname())
	port := origin.Port()
	if port == "" {
		if origin.Scheme == "https" {
			port = "443"
		} else {
			port = "80"
		}
	}
	return host + "|" + port
}

func (a app) secureRequest(r *http.Request) bool {
	return r.TLS != nil || a.secureCookies || (a.publicOrigin != nil && a.publicOrigin.Scheme == "https")
}

func (a app) allowedWrite(r *http.Request) bool {
	switch r.Method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return true
	}
	if site := r.Header.Get("Sec-Fetch-Site"); site == "cross-site" || site == "same-site" {
		return false
	}
	value := r.Header.Get("Origin")
	if value == "" {
		return true
	} // Same-origin browser reads and non-browser API clients can omit it.
	source, err := parsePublicOrigin(value)
	if err != nil {
		return false
	}
	target := a.publicOrigin
	if target == nil {
		scheme := "http"
		if a.secureRequest(r) {
			scheme = "https"
		}
		target = &url.URL{Scheme: scheme, Host: r.Host}
	}
	if source.Scheme == target.Scheme && originAuthority(source) == originAuthority(target) {
		return true
	}
	// Preview browsers send same-origin requests to their own Pages Function.
	if r.Header.Get("Sec-Fetch-Site") == "same-origin" {
		for _, preview := range a.previewOrigins {
			if source.Scheme == preview.Scheme && originAuthority(source) == originAuthority(preview) {
				return true
			}
		}
	}
	return false
}

func (a app) browserSecurity(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "same-origin")
		h.Set("Cross-Origin-Opener-Policy", "same-origin-allow-popups")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		h.Set("Content-Security-Policy", "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
		if a.secureRequest(r) {
			h.Set("Strict-Transport-Security", "max-age=31536000")
		}
		if strings.HasPrefix(r.URL.Path, "/market-api/") && !a.allowedWrite(r) {
			payload := map[string]string{"error": "Requests must come from this storefront.", "code": "storefront_origin"}
			if a.publicOrigin != nil && a.publicOrigin.Scheme == "https" {
				payload["storefront"] = a.publicOrigin.Scheme + "://" + a.publicOrigin.Host
			}
			jsonResponse(w, http.StatusForbidden, payload)
			return
		}
		next.ServeHTTP(w, r)
	})
}
