-- name: ListReports :many
SELECT * FROM reports WHERE team_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC, id DESC;

-- name: GetReportBySourceForUpdate :one
SELECT * FROM reports WHERE team_id=$1 AND author_id=$2 AND source_id=$3 FOR UPDATE;

-- name: UpsertReport :one
INSERT INTO reports (id, team_id, author_id, source_id, title, body, project_id, domain, agent, model, status, links, mentions, created_at, updated_at, domains, classification_input, classification_locked)
SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18
WHERE sqlc.narg(expected_updated_at)::timestamptz IS NULL OR EXISTS (
 SELECT 1 FROM reports existing WHERE existing.team_id=$2 AND existing.author_id=$3
 AND existing.source_id=$4 AND existing.deleted_at IS NULL
 AND existing.updated_at=sqlc.narg(expected_updated_at)::timestamptz
)
ON CONFLICT (team_id, author_id, source_id) DO UPDATE SET title=EXCLUDED.title, body=EXCLUDED.body, project_id=EXCLUDED.project_id, domain=EXCLUDED.domain, agent=EXCLUDED.agent, model=EXCLUDED.model, status=EXCLUDED.status, links=EXCLUDED.links, mentions=EXCLUDED.mentions, updated_at=GREATEST(EXCLUDED.updated_at, reports.updated_at + interval '1 microsecond'), domains=EXCLUDED.domains, classification_input=EXCLUDED.classification_input, classification_locked=EXCLUDED.classification_locked
WHERE reports.deleted_at IS NULL AND NOT sqlc.arg(create_only)::boolean
AND (sqlc.narg(expected_updated_at)::timestamptz IS NULL OR reports.updated_at=sqlc.narg(expected_updated_at)::timestamptz)
RETURNING *;

-- name: GetReport :one
SELECT * FROM reports WHERE id=$1 AND team_id=$2 AND deleted_at IS NULL;

-- name: GetReportDetail :one
SELECT sqlc.embed(reports), COALESCE((
 SELECT json_agg(c ORDER BY c.created_at, c.id)
 FROM comments c WHERE c.report_id=reports.id AND c.deleted_at IS NULL
), '[]'::json)::json AS discussion
FROM reports WHERE reports.id=$1 AND reports.team_id=$2 AND reports.deleted_at IS NULL;

-- name: ListComments :many
SELECT comments.* FROM comments JOIN reports ON reports.id=comments.report_id WHERE reports.team_id=$1 AND reports.deleted_at IS NULL AND comments.deleted_at IS NULL ORDER BY comments.created_at, comments.id;

-- name: CreateComment :exec
WITH inserted AS (
 INSERT INTO comments(id, report_id, author_id, body, created_at) VALUES ($1,$2,$3,$4,$5) RETURNING report_id, created_at
)
UPDATE reports SET updated_at=GREATEST(inserted.created_at, reports.updated_at + interval '1 microsecond') FROM inserted WHERE reports.id=inserted.report_id;

-- name: GetReportIncludingDeleted :one
SELECT * FROM reports WHERE id=$1 AND team_id=$2 FOR UPDATE;
