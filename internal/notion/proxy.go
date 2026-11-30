package notion

import (
	"fmt"

	"github.com/olianate/memo/internal/netproxy"
)

// NewClientWithProxy returns a Notion client routed by the app's proxy choice.
// Settings are read at client construction, so a changed proxy takes effect on
// the next sync cycle.
func NewClientWithProxy(token, mode, address string) (*Client, error) {
	transport, err := netproxy.Transport(netproxy.Settings{Mode: mode, URL: address})
	if err != nil {
		return nil, fmt.Errorf("notion: proxy: %w", err)
	}
	client := newSafeHTTPClient()
	client.Transport = transport
	return NewClient(token, WithHTTPClient(client)), nil
}
