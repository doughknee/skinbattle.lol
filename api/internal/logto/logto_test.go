package logto

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestDeleteUserNotConfigured(t *testing.T) {
	for _, creds := range [][2]string{{"", ""}, {"id", ""}, {"", "secret"}} {
		c := New("", creds[0], creds[1])
		if err := c.DeleteUser(t.Context(), "sub"); !errors.Is(err, ErrNotConfigured) {
			t.Fatalf("missing credentials: %v", err)
		}
	}
}

func TestDeleteUserNotFound(t *testing.T) {
	for _, tc := range []struct {
		name, body string
		success    bool
	}{
		{"missing", `{"code":"entity.not_exists","message":"User not found"}`, true},
		{"missing by ID", `{"code":"entity.not_exists_with_id"}`, true},
		{"not found", `{"code":"entity.not_found"}`, true},
		{"empty", "", false},
		{"proxy", "<html>Not Found</html>", false},
		{"bad route", `{"code":"route.not_found"}`, false},
		{"unrecognized", `{"message":"entity.not_found"}`, false},
		{"malformed", `{"code":"entity.not_exists"} invalid`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			mux := http.NewServeMux()
			mux.HandleFunc("POST /oidc/token", func(w http.ResponseWriter, r *http.Request) {
				io.WriteString(w, `{"access_token":"token","expires_in":3600}`)
			})
			mux.HandleFunc("DELETE /api/users/sub", func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(http.StatusNotFound)
				io.WriteString(w, tc.body)
			})
			server := httptest.NewServer(mux)
			defer server.Close()
			err := New(server.URL, "id", "secret").DeleteUser(t.Context(), "sub")
			if (err == nil) != tc.success {
				t.Fatalf("404 body %q: got error %v, want success %v", tc.body, err, tc.success)
			}
		})
	}
}
