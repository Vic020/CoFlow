package httpapi

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"
)

// Run only against disposable PostgreSQL. Warm each path and check that the
// requested report has the same representation in both responses.
func BenchmarkReportsHTTP(t *testing.B) {
	for _, n := range []int{1000, 10000} {
		t.Run(fmt.Sprint(n), func(t *testing.B) {
			repo, identity := identityFixture(t)
			h := NewWithConfig(repo, Config{Identity: identity, BootstrapToken: testBootstrapToken})
			owner := &authClient{t: t, h: h}
			owner.call("POST", "/api/v1/auth/bootstrap", map[string]any{"email": "qa@example.test", "name": "QA", "password": "synthetic-passphrase-2026", "team_name": "QA"}, 201)
			meta := owner.call("GET", "/api/v1/meta", nil, 200)
			team := meta["team"].(map[string]any)["id"].(string)
			uid := meta["current_user"].(string)
			if _, err := repo.Pool().Exec(t.Context(), `
    INSERT INTO reports(id,team_id,author_id,source_id,title,body,links,mentions,created_at,updated_at)
    SELECT md5('report-'||i::text), $1, $2, 'source-'||i::text, 'Report '||i::text, 'Synthetic project update for load testing',
    CASE WHEN i%4=0 THEN '[{"url":"https://example.test","title":"Notes"}]'::jsonb ELSE '[]'::jsonb END,
    CASE WHEN i%4=0 THEN '["editor"]'::jsonb ELSE '[]'::jsonb END,
    '2026-01-01T12:00:00Z'::timestamptz+i*interval '1 second', '2026-01-01T12:00:00Z'::timestamptz+i*interval '1 second'
    FROM generate_series(1,$3::int) i`, team, uid, n); err != nil {
				t.Fatal(err)
			}
			if _, err := repo.Pool().Exec(t.Context(), `
    INSERT INTO comments(id,report_id,author_id,body,created_at)
    SELECT md5('comment-'||i::text||'-'||c::text), md5('report-'||i::text), $1, 'Reply '||c::text,
    '2026-02-01T00:00:00Z'::timestamptz + (i+c*10000)*interval '1 second'
    FROM generate_series(1,$2::int) i CROSS JOIN generate_series(1,3) c`, uid, n); err != nil {
				t.Fatal(err)
			}
			if _, err := repo.Pool().Exec(t.Context(), "ANALYZE reports; ANALYZE comments"); err != nil {
				t.Fatal(err)
			}
			srv := httptest.NewServer(h)
			t.Cleanup(srv.Close)
			client := srv.Client()
			client.Timeout = 20 * time.Second
			fetch := func(b *testing.B, path string, out io.Writer) int64 {
				b.Helper()
				req, err := http.NewRequestWithContext(b.Context(), "GET", srv.URL+"/api/v1/reports"+path, nil)
				if err != nil {
					b.Fatal(err)
				}
				req.AddCookie(owner.cookie)
				req.Header.Set("Accept-Encoding", "identity")
				resp, err := client.Do(req)
				if err != nil {
					b.Fatal(err)
				}
				defer resp.Body.Close()
				size, err := io.Copy(out, resp.Body)
				if err != nil || resp.StatusCode != 200 {
					b.Fatalf("status=%d err=%v", resp.StatusCode, err)
				}
				return size
			}
			var listing, detail bytes.Buffer
			listSize := fetch(t, "", &listing)
			var data struct{ Items []json.RawMessage }
			if err := json.Unmarshal(listing.Bytes(), &data); err != nil || len(data.Items) != n {
				t.Fatal("incomplete list", err)
			}
			var selected struct {
				ID       string
				Comments []json.RawMessage
			}
			row := data.Items[n/2]
			if err := json.Unmarshal(row, &selected); err != nil || len(selected.Comments) != 3 {
				t.Fatal("missing comments", err)
			}
			path := "/" + selected.ID
			detailSize := fetch(t, path, &detail)
			if !bytes.Equal(row, detail.Bytes()) {
				t.Fatal("report detail differs from list")
			}
			measure := func(path string, size int64) func(*testing.B) {
				return func(b *testing.B) {
					b.SetBytes(size)
					var samples []time.Duration
					for b.Loop() {
						start := time.Now()
						if fetch(b, path, io.Discard) != size {
							b.Fatal("response size changed")
						}
						samples = append(samples, time.Since(start))
					}
					slices.Sort(samples)
					b.ReportMetric(float64(samples[len(samples)/2].Nanoseconds())/1e6, "ms/median")
				}
			}
			t.Run("list", measure("", listSize))
			t.Run("detail", measure(path, detailSize))
		})
	}
}
