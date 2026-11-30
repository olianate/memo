package netproxy

import (
	"net/http"
	"net/url"
	"testing"
)

func TestParseURL(t *testing.T) {
	tests := []struct {
		name    string
		raw     string
		want    string
		wantErr bool
	}{
		{name: "http", raw: "http://127.0.0.1:7890", want: "http://127.0.0.1:7890"},
		{name: "https", raw: "https://proxy.example.com:8443", want: "https://proxy.example.com:8443"},
		{name: "socks5", raw: "socks5://127.0.0.1:1080", want: "socks5://127.0.0.1:1080"},
		{name: "socks5h", raw: "socks5h://127.0.0.1:1080", want: "socks5h://127.0.0.1:1080"},
		{name: "missing scheme", raw: "127.0.0.1:7890", want: "http://127.0.0.1:7890"},
		{name: "credentials", raw: "http://user:pass@proxy:8080", want: "http://user:pass@proxy:8080"},
		{name: "trailing slash", raw: "http://proxy:8080/", want: "http://proxy:8080"},
		{name: "empty", raw: "", wantErr: true},
		{name: "unsupported scheme", raw: "ftp://proxy:21", wantErr: true},
		{name: "missing port", raw: "http://proxy", wantErr: true},
		{name: "path", raw: "http://proxy:8080/path", wantErr: true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := ParseURL(tc.raw)
			if tc.wantErr {
				if err == nil {
					t.Fatalf("ParseURL(%q) = %v, want error", tc.raw, got)
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseURL(%q): %v", tc.raw, err)
			}
			if got.String() != tc.want {
				t.Fatalf("ParseURL(%q) = %q, want %q", tc.raw, got.String(), tc.want)
			}
		})
	}
}

func TestNormalizeKeepsManualAddressForOtherModes(t *testing.T) {
	settings, err := Normalize(ModeSystem, "socks5://127.0.0.1:1080")
	if err != nil {
		t.Fatal(err)
	}
	if settings.Mode != ModeSystem || settings.URL != "socks5://127.0.0.1:1080" {
		t.Fatalf("settings = %+v", settings)
	}

	manual, err := Normalize("", "")
	if err != nil {
		t.Fatal(err)
	}
	if manual.Mode != ModeNone {
		t.Fatalf("default mode = %q", manual.Mode)
	}
	if _, err := Normalize(ModeManual, ""); err == nil {
		t.Fatal("empty manual proxy accepted")
	}
	if _, err := Normalize("bogus", ""); err == nil {
		t.Fatal("unknown mode accepted")
	}
}

func TestTransportModes(t *testing.T) {
	direct, err := Transport(Settings{Mode: ModeNone})
	if err != nil {
		t.Fatal(err)
	}
	if direct.Proxy != nil {
		t.Fatal("none mode kept a proxy function")
	}

	manual, err := Transport(Settings{Mode: ModeManual, URL: "socks5://127.0.0.1:1080"})
	if err != nil {
		t.Fatal(err)
	}
	if manual.Proxy == nil {
		t.Fatal("manual mode has no proxy function")
	}
	req := &http.Request{URL: &url.URL{Scheme: "https", Host: "api.notion.com"}}
	proxy, err := manual.Proxy(req)
	if err != nil {
		t.Fatal(err)
	}
	if proxy == nil || proxy.String() != "socks5://127.0.0.1:1080" {
		t.Fatalf("proxy = %v", proxy)
	}

	again, err := Transport(Settings{Mode: ModeManual, URL: "socks5://127.0.0.1:1080"})
	if err != nil {
		t.Fatal(err)
	}
	if again != manual {
		t.Fatal("transport was not reused from the cache")
	}
}

func TestTransportRejectsInvalidManualURL(t *testing.T) {
	if _, err := Transport(Settings{Mode: ModeManual, URL: "http://proxy"}); err == nil {
		t.Fatal("missing port accepted")
	}
}
