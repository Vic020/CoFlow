package workspace

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"github.com/jackc/pgx/v5"
)

type ActivityFollow struct {
	Kind     string `json:"kind"`
	TargetID string `json:"target_id"`
	Title    string `json:"title,omitempty"`
}

type ActivityItem struct {
	Excerpt           string    `json:"-"`
	Action            string    `json:"action,omitempty"`
	RequestID         string    `json:"request_id,omitempty"`
	PreviousProjectID string    `json:"previous_project_id,omitempty"`
	ID                string    `json:"id"`
	Kind              string    `json:"kind"`
	Title             string    `json:"title"`
	ActorID           string    `json:"actor_id"`
	ProjectID         string    `json:"project_id"`
	ReportID          string    `json:"report_id,omitempty"`
	TodoID            string    `json:"todo_id,omitempty"`
	CommentID         string    `json:"comment_id,omitempty"`
	CalendarEventID   string    `json:"calendar_event_id,omitempty"`
	ContextID         string    `json:"context_id,omitempty"`
	Starred           bool      `json:"starred"`
	CreatedAt         time.Time `json:"created_at"`
}

// Sensitive fields are never needed for a model summary. Drop the whole
// field on a match, including multiline keys and text following a token.
func BriefingText(s string) string {
	if contextSecret.MatchString(s) {
		return "[redacted]"
	}
	return s
}

func (s *Service) ActivityFollows(ctx context.Context, p identity.Principal) ([]ActivityFollow, error) {
	rows, err := s.Pool.Query(ctx, `SELECT f.kind,f.target_id,COALESCE(r.title,'')
		FROM activity_follows f
		LEFT JOIN reports r ON f.kind='report' AND r.team_id=f.team_id AND r.id=f.target_id AND r.deleted_at IS NULL
		WHERE f.team_id=$1 AND f.user_id=$2
		AND ((kind='project' AND EXISTS(SELECT 1 FROM classifications WHERE team_id=$1 AND kind='project' AND id=f.target_id AND state<>'merged'))
		  OR (kind='member' AND EXISTS(SELECT 1 FROM memberships WHERE team_id=$1 AND user_id=f.target_id))
		  OR ($3 AND r.id IS NOT NULL))
		UNION ALL
        SELECT 'todo',f.todo_id,task->>'title' FROM todo_follows f
        JOIN todo_boards b ON b.team_id=f.team_id
        CROSS JOIN LATERAL jsonb_array_elements(NULLIF(b.document->'tasks','null')) task
        WHERE f.team_id=$1 AND f.user_id=$2 AND $4 AND task->>'id'=f.todo_id
        ORDER BY 1,2`, p.TeamID, p.UserID, p.Can("reports:read"), p.Can("todos:read"))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []ActivityFollow{}
	for rows.Next() {
		var item ActivityFollow
		if err := rows.Scan(&item.Kind, &item.TargetID, &item.Title); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (s *Service) SetActivityFollow(ctx context.Context, p identity.Principal, kind, id string, following bool) error {
	if kind == "todo" && !p.Can("todos:read") || kind == "report" && !p.Can("reports:read") {
		return identity.Denied("关注需要对应模块的读取权限")
	}
	if kind == "todo" {
		return s.SetTodoFollow(ctx, p, id, following)
	}
	if kind != "project" && kind != "member" && kind != "report" || id == "" || len(id) > 128 || kind == "member" && id == p.UserID {
		return identity.Invalid("请选择要星标的项目、成员或简报")
	}
	if !following {
		_, err := s.Pool.Exec(ctx, `DELETE FROM activity_follows WHERE team_id=$1 AND user_id=$2 AND kind=$3 AND target_id=$4`, p.TeamID, p.UserID, kind, id)
		return err
	}
	tag, err := s.Pool.Exec(ctx, `INSERT INTO activity_follows(team_id,user_id,kind,target_id)
		SELECT $1,$2,$3,$4 WHERE ($3='project' AND EXISTS(SELECT 1 FROM classifications WHERE team_id=$1 AND kind='project' AND id=$4 AND state<>'merged'))
			OR ($3='member' AND EXISTS(SELECT 1 FROM memberships WHERE team_id=$1 AND user_id=$4))
			OR ($3='report' AND EXISTS(SELECT 1 FROM reports WHERE team_id=$1 AND id=$4 AND deleted_at IS NULL))
		ON CONFLICT (team_id,user_id,kind,target_id) DO UPDATE SET target_id=EXCLUDED.target_id`, p.TeamID, p.UserID, kind, id)
	if err == nil && tag.RowsAffected() == 0 {
		return store.ErrNotFound
	}
	return err
}

func (s *Service) RecentActivity(ctx context.Context, p identity.Principal, view string) ([]ActivityItem, error) {
	page, err := s.ActivityPage(ctx, p, view, "", "", 200)
	return page.Items, err
}

type ActivityPage struct {
	Items      []ActivityItem `json:"items"`
	NextCursor string         `json:"next_cursor,omitempty"`
}
type activityFilter struct {
	project string
	before  *time.Time
	id      string
}

func (s *Service) ActivityPage(ctx context.Context, p identity.Principal, view, project, cursor string, limit int) (ActivityPage, error) {
	var page ActivityPage
	if limit < 1 || limit > 200 {
		return page, identity.Invalid("无效的动态分页")
	}
	before, id, err := decodeFeedCursor(cursor)
	if err != nil {
		return page, err
	}
	now := time.Now()
	n := limit + 1
	items, err := s.activityBetween(ctx, p, view, now.Add(-30*24*time.Hour), now, &n, activityFilter{project, before, id})
	if err != nil {
		return page, err
	}
	if len(items) > limit {
		last := items[limit-1]
		page.NextCursor = feedCursor(last.CreatedAt, last.ID)
		items = items[:limit]
	}
	page.Items = items
	return page, nil
}

// Digest generation uses the same visibility checks as the feed without its
// presentation limits. A boundary event belongs to just one login interval.
func (s *Service) ActivityBetween(ctx context.Context, p identity.Principal, from, to time.Time) ([]ActivityItem, error) {
	return s.activityBetween(ctx, p, "recent", from, to, nil, activityFilter{})
}
func (s *Service) activityBetween(ctx context.Context, p identity.Principal, view string, from, to time.Time, limit *int, filter activityFilter) ([]ActivityItem, error) {
	tx, err := s.Pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	// PostgreSQL timestamps have microsecond precision. Context revisions
	// in the board can have nanoseconds. Include the earlier microsecond.
	before, beforeID := filter.before, filter.id
	if before != nil && before.Nanosecond()%1000 != 0 {
		next := before.Truncate(time.Microsecond).Add(time.Microsecond)
		before = &next
		beforeID = ""
	}
	rows, err := tx.Query(ctx, `
		WITH board AS (SELECT document FROM todo_boards WHERE team_id=$1),
		tasks AS (
			SELECT task->>'id' AS id, task->'comments' AS comments,task
			FROM board CROSS JOIN LATERAL jsonb_array_elements(NULLIF(document->'tasks','null')) task
		),
		events AS (
			SELECT n.id, CASE WHEN COALESCE(c.parent_id,'')<>'' THEN 'comment-reply' ELSE substr(n.kind,5) END AS kind, n.title, n.actor_id,
				n.project_id,
				COALESCE(r.id,'') AS report_id, COALESCE(t.id,'') AS todo_id, n.comment_id,
				COALESCE(e.id,'') AS calendar_event_id, n.created_at,n.event_action,n.request_id,n.previous_project_id,
       CASE WHEN $6::integer IS NULL THEN left(COALESCE(
        c.body,(SELECT tc->>'body' FROM jsonb_array_elements(NULLIF(t.comments,'null')) tc WHERE tc->>'id'=n.comment_id LIMIT 1),
        CASE WHEN cr.updated_at <= $5 THEN cr.body END,
        CASE WHEN n.request_id='' AND n.comment_id='' AND r.updated_at <= $5 THEN r.body END,
        CASE WHEN (t.task->>'updated_at')::timestamptz <= $5 AND n.comment_id='' THEN
          concat_ws(' ', NULLIF(t.task->'schedule','null')::text, t.task->>'due_date', t.task->>'body') END,
        CASE WHEN (e.document->>'updated_at')::timestamptz <= $5 THEN
          concat_ws(' ', (e.document->'schedule')::text, e.document->>'body') END,
        ''),320) ELSE '' END AS excerpt
			FROM notifications n
			LEFT JOIN tasks t ON t.id=n.todo_id
			LEFT JOIN reports r ON r.team_id=n.team_id AND r.id=n.report_id AND r.deleted_at IS NULL
			LEFT JOIN calendar_events e ON e.team_id=n.team_id AND e.id=n.calendar_event_id
			LEFT JOIN collaboration_requests cr ON cr.team_id=n.team_id AND cr.id=n.request_id
            LEFT JOIN comments c ON c.id=n.comment_id AND c.report_id=r.id AND c.deleted_at IS NULL
			WHERE n.team_id=$1 AND left(n.kind,4)='own-'
                AND (COALESCE(n.report_id,'')='' OR $7) AND (n.todo_id='' OR $8) AND (n.calendar_event_id='' OR $9)
                AND n.created_at > $4 AND ($6::integer IS NOT NULL OR n.created_at <= $5)
				AND (t.id IS NOT NULL OR r.id IS NOT NULL OR e.id IS NOT NULL) AND (n.comment_id='' OR c.id IS NOT NULL OR EXISTS (
                        SELECT 1 FROM jsonb_array_elements(NULLIF(t.comments,'null')) tc
                        WHERE tc->>'id'=n.comment_id AND tc->>'deleted'='false'))
		),
		scoped AS (
			SELECT *, EXISTS(SELECT 1 FROM activity_follows f WHERE f.team_id=$1 AND f.user_id=$2
				AND ((f.kind='project' AND f.target_id IN (events.project_id,events.previous_project_id)) OR (f.kind='member' AND f.target_id=events.actor_id)
					OR (f.kind='report' AND f.target_id=events.report_id))) OR EXISTS (
                SELECT 1 FROM todo_follows f WHERE f.team_id=$1 AND f.user_id=$2 AND f.todo_id=events.todo_id) AS starred
			FROM events
			UNION ALL
			SELECT 'starred-report:'||r.id,'starred-report',r.title,r.author_id,r.project_id,r.id,'','','',f.followed_at,'','','','',true
			FROM activity_follows f JOIN reports r ON r.team_id=f.team_id AND r.id=f.target_id AND r.deleted_at IS NULL
			WHERE $7 AND $3='starred' AND f.team_id=$1 AND f.user_id=$2 AND f.kind='report'
				AND NOT EXISTS (SELECT 1 FROM events WHERE report_id=r.id)
		)
		SELECT id,kind,title,actor_id,project_id,report_id,todo_id,comment_id,calendar_event_id,event_action,request_id,previous_project_id,starred,created_at,excerpt
		FROM scoped WHERE ($3='recent' OR ($3='starred' AND starred) OR ($3='mine' AND actor_id=$2))
            AND ($10='' OR $10 IN (project_id,previous_project_id))
            AND ($11::timestamptz IS NULL OR (created_at,id COLLATE "C")<($11,$12))
		ORDER BY created_at DESC,id COLLATE "C" DESC LIMIT $6`, p.TeamID, p.UserID, view, from, to, limit, p.Can("reports:read"), p.Can("todos:read"), p.Can("calendar:read"), filter.project, before, beforeID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ActivityItem{}
	for rows.Next() {
		var item ActivityItem
		if err := rows.Scan(&item.ID, &item.Kind, &item.Title, &item.ActorID, &item.ProjectID, &item.ReportID, &item.TodoID, &item.CommentID, &item.CalendarEventID, &item.Action, &item.RequestID, &item.PreviousProjectID, &item.Starred, &item.CreatedAt, &item.Excerpt); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	contextEvents, err := s.contextActivity(ctx, tx, p, view, from, to, limit == nil)
	if err != nil {
		return nil, err
	}
	for _, item := range contextEvents {
		if filter.project != "" && item.ProjectID != filter.project && item.PreviousProjectID != filter.project {
			continue
		}
		if filter.before != nil && (item.CreatedAt.After(*filter.before) || item.CreatedAt.Equal(*filter.before) && item.ID >= filter.id) {
			continue
		}
		out = append(out, item)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].CreatedAt.Equal(out[j].CreatedAt) {
			return out[i].ID > out[j].ID
		}
		return out[i].CreatedAt.After(out[j].CreatedAt)
	})
	if limit != nil && len(out) > *limit {
		out = out[:*limit]
	}
	return out, tx.Commit(ctx)
}

// Use the same current-entry and historical-source checks as the Context reader.
// Read the board, follows and event rows from one consistent snapshot.
func (s *Service) contextActivity(ctx context.Context, tx pgx.Tx, p identity.Principal, view string, cutoff, until time.Time, includeBody bool) ([]ActivityItem, error) {
	if !p.Can("context:read") {
		return nil, nil
	}
	var board TodoBoard

	var projects, members []string
	err := tx.QueryRow(ctx, `SELECT jsonb_build_object('contexts',document->'contexts','tasks',
      (SELECT jsonb_agg(jsonb_build_object('id',t->'id','revision',t->'revision','archived',t->'archived'))
       FROM jsonb_array_elements(NULLIF(document->'tasks','null')) t)),
      ARRAY(SELECT target_id FROM activity_follows WHERE team_id=$1 AND user_id=$2 AND kind='project'),
      ARRAY(SELECT target_id FROM activity_follows WHERE team_id=$1 AND user_id=$2 AND kind='member')
      FROM todo_boards WHERE team_id=$1`, p.TeamID, p.UserID).Scan(&board, &projects, &members)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var out []ActivityItem
	for _, entry := range board.Contexts {
		if entry.State == "archived" || entry.UpdatedAt.Before(cutoff) || !contextVisible(p, entry) {
			continue
		}
		// Keep one predecessor for move and rename detection at the window boundary.
		first := sort.Search(len(entry.History), func(i int) bool { return !entry.History[i].At.Before(cutoff) })
		if first == len(entry.History) {
			continue
		}
		if first > 0 {
			entry.History = entry.History[first-1:]
		}
		visible, err := s.safeContext(ctx, tx, p, &board, entry, true)
		if errors.Is(err, store.ErrNotFound) {
			continue
		}
		if err != nil {
			return nil, err
		}
		for i, h := range visible.History {
			if h.Unavailable || !h.At.After(cutoff) || includeBody && h.At.After(until) || view == "mine" && h.ActorID != p.UserID {
				continue
			}
			action := "context-" + h.Action
			previousProject := ""
			hasPrevious := i > 0 && !visible.History[i-1].Unavailable
			switch {
			case h.Revision == 1:
				action = "context-create"
			case hasPrevious && h.ProjectID != visible.History[i-1].ProjectID:
				action = "project-move"
				previousProject = visible.History[i-1].ProjectID
			case h.Action == "edit" || h.Action == "":
				action = "context-edit"
				if hasPrevious && h.Title != visible.History[i-1].Title {
					action = "rename"
				}
			}
			starred := stringIn(projects, h.ProjectID) || stringIn(projects, previousProject) || stringIn(members, h.ActorID)
			if view == "starred" && !starred {
				continue
			}
			excerpt := ""
			if includeBody {
				body := []rune(h.Body)
				excerpt = string(body[:min(len(body), 320)])
			}
			out = append(out, ActivityItem{Excerpt: excerpt,
				ID: fmt.Sprintf("context:%s:%d", entry.ID, h.Revision), Kind: "context", Action: action,
				Title: h.Title, ActorID: h.ActorID, ProjectID: h.ProjectID, PreviousProjectID: previousProject,
				ContextID: entry.ID, Starred: starred, CreatedAt: h.At,
			})
		}
	}
	return out, nil
}

// ActivitySignals describes current issues separately from historical changes.
// Project only what is needed; never send the board, private histories or keys.
func (s *Service) ActivitySignals(ctx context.Context, p identity.Principal, now time.Time) ([]ActivityItem, error) {
	var b TodoBoard
	var zone string
	tx, err := s.Pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	err = tx.QueryRow(ctx, `SELECT timezone, jsonb_build_object('contexts',(
 SELECT jsonb_agg(x - ARRAY['history','body']) FROM jsonb_array_elements(NULLIF(b.document->'contexts','null')) x),
 'tasks',(
 SELECT jsonb_agg(t - ARRAY['history','links','comments','body']) FROM jsonb_array_elements(NULLIF(b.document->'tasks','null')) t))
 FROM teams LEFT JOIN todo_boards b ON b.team_id=teams.id WHERE teams.id=$1`, p.TeamID).Scan(&zone, &b)
	if err != nil {
		return nil, err
	}
	loc, err := time.LoadLocation(zone)
	if err != nil {
		return nil, err
	}
	today := now.In(loc).Format("2006-01-02")
	var out []ActivityItem
	active, unassigned, overdue, stalled := 0, 0, 0, 0
	reviews := make(map[string]bool)
	check := blockerCheck{board: &b}
	for _, t := range b.Tasks {
		if t.Archived || t.CompletedAt != nil || !p.AllowsTodo(t.ID, t.ProjectID) {
			continue
		}
		active++
		kind := "gap"
		var reasons []string
		if t.AssigneeID == "" {
			unassigned++
		}
		if t.Review != nil && t.Review.State == "pending" && t.Review.ReviewerID == p.UserID {
			kind = "review"
			reviews[t.ID] = true
			reasons = append(reasons, "awaiting your acceptance")
		}
		if check.blocked(t.Blockers) {
			reasons = append(reasons, "blocked")
		}
		late := t.DueDate != "" && t.DueDate < today
		if x := t.Schedule; x != nil {
			if x.EndDate != "" && x.EndDate < today {
				late = true
			}
			if at, e := time.Parse(time.RFC3339, x.EndAt); e == nil && at.Before(now) {
				late = true
			}
		}
		if late {
			overdue++
			reasons = append(reasons, "overdue")
		}
		if t.UpdatedAt.Before(now.Add(-7 * 24 * time.Hour)) {
			stalled++
			reasons = append(reasons, "no recorded task update for 7 days")
		}
		if len(reasons) == 0 {
			continue
		}
		out = append(out, ActivityItem{ID: kind + ":" + t.ID, Kind: kind, Action: strings.Join(reasons, ", "), Title: t.Title, TodoID: t.ID, ProjectID: t.ProjectID, CreatedAt: t.UpdatedAt})
	}
	for _, raw := range b.Contexts {
		if raw.State == "archived" || !contextVisible(p, raw) {
			continue
		}
		entry, e := s.safeContext(ctx, tx, p, &b, raw, false)
		if errors.Is(e, store.ErrNotFound) {
			continue
		}
		if e != nil {
			return nil, e
		}
		var action string
		switch {
		case entry.State == "expired":
			action = "Context expired " + entry.ValidUntil
		case entry.State == "pending":
			action = "Context pending confirmation"
		case entry.NeedsReview:
			action = "Context needs review"
		default:
			continue
		}
		out = append(out, ActivityItem{ID: fmt.Sprintf("check:%s:%d", entry.ID, entry.Revision), Kind: "gap", Title: entry.Title, Action: action, ContextID: entry.ID, ProjectID: entry.ProjectID, CreatedAt: entry.UpdatedAt})
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, err
	}
	page, err := s.Inbox(ctx, p, "response", "", 200)
	if err != nil {
		return nil, err
	}
	responses := page.Response
	for {
		for _, n := range page.Items {
			// Keep one actionable card per review, without hiding comments.
			if reviews[n.TodoID] && (n.Kind == "todo-review" || n.Kind == "todo-assigned") {
				continue
			}
			out = append(out, ActivityItem{ID: "response:" + n.ID, Kind: "attention", Action: "needs response: " + n.Kind, ActorID: n.ActorID, ProjectID: n.ProjectID, Title: n.Title, CreatedAt: n.CreatedAt, ReportID: n.ReportID, CommentID: n.CommentID, RequestID: n.RequestID, TodoID: n.TodoID, CalendarEventID: n.CalendarEventID})
		}
		if page.NextCursor == "" {
			break
		}
		page, err = s.Inbox(ctx, p, "response", page.NextCursor, 200)
		if err != nil {
			return nil, err
		}
	}
	var actions int
	if err = s.Pool.QueryRow(ctx, `SELECT count(*) FROM assistant_actions a
 JOIN assistant_conversations c ON c.id=a.conversation_id
 WHERE a.team_id=$1 AND a.owner_id=$2 AND a.state='pending'
 AND c.deleted_at IS NULL AND c.archived_at IS NULL`, p.TeamID, p.UserID).Scan(&actions); err != nil {
		return nil, err
	}
	if actions > 0 {
		out = append(out, ActivityItem{ID: "assistant", Kind: "assistant", Action: "pending AI confirmations", Title: fmt.Sprint(actions), CreatedAt: now})
	}
	out = append(out, ActivityItem{ID: "data", Kind: "data", Action: "current task totals", Title: fmt.Sprintf("open=%d, unassigned=%d, overdue=%d, unchanged for 7 days=%d, needs response=%d", active, unassigned, overdue, stalled, responses), CreatedAt: now})
	return out, nil
}
