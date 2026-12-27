package assistant

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"time"

	"coflow/api/internal/identity"
	"github.com/jackc/pgx/v5"
)

// A run is owned by the authenticated membership and originating login. Its
// encrypted input is never returned by the polling endpoints.
type TaskInput struct {
	ID      string             `json:"id"`
	Chat    *ChatInput         `json:"chat,omitempty"`
	Stream  bool               `json:"stream,omitempty"`
	Sources []ContextAutoInput `json:"sources,omitempty"`
}
type TaskStep struct {
	Kind         string   `json:"source_kind"`
	Source       string   `json:"source_id"`
	State        string   `json:"state"`
	Conversation string   `json:"conversation_id,omitempty"`
	Results      []string `json:"results"`
	Error        string   `json:"error"`
	Review       int      `json:"review"`
	Replan       bool     `json:"replan,omitempty"`
	Attempt      int      `json:"attempt,omitempty"`
}

// ContextTaskRef is a private navigation hint, never an authorization to
// retry. Other steps, cumulative model events and sealed inputs stay on the run.
type ContextTaskRef struct {
	ID         string `json:"id"`
	Status     string `json:"status"`
	StepIndex  int    `json:"step_index"`
	StepStatus string `json:"step_status"`
}

func contextRequestID(task string, index, attempt int) string {
	return fmt.Sprintf("batch-%s-%d-%d", task[:40], index, attempt)
}

// SessionConversation also resolves legacy extractions whose failed step
// never saved a conversation ID. Match the exact private batch, step and
// attempt; never attribute a sibling's error or the whole run's trace to it.
func (s *Service) SessionConversation(ctx context.Context, p identity.Principal, session, id string) (Conversation, error) {
	c, err := s.Conversation(ctx, p, id)
	if err != nil || c.ContextAuto == nil || !*c.ContextAuto || c.ArchivedAt != nil || p.Kind != "session" || session == "" {
		return c, err
	}
	request := c.Unanswered.RequestID
	parts := strings.Split(request, "-")
	if len(parts) != 4 || parts[0] != "batch" || len(parts[1]) != 40 {
		return c, nil
	}
	index, err := strconv.Atoi(parts[2])
	if err != nil || index < 0 || index > 2147483647 {
		return c, nil
	}
	var ref ContextTaskRef
	var step TaskStep
	err = s.Pool.QueryRow(ctx, `SELECT progress->>'id',status,progress->'steps'->($6::int)
 FROM assistant_tasks WHERE team_id=$1 AND owner_id=$2 AND session_hash=$3 AND kind='context'
 AND config_id=$4 AND left(id,40)=$5 AND jsonb_array_length(progress->'steps')>$6`,
		p.TeamID, p.UserID, session, c.ConfigID, parts[1], index).Scan(&ref.ID, &ref.Status, &step)
	if errors.Is(err, pgx.ErrNoRows) {
		return c, nil
	}
	if err != nil {
		return c, err
	}
	if step.Conversation != "" && step.Conversation != c.ID {
		return c, nil
	}
	// Older workers advanced Attempt immediately on output truncation
	// and left Conversation empty until a subsequent manual retry.
	attempt := step.Attempt
	if step.Conversation == "" && step.State == "failed" && step.Error == outputLimitMessage && attempt > 0 {
		attempt--
	}
	if request != contextRequestID(parts[1], index, attempt) {
		return c, nil
	}
	ref.StepIndex, ref.StepStatus = index, step.State
	c.ContextTask = &ref
	if c.LastFailure == nil && step.State == "failed" && step.Error != "" {
		if failure := runFailure(context.Background(), errors.New(step.Error), nil); failure.Code != "unknown" {
			c.LastFailure = &failure
		}
	}
	return c, nil
}

type TaskProgress struct {
	MissingUsage bool       `json:"missing_usage,omitempty"`
	ID           string     `json:"id"`
	Kind         string     `json:"kind"`
	Conversation string     `json:"conversation_id,omitempty"`
	RequestID    string     `json:"request_id,omitempty"`
	Error        string     `json:"error,omitempty"`
	Tokens       int        `json:"tokens"`
	Events       []RunEvent `json:"events,omitempty"`
	Steps        []TaskStep `json:"steps,omitempty"`
	Organize     bool       `json:"organize,omitempty"`
}

// Source titles belong only to the response, never to the worker's persisted TaskProgress.
type taskStepView struct {
	TaskStep
	Title string `json:"title,omitempty"`
}
type Task struct {
	TaskProgress
	Steps   []taskStepView `json:"steps,omitempty"`
	Status  string         `json:"status"`
	Started time.Time      `json:"started_at"`
	Updated time.Time      `json:"updated_at"`
	Pending *ChatInput     `json:"pending,omitempty"`
	Preview string         `json:"preview,omitempty"`
}
type taskKey struct{}
type execution struct {
	dirty                      bool
	svc                        *Service
	p                          identity.Principal
	id                         string
	generation, ConfigRevision int
	Progress                   TaskProgress
	sealed                     []byte
	preview                    strings.Builder
	flushed                    time.Time
	cancel                     context.CancelFunc
}

func taskID(p identity.Principal, id string) string {
	return identity.Hash("task:" + p.TeamID + ":" + p.UserID + ":" + id)
}
func (s *Service) SubmitTask(ctx context.Context, p identity.Principal, session string, in TaskInput) (Task, error) {
	var empty Task
	if p.Kind != "session" || session == "" {
		return empty, identity.Unauthorized()
	}
	if in.ID == "" || len(in.ID) > 120 || strings.ContainsAny(in.ID, "/?#%\\") || in.ID == "." || in.ID == ".." || (in.Chat == nil) == (len(in.Sources) == 0) {
		return empty, invalid("AI 操作范围无效")
	}
	id := taskID(p, in.ID)
	progress := TaskProgress{ID: in.ID, Kind: "context"}
	var configID string
	if c := in.Chat; c != nil {
		if err := c.normalizeApproval(); err != nil {
			return empty, err
		}
		if c.RequestID != in.ID || strings.TrimSpace(c.Message) == "" || len(c.Message) > 6000 {
			return empty, invalid("请输入简短的请求")
		}
		configID = c.ConfigID
		if c.ConversationID == "" {
			v, e := s.BeginConversation(ctx, p, *c)
			if e != nil {
				return empty, e
			}
			c.ConversationID = v.ID
		}
		var ok bool
		if err := s.Pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM assistant_conversations WHERE team_id=$1 AND owner_id=$2 AND id=$3 AND config_id=$4 AND deleted_at IS NULL AND archived_at IS NULL)`, p.TeamID, p.UserID, c.ConversationID, configID).Scan(&ok); err != nil {
			return empty, err
		}
		if !ok {
			return empty, conflict()
		}
		progress.Kind = "chat"
		progress.Conversation = c.ConversationID
		progress.RequestID = c.RequestID
	} else {
		configID = in.Sources[0].ConfigID
		progress.Organize = in.Sources[0].Mode == "organize"
		seen := map[[2]string]bool{}
		for i := range in.Sources {
			v := &in.Sources[i]
			k := [2]string{v.SourceKind, v.SourceID}
			if v.ConfigID != configID || seen[k] || (v.SourceID == "" && len(in.Sources) > 1) {
				return empty, invalid("AI 操作范围无效")
			}
			seen[k] = true
			v.RequestID = ""
			progress.Steps = append(progress.Steps, TaskStep{Kind: k[0], Source: k[1], State: "pending", Results: []string{}})
		}
	}
	cfg, err := s.config(ctx, p, configID)
	if err != nil {
		return empty, err
	}
	if cfg.VerifiedAt == nil {
		return empty, invalid("请先验证 AI 配置")
	}
	raw := string(mustJSON(in))
	sealed, err := s.seal("task:"+id, p.TeamID, p.UserID, raw)
	if err != nil {
		return empty, err
	}
	hash := identity.Hash(raw)
	var existing string
	err = s.Pool.QueryRow(ctx, `INSERT INTO assistant_tasks(id,team_id,owner_id,session_hash,kind,fingerprint,input,config_revision,progress,config_id)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(id) DO UPDATE SET id=excluded.id WHERE assistant_tasks.session_hash=excluded.session_hash RETURNING fingerprint`, id, p.TeamID, p.UserID, session, progress.Kind, hash, sealed, cfg.Revision, mustJSON(progress), cfg.ID).Scan(&existing)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && existing != hash {
		return empty, conflict()
	}
	if err != nil {
		return empty, err
	}
	return s.Task(ctx, p, session, in.ID)
}
func (s *Service) Tasks(ctx context.Context, p identity.Principal, session, key string) ([]Task, error) {
	rows, err := s.Pool.Query(ctx, `SELECT id,status,progress,created_at,updated_at FROM assistant_tasks WHERE owner_id=$1 AND team_id=$2 AND session_hash=$3 AND ($4='' OR id=$4) ORDER BY (status IN ('running','queued','stopping')) DESC,updated_at DESC LIMIT 30`, p.UserID, p.TeamID, session, key)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Task{}
	var failed []*taskStepView
	for rows.Next() {
		var v Task
		var id string
		if err = rows.Scan(&id, &v.Status, &v.TaskProgress, &v.Started, &v.Updated); err != nil {
			return nil, err
		}
		if v.Status == "running" && key != "" {
			if preview, ok := livePreviews.Load(id); ok {
				v.Preview = preview.(string)
			}
		}
		v.Steps = make([]taskStepView, len(v.TaskProgress.Steps))
		for i, step := range v.TaskProgress.Steps {
			v.Steps[i].TaskStep = step
			if v.Kind == "context" && step.State == "failed" && step.Source != "" {
				failed = append(failed, &v.Steps[i])
			}
		}
		out = append(out, v)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if len(failed) != 0 && s.Workspace != nil {
		keys := make([][2]string, len(failed))
		for i, step := range failed {
			keys[i] = [2]string{step.Kind, step.Source}
		}
		// A missing title must not prevent polling or retrying a run.
		if titles, err := s.Workspace.ContextSourceTitles(ctx, p, keys); err == nil {
			for i, step := range failed {
				step.Title = titles[keys[i]]
			}
		}
	}
	return out, nil
}
func (s *Service) Task(ctx context.Context, p identity.Principal, session, id string) (Task, error) {
	rows, e := s.Tasks(ctx, p, session, taskID(p, id))
	if e != nil {
		return Task{}, e
	}
	if len(rows) != 1 {
		return Task{}, &identity.Error{Status: 404, Message: "任务不可用"}
	}
	return rows[0], nil
}

// A reconnect can request its own unanswered user message. Never return
// a checkpoint, tool results, or an archived/deleted conversation.
func (s *Service) AttachPending(ctx context.Context, p identity.Principal, session string, v *Task) error {
	if v.Kind != "chat" || v.Status == "completed" {
		return nil
	}
	id := taskID(p, v.ID)
	var sealed []byte
	err := s.Pool.QueryRow(ctx, `SELECT t.input FROM assistant_tasks t JOIN assistant_conversations c
 ON c.team_id=t.team_id AND c.owner_id=t.owner_id AND c.id=t.progress->>'conversation_id'
 WHERE t.id=$1 AND t.session_hash=$2 AND c.deleted_at IS NULL AND c.archived_at IS NULL`, id, session).Scan(&sealed)
	if err != nil {
		return conflict()
	}
	raw, err := s.open(Config{ID: "task:" + id, secret: sealed, owner: &p.UserID}, p.TeamID)
	if err != nil {
		return err
	}
	var in TaskInput
	if err = json.Unmarshal([]byte(raw), &in); err != nil {
		return err
	}
	v.Pending = in.Chat
	return nil
}
func (s *Service) ControlTask(ctx context.Context, p identity.Principal, session, id, action string) (Task, error) {
	var sql string
	switch action {
	case "stop":
		sql = `UPDATE assistant_tasks SET status=CASE WHEN status='queued' THEN 'stopped' ELSE 'stopping' END, updated_at=now() WHERE id=$1 AND session_hash=$2 AND status IN ('queued','running')`
	case "resume":
		sql = `UPDATE assistant_tasks SET status='queued',updated_at=now(),progress=progress-'error' WHERE id=$1 AND session_hash=$2 AND status IN ('failed','stopped')`
	default:
		return Task{}, invalid("AI 操作类型无效")
	}
	_, e := s.Pool.Exec(ctx, sql, taskID(p, id), session)
	if e != nil {
		return Task{}, e
	}
	return s.Task(ctx, p, session, id)
}

const liveTask = `FROM assistant_tasks r JOIN sessions s ON s.token_hash=r.session_hash AND s.team_id=r.team_id AND s.user_id=r.owner_id
 JOIN memberships m ON m.user_id=r.owner_id AND m.team_id=r.team_id
 JOIN assistant_configs c ON c.id=r.config_id AND c.revision=r.config_revision AND c.verified_at IS NOT NULL
 AND ((c.team_id=r.team_id AND c.owner_id IS NULL) OR (c.team_id IS NULL AND c.owner_id=r.owner_id))
 WHERE r.id=$1 AND r.generation=$2 AND r.status='running' AND s.expires_at>now() AND m.role=$3
 AND (r.kind='context' OR EXISTS (SELECT 1 FROM assistant_conversations a WHERE a.id=r.progress->>'conversation_id'
 AND a.team_id=r.team_id AND a.owner_id=r.owner_id AND a.archived_at IS NULL AND a.deleted_at IS NULL))`

func (x *execution) check(ctx context.Context) error {
	var ok bool
	err := x.svc.Pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 "+liveTask+")", x.id, x.generation, x.p.Role).Scan(&ok)
	if err != nil {
		return err
	}
	if !ok {
		return context.Canceled
	}
	return nil
}
func (x *execution) fence(ctx context.Context, tx pgx.Tx) error {
	var ok bool
	if err := tx.QueryRow(ctx, "SELECT true "+liveTask+" FOR UPDATE OF r", x.id, x.generation, x.p.Role).Scan(&ok); err != nil {
		return context.Canceled
	}
	return nil
}
func (x *execution) save(ctx context.Context) error {
	// A checkpoint can be substantially larger than an event. Bind it only
	// once, at the end of a full tool group.
	var checkpoint []byte
	if x.dirty {
		checkpoint = x.sealed
	}
	tag, err := x.svc.Pool.Exec(ctx, `UPDATE assistant_tasks SET progress=$3,checkpoint=coalesce($4,checkpoint),updated_at=now() WHERE id=$1 AND generation=$2 AND status IN ('running','stopping')`, x.id, x.generation, mustJSON(x.Progress), checkpoint)
	if err != nil {
		return err
	}
	x.dirty = false
	if tag.RowsAffected() != 1 {
		return context.Canceled
	}
	return nil
}
func (x *execution) record(ctx context.Context, e RunEvent) {
	if e.Phase == "model" || e.Phase == "compact" || e.Phase == "summary" {
		x.preview.Reset()
		livePreviews.Delete(x.id)
	}
	x.Progress.Events = append(x.Progress.Events, e)
	if len(x.Progress.Events) > 300 {
		x.Progress.Events = x.Progress.Events[1:]
	}
	if e.Phase != "tool" || time.Since(x.flushed) > 500*time.Millisecond {
		if x.save(ctx) != nil {
			x.cancel()
		}
		x.flushed = time.Now()
	}
}

type turnCheckpoint struct {
	Conversation string
	Revision     int
	Loop         loopState
	Turn         Turn
	Usage        Usage
}

func (x *execution) checkpoint(ctx context.Context, id string, revision int, l loopState, t Turn, u Usage) error {
	raw := mustJSON(turnCheckpoint{id, revision, l, t, u})
	sealed, err := x.svc.seal("step:"+x.id, x.p.TeamID, x.p.UserID, string(raw))
	if err != nil {
		return err
	}
	x.sealed = sealed
	x.dirty = true
	return x.save(ctx)
}
func (x *execution) restore(id string, revision int, failedAttempt bool, l *loopState, t *Turn, u *Usage) error {
	if len(x.sealed) == 0 {
		return nil
	}
	raw, err := x.svc.open(Config{ID: "step:" + x.id, secret: x.sealed, owner: &x.p.UserID}, x.p.TeamID)
	if err != nil {
		return err
	}
	var saved turnCheckpoint
	if json.Unmarshal([]byte(raw), &saved) != nil || saved.Conversation != id || saved.Turn.RequestID != t.RequestID {
		return conflict()
	}
	if saved.Revision != revision && !(failedAttempt && saved.Revision+1 == revision) {
		return nil
	}
	*l, *t, *u = saved.Loop, saved.Turn, saved.Usage
	return nil
}

// Only a transient redacted preview lives on the serving instance. Completed
// answers are read through the authenticated conversation endpoint.
var livePreviews sync.Map

func (s *Service) RunTasks(ctx context.Context) {
	for range 2 {
		go func() {
			for ctx.Err() == nil {
				if s.RunNextTask(ctx) {
					continue
				}
				select {
				case <-ctx.Done():
					return
				case <-time.After(time.Second):
				}
			}
		}()
	}
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for ctx.Err() == nil {
		// A worker crash can leave the outcome of a remote call unknown. Do not
		// automatically send it again. A manual resume rechecks the saved receipt.
		_, _ = s.Pool.Exec(ctx, `UPDATE assistant_tasks SET status='stopped',updated_at=now()
 WHERE status IN ('running','stopping') AND updated_at<now()-interval '1 minute'`)
		_, _ = s.Pool.Exec(ctx, `DELETE FROM assistant_tasks WHERE status IN ('stopped','failed','completed') AND updated_at<now()-interval '7 days'`)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (s *Service) RunNextTask(parent context.Context) bool {
	x := &execution{svc: s}
	x.p.Kind = "session"
	var input []byte
	err := s.Pool.QueryRow(parent, `UPDATE assistant_tasks SET status='running',generation=generation+1,updated_at=now()
 WHERE id=(SELECT q.id FROM assistant_tasks q WHERE q.status='queued' AND NOT EXISTS
 (SELECT 1 FROM assistant_tasks a WHERE a.team_id=q.team_id AND a.owner_id=q.owner_id AND a.kind=q.kind AND a.status IN ('running','stopping'))
 ORDER BY q.created_at,q.id LIMIT 1 FOR UPDATE SKIP LOCKED)
 RETURNING id,team_id,owner_id,input,checkpoint,progress,generation,config_revision`).Scan(&x.id, &x.p.TeamID, &x.p.UserID, &input, &x.sealed, &x.Progress, &x.generation, &x.ConfigRevision)
	if err != nil {
		return false
	}
	ctx, cancel := context.WithTimeout(parent, 30*time.Minute)
	defer cancel()
	x.cancel = cancel
	defer livePreviews.Delete(x.id)
	ctx = context.WithValue(ctx, taskKey{}, x)
	err = s.Pool.QueryRow(ctx, "SELECT role FROM memberships WHERE team_id=$1 AND user_id=$2", x.p.TeamID, x.p.UserID).Scan(&x.p.Role)
	if err == nil {
		err = x.check(ctx)
		if errors.Is(err, context.Canceled) {
			err = conflict()
		}
	}
	if err == nil {
		go x.monitor(ctx)
		err = x.run(ctx, input)
	}
	status := "completed"
	if err != nil {
		status = "failed"
		x.Progress.Error = taskFailure(err)
		if errors.Is(err, context.Canceled) || ctx.Err() != nil {
			status = "stopped"
			x.Progress.Error = ""
			if errors.Is(ctx.Err(), context.DeadlineExceeded) {
				x.Progress.Error = "任务执行超时，可继续未完成部分"
			}
		}
	} else {
		x.sealed = nil
	}
	cancel()
	finish, done := context.WithTimeout(context.WithoutCancel(parent), 5*time.Second)
	defer done()
	_, _ = s.Pool.Exec(finish, `UPDATE assistant_tasks SET status=CASE WHEN status='stopping' AND $3::text<>'completed' THEN 'stopped' ELSE $3 END,progress=$4,checkpoint=$5,updated_at=now() WHERE id=$1 AND generation=$2 AND status IN ('running','stopping')`, x.id, x.generation, status, mustJSON(x.Progress), x.sealed)
	return true
}
func (x *execution) monitor(ctx context.Context) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for n := 1; ; n++ {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		if x.check(ctx) != nil {
			x.cancel()
			return
		}
		if n%10 == 0 {
			_, err := x.svc.Pool.Exec(ctx, "UPDATE assistant_tasks SET updated_at=now() WHERE id=$1 AND generation=$2 AND status='running'", x.id, x.generation)
			if err != nil {
				x.cancel()
				return
			}
		}
	}
}
func taskFailure(err error) string {
	var ie *identity.Error
	if errors.As(err, &ie) {
		return ie.Message
	}
	return "AI 任务未完成，请重试"
}
func (x *execution) run(ctx context.Context, input []byte) error {
	raw, err := x.svc.open(Config{ID: "task:" + x.id, secret: input, owner: &x.p.UserID}, x.p.TeamID)
	if err != nil {
		return err
	}
	var in TaskInput
	if err = json.Unmarshal([]byte(raw), &in); err != nil {
		return err
	}
	if c := in.Chat; c != nil {
		if in.Stream {
			var last time.Time
			c.OnDelta = func(text string) {
				x.preview.WriteString(text)
				if time.Since(last) > 180*time.Millisecond {
					livePreviews.Store(x.id, x.preview.String())
					last = time.Now()
				}
			}
		}
		_, err = x.svc.Chat(ctx, x.p, *c)
		return err
	}
	var failure error
	for i, v := range in.Sources {
		step := &x.Progress.Steps[i]
		if step.State == "completed" {
			continue
		}
		if step.Replan {
			failure = invalid(step.Error)
			continue
		}
		if err = x.check(ctx); err != nil {
			return err
		}
		step.State = "running"
		step.Error = ""
		step.Conversation = ""
		if err = x.save(ctx); err != nil {
			return err
		}
		v.RequestID = contextRequestID(x.id, i, step.Attempt)
		result, e := x.svc.AutoContext(ctx, x.p, v)
		step.Conversation = result.ConversationID
		if e != nil {
			if ctx.Err() != nil {
				step.State = "pending"
				return ctx.Err()
			}
			step.State = "failed"
			step.Error = taskFailure(e)
			return e
		}
		step.State = "completed"
		for _, entry := range result.Items {
			if !has(step.Results, entry.ID) {
				step.Results = append(step.Results, entry.ID)
				if entry.NeedsReview || entry.State == "pending" {
					step.Review++
				}
			}
		}
		if len(result.Errors) > 0 {
			step.State = "failed"
			step.Error = result.Errors[0]
			step.Replan = result.Replan
			failure = invalid(step.Error)
			if len(result.Items) > 0 {
				// A partial commit needs a fresh plan rather than replaying the same
				// already-confirmed drafts or silently duplicating the saved changes.
				step.Replan = true
			}
			// Truncation left an unanswered header and no drafts. Resume
			// that exact request instead of orphaning it on each retry.
			if !step.Replan && step.Error != outputLimitMessage {
				step.Attempt++
			}
		}
		if err = x.save(ctx); err != nil {
			return err
		}
	}
	return failure
}
