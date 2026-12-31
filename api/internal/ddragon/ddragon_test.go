package ddragon

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"testing"

	"skinbattle/api/internal/testutil"
)

func TestCdragonAsset(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{
			name: "skin tile path is lowercased under the CDN root",
			in:   "/lol-game-data/assets/ASSETS/Characters/Aatrox/Skins/Skin01/Images/aatrox_splash_tile_1.jpg",
			want: cdragonBase + "/assets/characters/aatrox/skins/skin01/images/aatrox_splash_tile_1.jpg",
		},
		{
			name: "monkeyking path is served as-is (no champion alias hack needed)",
			in:   "/lol-game-data/assets/ASSETS/Characters/MonkeyKing/Skins/Skin01/monkeykingloadscreen_1.jpg",
			want: cdragonBase + "/assets/characters/monkeyking/skins/skin01/monkeykingloadscreen_1.jpg",
		},
		{name: "empty path yields empty url", in: "", want: ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := cdragonAsset(c.in); got != c.want {
				t.Errorf("cdragonAsset(%q) = %q, want %q", c.in, got, c.want)
			}
		})
	}
}

// The skin id encodes champion key and skin number: id = key*1000 + num.
// The importer relies on this to map Community Dragon skins onto champions.
func TestSkinIDMath(t *testing.T) {
	cases := []struct {
		id      int
		wantKey int
		wantNum int
	}{
		{266001, 266, 1}, // Justicar Aatrox
		{266000, 266, 0}, // base Aatrox
		{62001, 62, 1},   // Volcanic Wukong (champion key 62 = MonkeyKing)
	}
	for _, c := range cases {
		if key, num := c.id/1000, c.id%1000; key != c.wantKey || num != c.wantNum {
			t.Errorf("id %d → key %d num %d, want key %d num %d", c.id, key, num, c.wantKey, c.wantNum)
		}
	}
}

func TestCatalogCurrentRequiresSkins(t *testing.T) {
	if catalogCurrent(1, 0, "patch", catalogRev, "patch") || !catalogCurrent(1, 1, "patch", catalogRev, "patch") {
		t.Fatal("startup must sync an empty catalog, even when metadata matches")
	}
}

func TestMinimumSkinCount(t *testing.T) {
	for _, tc := range []struct {
		present, existing int
		valid             bool
	}{
		{0, 0, false}, {0, 1, false}, {1, 0, true}, {89, 100, false}, {90, 100, true}, {90, 101, true},
	} {
		if (validateSkinCount(tc.present, tc.existing) == nil) != tc.valid {
			t.Errorf("unexpected guard result: %+v", tc)
		}
	}
}

func TestLegacyVoteProtection(t *testing.T) {
	if !strings.Contains(pruneSQL(true), "AND NOT EXISTS (SELECT 1 FROM user_skin_votes v WHERE v.skin_id = s.id)") ||
		strings.Contains(pruneSQL(false), "user_skin_votes") {
		t.Fatal("must exclude voted skins only where legacy votes exist")
	}
}

type catalogTransport struct{ count int }

func (c *catalogTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	body := `{"data":{"Ahri":{"id":"Ahri","key":"103"}}}`
	if strings.HasSuffix(r.URL.Path, "/skins.json") {
		skins := make(map[string]cdragonSkin)
		for i := 0; i < c.count; i++ {
			skins[strconv.Itoa(i)] = cdragonSkin{ID: 103000 + i}
		}
		b, err := json.Marshal(skins)
		if err != nil {
			return nil, err
		}
		body = string(b)
	}
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
}

func TestSyncRollbackAndVoteProtection(t *testing.T) {
	ctx := t.Context()
	pool := testutil.Postgres(t)
	original := httpClient
	defer func() { httpClient = original }()
	source := &catalogTransport{count: 20}
	httpClient = &http.Client{Transport: source}
	mustExec(ctx, t, pool, `INSERT INTO champions(id) VALUES ('Ahri')`)
	mustExec(ctx, t, pool, `INSERT INTO seed_meta(key,value) VALUES ('ddragon_version','p1'),('catalog_rev',$1)`, catalogRev)
	// Metadata matches, but the empty table still needs to be populated.
	if err := Sync(ctx, pool, "p1"); err != nil {
		t.Fatal(err)
	}
	mustExec(ctx, t, pool, `CREATE TABLE user_skin_votes(skin_id text REFERENCES skins(id) ON DELETE CASCADE);
		INSERT INTO user_skin_votes(skin_id) VALUES('103019');
		UPDATE seed_meta SET value='previous' WHERE key='catalog_rev'`)
	for _, n := range []int{0, 17} {
		source.count = n
		if err := Sync(ctx, pool, "p2"); err == nil {
			t.Fatalf("accepted %d of 20 skins", n)
		}
		var intact bool
		if err := pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM skins)=20 AND
			(SELECT value FROM seed_meta WHERE key='ddragon_version')='p1' AND
			(SELECT value FROM seed_meta WHERE key='catalog_rev')='previous'`).Scan(&intact); err != nil || !intact {
			t.Fatalf("failed rollback: %v", err)
		}
	}
	source.count = 18
	if err := Sync(ctx, pool, "p2"); err != nil {
		t.Fatal(err)
	}
	var ok bool
	if err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM user_skin_votes WHERE skin_id='103019')
		AND NOT EXISTS(SELECT 1 FROM skins WHERE id='103018')`).Scan(&ok); err != nil || !ok {
		t.Fatalf("legacy vote or prune result incorrect: %v", err)
	}
}
