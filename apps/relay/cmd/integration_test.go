package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/fatedier/frp/workcody/guest"
)

// Run unmodified FRPC processes with disposable identities, a private CA and
// an echo service. No operator token, real Keychain or live node is involved.
func TestIndependentClients(t *testing.T) {
	dir := t.TempDir()
	cert, key := filepath.Join(dir, "test.crt"), filepath.Join(dir, "test.key")
	if err := exec.Command("openssl", "req", "-new", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", key, "-out", cert).Run(); err != nil {
		t.Fatal(err)
	}
	listen := func() net.Listener {
		l, e := net.Listen("tcp", "127.0.0.1:0")
		if e != nil {
			t.Fatal(e)
		}
		return l
	}
	free := func() int { l := listen(); defer l.Close(); return l.Addr().(*net.TCPAddr).Port }
	echo := listen()
	defer echo.Close()
	go func() {
		for {
			c, e := echo.Accept()
			if e != nil {
				return
			}
			go func() { defer c.Close(); io.Copy(c, c) }()
		}
	}()
	var now atomic.Int64
	now.Store(time.Now().Unix())
	store, err := guest.Open(filepath.Join(dir, "db"), make([]byte, 32), func() time.Time { return time.Unix(now.Load(), 0) })
	if err != nil {
		t.Fatal(err)
	}
	port := free()
	server, err := relay(store, "127.0.0.1", port, cert, key)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go server.Run(ctx)
	random := func() string { b := make([]byte, 32); rand.Read(b); return hex.EncodeToString(b) }
	claim := func() string {
		g, e := store.Access(guest.Request{Action: "claim", Seed: random()})
		if e != nil {
			t.Fatal(e)
		}
		return g.Token
	}
	a, b, c := claim(), claim(), claim()
	secret := random()
	type object = map[string]any
	start := func(token string, body object, want string) func() {
		body["serverAddr"] = "127.0.0.1"
		body["serverPort"] = port
		body["metadatas"] = object{"guest": token[:64]}
		body["auth"] = object{"method": "token", "token": token, "additionalScopes": []string{"HeartBeats", "NewWorkConns"}}
		body["transport"] = object{"tls": object{"enable": true, "serverName": "127.0.0.1", "trustedCaFile": cert}}
		data, _ := json.Marshal(body)
		path := filepath.Join(dir, random()+".json")
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
		cmd := exec.Command(os.Getenv("WORKCODY_FRPC"), "-c", path)
		output, _ := cmd.StdoutPipe()
		if err := cmd.Start(); err != nil {
			t.Fatal(err)
		}
		stop := func() {
			if cmd.ProcessState == nil {
				cmd.Process.Kill()
				cmd.Wait()
			}
		}
		t.Cleanup(stop)
		ready := make(chan bool, 1)
		go func() {
			scanner := bufio.NewScanner(output)
			found := false
			for scanner.Scan() {
				if !found && strings.Contains(scanner.Text(), want) {
					found = true
					ready <- true
				}
			}
			if !found {
				ready <- false
			}
		}()
		select {
		case found := <-ready:
			if !found {
				t.Fatalf("no FRPC outcome %q", want)
			}
		case <-time.After(8 * time.Second):
			t.Fatalf("timeout awaiting %q", want)
		}
		os.Remove(path)
		return stop
	}
	proxy := func(kind, sk string) object {
		return object{"proxies": []object{{"name": "desk", "type": kind, "secretKey": sk, "localIP": "127.0.0.1", "localPort": echo.Addr().(*net.TCPAddr).Port}}}
	}
	visitor := func(token, sk string) int {
		p := free()
		start(token, object{"visitors": []object{{"name": "client", "type": "stcp", "serverName": "desk", "secretKey": sk, "bindAddr": "127.0.0.1", "bindPort": p}}}, "start visitor success")
		return p
	}
	dial := func(p int) net.Conn {
		conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", p), time.Second)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.Close() })
		return conn
	}
	check := func(conn net.Conn, want bool) {
		t.Helper()
		conn.SetDeadline(time.Now().Add(2 * time.Second))
		msg := random()
		_, err := io.WriteString(conn, msg)
		data := make([]byte, len(msg))
		if err == nil {
			_, err = io.ReadFull(conn, data)
		}
		if (err == nil && string(data) == msg) != want {
			t.Fatalf("expected echo=%v, error=%v", want, err)
		}
		if e, ok := err.(net.Error); ok && e.Timeout() {
			t.Fatal("connection stalled instead of closing")
		}
	}
	start(a[:65]+random(), object{}, "guest access denied")()
	start(a, object{"proxies": []object{{"name": "public", "type": "tcp", "localPort": 8080, "remotePort": free()}}}, "start error")()
	// Sender creates its visitor before the recipient registers.
	bp := visitor(b, secret)
	stopA := start(a, proxy("stcp", secret), "start proxy success")
	cp := visitor(c, secret)
	bc, cc := dial(bp), dial(cp)
	check(bc, true)
	check(cc, true)
	check(dial(visitor(c, random())), false)
	for _, token := range []string{a, b} {
		if _, err := store.Access(guest.Request{Action: "renew", Token: token, Renewal: 1}); err != nil {
			t.Fatal(err)
		}
	}
	if err := store.Block(c[:64], "ban", "test"); err != nil {
		t.Fatal(err)
	}
	check(cc, false)
	check(bc, true)
	start(c, object{}, "guest access denied")()
	now.Add(21600)
	store.Sweep()
	check(bc, true)
	stopA()
	check(bc, false)
	start(b, proxy("stcp", secret), "start error")()
	next := random()
	start(a, proxy("stcp", next), "start proxy success")
	check(dial(bp), false)
	bc = dial(visitor(b, next))
	check(bc, true)
	if err := store.Block(b[:64], "revoke", "test"); err != nil {
		t.Fatal(err)
	}
	check(bc, false)
	d := claim()
	dc := dial(visitor(d, next))
	check(dc, true)
	now.Add(21600)
	store.Sweep()
	check(dc, false)
	start(d, object{}, "guest access denied")()
	data, _ := os.ReadFile(filepath.Join(dir, "db"))
	for _, s := range []string{a, b, c, secret, next} {
		if strings.Contains(string(data), s) {
			t.Fatal("secret persisted")
		}
	}
}
