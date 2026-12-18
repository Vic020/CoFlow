package assistant

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"slices"
	"sync"
	"time"

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"coflow/api/internal/workspace"
	"github.com/jackc/pgx/v5"
)

var digestModules = []string{"attention", "timeline", "todo", "calendar", "context", "discussion", "data"}
var everyDay = []int{0, 1, 2, 3, 4, 5, 6}

type DigestSettings struct {
	ConfigID       string `json:"config_id"`
	ConfigRevision int    `json:"config_revision"`
	Login          bool   `json:"login"`
	Entry          bool   `json:"entry"`
	Daily          bool   `json:"daily"`
	Clock          string `json:"clock"`
	Zone           string `json:"zone"`
	Revision       int    `json:"revision"`
}

// Batch progress is safe to poll. No prompts, model text or source IDs.
type DigestBatch struct {
	Module    string     `json:"module"`
	Index     int        `json:"index"`
	Count     int        `json:"count"`
	State     string     `json:"state"`
	Error     string     `json:"error,omitempty"`
	Attempts  int        `json:"attempts,omitempty"`
	ElapsedMS int64      `json:"elapsed_ms,omitempty"`
	Tokens    int        `json:"tokens,omitempty"`
	Events    []RunEvent `json:"events,omitempty"`
}

type DigestRun struct {
	Batches        []DigestBatch `json:"batches,omitempty"`
	Error          string        `json:"error,omitempty"`
	Tokens         int           `json:"tokens,omitempty"`
	MissingUsage   bool          `json:"missing_usage,omitempty"`
	Resume         string        `json:"resume,omitempty"`
	Saved          int           `json:"saved,omitempty"`
	ID             string        `json:"id"`
	Trigger        string        `json:"trigger"`
	DailyWindow    bool          `json:"daily_window,omitempty"`
	State          string        `json:"state"`
	From           time.Time     `json:"from"`
	To             time.Time     `json:"to"`
	Modules        []string      `json:"modules"`
	Current        string        `json:"current"`
	Done           int           `json:"done"`
	Failed         []string      `json:"failed"`
	ConfigID       string        `json:"config_id"`
	ConfigRevision int           `json:"config_revision"`
}
type DigestCard struct {
	BatchKey  string                   `json:"batch_key,omitempty"`
	ID        string                   `json:"id"`
	Priority  string                   `json:"priority"`
	Title     string                   `json:"title"`
	Summary   string                   `json:"summary"`
	Next      string                   `json:"next"`
	SourceIDs []string                 `json:"source_ids,omitempty"`
	Sources   []workspace.ActivityItem `json:"sources,omitempty"`
}
type DigestSection struct {
	Generation string       `json:"generation,omitempty"`
	Partial    bool         `json:"partial,omitempty"`
	From       time.Time    `json:"from"`
	To         time.Time    `json:"to"`
	Updated    time.Time    `json:"updated"`
	Count      int          `json:"count"`
	Cards      []DigestCard `json:"cards"`
	Stale      bool         `json:"stale,omitempty"`
}
type DigestBoard struct {
	Settings DigestSettings           `json:"settings"`
	Login    time.Time                `json:"login"`
	Previous *time.Time               `json:"previous"`
	Next     *time.Time               `json:"next"`
	Pending  bool                     `json:"pending"`
	EntryDue bool                     `json:"entry_due"`
	Run      *DigestRun               `json:"run"`
	Sections map[string]DigestSection `json:"sections"`
	Reviewed []string                 `json:"reviewed"`
}

// Progress polling does not need the source history or any generated content.
func (s *Service) DigestProgress(ctx context.Context, p identity.Principal) (*DigestRun, error) {
	var run *DigestRun
	err := s.Pool.QueryRow(ctx, `SELECT run FROM activity_digests WHERE team_id=$1 AND owner_id=$2`, p.TeamID, p.UserID).Scan(&run)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return run, err
}

func (s *Service) Digest(ctx context.Context, p identity.Principal, session string) (DigestBoard, error) {
	var b DigestBoard
	err := s.Pool.QueryRow(ctx, `SELECT s.created_at,s.previous_login_at,COALESCE(d.settings,'{}'),COALESCE(d.revision,0),d.next_at,
 d.login_to IS NOT NULL OR COALESCE(d.next_at<=now(),false),
 COALESCE(d.settings->>'entry'='true' AND (d.entered_through IS NULL OR d.entered_through<s.created_at)
 AND s.created_at=(SELECT last_login_at FROM users WHERE id=s.user_id),false),
 d.run, COALESCE(d.sections,'{}'),COALESCE(d.reviewed,'{}')
 FROM sessions s LEFT JOIN activity_digests d ON d.team_id=s.team_id AND d.owner_id=s.user_id
 WHERE s.token_hash=$3 AND s.team_id=$1 AND s.user_id=$2`, p.TeamID, p.UserID, identity.Hash(session)).Scan(
		&b.Login, &b.Previous, &b.Settings, &b.Settings.Revision, &b.Next, &b.Pending, &b.EntryDue, &b.Run, &b.Sections, &b.Reviewed)
	if err != nil {
		return b, err
	}
	return b, s.resolveDigestSources(ctx, p, b.Sections)
}

// Display and follow-up chat must resolve sources with the same visibility rules.
func (s *Service) resolveDigestSources(ctx context.Context, p identity.Principal, sections map[string]DigestSection) error {
	// Resolve references under today's access rules. If one disappears, do not
	// return any generated text that could have been based on it.
	from, to := time.Now(), time.Time{}
	var modules []string
	for module, part := range sections {
		part.Generation = ""
		sections[module] = part
		if len(part.Cards) == 0 {
			continue
		}
		modules = append(modules, module)
		if part.From.Before(from) {
			from = part.From
		}
		if part.To.After(to) {
			to = part.To
		}
	}
	if len(modules) == 0 {
		return nil
	}
	evidence, err := s.digestEvidence(ctx, p, from, to, modules)
	if err != nil {
		return err
	}
	for module, part := range sections {
		index := map[string]workspace.ActivityItem{}
		for _, item := range evidence[module] {
			index[item.ID] = item
		}
		cards := []DigestCard{}
		for _, card := range part.Cards {
			for _, id := range card.SourceIDs {
				if item, ok := index[id]; ok {
					card.Sources = append(card.Sources, item)
				}
			}
			if len(card.Sources) != len(card.SourceIDs) {
				part.Stale = true
				continue
			}
			card.SourceIDs = nil
			card.BatchKey = ""
			cards = append(cards, card)
		}
		part.Cards = cards
		sections[module] = part
	}
	return nil
}

// Only IDs travel with a chat request. Resolve the owner's card at execution
// time, including after queueing, and keep raw evidence out of chat history.
func (s *Service) digestChatEvidence(ctx context.Context, p identity.Principal, in ChatInput) (string, error) {
	unavailable := invalid("总结卡片或来源已变化，请刷新总结后重试")
	if p.Kind != "session" || in.JobMode || in.ContextAuto != nil || in.Context.DigestCard == "" {
		return "", unavailable
	}
	var sections map[string]DigestSection
	err := s.Pool.QueryRow(ctx, `SELECT sections FROM activity_digests WHERE team_id=$1 AND owner_id=$2`, p.TeamID, p.UserID).Scan(&sections)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", unavailable
	}
	if err != nil {
		return "", err
	}
	for module, part := range sections {
		for _, card := range part.Cards {
			if card.ID != in.Context.DigestCard {
				continue
			}
			part.Cards = []DigestCard{card}
			selected := map[string]DigestSection{module: part}
			if err := s.resolveDigestSources(ctx, p, selected); err != nil {
				return "", err
			}
			if len(selected[module].Cards) == 0 {
				return "", unavailable
			}
			card = selected[module].Cards[0]
			found := in.Context.DigestSource == ""
			for i := range card.Sources {
				source := &card.Sources[i]
				source.Title = briefText(workspace.BriefingText(source.Title), 160)
				if source.ID == in.Context.DigestSource {
					found = true
				}
			}
			if !found {
				return "", unavailable
			}
			// Excerpts are intentionally omitted by ActivityItem. The model
			// can retrieve current originals through the regular read tools.
			card.Title = workspace.BriefingText(card.Title)
			card.Summary = workspace.BriefingText(card.Summary)
			card.Next = workspace.BriefingText(card.Next)
			data, err := json.Marshal(map[string]any{
				"module": module, "from": part.From, "to": part.To, "updated": part.Updated,
				"selected_source_id": in.Context.DigestSource, "card": card,
			})
			return string(data), err
		}
	}
	return "", unavailable
}

func (s *Service) digestConfig(ctx context.Context, p identity.Principal, id string, revision int) (Config, string, error) {
	c, err := s.config(ctx, p, id)
	if err != nil {
		return c, "", err
	}
	if c.VerifiedAt == nil || c.Model == "" || c.Revision != revision {
		return c, "", invalid("请重新选择已验证的 AI 模型")
	}
	key, err := s.open(c, p.TeamID)
	if err == nil && key == "" {
		err = invalid("请重新选择已验证的 AI 模型")
	}
	return c, key, err
}

func (s *Service) SaveDigestSettings(ctx context.Context, p identity.Principal, v DigestSettings) error {
	var next *time.Time
	if v.Login && v.Entry {
		return invalid("请选择一种自动总结方式")
	}
	if v.Login || v.Entry || v.Daily || v.ConfigID != "" {
		if _, _, err := s.digestConfig(ctx, p, v.ConfigID, v.ConfigRevision); err != nil {
			return err
		}
	} else {
		v.ConfigID = ""
		v.ConfigRevision = 0
	}
	at, err := NextRun(time.Now(), v.Zone, v.Clock, everyDay)
	if err != nil {
		return err
	}
	if v.Daily {
		next = &at
	}
	tag, err := s.Pool.Exec(ctx, `INSERT INTO activity_digests(team_id,owner_id,settings,revision,next_at)
 SELECT $1,$2,$3,1,$4 WHERE $5::int=0 OR EXISTS(SELECT 1 FROM activity_digests WHERE team_id=$1 AND owner_id=$2)
 ON CONFLICT(team_id,owner_id) DO UPDATE SET settings=excluded.settings,revision=activity_digests.revision+1,next_at=excluded.next_at,
 login_from=CASE WHEN $6 THEN activity_digests.login_from END,login_to=CASE WHEN $6 THEN activity_digests.login_to END,
 scheduled_through=CASE WHEN excluded.next_at IS NOT NULL THEN activity_digests.scheduled_through END
 WHERE activity_digests.revision=$5`, p.TeamID, p.UserID, v, next, v.Revision, v.Login)
	if err == nil && tag.RowsAffected() != 1 {
		return conflict()
	}
	return err
}

type DigestRequest struct {
	Entry          bool   `json:"entry"`
	Module         string `json:"module"`
	RetryID        string `json:"retry_id"`
	ConfigID       string `json:"config_id"`
	ConfigRevision int    `json:"config_revision"`
}

func (s *Service) QueueDigest(ctx context.Context, p identity.Principal, session string, v DigestRequest) error {
	modules := digestModules
	if v.RetryID != "" && (v.Entry || v.Module != "") {
		return invalid("无效的总结模块")
	}
	if v.Module != "" {
		if v.Entry || !slices.Contains(modules, v.Module) {
			return invalid("无效的总结模块")
		}
		modules = []string{v.Module}
	}
	if _, _, err := s.digestConfig(ctx, p, v.ConfigID, v.ConfigRevision); err != nil {
		return err
	}
	run := DigestRun{ID: store.ID(), Modules: modules, ConfigID: v.ConfigID, ConfigRevision: v.ConfigRevision, State: "queued", Trigger: "manual"}
	if v.RetryID != "" {
		// Only the server can select the window and unfinished modules. The
		// compare-and-swap prevents two tabs from paying for the same retry.
		var prior DigestRun
		err := s.Pool.QueryRow(ctx, `SELECT run FROM activity_digests
 WHERE team_id=$1 AND owner_id=$2 AND run->>'id'=$3 AND run->>'state' IN ('partial','failed','stopped')`, p.TeamID, p.UserID, v.RetryID).Scan(&prior)
		if errors.Is(err, pgx.ErrNoRows) {
			return conflict()
		}
		if err != nil {
			return err
		}
		run.From, run.To, run.DailyWindow = prior.From, prior.To, prior.DailyWindow
		run.Resume = prior.generation()
		run.Tokens, run.MissingUsage = prior.Tokens, prior.MissingUsage
		run.Modules = append(slices.Clone(prior.Failed), prior.Modules[prior.Done:]...)
		if len(run.Modules) == 0 {
			return conflict()
		}
		tag, err := s.Pool.Exec(ctx, `UPDATE activity_digests SET run=$4
 WHERE team_id=$1 AND owner_id=$2 AND run->>'id'=$3 AND login_to IS NULL`, p.TeamID, p.UserID, prior.ID, run)
		if err == nil && tag.RowsAffected() == 0 {
			return conflict()
		}
		return err
	}
	var login time.Time
	err := s.Pool.QueryRow(ctx, `SELECT coalesce(previous_login_at,created_at-interval '24 hours'),now(),created_at FROM sessions WHERE user_id=$1 AND team_id=$2 AND token_hash=$3`, p.UserID, p.TeamID, identity.Hash(session)).Scan(&run.From, &run.To, &login)
	if err != nil {
		return err
	}
	if v.Entry {
		// Multiple open tabs share one claim. Only the saved model can be
		// charged, and opening a stale tab cannot replace a newer brief.
		run.Trigger, run.To = "entry", login
		_, err = s.Pool.Exec(ctx, `UPDATE activity_digests SET run=$3,entered_through=$4
 WHERE team_id=$1 AND owner_id=$2 AND settings->>'entry'='true'
 AND settings->>'config_id'=$5 AND (settings->>'config_revision')::int=$6
 AND $4=(SELECT last_login_at FROM users WHERE id=$2)
 AND (entered_through IS NULL OR entered_through<$4)
 AND coalesce(run->>'state','') NOT IN ('queued','running') AND login_to IS NULL`, p.TeamID, p.UserID, run, login, v.ConfigID, v.ConfigRevision)
		return err
	}
	tag, err := s.Pool.Exec(ctx, `INSERT INTO activity_digests(team_id,owner_id,run) VALUES($1,$2,$3)
 ON CONFLICT(team_id,owner_id) DO UPDATE SET run=excluded.run
 WHERE coalesce(activity_digests.run->>'state','') NOT IN ('queued','running') AND activity_digests.login_to IS NULL`, p.TeamID, p.UserID, run)
	if err == nil && tag.RowsAffected() != 1 {
		return conflict()
	}
	return err
}

func (r DigestRun) generation() string {
	if r.Resume != "" {
		return r.Resume
	}
	return r.ID
}

// A stopped or expired lease can only be continued by an explicit retry.
// The run ID fences a late response, even after another worker takes over.
func (s *Service) StopDigest(ctx context.Context, p identity.Principal, id string) error {
	tag, err := s.Pool.Exec(ctx, `UPDATE activity_digests SET lease_until=NULL,
 run=run||'{"state":"stopped","current":"","error":"stopped"}'::jsonb
 WHERE team_id=$1 AND owner_id=$2 AND run->>'id'=$3 AND run->>'state' IN ('queued','running')`, p.TeamID, p.UserID, id)
	if err == nil && tag.RowsAffected() != 1 {
		return conflict()
	}
	return err
}

func (s *Service) ReadDigestCard(ctx context.Context, p identity.Principal, id string, read bool) error {
	tag, err := s.Pool.Exec(ctx, `UPDATE activity_digests SET reviewed=CASE WHEN $4 THEN array_append(array_remove(reviewed,$3),$3) ELSE array_remove(reviewed,$3) END
 WHERE team_id=$1 AND owner_id=$2 AND EXISTS(SELECT 1 FROM jsonb_each(sections) part CROSS JOIN LATERAL jsonb_array_elements(part.value->'cards') card WHERE card->>'id'=$3)`, p.TeamID, p.UserID, id, read)
	if err == nil && tag.RowsAffected() != 1 {
		return store.ErrNotFound
	}
	return err
}

// Claim one board, independent of the browser. Coalesce missed daily ticks.
// Never replay an interrupted model request automatically.
func (s *Service) claimDigest(ctx context.Context) (identity.Principal, DigestRun, error) {
	var p identity.Principal
	var run DigestRun
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return p, run, err
	}
	defer tx.Rollback(ctx)
	var settings DigestSettings
	var start, end, through, next *time.Time
	var queued *DigestRun
	var now time.Time
	err = tx.QueryRow(ctx, `SELECT d.team_id,d.owner_id,m.role,d.settings,d.login_from,d.login_to,d.scheduled_through,d.next_at,d.run,now()
 FROM activity_digests d JOIN memberships m ON m.team_id=d.team_id AND m.user_id=d.owner_id
 WHERE (d.run->>'state'='queued' OR d.login_to IS NOT NULL OR d.next_at<=now())
 AND d.lease_until IS NULL ORDER BY d.run->>'state'='queued' DESC NULLS LAST,d.next_at LIMIT 1 FOR UPDATE OF d SKIP LOCKED`).Scan(
		&p.TeamID, &p.UserID, &p.Role, &settings, &start, &end, &through, &next, &queued, &now)
	if err != nil {
		return p, run, err
	}
	p.Kind = "assistant_job"
	p.Scopes = []string{"reports:read", "todos:read", "calendar:read", "context:read"}
	run = DigestRun{ID: store.ID(), Modules: digestModules, ConfigID: settings.ConfigID, ConfigRevision: settings.ConfigRevision}
	switch {
	case queued != nil && queued.State == "queued":
		run = *queued
	case end != nil && start != nil:
		run.Trigger = "login"
		run.From = *start
		run.To = *end
		start = nil
		end = nil
	default:
		run.Trigger = "daily"
		run.DailyWindow = true
		run.To = now
		run.From = now.Add(-24 * time.Hour)
		if through != nil {
			run.From = *through
		} else {
			// Keep the first lower bound even if generation fails or is interrupted.
			through = &run.From
		}
		at, e := NextRun(now, settings.Zone, settings.Clock, everyDay)
		if e != nil {
			return p, run, e
		}
		next = &at
	}
	run.State = "running"
	_, err = tx.Exec(ctx, `UPDATE activity_digests SET run=$3,lease_until=now()+interval '3 minutes',login_from=$4,login_to=$5,next_at=$6,scheduled_through=$7 WHERE team_id=$1 AND owner_id=$2`, p.TeamID, p.UserID, run, start, end, next, through)
	if err != nil {
		return p, run, err
	}
	return p, run, tx.Commit(ctx)
}

func (s *Service) RunDigestWorker(ctx context.Context) {
	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()
	// Long briefs must not block the entire queue. Keep one of the service's
	// three model slots available for interactive work.
	workers := make(chan struct{}, 2)
	var active sync.WaitGroup
	defer active.Wait()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			_, _ = s.Pool.Exec(ctx, `UPDATE activity_digests SET lease_until=NULL,run=run||jsonb_build_object(
 'state',CASE WHEN (run->>'saved')::int>0 THEN 'partial' ELSE 'failed' END,
 'current','','error','interrupted') WHERE lease_until<now()`)
			select {
			case workers <- struct{}{}:
				active.Go(func() {
					defer func() { <-workers }()
					if err := s.DigestTick(ctx); err != nil && !errors.Is(err, pgx.ErrNoRows) && ctx.Err() == nil {
						log.Print("activity digest worker could not complete a run")
					}
				})
			default:
			}
		}
	}
}
