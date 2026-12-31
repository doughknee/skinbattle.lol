package auth

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"skinbattle/api/internal/store"
	"skinbattle/api/internal/testutil"
)

func TestDeletedSubjectRejectsUnexpiredJWT(t *testing.T) {
	endpoint, token := testutil.Issuer(t, "deleted")
	var calls int
	var deleted bool
	m, err := New(t.Context(), endpoint, "api",
		func(context.Context, string, string, string) (int64, error) {
			calls++
			return 1, nil
		}, func(_ context.Context, sub string) (bool, error) {
			return deleted && sub == "deleted", nil
		}, nil)
	if err != nil {
		t.Fatal(err)
	}
	h := m.RequireAuth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))
	request := func(want int) {
		t.Helper()
		req := httptest.NewRequest("GET", "/", nil)
		req.Header.Set("Authorization", "Bearer "+token)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != want || calls != 1 {
			t.Fatalf("status %d, provisioned %d times, body %s", rec.Code, calls, rec.Body)
		}
	}
	request(204)
	deleted = true
	request(401) // warm in-memory cache on a different replica
	m.InvalidateCache("deleted")
	request(401)
}

func TestTombstoneLookupFailsClosed(t *testing.T) {
	dbErr := errors.New("postgres unavailable")
	m := &Middleware{isDeleted: func(context.Context, string) (bool, error) { return false, dbErr }}
	if _, err := m.resolveLocalID(t.Context(), "sub", "", ""); !errors.Is(err, dbErr) {
		t.Fatalf("lookup failure: %v", err)
	}
	m.isDeleted = func(context.Context, string) (bool, error) { return false, nil }
	m.provisioner = func(context.Context, string, string, string) (int64, error) { return 0, store.ErrUserDeleted }
	if _, err := m.resolveLocalID(t.Context(), "sub", "", ""); !errors.Is(err, store.ErrUserDeleted) {
		t.Fatalf("deletion during provisioning: %v", err)
	}
}
