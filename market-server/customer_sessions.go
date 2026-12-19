package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"time"
)

func sessionCacheKey(hash [32]byte) string {
	return "market-walk:session:v1:" + hex.EncodeToString(hash[:])
}

func (a app) cacheCustomerSession(ctx context.Context, hash [32]byte, customerID string, expires int64) {
	if a.redis == nil {
		return
	}
	remaining := min(sessionDuration, expires-time.Now().Unix())
	if remaining > 0 {
		var result string
		_ = a.redis.command(ctx, &result, "SET", sessionCacheKey(hash), customerID, "EX", remaining)
	}
}

func (a app) sendCustomerSession(w http.ResponseWriter, r *http.Request, token, customerID string, previous *http.Cookie) {
	if a.redis != nil && previous != nil && len(previous.Value) == 43 {
		var count int
		_ = a.redis.command(r.Context(), &count, "DEL", sessionCacheKey(sha256.Sum256([]byte(previous.Value))))
	}
	a.cacheCustomerSession(r.Context(), sha256.Sum256([]byte(token)), customerID, time.Now().Unix()+sessionDuration)
	a.setCustomerCookie(w, r, token, sessionDuration)
}
