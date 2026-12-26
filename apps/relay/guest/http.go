package guest

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
)

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048))
	d.DisallowUnknownFields()
	if r.Method != "POST" || d.Decode(v) != nil || d.Decode(&struct{}{}) != io.EOF {
		http.Error(w, "bad request", 400)
		return false
	}
	return true
}

func (s *Store) Public(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.URL.Path != "/v1/guest" {
		http.NotFound(w, r)
		return
	}
	var req Request
	if !decode(w, r, &req) {
		return
	}
	reply, err := s.Access(req)
	if err != nil {
		if err == denied {
			http.Error(w, "denied", 403)
		} else {
			http.Error(w, "unavailable", 503)
		}
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(reply)
}

// Registered only on a private Unix socket, never on the public HTTPS listener.
func (s *Store) Admin(w http.ResponseWriter, r *http.Request) {
	if r.Method == "GET" && r.URL.Path == "/guests" {
		s.mu.Lock()
		counts := make(map[string]int)
		for _, v := range s.sessions {
			counts[v.ID]++
		}
		data := struct {
			Grants   map[string]grant
			Sessions map[string]int
			Audit    []audit
		}{s.db.Grants, counts, s.db.Audit}
		s.mu.Unlock()
		json.NewEncoder(w).Encode(data)
		return
	}
	if r.URL.Path != "/block" {
		http.NotFound(w, r)
		return
	}
	var req struct{ ID, Action, Reason string }
	if !decode(w, r, &req) {
		return
	}
	if err := s.Block(req.ID, req.Action, strings.TrimSpace(req.Reason)); err != nil {
		http.Error(w, "operation failed", 400)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
