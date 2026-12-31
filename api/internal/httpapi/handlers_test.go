package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"

	"skinbattle/api/internal/auth"
	"skinbattle/api/internal/cache"
	"skinbattle/api/internal/logto"
	"skinbattle/api/internal/store"
	"skinbattle/api/internal/testutil"
)

type accountStub struct {
	*store.Store
	events    []string
	deleted   string
	deleteErr error
}

func (s *accountStub) DeleteUser(_ context.Context, id int64, sub string) error {
	s.events = append(s.events, fmt.Sprintf("local:%d", id))
	s.deleted = sub
	return s.deleteErr
}

func (s *accountStub) ChampionExists(_ context.Context, id string) (bool, error) {
	s.events = append(s.events, "avatar:"+id)
	return id == "Ahri", nil
}

func (s *accountStub) GetUserByID(context.Context, int64) (*store.UserInfo, error) {
	return &store.UserInfo{ID: 7, Username: "old"}, nil
}

func (s *accountStub) UsernameTaken(context.Context, string, int64) (bool, error) {
	return false, nil
}

func (s *accountStub) GetUserLogtoID(context.Context, int64) (string, error) {
	return "sub", nil
}

func (s *accountStub) UpdateUserProfile(context.Context, int64, *string, *string) (*store.UserInfo, error) {
	s.events = append(s.events, "update")
	return nil, errors.New("database offline")
}

func managementAPI(t *testing.T, s *accountStub, status int) *logto.Client {
	t.Helper()
	if status == 0 {
		return logto.New("", "", "")
	}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /oidc/token", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"access_token":"token","expires_in":3600}`)
	})
	mux.HandleFunc("DELETE /api/users/{subject}", func(w http.ResponseWriter, r *http.Request) {
		s.events = append(s.events, "remote:"+r.PathValue("subject"))
		w.WriteHeader(status)
		if status == http.StatusNotFound {
			fmt.Fprint(w, `{"code":"entity.not_exists"}`)
		}
	})
	mux.HandleFunc("PATCH /api/users/sub", func(w http.ResponseWriter, r *http.Request) {
		var profile logto.UserProfile
		if err := json.NewDecoder(r.Body).Decode(&profile); err != nil {
			t.Error(err)
		}
		s.events = append(s.events, "rename:"+profile.Username)
		w.WriteHeader(status)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return logto.New(srv.URL, "app", "secret")
}

func authenticated(t *testing.T, h *handlers, endpoint, token, method, body string) int {
	t.Helper()
	mw, err := auth.New(t.Context(), endpoint, "api",
		func(context.Context, string, string, string) (int64, error) { return 7, nil },
		func(context.Context, string) (bool, error) { return false, nil }, h.cache)
	if err != nil {
		t.Fatal(err)
	}
	h.authMW = mw
	handler := h.patchMe
	if method == "DELETE" {
		handler = h.deleteUser
	}
	req := httptest.NewRequest(method, "/", strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	mw.RequireAuth(http.HandlerFunc(handler)).ServeHTTP(rec, req)
	return rec.Code
}

func TestDeleteUserOrderAndTombstone(t *testing.T) {
	endpoint, token := testutil.Issuer(t, "sub")
	for _, tc := range []struct {
		name         string
		remote, want int
		events       []string
		deleted      string
	}{
		{"unconfigured", 0, 503, nil, ""},
		{"remote failure", 500, 502, []string{"remote:sub"}, ""},
		{"deleted", 204, 200, []string{"remote:sub", "local:7"}, "sub"},
		{"already deleted", 404, 200, []string{"remote:sub", "local:7"}, "sub"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := &accountStub{}
			h := &handlers{store: s, logto: managementAPI(t, s, tc.remote)}
			got := authenticated(t, h, endpoint, token, "DELETE", "")
			if got != tc.want || !slices.Equal(s.events, tc.events) || s.deleted != tc.deleted {
				t.Fatalf("status %d, events %v, deleted %q", got, s.events, s.deleted)
			}
		})
	}
}

func TestPatchMeAvatarAndRevert(t *testing.T) {
	endpoint, token := testutil.Issuer(t, "sub")
	for _, tc := range []struct {
		id     string
		want   int
		events []string
	}{
		{"unknown", 400, []string{"avatar:unknown"}},
		{"Ahri", 500, []string{"avatar:Ahri", "rename:new", "update", "rename:old"}},
	} {
		t.Run(tc.id, func(t *testing.T) {
			s := &accountStub{}
			h := &handlers{store: s, logto: managementAPI(t, s, 200)}
			body := fmt.Sprintf(`{"avatarChampionId":%q,"username":"new"}`, tc.id)
			got := authenticated(t, h, endpoint, token, "PATCH", body)
			if got != tc.want || !slices.Equal(s.events, tc.events) {
				t.Fatalf("status %d, events %v", got, s.events)
			}
		})
	}
}

func deletionCache(t *testing.T) *cache.Client {
	t.Helper()
	url := os.Getenv("TEST_REDIS_URL")
	if url == "" {
		t.Skip("set TEST_REDIS_URL to test Redis tombstones")
	}
	c, err := cache.New(url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = c.Close() })
	return c
}

func TestDeleteUserBlocksReplayOnLocalFailure(t *testing.T) {
	c := deletionCache(t)
	sub := rand.Text()
	defer c.Delete(t.Context(), "deleted:"+sub)
	endpoint, token := testutil.Issuer(t, sub)
	s := &accountStub{deleteErr: errors.New("postgres unavailable")}
	h := &handlers{store: s, logto: managementAPI(t, s, 204), cache: c}
	if got := authenticated(t, h, endpoint, token, "DELETE", ""); got != 500 || s.deleted != sub {
		t.Fatalf("local deletion: status %d, attempted subject %q", got, s.deleted)
	}
	if got := authenticated(t, h, endpoint, token, "DELETE", ""); got != 401 {
		t.Fatalf("replayed token after failed transaction: %d", got)
	}
}

func TestDeleteUserPersistsTombstones(t *testing.T) {
	pool := testutil.Postgres(t)
	c := deletionCache(t)
	ctx := t.Context()
	sub := rand.Text()
	defer c.Delete(ctx, "deleted:"+sub)
	s := store.New(pool)
	if _, err := pool.Exec(ctx, `INSERT INTO users(id,logto_id,email,username) VALUES(7,$1,'test@example.org','test')`, sub); err != nil {
		t.Fatal(err)
	}
	endpoint, token := testutil.Issuer(t, sub)
	h := &handlers{store: s, logto: managementAPI(t, &accountStub{}, 204), cache: c}
	if got := authenticated(t, h, endpoint, token, "DELETE", ""); got != 200 {
		t.Fatalf("delete: %d", got)
	}
	if deleted, err := s.IsDeleted(ctx, sub); !deleted || err != nil || !c.IsDeleted(ctx, sub) {
		t.Fatalf("missing tombstone: postgres=%v, err=%v", deleted, err)
	}
	if u, err := s.GetUserByID(ctx, 7); u != nil || err != nil {
		t.Fatalf("user after delete: %v, %v", u, err)
	}
	if got := authenticated(t, h, endpoint, token, "DELETE", ""); got != 401 {
		t.Fatalf("replayed token: %d", got)
	}
}
