//go:build !windows

package netproxy

import (
	"net/http"
	"net/url"
)

// SystemProxy follows the conventional proxy environment variables on
// platforms without a proxy store the Go runtime can read.
func SystemProxy(req *http.Request) (*url.URL, error) {
	return http.ProxyFromEnvironment(req)
}
