// Package netproxy builds HTTP transports for the app's proxy choice. A
// transport is either direct, routed through the operating system's proxy
// settings, or routed through a manually configured proxy URL.
package netproxy

import (
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
)

// Proxy modes stored in settings.
const (
	ModeNone   = "none"
	ModeSystem = "system"
	ModeManual = "manual"
)

// Settings is one proxy choice. URL is only used in manual mode.
type Settings struct {
	Mode string
	URL  string
}

// Normalize validates a mode and address. Manual addresses are returned in
// canonical form; the other modes keep the typed address so the UI can restore
// it when the user switches back to manual.
func Normalize(mode, address string) (Settings, error) {
	mode = strings.ToLower(strings.TrimSpace(mode))
	if mode == "" {
		mode = ModeNone
	}
	switch mode {
	case ModeNone, ModeSystem:
		return Settings{Mode: mode, URL: strings.TrimSpace(address)}, nil
	case ModeManual:
		u, err := ParseURL(address)
		if err != nil {
			return Settings{}, err
		}
		return Settings{Mode: mode, URL: u.String()}, nil
	default:
		return Settings{}, fmt.Errorf("未知的代理模式 %q", mode)
	}
}

// ParseURL validates a proxy address. A missing scheme is treated as http.
func ParseURL(raw string) (*url.URL, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, errors.New("请输入代理地址，例如 http://127.0.0.1:7890")
	}
	if !strings.Contains(raw, "://") {
		raw = "http://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil {
		return nil, fmt.Errorf("代理地址格式无效：%w", err)
	}
	switch strings.ToLower(u.Scheme) {
	case "http", "https", "socks5", "socks5h":
	default:
		return nil, errors.New("代理地址需要以 http://、https:// 或 socks5:// 开头")
	}
	if u.Hostname() == "" {
		return nil, errors.New("代理地址需要包含主机")
	}
	if u.Port() == "" {
		return nil, errors.New("代理地址需要包含端口")
	}
	if u.Path != "" && u.Path != "/" {
		return nil, errors.New("代理地址不能包含路径")
	}
	if u.RawQuery != "" || u.Fragment != "" {
		return nil, errors.New("代理地址不能包含查询参数")
	}
	u.Path = ""
	u.RawPath = ""
	return u, nil
}

var transportCache sync.Map // normalized "mode\x00url" -> *http.Transport

// Transport returns a cached transport for the proxy choice. Callers may share
// it because http.Transport is safe for concurrent use; reusing it also keeps
// idle connections alive across the sync clients that are built per cycle.
func Transport(settings Settings) (*http.Transport, error) {
	normalized, err := Normalize(settings.Mode, settings.URL)
	if err != nil {
		return nil, err
	}
	key := normalized.Mode + "\x00" + normalized.URL
	if cached, ok := transportCache.Load(key); ok {
		return cached.(*http.Transport), nil
	}
	base, ok := http.DefaultTransport.(*http.Transport)
	if !ok {
		return nil, errors.New("无法读取默认 HTTP 传输配置")
	}
	transport := base.Clone()
	switch normalized.Mode {
	case ModeNone:
		transport.Proxy = nil
	case ModeManual:
		u, err := ParseURL(normalized.URL)
		if err != nil {
			return nil, err
		}
		transport.Proxy = http.ProxyURL(u)
	case ModeSystem:
		transport.Proxy = SystemProxy
	}
	actual, loaded := transportCache.LoadOrStore(key, transport)
	if loaded {
		transport.CloseIdleConnections()
		return actual.(*http.Transport), nil
	}
	return transport, nil
}
