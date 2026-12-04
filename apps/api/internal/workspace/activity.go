package workspace

import (
	"context"
	"errors"
	"fmt"
	"sort"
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

func (s *Service) ActivityFollows(ctx context.Context, p identity.Principal) ([]ActivityFollow, error) {
	rows, err := s.Pool.Query(ctx, `SELECT f.kind,f.target_id,COALESCE(r.title,'')
		FROM activity_follows f
		LEFT JOIN reports r ON f.kind='report' AND r.team_id=f.team_id AND r.id=f.target_id AND r.deleted_at IS NULL
		WHERE f.team_id=$1 AND f.user_id=$2
		AND ((kind='project' AND EXISTS(SELECT 1 FROM classifications WHERE team_id=$1 AND kind='project' AND id=f.target_id AND state<>'merged'))
		  OR (kind='member' AND EXISTS(SELECT 1 FROM memberships WHERE team_id=$1 AND user_id=f.target_id))
		  OR r.id IS NOT NULL)
		UNION ALL
        SELECT 'todo',f.todo_id,task->>'title' FROM todo_follows f
        JOIN todo_boards b ON b.team_id=f.team_id
        CROSS JOIN LATERAL jsonb_array_elements(NULLIF(b.document->'tasks','null')) task
        WHERE f.team_id=$1 AND f.user_id=$2 AND task->>'id'=f.todo_id
        ORDER BY 1,2`, p.TeamID, p.UserID)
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
	tx, err := s.Pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, `
		WITH board AS (SELECT document FROM todo_boards WHERE team_id=$1),
		tasks AS (
			SELECT task->>'id' AS id, task->'comments' AS comments
			FROM board CROSS JOIN LATERAL jsonb_array_elements(NULLIF(document->'tasks','null')) task
		),
		events AS (
			SELECT n.id, CASE WHEN COALESCE(c.parent_id,'')<>'' THEN 'comment-reply' ELSE substr(n.kind,5) END AS kind, n.title, n.actor_id,
				n.project_id,
				COALESCE(r.id,'') AS report_id, COALESCE(t.id,'') AS todo_id, n.comment_id,
				COALESCE(e.id,'') AS calendar_event_id, n.created_at,n.event_action,n.request_id,n.previous_project_id
			FROM notifications n
			LEFT JOIN tasks t ON t.id=n.todo_id
			LEFT JOIN reports r ON r.team_id=n.team_id AND r.id=n.report_id AND r.deleted_at IS NULL
			LEFT JOIN calendar_events e ON e.team_id=n.team_id AND e.id=n.calendar_event_id
			LEFT JOIN comments c ON c.id=n.comment_id AND c.report_id=r.id AND c.deleted_at IS NULL
			WHERE n.team_id=$1 AND left(n.kind,4)='own-' AND n.created_at >= now()-interval '30 days'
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
			SELECT 'starred-report:'||r.id,'starred-report',r.title,r.author_id,r.project_id,r.id,'','','',f.followed_at,'','','',true
			FROM activity_follows f JOIN reports r ON r.team_id=f.team_id AND r.id=f.target_id AND r.deleted_at IS NULL
			WHERE $3='starred' AND f.team_id=$1 AND f.user_id=$2 AND f.kind='report'
				AND NOT EXISTS (SELECT 1 FROM events WHERE report_id=r.id)
		)
		SELECT id,kind,title,actor_id,project_id,report_id,todo_id,comment_id,calendar_event_id,event_action,request_id,previous_project_id,starred,created_at
		FROM scoped WHERE $3='recent' OR ($3='starred' AND starred) OR ($3='mine' AND actor_id=$2)
		ORDER BY created_at DESC,id DESC LIMIT 200`, p.TeamID, p.UserID, view)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ActivityItem{}
	for rows.Next() {
		var item ActivityItem
		if err := rows.Scan(&item.ID, &item.Kind, &item.Title, &item.ActorID, &item.ProjectID, &item.ReportID, &item.TodoID, &item.CommentID, &item.CalendarEventID, &item.Action, &item.RequestID, &item.PreviousProjectID, &item.Starred, &item.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	contextEvents, err := s.contextActivity(ctx, tx, p, view)
	if err != nil {
		return nil, err
	}
	out = append(out, contextEvents...)
	sort.Slice(out, func(i, j int) bool {
		if out[i].CreatedAt.Equal(out[j].CreatedAt) {
			return out[i].ID > out[j].ID
		}
		return out[i].CreatedAt.After(out[j].CreatedAt)
	})
	if len(out) > 200 {
		out = out[:200]
	}
	return out, tx.Commit(ctx)
}

// Use the same current-entry and historical-source checks as the Context reader.
// Read the board, follows and event rows from one consistent snapshot.
func (s *Service) contextActivity(ctx context.Context, tx pgx.Tx, p identity.Principal, view string) ([]ActivityItem, error) {
	var board TodoBoard
	var cutoff time.Time
	var projects, members []string
	err := tx.QueryRow(ctx, `SELECT jsonb_build_object('contexts',document->'contexts','tasks',
      (SELECT jsonb_agg(jsonb_build_object('id',t->'id','revision',t->'revision','archived',t->'archived'))
       FROM jsonb_array_elements(NULLIF(document->'tasks','null')) t)),
      now()-interval '30 days',
      ARRAY(SELECT target_id FROM activity_follows WHERE team_id=$1 AND user_id=$2 AND kind='project'),
      ARRAY(SELECT target_id FROM activity_follows WHERE team_id=$1 AND user_id=$2 AND kind='member')
      FROM todo_boards WHERE team_id=$1`, p.TeamID, p.UserID).Scan(&board, &cutoff, &projects, &members)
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
			if h.Unavailable || h.At.Before(cutoff) || view == "mine" && h.ActorID != p.UserID {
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
			out = append(out, ActivityItem{
				ID: fmt.Sprintf("context:%s:%d", entry.ID, h.Revision), Kind: "context", Action: action,
				Title: h.Title, ActorID: h.ActorID, ProjectID: h.ProjectID, PreviousProjectID: previousProject,
				ContextID: entry.ID, Starred: starred, CreatedAt: h.At,
			})
		}
	}
	return out, nil
}
