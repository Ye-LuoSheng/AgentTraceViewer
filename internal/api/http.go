package api

import (
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// HandlerOptions configures optional Host-header validation and bearer token auth.
type HandlerOptions struct {
	AuthToken    string
	AllowedHosts []string
}

// NewHandler builds the HTTP router exposing REST API, SSE events, and embedded SPA.
func NewHandler(svc *Service, htmlLoader func() string) http.Handler {
	return NewHandlerWithOptions(svc, htmlLoader, HandlerOptions{})
}

// NewHandlerWithOptions builds the HTTP router with optional Host-header validation
// and constant-time Bearer token authentication on all routes.
func NewHandlerWithOptions(svc *Service, htmlLoader func() string, opts HandlerOptions) http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write([]byte(htmlLoader()))
	})

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": svc.Status()})
	})

	mux.HandleFunc("GET /api/status", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, svc.Status())
	})

	mux.HandleFunc("GET /api/sessions", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		limit, _ := strconv.Atoi(q.Get("limit"))
		resp, err := svc.ListSessions(ListSessionsRequest{
			Source: q.Get("source"),
			Query:  q.Get("q"),
			Limit:  limit,
		})
		if err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		writeJSON(w, http.StatusOK, resp)
	})

	mux.HandleFunc("GET /api/graph", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		req := GetGraphRequest{
			SessionID:      q.Get("sessionId"),
			UseDefaultFold: q.Get("useDefaultFold") == "1" || q.Get("useDefaultFold") == "true",
		}
		if raw := q.Get("reverseTurns"); raw != "" {
			v := raw == "1" || raw == "true"
			req.ReverseTurns = &v
		}
		resp, err := svc.GetGraph(req)
		if err != nil {
			writeError(w, http.StatusBadRequest, err)
			return
		}
		writeJSON(w, http.StatusOK, resp)
	})

	mux.HandleFunc("POST /api/graph", func(w http.ResponseWriter, r *http.Request) {
		var req GetGraphRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeError(w, http.StatusBadRequest, err)
			return
		}
		resp, err := svc.GetGraph(req)
		if err != nil {
			writeError(w, http.StatusBadRequest, err)
			return
		}
		writeJSON(w, http.StatusOK, resp)
	})

	mux.HandleFunc("POST /api/sync/refresh", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, svc.RefreshSync())
	})

	mux.HandleFunc("GET /api/sync/candidates", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, svc.DiscoverConversations())
	})

	mux.HandleFunc("POST /api/sync/apply", func(w http.ResponseWriter, r *http.Request) {
		var req ApplySyncRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeError(w, http.StatusBadRequest, err)
			return
		}
		if err := svc.ApplySelectiveSync(req); err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": svc.Status()})
	})

	mux.HandleFunc("POST /api/settings/sync-all", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			SyncAllAgents bool `json:"syncAllAgents"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeError(w, http.StatusBadRequest, err)
			return
		}
		st, err := svc.SetSyncAllAgents(req.SyncAllAgents)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		writeJSON(w, http.StatusOK, st)
	})

	mux.HandleFunc("POST /api/sessions/delete", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			SessionID string `json:"sessionId"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeError(w, http.StatusBadRequest, err)
			return
		}
		if err := svc.DeleteSession(req.SessionID); err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": svc.Status()})
	})

	mux.HandleFunc("DELETE /api/sessions/{id}", func(w http.ResponseWriter, r *http.Request) {
		rawID := r.PathValue("id")
		decoded, err := url.PathUnescape(rawID)
		if err != nil {
			decoded = rawID
		}
		if err := svc.DeleteSession(decoded); err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": svc.Status()})
	})

	mux.HandleFunc("GET /api/events", func(w http.ResponseWriter, r *http.Request) {
		flusher, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming unsupported", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")
		w.Header().Set("X-Accel-Buffering", "no")

		notifyCh := make(chan struct{}, 1)
		unsub := svc.Subscribe(func() {
			select {
			case notifyCh <- struct{}{}:
			default:
			}
		})
		defer unsub()

		writeEvent := func() {
			st := svc.Status()
			data, _ := json.Marshal(st)
			_, _ = fmt.Fprintf(w, "data: %s\n\n", data)
			flusher.Flush()
		}

		writeEvent()
		keepalive := time.NewTicker(25 * time.Second)
		defer keepalive.Stop()

		for {
			select {
			case <-r.Context().Done():
				return
			case <-notifyCh:
				writeEvent()
			case <-keepalive.C:
				_, _ = fmt.Fprint(w, ": ping\n\n")
				flusher.Flush()
			}
		}
	})

	authToken := strings.TrimSpace(opts.AuthToken)
	var allowedHosts map[string]bool
	if len(opts.AllowedHosts) > 0 {
		allowedHosts = make(map[string]bool, len(opts.AllowedHosts))
		for _, h := range opts.AllowedHosts {
			h = strings.ToLower(strings.TrimSpace(h))
			if h != "" {
				allowedHosts[h] = true
			}
		}
	}

	if authToken == "" && len(allowedHosts) == 0 {
		return mux
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if len(allowedHosts) > 0 {
			reqHost := strings.ToLower(strings.TrimSpace(r.Host))
			if !allowedHosts[reqHost] {
				writeJSON(w, http.StatusForbidden, map[string]string{"error": "forbidden host header"})
				return
			}
		}
		if authToken != "" {
			got := ""
			if hdr := strings.TrimSpace(r.Header.Get("Authorization")); len(hdr) > 7 && strings.EqualFold(hdr[:7], "Bearer ") {
				got = strings.TrimSpace(hdr[7:])
			}
			if subtle.ConstantTimeCompare([]byte(got), []byte(authToken)) != 1 {
				w.Header().Set("WWW-Authenticate", "Bearer")
				writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
				return
			}
		}
		mux.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, err error) {
	writeJSON(w, status, map[string]string{"error": err.Error()})
}
