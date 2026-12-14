package workspace

import (
	"context"
	"encoding/base64"
	"strings"
	"time"
	"unicode/utf8"

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"github.com/jackc/pgx/v5"
)

func (s *Service) FollowsTodo(ctx context.Context, p identity.Principal, id string) (bool, error) {
	var following bool
	err := s.Pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM todo_follows WHERE team_id=$1 AND user_id=$2 AND todo_id=$3)`, p.TeamID, p.UserID, id).Scan(&following)
	return following, err
}

func (s *Service) SetTodoFollow(ctx context.Context, p identity.Principal, id string, follow bool) error {
	return s.todoTransaction(ctx, p, func(tx pgx.Tx, b *TodoBoard) error {
		if b.task(id) == nil {
			return store.ErrNotFound
		}
		if follow {
			_, err := tx.Exec(ctx, `INSERT INTO todo_follows (team_id,user_id,todo_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, p.TeamID, p.UserID, id)
			return err
		}
		_, err := tx.Exec(ctx, `DELETE FROM todo_follows WHERE team_id=$1 AND user_id=$2 AND todo_id=$3`, p.TeamID, p.UserID, id)
		return err
	})
}

func notifyCalendar(ctx context.Context, tx pgx.Tx, p identity.Principal, event CalendarEvent, detail eventDetail) error {
	_, err := tx.Exec(ctx, `INSERT INTO notifications(id,team_id,user_id,actor_id,calendar_event_id,kind,title,read_at,project_id,event_action,previous_project_id)
		SELECT $1||':'||m.user_id,$2,m.user_id,$3,$4,
			CASE WHEN m.user_id=$3 THEN 'own-calendar' ELSE 'calendar' END,$5,
			CASE WHEN m.user_id=$3 THEN now() ELSE NULL END,$8,$9,$10
		FROM memberships m WHERE m.team_id=$2 AND m.user_id IN ($3,$6,$7)`,
		store.ID(), p.TeamID, p.UserID, event.ID, event.Title, event.CreatorID, event.AssigneeID, event.ProjectID, detail.action, detail.previousProject)
	return err
}

func changedProject(action, before, after string) eventDetail {
	if before != after {
		return eventDetail{action: "project-move", previousProject: before}
	}
	return eventDetail{action: action}
}

type InboxPage struct {
	Items      []Notification `json:"items"`
	NextCursor string         `json:"next_cursor,omitempty"`
	Unread     int            `json:"unread_count"`
	Response   int            `json:"response_count"`
}

func decodeFeedCursor(cursor string) (*time.Time, string, error) {
	if cursor == "" {
		return nil, "", nil
	}
	invalid := identity.Invalid("无效的分页游标")
	if len(cursor) > 512 {
		return nil, "", invalid
	}
	raw, err := base64.RawURLEncoding.DecodeString(cursor)
	stamp, key, ok := strings.Cut(string(raw), "|")
	at, parseErr := time.Parse(time.RFC3339Nano, stamp)
	if err != nil || !ok || key == "" || parseErr != nil || !utf8.ValidString(key) || strings.ContainsRune(key, 0) {
		return nil, "", invalid
	}
	return &at, key, nil
}
func feedCursor(at time.Time, id string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(at.UTC().Format(time.RFC3339Nano) + "|" + id))
}

func (s *Service) Inbox(ctx context.Context, p identity.Principal, view, cursor string, limit int) (InboxPage, error) {
	page := InboxPage{Items: []Notification{}}
	if !stringIn([]string{"all", "unread", "response", "activity"}, view) || limit < 1 || limit > 200 {
		return page, identity.Invalid("无效的收件箱筛选或分页")
	}
	before, id, err := decodeFeedCursor(cursor)
	if err != nil {
		return page, err
	}
	err = s.Pool.QueryRow(ctx, `
    WITH tasks AS (
        SELECT task->>'id' AS id,task FROM todo_boards b
        CROSS JOIN LATERAL jsonb_array_elements(NULLIF(b.document->'tasks','null')) task WHERE b.team_id=$1
    ), visible AS (
        SELECT n.id,n.actor_id,n.kind,n.title,n.created_at,n.read_at,n.todo_id,n.request_id,
            COALESCE(n.report_id,'') AS report_id,n.calendar_event_id,n.comment_id,n.project_id,
            n.previous_project_id,n.event_action AS action,
            COALESCE(n.needs_response AND CASE n.kind
                WHEN 'collaboration' THEN cr.status IN ('open','in_progress','blocked') AND cr.todo_id='' AND cr.assignee_id=$2
                WHEN 'todo-assigned' THEN t.task->>'assignee_id'=$2 AND t.task->>'completed_at' IS NULL AND t.task->>'archived'='false'
                WHEN 'todo-review' THEN t.task#>>'{review,reviewer_id}'=$2 AND t.task#>>'{review,state}'='pending' AND t.task->>'archived'='false'
                WHEN 'reply' THEN NOT EXISTS(SELECT 1 FROM comments reply WHERE reply.report_id=n.report_id AND reply.parent_id=n.comment_id AND reply.author_id=$2 AND reply.deleted_at IS NULL)
                ELSE false END,false) AS actionable
        FROM notifications n LEFT JOIN tasks t ON t.id=n.todo_id
        LEFT JOIN collaboration_requests cr ON cr.team_id=n.team_id AND cr.id=n.request_id
        WHERE n.team_id=$1 AND n.user_id=$2 AND (left(n.kind,4)='own-')=($3='activity')
          AND (COALESCE(n.report_id,'')='' OR $7) AND (n.todo_id='' OR $8) AND (n.calendar_event_id='' OR $9)
          AND (t.id IS NOT NULL OR EXISTS(SELECT 1 FROM calendar_events e WHERE e.team_id=$1 AND e.id=n.calendar_event_id)
               OR EXISTS(SELECT 1 FROM reports r WHERE r.team_id=$1 AND r.id=n.report_id AND r.deleted_at IS NULL))
          AND (n.comment_id='' OR EXISTS(SELECT 1 FROM comments c WHERE c.report_id=n.report_id AND c.id=n.comment_id AND c.deleted_at IS NULL)
               OR EXISTS(SELECT 1 FROM jsonb_array_elements(NULLIF(t.task->'comments','null')) tc WHERE tc->>'id'=n.comment_id AND tc->>'deleted'='false'))
    ), ranked AS (
        SELECT *, actionable AND row_number() OVER (
            PARTITION BY actionable,kind,COALESCE(NULLIF(request_id,''),NULLIF(comment_id,''),NULLIF(todo_id,''),id)
            ORDER BY created_at DESC,id DESC)=1 AS needs_response FROM visible
    ), selected AS (
        SELECT * FROM ranked WHERE ($3<>'unread' OR read_at IS NULL) AND ($3<>'response' OR needs_response)
            AND ($4::timestamptz IS NULL OR (created_at,id)<($4,$5))
            ORDER BY created_at DESC,id DESC LIMIT $6
    )
    SELECT (SELECT count(*) FROM ranked WHERE read_at IS NULL),
           (SELECT count(*) FROM ranked WHERE needs_response),
           COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY created_at DESC,id DESC) FROM selected s),'[]')
    `, p.TeamID, p.UserID, view, before, id, limit+1, p.Can("reports:read"), p.Can("todos:read"), p.Can("calendar:read")).Scan(&page.Unread, &page.Response, &page.Items)
	if err != nil {
		return page, err
	}
	if len(page.Items) > limit {
		page.Items = page.Items[:limit]
		last := page.Items[limit-1]
		page.NextCursor = feedCursor(last.CreatedAt, last.ID)
	}
	return page, nil
}
