// Package guest owns grants and live FRP sessions for one relay instance.
package guest

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"sync"
	"time"
)

const period = 6 * 60 * 60
const renewals = 3

var denied = errors.New("guest access denied")
var validID = regexp.MustCompile("^[a-f0-9]{64}$")

type grant struct {
	Expires int64
	Used    int
	Block   string
}

type audit struct {
	Time                       int64
	ID, Action, Reason, Result string
}

type database struct {
	Grants map[string]grant
	Owners map[string]string
	Audit  []audit
}

type session struct {
	ID, RunID string
}

type Store struct {
	mu       sync.Mutex
	path     string
	key      []byte
	now      func() time.Time
	db       database
	sessions map[io.Closer]session
}

func Open(path string, key []byte, clock func() time.Time) (*Store, error) {
	if len(key) != 32 {
		return nil, errors.New("expected a 32-byte instance key")
	}
	s := &Store{path: path, key: key, now: clock, sessions: make(map[io.Closer]session)}
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		s.db = database{Grants: make(map[string]grant), Owners: make(map[string]string)}
	} else if err != nil || json.Unmarshal(b, &s.db) != nil || s.db.Grants == nil || s.db.Owners == nil {
		return nil, errors.New("cannot load guest state")
	}
	return s, nil
}

// Small, single-process deployment. Publish a change only after atomic replacement.
// The caller holds mu and copies any map it will modify.
func (s *Store) save(next database) error {
	dir := filepath.Dir(s.path)
	file, err := os.CreateTemp(dir, ".grant-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if err = json.NewEncoder(file).Encode(next); err == nil {
		err = file.Sync()
	}
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if err = os.Rename(file.Name(), s.path); err != nil {
		return err
	}
	s.db = next
	return nil
}

func (s *Store) token(id string) string {
	mac := hmac.New(sha256.New, s.key)
	mac.Write([]byte("workcody-guest-v1:" + id))
	return id + "." + hex.EncodeToString(mac.Sum(nil))
}

type Request struct {
	Action string `json:"action"`
	Seed   string `json:"seed,omitempty"`
	Token  string `json:"token,omitempty"`
	// The next ordinal is the idempotency key, shared by concurrent clients.
	Renewal int `json:"renewal,omitempty"`
}
type Response struct {
	Token     string `json:"token,omitempty"`
	Status    string `json:"status"`
	Expires   int64  `json:"expiresAt"`
	Remaining int64  `json:"remainingSeconds"`
	Left      int    `json:"renewalsLeft"`
}

func (g grant) view(now int64) Response {
	status := g.Block
	if status == "" {
		status = "active"
		if g.Expires <= now {
			status = "expired"
		}
	}
	return Response{Status: status, Expires: g.Expires, Remaining: max(0, g.Expires-now), Left: renewals - g.Used}
}

func (s *Store) Access(req Request) (Response, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now().Unix()
	var id string
	if req.Action == "claim" && validID.MatchString(req.Seed) && req.Token == "" {
		hash := sha256.Sum256([]byte(req.Seed))
		id = hex.EncodeToString(hash[:])
	} else if (req.Action == "status" || req.Action == "renew") && len(req.Token) == 129 && req.Seed == "" {
		id = req.Token[:64]
		if !hmac.Equal([]byte(req.Token), []byte(s.token(id))) {
			return Response{}, denied
		}
	} else {
		return Response{}, denied
	}

	g, ok := s.db.Grants[id]
	if !ok && req.Action != "claim" {
		return Response{}, denied
	}
	if g.Block != "" && req.Action != "status" {
		return Response{}, denied
	}
	changed := false
	if !ok {
		g.Expires = now + period
		changed = true
	} else if req.Action == "renew" {
		if req.Renewal < 1 || req.Renewal > renewals || req.Renewal > g.Used+1 {
			return Response{}, denied
		}
		if req.Renewal == g.Used+1 {
			if g.Expires <= now {
				s.disconnect(id)
			}
			g.Expires = max(g.Expires, now) + period
			g.Used++
			changed = true
		}
	}
	if changed {
		next := s.db
		next.Grants = maps.Clone(next.Grants)
		next.Grants[id] = g
		if err := s.save(next); err != nil {
			return Response{}, err
		}
	}
	result := g.view(now)
	if req.Action == "claim" {
		result.Token = s.token(id)
	}
	return result, nil
}

func (s *Store) Block(id, action, reason string) error {
	if !validID.MatchString(id) || (action != "ban" && action != "revoke") || len(reason) == 0 || len(reason) > 240 {
		return denied
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	next := s.db
	g, ok := next.Grants[id]
	result := "unknown"
	if ok {
		g.Block = "revoked"
		if action == "ban" || next.Grants[id].Block == "banned" {
			g.Block = "banned"
		}
		next.Grants = maps.Clone(next.Grants)
		next.Grants[id] = g
		result = g.Block
	}
	next.Audit = append(next.Audit, audit{s.now().Unix(), id, action, reason, result})
	if err := s.save(next); err != nil {
		return err
	}
	if !ok {
		return denied
	}
	s.disconnect(id)
	return nil
}

// Remove before closing. No new stream may enter during an asynchronous close.
func (s *Store) disconnect(id string) {
	for conn, v := range s.sessions {
		if v.ID == id {
			delete(s.sessions, conn)
			go conn.Close()
		}
	}
}

func (s *Store) Sweep() {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now().Unix()
	for conn, v := range s.sessions {
		if s.db.Grants[v.ID].view(now).Status != "active" {
			delete(s.sessions, conn)
			go conn.Close()
		}
	}
}
