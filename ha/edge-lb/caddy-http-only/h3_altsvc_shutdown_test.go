package caddyhttp

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/quic-go/quic-go/http3"
	"go.uber.org/zap"
	"go.uber.org/zap/zaptest/observer"
)

func TestServerH3AltSvcShutdown(t *testing.T) {
	core, logs := observer.New(zap.ErrorLevel)
	logger := zap.New(core)

	srv := &Server{
		logger:       logger,
		accessLogger: zap.NewNop(),
		errorLogger:  zap.NewNop(),
		h3server:     &http3.Server{},
		primaryHandlerChain: HandlerFunc(func(w http.ResponseWriter, r *http.Request) error {
			w.WriteHeader(http.StatusOK)
			return nil
		}),
	}

	// While live, an HTTP/3 server with no announced port still logs an error.
	recLive := httptest.NewRecorder()
	reqLive := httptest.NewRequest(http.MethodGet, "https://example.com/", nil)
	srv.ServeHTTP(recLive, reqLive)
	if recLive.Code != http.StatusOK {
		t.Fatalf("live status = %d, want 200", recLive.Code)
	}
	if logs.FilterMessage("setting HTTP/3 Alt-Svc header").Len() != 1 {
		t.Fatalf("live Alt-Svc errors = %d, want 1", logs.FilterMessage("setting HTTP/3 Alt-Svc header").Len())
	}

	// Once App.Stop begins shutting down HTTP/3 listeners during reload, draining
	// HTTP/1.1 or HTTP/2 requests on the old server must not log portless Alt-Svc errors.
	app := &App{
		logger:  logger,
		Servers: map[string]*Server{"srv0": srv},
	}
	if err := app.Stop(); err != nil {
		t.Fatalf("app.Stop() error = %v", err)
	}

	recDrain := httptest.NewRecorder()
	reqDrain := httptest.NewRequest(http.MethodGet, "https://example.com/", nil)
	srv.ServeHTTP(recDrain, reqDrain)
	if recDrain.Code != http.StatusOK {
		t.Fatalf("draining status = %d, want 200", recDrain.Code)
	}
	if got := logs.FilterMessage("setting HTTP/3 Alt-Svc header").Len(); got != 1 {
		t.Fatalf("draining Alt-Svc errors increased to %d, want 1", got)
	}

	// Verify h3server was actually shut down by Stop() and context was clean.
	if !srv.h3ShuttingDown.Load() {
		t.Fatal("expected h3ShuttingDown to be true after App.Stop()")
	}
	if err := srv.h3server.Shutdown(context.Background()); err != nil {
		t.Fatalf("second h3server.Shutdown() error = %v", err)
	}
}
