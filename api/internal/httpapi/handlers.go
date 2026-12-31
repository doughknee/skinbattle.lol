package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"skinbattle/api/internal/auth"
	"skinbattle/api/internal/cache"
	"skinbattle/api/internal/logto"
	"skinbattle/api/internal/store"
)

type handlerStore interface {
	Champions(context.Context) ([]store.Champion, error)
	Champion(context.Context, string) (*store.Champion, error)
	Skins(context.Context) ([]store.Skin, error)
	ChampionExists(context.Context, string) (bool, error)
	GetUserByID(context.Context, int64) (*store.UserInfo, error)
	UsernameTaken(context.Context, string, int64) (bool, error)
	GetUserLogtoID(context.Context, int64) (string, error)
	UpdateUserProfile(context.Context, int64, *string, *string) (*store.UserInfo, error)
	DeleteUser(context.Context, int64, string) error
}

// handlers holds dependencies for all HTTP handlers.
type handlers struct {
	store  handlerStore
	cache  *cache.Client
	logto  *logto.Client
	authMW *auth.Middleware
}

// ─── helpers ────────────────────────────────────────────────────────────────

func writeJSON(w http.ResponseWriter, status int, v interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("writeJSON encode: %v", err)
	}
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

// ─── handlers ───────────────────────────────────────────────────────────────

// GET /healthz
func (h *handlers) healthz(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// GET /api/champions  (no auth, cacheable)
func (h *handlers) listChampions(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	// Try cache.
	var champs []store.Champion
	hit, err := h.cache.GetJSON(ctx, cache.KeyChampionList, &champs)
	if err != nil {
		log.Printf("cache get champions: %v", err)
	}
	if hit {
		writeJSON(w, http.StatusOK, champs)
		return
	}

	champs, err = h.store.Champions(ctx)
	if err != nil {
		log.Printf("store.Champions: %v", err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if champs == nil {
		champs = []store.Champion{}
	}

	// Cache (best-effort).
	if err := h.cache.SetJSON(ctx, cache.KeyChampionList, champs, cache.TTLChampionList); err != nil {
		log.Printf("cache set champions: %v", err)
	}

	writeJSON(w, http.StatusOK, champs)
}

// GET /api/champions/{id}  (no auth)
func (h *handlers) getChampion(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	cacheKey := cache.KeyChampion(strings.ToLower(id))

	var champ store.Champion
	hit, err := h.cache.GetJSON(ctx, cacheKey, &champ)
	if err != nil {
		log.Printf("cache get champion %s: %v", id, err)
	}
	if hit {
		writeJSON(w, http.StatusOK, champ)
		return
	}

	got, err := h.store.Champion(ctx, id)
	if err != nil {
		log.Printf("store.Champion %s: %v", id, err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if got == nil {
		writeError(w, http.StatusNotFound, "champion not found")
		return
	}

	if err := h.cache.SetJSON(ctx, cacheKey, got, cache.TTLChampion); err != nil {
		log.Printf("cache set champion %s: %v", id, err)
	}

	writeJSON(w, http.StatusOK, got)
}

// GET /api/skins  (no auth)
func (h *handlers) listSkins(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	skins, err := h.store.Skins(ctx)
	if err != nil {
		log.Printf("store.Skins: %v", err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if skins == nil {
		skins = []store.Skin{}
	}

	writeJSON(w, http.StatusOK, skins)
}

// meJSON is the response shape shared by GET and PATCH /api/me.
func meJSON(info *store.UserInfo) map[string]interface{} {
	return map[string]interface{}{
		"id":                 info.ID,
		"email":              info.Email,
		"username":           info.Username,
		"avatar_champion_id": info.AvatarChampionID,
	}
}

// GET /api/me  (required auth)
func (h *handlers) getMe(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user := auth.UserFromContext(ctx)

	info, err := h.store.GetUserByID(ctx, user.LocalID)
	if err != nil {
		log.Printf("store.GetUserByID: %v", err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if info == nil {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}

	writeJSON(w, http.StatusOK, meJSON(info))
}

// usernamePattern mirrors Logto's username rules (letters, digits, and
// underscores; no leading digit). The 3-30 length cap is our own.
var usernamePattern = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]{2,29}$`)

// patchMeRequest is the JSON body for PATCH /api/me. Both fields are
// optional; for the avatar, "" clears it while absent leaves it unchanged.
type patchMeRequest struct {
	Username         *string `json:"username"`
	AvatarChampionID *string `json:"avatarChampionId"`
}

// PATCH /api/me  (required auth)
func (h *handlers) patchMe(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user := auth.UserFromContext(ctx)

	var req patchMeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.Username == nil && req.AvatarChampionID == nil {
		writeError(w, http.StatusBadRequest, "nothing to update: provide username and/or avatarChampionId")
		return
	}

	if req.Username != nil {
		trimmed := strings.TrimSpace(*req.Username)
		if !usernamePattern.MatchString(trimmed) {
			writeError(w, http.StatusBadRequest,
				"username must be 3-30 characters of letters, numbers, or underscores, and cannot start with a number")
			return
		}
		req.Username = &trimmed
	}

	if id := req.AvatarChampionID; id != nil && *id != "" {
		exists, err := h.store.ChampionExists(ctx, *id)
		if err != nil {
			log.Printf("store.ChampionExists: %v", err)
			writeError(w, http.StatusInternalServerError, "internal error")
			return
		}
		if !exists {
			writeError(w, http.StatusBadRequest, "avatarChampionId does not match a known champion")
			return
		}
	}

	// A rename has to reach Logto: the JIT provisioner re-syncs the local row
	// from the Logto profile, so a local-only rename would be reverted within
	// minutes. Skip the round-trip when the name isn't actually changing.
	// Tracked so a failed local update can put Logto back (see below).
	var renamedInLogto bool
	var renameLogtoID, previousUsername string
	if req.Username != nil {
		current, err := h.store.GetUserByID(ctx, user.LocalID)
		if err != nil {
			log.Printf("store.GetUserByID: %v", err)
			writeError(w, http.StatusInternalServerError, "internal error")
			return
		}
		if current == nil {
			writeError(w, http.StatusNotFound, "user not found")
			return
		}
		if current.Username == *req.Username {
			req.Username = nil // no-op rename; UpdateUserProfile keeps the value
		} else {
			// Fail before anything changes anywhere: the local table holds
			// names Logto doesn't know about (legacy accounts, placeholder
			// rows), and renaming Logto first against a name a local row
			// already owns would leave the two stores disagreeing.
			taken, err := h.store.UsernameTaken(ctx, *req.Username, user.LocalID)
			if err != nil {
				log.Printf("store.UsernameTaken: %v", err)
				writeError(w, http.StatusInternalServerError, "internal error")
				return
			}
			if taken {
				writeError(w, http.StatusConflict, "that username is already taken")
				return
			}
			logtoID, err := h.store.GetUserLogtoID(ctx, user.LocalID)
			if err != nil {
				log.Printf("store.GetUserLogtoID: %v", err)
				writeError(w, http.StatusInternalServerError, "internal error")
				return
			}
			// Legacy rows without a logto_id have nothing to sync; everyone
			// else must succeed against Logto before the local row moves.
			if logtoID != "" {
				switch err := h.logto.UpdateUsername(ctx, logtoID, *req.Username); {
				case errors.Is(err, logto.ErrNotConfigured):
					writeError(w, http.StatusServiceUnavailable,
						"username changes are unavailable: the identity service is not configured for profile updates")
					return
				case errors.Is(err, logto.ErrUsernameTaken):
					writeError(w, http.StatusConflict, "that username is already taken")
					return
				case err != nil:
					log.Printf("logto.UpdateUsername %s: %v", logtoID, err)
					writeError(w, http.StatusBadGateway, "couldn't update the username with the sign-in service")
					return
				}
				renamedInLogto = true
				renameLogtoID = logtoID
				previousUsername = current.Username
			}
		}
	}

	info, err := h.store.UpdateUserProfile(ctx, user.LocalID, req.Username, req.AvatarChampionID)
	if renamedInLogto && (err != nil || info == nil) {
		// The request may have been canceled during the database write.
		revertCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
		defer cancel()
		if rerr := h.logto.UpdateUsername(revertCtx, renameLogtoID, previousUsername); rerr != nil {
			log.Printf("logto.UpdateUsername revert %s -> %q: %v", renameLogtoID, previousUsername, rerr)
		}
	}
	if err != nil {
		switch {
		case errors.Is(err, store.ErrUsernameTaken):
			writeError(w, http.StatusConflict, "that username is already taken")
		case errors.Is(err, store.ErrUnknownChampion):
			writeError(w, http.StatusBadRequest, "avatarChampionId does not match a known champion")
		default:
			log.Printf("store.UpdateUserProfile: %v", err)
			writeError(w, http.StatusInternalServerError, "internal error")
		}
		return
	}
	if info == nil {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}

	writeJSON(w, http.StatusOK, meJSON(info))
}

// DELETE /api/user  (required auth)
func (h *handlers) deleteUser(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user := auth.UserFromContext(ctx)

	if !h.logto.Configured() {
		writeError(w, http.StatusServiceUnavailable, "account deletion is unavailable")
		return
	}
	// Allow both Logto calls and local cleanup to finish after a client disconnect.
	deleteCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer cancel()
	if err := h.logto.DeleteUser(deleteCtx, user.Sub); err != nil {
		log.Printf("logto.DeleteUser %s: %v", user.Sub, err)
		writeError(w, http.StatusBadGateway, "couldn't delete account with the sign-in service")
		return
	}

	// Block token replay immediately, even if the local transaction fails.
	h.authMW.InvalidateCache(user.Sub)
	if err := h.cache.MarkDeleted(deleteCtx, user.Sub); err != nil {
		// Still attempt the durable tombstone if Redis is down.
		log.Printf("cache.MarkDeleted: %v", err)
	}
	if err := h.store.DeleteUser(deleteCtx, user.LocalID, user.Sub); err != nil {
		log.Printf("store.DeleteUser: %v", err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{
		"message": "account deleted",
	})
}
