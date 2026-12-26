package guest

import (
	"bytes"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/fatedier/frp/pkg/auth"
	"github.com/fatedier/frp/pkg/msg"
)

func TestLedger(t *testing.T) {
	path := filepath.Join(t.TempDir(), "grants")
	now := int64(10000)
	load := func() *Store {
		s, err := Open(path, make([]byte, 32), func() time.Time { return time.Unix(now, 0) })
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	s := load()
	claim := Request{Action: "claim", Seed: strings.Repeat("1", 64)}
	first, err := s.Access(claim)
	if err != nil || first.Remaining != period || first.Left != 3 {
		t.Fatal("initial grant")
	}
	renew := Request{Action: "renew", Token: first.Token, Renewal: 1}
	now += period - 600
	var wg sync.WaitGroup
	for range 24 {
		wg.Go(func() {
			r, err := s.Access(renew)
			if err != nil || r.Token != "" || r.Left != 2 || r.Remaining != period+600 {
				t.Error("duplicate renewal charged")
			}
		})
	}
	wg.Wait()
	s = load()
	now += period + 600 + 7200
	status, err := s.Access(Request{Action: "status", Token: first.Token})
	if err != nil || status.Status != "expired" || status.Left != 2 {
		t.Fatal("expiry on restart")
	}
	for n := 2; n <= 3; n++ {
		renew.Renewal = n
		r, err := s.Access(renew)
		if err != nil || r.Remaining != int64(n-1)*period || r.Left != 3-n || r.Status != "active" {
			t.Fatal("renew after expiry")
		}
	}
	renew.Renewal = 4
	if _, err := s.Access(renew); err == nil {
		t.Fatal("fourth renewal")
	}
	again, err := s.Access(claim)
	if err != nil || again.Token != first.Token || again.Left != 0 {
		t.Fatal("changed token or reset quota")
	}
	now = again.Expires
	if r, _ := s.Access(claim); r.Status != "expired" || r.Left != 0 {
		t.Fatal("trial should be over")
	}
	if err := s.Block(first.Token[:64], "ban", "test"); err != nil {
		t.Fatal(err)
	}
	if _, err := load().Access(claim); err == nil {
		t.Fatal("banned identity re-issued")
	}
	if r, _ := s.Access(Request{Action: "status", Token: first.Token}); r.Status != "banned" {
		t.Fatal("ban precedence")
	}
	b, _ := os.ReadFile(path)
	if bytes.Contains(b, []byte(first.Token)) || bytes.Contains(b, []byte(claim.Seed)) {
		t.Fatal("secret in database")
	}
}

type testSession struct{ closed bool }

func (c *testSession) Close() error { c.closed = true; return nil }
func TestMuxAndAllowlist(t *testing.T) {
	s, _ := Open(filepath.Join(t.TempDir(), "db"), make([]byte, 32), time.Now)
	a, _ := s.Access(Request{Action: "claim", Seed: strings.Repeat("a", 64)})
	conn := &testSession{}
	m := &msg.Login{Metas: map[string]string{"guest": a.Token[:64]}, RunID: "asserted", User: "asserted"}
	if _, err := s.Login(conn, m); err == nil {
		t.Fatal("unverified selector")
	}
	auth.NewTokenAuth(nil, a.Token).SetLogin(m)
	if _, err := s.Login(conn, m); err != nil || m.RunID == "asserted" || m.User == "asserted" {
		t.Fatal("login")
	}
	if s.Admit(conn, "") == nil || s.Admit(&testSession{}, m.RunID) == nil || s.Admit(conn, m.RunID) != nil {
		t.Fatal("unbound visitor")
	}
	for _, kind := range []string{"tcp", "udp", "http", "https", "xtcp", "sudp", "tcpmux", "unknown", ""} {
		if s.Register(conn, &msg.NewProxy{ProxyName: "desk", Sk: strings.Repeat("a", 16), ProxyType: kind}) == nil {
			t.Fatal(kind)
		}
	}
}
func TestPublicBoundary(t *testing.T) {
	s, _ := Open(filepath.Join(t.TempDir(), "db"), make([]byte, 32), time.Now)
	for _, path := range []string{"/guests", "/block", "/v1/guest"} {
		w := httptest.NewRecorder()
		s.Public(w, httptest.NewRequest("POST", path, strings.NewReader(`{"action":"claim","expiresAt":6000000}`)))
		if w.Code < 400 || len(s.db.Grants) != 0 {
			t.Fatal(path)
		}
	}
}

func TestAdminAndInstanceIsolation(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "db")
	key := bytes.Repeat([]byte{1}, 32)
	s, err := Open(path, key, time.Now)
	if err != nil {
		t.Fatal(err)
	}
	claim := Request{Action: "claim", Seed: strings.Repeat("2", 64)}
	first, err := s.Access(claim)
	if err != nil {
		t.Fatal(err)
	}
	id := first.Token[:64]
	separate, _ := Open(filepath.Join(dir, "other"), bytes.Repeat([]byte{2}, 32), time.Now)
	other, _ := separate.Access(claim)
	if first.Token == other.Token {
		t.Fatal("instance keys must isolate grants")
	}
	if _, err := separate.Access(Request{Action: "status", Token: first.Token}); err == nil {
		t.Fatal("foreign credential")
	}
	post := func(action string) int {
		w := httptest.NewRecorder()
		s.Admin(w, httptest.NewRequest("POST", "/block", strings.NewReader(`{"action":"`+action+`","id":"`+id+`","reason":"case-123"}`)))
		return w.Code
	}
	if post("revoke") != 204 {
		t.Fatal("admin failed to revoke")
	}
	if _, err := s.Access(Request{Action: "renew", Token: first.Token, Renewal: 1}); err == nil {
		t.Fatal("renewed revoked guest")
	}
	if post("ban") != 204 || post("revoke") != 204 {
		t.Fatal("ban failed")
	}
	s, err = Open(path, key, time.Now)
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	s.Admin(w, httptest.NewRequest("GET", "/guests", nil))
	if w.Code != 200 || !strings.Contains(w.Body.String(), "case-123") || strings.Contains(w.Body.String(), first.Token) || strings.Contains(w.Body.String(), claim.Seed) {
		t.Fatal("admin audit")
	}
	if r, err := s.Access(Request{Action: "status", Token: first.Token}); err != nil || r.Status != "banned" {
		t.Fatal("ban lost")
	}
}

func TestFailedMutationPreservesQuota(t *testing.T) {
	s, _ := Open(filepath.Join(t.TempDir(), "db"), make([]byte, 32), time.Now)
	first, _ := s.Access(Request{Action: "claim", Seed: strings.Repeat("b", 64)})
	s.path = filepath.Join(t.TempDir(), "absent", "db")
	if _, err := s.Access(Request{Action: "renew", Token: first.Token, Renewal: 1}); err == nil {
		t.Fatal("failed write succeeded")
	}
	if g, _ := s.Access(Request{Action: "status", Token: first.Token}); g.Left != 3 || g.Expires != first.Expires {
		t.Fatal("failed write changed quota")
	}
}
