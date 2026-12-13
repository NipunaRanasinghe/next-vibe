package httpcaddyfile

import (
	"encoding/json"
	"fmt"
	"slices"
	"testing"

	"github.com/caddyserver/caddy/v2/caddyconfig"
	"github.com/caddyserver/caddy/v2/modules/caddyhttp"
)

func TestServerAutoHTTPS(t *testing.T) {
	const caddyfile = `{
	servers :80 {
		protocols h1
		auto_https off
	}
}
http://example.com {
	respond "hello"
}
https://example.com {
	respond "hello"
}
http://:19381 {
	bind 127.0.0.1
	respond "hello"
}
`
	output, _, err := caddyconfig.GetAdapter("caddyfile").Adapt([]byte(caddyfile), nil)
	if err != nil {
		t.Fatal(err)
	}
	var config struct {
		Apps struct {
			HTTP caddyhttp.App `json:"http"`
		} `json:"apps"`
	}
	if err := json.Unmarshal(output, &config); err != nil {
		t.Fatal(err)
	}
	if len(config.Apps.HTTP.Servers) != 3 {
		t.Fatalf("expected 3 servers, got %d", len(config.Apps.HTTP.Servers))
	}
	for _, server := range config.Apps.HTTP.Servers {
		wantDisabled := slices.Contains(server.Listen, ":80")
		if disabled := server.AutoHTTPS != nil && server.AutoHTTPS.Disabled; disabled != wantDisabled {
			t.Errorf("listener %v auto HTTPS disabled = %t, want %t", server.Listen, disabled, wantDisabled)
		}
		if wantDisabled && !slices.Equal(server.Protocols, []string{"h1"}) {
			t.Errorf("listener %v protocols = %v, want h1", server.Listen, server.Protocols)
		}
	}
}

func TestServerAutoHTTPSInvalid(t *testing.T) {
	for _, input := range []struct{ listener, option string }{
		{"", "auto_https off"},
		{":80", "auto_https"},
		{":80", "auto_https on"},
		{":80", "auto_https off extra"},
		{":80", "auto_https off {\n\t\t\tunexpected\n\t\t}"},
	} {
		t.Run(input.listener+"/"+input.option, func(t *testing.T) {
			config := fmt.Sprintf("{\n\tservers %s {\n\t\t%s\n\t}\n}\nhttp://example.com {\n\trespond hello\n}\n", input.listener, input.option)
			if _, _, err := caddyconfig.GetAdapter("caddyfile").Adapt([]byte(config), nil); err == nil {
				t.Fatal("expected invalid automatic HTTPS option to fail adaptation")
			}
		})
	}
}
