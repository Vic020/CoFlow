package assistant

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"log"
	"net"
	"strings"
	"time"

	"coflow/api/internal/identity"
	"coflow/api/internal/workspace"
)

// Digests belong to a membership, not an open browser session. Scheduled and
// login triggers must still be enabled at dispatch AND at commit. A stopped
// run, replaced key or deleted membership fences late provider replies.
const liveDigest = `d.team_id=$1 AND d.owner_id=$2 AND d.run->>'id'=$3
 AND d.run->>'state'='running' AND d.lease_until>now()
 AND (d.run->>'trigger'='manual' OR
  (d.settings->>'config_id'=d.run->>'config_id' AND d.settings->>'config_revision'=d.run->>'config_revision'
   AND d.settings->>(d.run->>'trigger')='true'))
 AND EXISTS(SELECT 1 FROM assistant_configs c WHERE c.id=d.run->>'config_id'
  AND c.revision::text=d.run->>'config_revision' AND c.verified_at IS NOT NULL
  AND ((c.team_id=$1 AND c.owner_id IS NULL) OR (c.team_id IS NULL AND c.owner_id=$2)))`

var errDigestRevoked = errors.New("activity digest authorization changed")

func (s *Service) digestPermit(ctx context.Context, p identity.Principal, r *DigestRun) error {
	var allowed bool
	err := s.Pool.QueryRow(ctx, `SELECT EXISTS(SELECT FROM activity_digests d WHERE `+liveDigest+`)`, p.TeamID, p.UserID, r.ID).Scan(&allowed)
	if err != nil {
		return err
	}
	if !allowed {
		return errDigestRevoked
	}
	return nil
}

// Only allowlisted codes go into progress, logs and the UI. Never persist an
// exception, prompt, response or source identifier in the run metadata.
func digestFailure(err error) string {
	var network net.Error
	var ie *identity.Error
	switch {
	case errors.Is(err, errDigestFormat):
		return "invalid_summary"
	case errors.Is(err, errDigestRevoked):
		return "config_changed"
	case errors.Is(err, context.Canceled):
		return "interrupted"
	case errors.Is(err, context.DeadlineExceeded) || errors.As(err, &network) && network.Timeout():
		return "timeout"
	case err.Error() == usageMissingMessage:
		return "usage_missing"
	case errors.As(err, &ie) && ie.Status == 404:
		return "config_changed"
	}
	if code := runFailure(context.Background(), err, nil).Code; code != "unknown" {
		return code
	}
	var status int
	if _, e := fmt.Sscanf(err.Error(), "模型服务返回 HTTP %d", &status); e == nil && status >= 400 && status < 600 {
		return fmt.Sprintf("http_%d", status)
	}
	switch {
	case strings.Contains(err.Error(), "请重新选择已验证"):
		return "config_changed"
	case strings.Contains(err.Error(), "模型返回格式无效"), strings.Contains(err.Error(), "没有返回可用回复"):
		return "invalid_response"
	case strings.Contains(err.Error(), "模型连接"), strings.Contains(err.Error(), "模型域名"), network != nil:
		return "network"
	}
	return "unknown"
}

// Hash the visible evidence so a retry cannot reuse an answer for changed or
// inaccessible facts. The hash and the retry lineage stay off the card API.
func digestBatchKey(items []workspace.ActivityItem) string {
	// ActivityItem deliberately excludes the private excerpt from its wire representation.
	stable := make([]struct {
		workspace.ActivityItem
		Excerpt string
	}, len(items))
	for i, item := range items {
		stable[i].ActivityItem, stable[i].Excerpt = item, item.Excerpt
		if stable[i].Kind == "assistant" || stable[i].Kind == "data" {
			stable[i].CreatedAt = time.Time{}
		}
	}
	return fmt.Sprintf("%x", sha256.Sum256(mustJSON(stable)))
}

// Commit a card and its progress in the same statement. Retain review marks
// on every unchanged card, including those read while later batches run.
func (s *Service) saveDigest(ctx context.Context, p identity.Principal, run *DigestRun, module string, section *DigestSection) error {
	args := []any{p.TeamID, p.UserID, run.ID, run}
	query := `UPDATE activity_digests d SET run=$4`
	if run.Error != "" {
		run.Current, run.State = "", "failed"
		if run.Saved > 0 {
			run.State = "partial"
		}
		query += `,lease_until=NULL`
	} else if run.Done < len(run.Modules) {
		query += `,lease_until=now()+interval '4 minutes'`
	} else {
		// Finalize with the last checkpoint. A stop or a worker restart must
		// never leave an unfinished run with nothing left to resume.
		run.Current, run.State = "", "done"
		if len(run.Failed) > 0 {
			run.State = "partial"
			if len(run.Failed) == len(run.Modules) && run.Saved == 0 {
				run.State = "failed"
			}
		}
		query += `,lease_until=NULL`
		if run.DailyWindow && run.State == "done" {
			query += `,scheduled_through=CASE WHEN next_at IS NOT NULL AND scheduled_through=($4::jsonb->>'from')::timestamptz
			 THEN ($4::jsonb->>'to')::timestamptz ELSE scheduled_through END`
		}
	}
	if section != nil {
		section.Updated = time.Now()
		ids := make([]string, 0, len(section.Cards))
		for _, c := range section.Cards {
			ids = append(ids, c.ID)
		}
		args = append(args, module, section, ids)
		query += `, sections=jsonb_set(sections,ARRAY[$5::text],$6),
   reviewed=ARRAY(SELECT id FROM unnest(reviewed) id WHERE id=ANY($7::text[]) OR NOT EXISTS
    (SELECT 1 FROM jsonb_array_elements(sections->$5->'cards') card WHERE card->>'id'=id))`
	}
	tag, err := s.Pool.Exec(ctx, query+" WHERE "+liveDigest, args...)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return errDigestRevoked
	}
	return nil
}

func (s *Service) digestModuleBatches(ctx context.Context, p identity.Principal, run *DigestRun, old DigestSection, items []workspace.ActivityItem, names briefingNames, locale string, behavior Behavior) error {
	module := run.Current
	batches := digestBatches(module, items)
	cards := make([]DigestCard, len(batches))
	cache := map[string]DigestCard{}
	if run.Resume != "" && old.Generation == run.Resume {
		for _, card := range old.Cards {
			cache[card.BatchKey] = card
		}
	}
	start := len(run.Batches)
	keys := make([]string, len(batches))
	for i, batch := range batches {
		keys[i] = digestBatchKey(batch)
		step := DigestBatch{Module: module, Index: i + 1, Count: len(batch), State: "queued"}
		if card, ok := cache[keys[i]]; ok {
			cards[i] = card
			step.State = "reused"
			run.Saved++
		}
		run.Batches = append(run.Batches, step)
	}
	section := func() *DigestSection {
		part := &DigestSection{From: run.From, To: run.To, Generation: run.generation(), Cards: []DigestCard{}}
		for _, card := range cards {
			if card.ID != "" {
				part.Cards = append(part.Cards, card)
				part.Count += len(card.SourceIDs)
			}
		}
		part.Partial = len(part.Cards) != len(batches)
		if part.Partial && len(part.Cards) == 0 {
			return nil // Preserve the previous successful window.
		}
		return part
	}
	failed := false
	for i, batch := range batches {
		step := &run.Batches[start+i]
		if step.State == "reused" {
			continue
		}
		step.State = "running"
		if err := s.saveDigest(ctx, p, run, module, nil); err != nil {
			return err
		}
		began := time.Now()
		card, err := s.generateDigestCard(ctx, p, run, step, batch, names, locale, behavior)
		step.ElapsedMS = max(1, time.Since(began).Milliseconds())
		if err != nil {
			step.State = "failed"
			step.Error = digestFailure(err)
			log.Printf("activity digest module=%s batch=%d reason=%s elapsed_ms=%d attempts=%d", module, step.Index, step.Error, step.ElapsedMS, step.Attempts)
			// Authentication, exhausted personal budgets, and provider-wide rate
			// limits cannot be fixed by trying another batch. Keep the current
			// module in the unfinished suffix for an explicit resume.
			switch step.Error {
			case "config_changed", "task_tokens", "usage_missing", "http_401", "http_403", "http_429":
				run.Error = step.Error
				return s.saveDigest(ctx, p, run, module, nil)
			}
			if ctx.Err() != nil {
				return ctx.Err()
			}
			failed = true
		} else {
			card.BatchKey = keys[i]
			cards[i] = card
			step.State = "done"
			run.Saved++
		}
		if i+1 < len(batches) {
			var checkpoint *DigestSection
			if err == nil {
				checkpoint = section()
			}
			if e := s.saveDigest(ctx, p, run, module, checkpoint); e != nil {
				return e
			}
		}
	}
	if failed {
		run.Failed = append(run.Failed, module)
	}
	run.Done++
	// Includes empty windows and a retry composed entirely of reused batches.
	return s.saveDigest(ctx, p, run, module, section())
}
