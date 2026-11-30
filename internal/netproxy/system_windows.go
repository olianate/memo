//go:build windows

package netproxy

import (
	"net/http"
	"net/url"
	"strings"

	"golang.org/x/sys/windows/registry"
)

const internetSettingsKey = `Software\Microsoft\Windows\CurrentVersion\Internet Settings`

// SystemProxy reads the current user's Internet Settings. When Windows has no
// static proxy enabled it falls back to the standard proxy environment
// variables, which keeps headless and CI runs configurable.
func SystemProxy(req *http.Request) (*url.URL, error) {
	if proxy := windowsProxy(req.URL.Scheme); proxy != nil {
		return proxy, nil
	}
	return http.ProxyFromEnvironment(req)
}

func windowsProxy(scheme string) *url.URL {
	key, err := registry.OpenKey(registry.CURRENT_USER, internetSettingsKey, registry.QUERY_VALUE)
	if err != nil {
		return nil
	}
	defer key.Close()

	enabled, _, err := key.GetIntegerValue("ProxyEnable")
	if err != nil || enabled == 0 {
		return nil
	}
	server, _, err := key.GetStringValue("ProxyServer")
	if err != nil {
		return nil
	}
	return parseProxyServer(server, scheme)
}

// parseProxyServer handles both the single "host:port" form and the
// per-protocol "http=host:port;https=host:port;socks=host:port" form.
func parseProxyServer(server, scheme string) *url.URL {
	entries := make(map[string]string)
	for _, part := range strings.Split(server, ";") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if name, value, ok := strings.Cut(part, "="); ok {
			entries[strings.ToLower(strings.TrimSpace(name))] = strings.TrimSpace(value)
			continue
		}
		entries["http"] = part
		entries["https"] = part
	}
	for _, name := range []string{strings.ToLower(scheme), "https", "http", "socks", "socks5"} {
		if value := entries[name]; value != "" {
			return proxyURL(value, name)
		}
	}
	return nil
}

func proxyURL(value, kind string) *url.URL {
	if !strings.Contains(value, "://") {
		scheme := "http"
		if strings.HasPrefix(kind, "socks") {
			scheme = "socks5"
		}
		value = scheme + "://" + value
	}
	u, err := url.Parse(value)
	if err != nil || u.Hostname() == "" {
		return nil
	}
	return u
}
