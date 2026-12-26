// WorkCody's single-instance STCP-only FRPS with a separate HTTPS grant API.
package main

import (
	"context"
	"crypto/tls"
	"flag"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"syscall"
	"time"

	v1 "github.com/fatedier/frp/pkg/config/v1"
	frplog "github.com/fatedier/frp/pkg/util/log"
	"github.com/fatedier/frp/server"
	"github.com/fatedier/frp/workcody/guest"
)

func relay(store *guest.Store, host string, port int, cert, key string) (*server.Service, error) {
	cfg := &v1.ServerConfig{BindAddr: host, BindPort: port, ProxyBindAddr: "127.0.0.1"}
	cfg.Transport.TLS.Force = true
	cfg.Transport.TLS.CertFile = cert
	cfg.Transport.TLS.KeyFile = key
	if err := cfg.Complete(); err != nil {
		return nil, err
	}
	s, err := server.NewService(cfg)
	if err != nil {
		return nil, err
	}
	s.Guests = store
	return s, nil
}

func main() {
	host := flag.String("host", "127.0.0.1", "listen address")
	port := flag.Int("port", 7000, "TLS FRP port")
	api := flag.String("api", "443", "HTTPS port")
	state := flag.String("state", ".", "private state directory")
	cert := flag.String("cert", "server.crt", "certificate file")
	key := flag.String("key", "server.key", "TLS key file")
	instance := flag.String("instance", "instance.key", "32-byte instance key file")
	flag.Parse()
	syscall.Umask(0077)
	lock, err := os.OpenFile(filepath.Join(*state, "lock"), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil || syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) != nil {
		log.Fatal("cannot lock relay state")
	}
	defer lock.Close()
	secret, err := os.ReadFile(*instance)
	if err != nil {
		log.Fatal("cannot read instance key")
	}
	s, err := guest.Open(filepath.Join(*state, "guests.json"), secret, time.Now)
	if err != nil {
		log.Fatal(err)
	}
	frplog.InitLogger("console", "error", 0, true)
	frps, err := relay(s, *host, *port, *cert, *key)
	if err != nil {
		log.Fatal(err)
	}
	socket := filepath.Join(*state, "admin.sock")
	if info, err := os.Lstat(socket); err == nil && info.Mode()&os.ModeSocket != 0 {
		os.Remove(socket)
	}
	listener, err := net.Listen("unix", socket)
	if err != nil {
		log.Fatal(err)
	}
	serve := func(fn http.HandlerFunc) *http.Server {
		return &http.Server{Handler: fn, ReadTimeout: 8 * time.Second, WriteTimeout: 8 * time.Second, IdleTimeout: 30 * time.Second,
			MaxHeaderBytes: 8192, TLSConfig: &tls.Config{MinVersion: tls.VersionTLS12}}
	}
	public := serve(s.Public)
	public.Addr = net.JoinHostPort(*host, *api)
	go func() { log.Fatal(serve(s.Admin).Serve(listener)) }()
	go func() { log.Fatal(public.ListenAndServeTLS(*cert, *key)) }()
	go func() {
		for range time.Tick(time.Second) {
			s.Sweep()
		}
	}()
	frps.Run(context.Background())
}
