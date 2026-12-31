package logto

import (
	"errors"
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
