package store

import (
	"errors"
	"fmt"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"

	"skinbattle/api/internal/testutil"
)

func TestUniqueViolation(t *testing.T) {
	for _, tc := range []struct {
		code, constraint, column string
		want                     bool
	}{
		{"23505", "uq_users_logto_id", "logto_id", true},
		{"23505", "users_email_key", "email", true},
		{"23505", "users_username_key", "email", false},
		{"23503", "users_email_key", "email", false},
	} {
		err := fmt.Errorf("insert: %w", &pgconn.PgError{Code: tc.code, ConstraintName: tc.constraint})
		if uniqueViolation(err, tc.column) != tc.want {
			t.Errorf("unexpected classification: %+v", tc)
		}
	}
	if uniqueViolation(errors.New("connection lost"), "email") {
		t.Error("classified network error as conflict")
	}
}

func TestConcurrentUpsertAndDeletion(t *testing.T) {
	ctx := t.Context()
	pool := testutil.Postgres(t)
	s := New(pool)
	var wg sync.WaitGroup
	ids := make([]int64, 12)
	for i := range ids {
		wg.Go(func() {
			id, err := s.UpsertUser(ctx, "same", "same@example.com", "same_name")
			if err != nil {
				t.Errorf("first login: %v", err)
			}
			ids[i] = id
		})
	}
	wg.Wait()
	for _, id := range ids {
		if id == 0 || id != ids[0] {
			t.Fatalf("first-login IDs: %v", ids)
		}
	}
	if err := s.DeleteUser(ctx, ids[0], "same"); err != nil {
		t.Fatal(err)
	}
	// A request may have passed the middleware lookup before deletion.
	if _, err := s.UpsertUser(ctx, "same", "", ""); !errors.Is(err, ErrUserDeleted) {
		t.Fatalf("re-provision after delete: %v", err)
	}
}

func TestReturningUserEmailConflict(t *testing.T) {
	ctx := t.Context()
	pool := testutil.Postgres(t)
	s := New(pool)
	if _, err := pool.Exec(ctx, `INSERT INTO users(email,username,logto_id) VALUES
		('legacy@example.com','legacy',NULL), ('taken@example.com','taken','other')`); err != nil {
		t.Fatal(err)
	}
	id, err := s.UpsertUser(ctx, "returning", "first@example.com", "initial")
	if err != nil {
		t.Fatal(err)
	}
	for _, email := range []string{"legacy@example.com", "taken@example.com"} {
		got, err := s.UpsertUser(ctx, "returning", email, "updated")
		if err != nil || got != id {
			t.Fatalf("returning login: %d, %v", got, err)
		}
		u, err := s.GetUserByID(ctx, id)
		if err != nil || u == nil || u.Email != "first@example.com" || u.Username != "updated" {
			t.Fatalf("unexpected account: %+v, %v", u, err)
		}
	}
	got, err := s.UpsertUser(ctx, "new", "legacy@example.com", "taken")
	if err != nil {
		t.Fatal(err)
	}
	u, err := s.GetUserByID(ctx, got)
	if err != nil || u == nil || u.Username != "legacy" || u.Email != "legacy@example.com" {
		t.Fatalf("legacy claim with username conflict: %+v, %v", u, err)
	}
	if _, err := s.UpsertUser(ctx, "stranger", "taken@example.com", "stranger"); err == nil {
		t.Fatal("claimed another subject's email")
	}
}
