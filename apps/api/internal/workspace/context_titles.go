package workspace

import (
	"context"

	"coflow/api/internal/identity"
)

// ContextSourceTitles resolves a session's extraction sources in one snapshot.
// Follow citations by (kind, id), not by path, so shared and cyclic references
// cannot multiply database reads. No bodies or historical versions are needed.
func (s *Service) ContextSourceTitles(ctx context.Context, p identity.Principal, keys [][2]string) (map[[2]string]string, error) {
	if p.Kind != "session" || p.UserID == "" || p.LimitedGrant() {
		return nil, identity.Unauthorized()
	}
	var kinds, ids []string
	for _, key := range keys {
		kinds = append(kinds, key[0])
		ids = append(ids, key[1])
	}
	rows, err := s.Pool.Query(ctx, `WITH RECURSIVE
 requested(kind,id) AS (SELECT DISTINCT * FROM unnest($2::text[], $3::text[])),
 board AS (SELECT document FROM todo_boards WHERE team_id=$1
           AND EXISTS (SELECT FROM requested WHERE kind IN ('todo','context'))),
 docs AS (SELECT d->>'id' AS id,d->>'title' AS title,d->>'visibility' AS visibility,
                 d->>'creator_id' AS creator,d->'sources' AS sources
          FROM board, jsonb_array_elements(NULLIF(document->'contexts','null')) d
          WHERE EXISTS (SELECT FROM requested WHERE kind='context') AND d->>'state'<>'archived'
            AND (d->>'visibility'='team' OR d->>'creator_id'=$4)),
 needed(kind,id) AS (
    SELECT * FROM requested
    UNION
    SELECT ref->>'kind',ref->>'id' FROM needed n JOIN docs d ON n.kind='context' AND n.id=d.id,
          jsonb_array_elements(NULLIF(d.sources,'null')) ref
 )
 SELECT 'report',id,title,'','',null::jsonb FROM reports
 WHERE team_id=$1 AND deleted_at IS NULL AND id IN (SELECT id FROM needed WHERE kind='report')
 UNION ALL
 SELECT 'calendar',id,document->>'title','','',null FROM calendar_events
 WHERE team_id=$1 AND document->>'archived'='false' AND id IN (SELECT id FROM needed WHERE kind='calendar')
 UNION ALL
 SELECT 'todo',t->>'id',t->>'title','','',null FROM board, jsonb_array_elements(NULLIF(document->'tasks','null')) t
 WHERE t->>'archived'='false' AND t->>'id' IN (SELECT id FROM needed WHERE kind='todo')
 UNION ALL
 SELECT 'context',id,title,visibility,creator,sources FROM docs WHERE id IN (SELECT id FROM needed WHERE kind='context')`,
		p.TeamID, kinds, ids, p.UserID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var docs []ContextEntry
	visible := make(map[[2]string]string)
	for rows.Next() {
		var kind string
		var x ContextEntry
		if err := rows.Scan(&kind, &x.ID, &x.Title, &x.Visibility, &x.CreatorID, &x.Sources); err != nil {
			return nil, err
		}
		if kind == "context" {
			docs = append(docs, x)
		} else {
			visible[[2]string{kind, x.ID}] = x.Title
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Non-Context leaves were checked by the query. Keep the remaining graph
	// for the normal private, transitive and cyclic Context visibility checks.
	var b TodoBoard
nextDoc:
	for _, x := range docs {
		refs := x.Sources[:0]
		for _, ref := range x.Sources {
			if ref.Kind == "context" {
				refs = append(refs, ref)
			} else if _, ok := visible[[2]string{ref.Kind, ref.ID}]; !ok {
				continue nextDoc
			}
		}
		x.Sources = refs
		b.Contexts = append(b.Contexts, x)
	}
	out := make(map[[2]string]string)
	for _, key := range keys {
		title := visible[key]
		if key[0] == "context" {
			if x, err := s.contextReference(ctx, nil, p, &b, key[1], map[string]bool{}); err == nil {
				title = x.Title
			}
		}
		if title != "" && !contextSecret.MatchString(title) {
			out[key] = title
		}
	}
	return out, nil
}
