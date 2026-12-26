package guest

import (
	"errors"
	"io"
	"maps"
	"regexp"
	"strings"

	"github.com/fatedier/frp/pkg/auth"
	v1 "github.com/fatedier/frp/pkg/config/v1"
	"github.com/fatedier/frp/pkg/msg"
	"github.com/fatedier/frp/pkg/util/util"
)

var tunnelName = regexp.MustCompile("^[A-Za-z0-9_.-]{1,64}$")

// The public selector is not proof of identity. Verify the native token proof
// and bind the resulting control and every data stream to one TLS mux session.
func (s *Store) Login(conn io.Closer, m *msg.Login) (*auth.ServerAuth, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	id := m.Metas["guest"]
	_, used := s.sessions[conn]
	if conn == nil || used || !validID.MatchString(id) || s.db.Grants[id].view(s.now().Unix()).Status != "active" {
		return nil, denied
	}
	personal, err := auth.BuildServerAuth(&v1.AuthServerConfig{
		Method: v1.AuthMethodToken, Token: s.token(id),
		AdditionalScopes: []v1.AuthScope{v1.AuthScopeHeartBeats, v1.AuthScopeNewWorkConns},
	})
	if err != nil || personal.Verifier.VerifyLogin(m) != nil {
		return nil, denied
	}
	// Never let an asserted user, client or reconnect ID replace another control.
	run, err := util.RandID()
	if err != nil {
		return nil, denied
	}
	m.RunID, m.User, m.ClientID, m.Metas, m.ClientSpec = run, id, "", nil, msg.ClientSpec{}
	s.sessions[conn] = session{id, run}
	return personal, nil
}

func (s *Store) Detach(conn io.Closer) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.sessions, conn)
}

func (s *Store) Admit(conn io.Closer, run string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	v, ok := s.sessions[conn]
	if !ok || v.RunID != run || s.db.Grants[v.ID].view(s.now().Unix()).Status != "active" {
		return denied
	}
	return nil
}

func (s *Store) Register(conn io.Closer, p *msg.NewProxy) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	v, ok := s.sessions[conn]
	if !ok || s.db.Grants[v.ID].view(s.now().Unix()).Status != "active" || p.ProxyType != "stcp" ||
		!tunnelName.MatchString(p.ProxyName) || len(p.Sk) < 16 || len(p.Sk) > 256 || strings.Contains(p.Sk, "{{") {
		return denied
	}
	// Keep FRP's global tunnel namespace, including v0.1.4 names. Only the
	// authenticated Proxy may reserve a name. Visitors may be set up first.
	p.AllowUsers = []string{"*"}
	if owner, exists := s.db.Owners[p.ProxyName]; exists {
		if owner != v.ID {
			return errors.New("tunnel name already reserved")
		}
		return nil
	}
	next := s.db
	next.Owners = maps.Clone(next.Owners)
	next.Owners[p.ProxyName] = v.ID
	return s.save(next)
}
