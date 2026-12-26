package workspace

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"github.com/jackc/pgx/v5"
)

type ContextDuplicate struct {
	ID          string    `json:"id"`
	Title       string    `json:"title"`
	Revision    int       `json:"revision"`
	UpdatedAt   time.Time `json:"updated_at"`
	CreatorID   string    `json:"creator_id"`
	ProjectID   string    `json:"project_id"`
	Domains     []string  `json:"domains"`
	Kind        string    `json:"kind"`
	State       string    `json:"state"`
	Visibility  string    `json:"visibility"`
	ParentID    string    `json:"parent_id"`
	SourceCount int       `json:"source_count"`
}

type ContextDuplicateGroup struct {
	Preview          string             `json:"preview"`
	SourceCount      int                `json:"source_count"`
	RequiredTargetID string             `json:"required_target_id,omitempty"`
	Items            []ContextDuplicate `json:"items"`
}

type ContextMergeCopy struct {
	ID               string `json:"id"`
	ExpectedRevision int    `json:"expected_revision"`
}

type ContextMergeInput struct {
	OperationID      string             `json:"operation_id"`
	TargetID         string             `json:"target_id"`
	ExpectedRevision int                `json:"expected_revision"`
	Duplicates       []ContextMergeCopy `json:"duplicates"`
}

// Compare full bodies, not titles, display excerpts or similarity scores. Use
// the stored state (an expired active record and an expired record can differ).
type contextDuplicateKey struct {
	Project, Parent, Visibility, Kind, State, From, Until, Review, Domains, Body string
}

func duplicateKey(raw, visible ContextEntry) (contextDuplicateKey, bool) {
	if raw.State == "archived" || raw.SupersededBy != "" || raw.Kind == "index" || raw.ParentID != visible.ParentID {
		return contextDuplicateKey{}, false
	}
	for _, ref := range visible.Sources {
		if ref.Changed || ref.Archived || ref.NeedsReview {
			return contextDuplicateKey{}, false
		}
	}
	domains := append([]string{}, raw.Domains...)
	slices.Sort(domains)
	encoded, _ := json.Marshal(slices.Compact(domains))
	body := strings.TrimSpace(strings.ReplaceAll(strings.ReplaceAll(raw.Body, "\r\n", "\n"), "\r", "\n"))
	return contextDuplicateKey{
		Project: raw.ProjectID, Parent: raw.ParentID, Visibility: raw.Visibility, Kind: raw.Kind,
		State: raw.State, From: raw.ValidFrom, Until: raw.ValidUntil, Review: raw.ReviewOn,
		Domains: string(encoded), Body: body,
	}, body != ""
}

// Check the whole board, including inbound links outside the user's filters.
// Never expose the referring entries or rewrite them under a merge mandate.
func (b *TodoBoard) protectedContexts() map[string]bool {
	linked := map[string]bool{}
	for _, doc := range b.Contexts {
		linked[doc.ParentID] = true
		linked[doc.SupersededBy] = true
		for _, ref := range doc.Sources {
			if ref.Kind == "context" {
				linked[ref.ID] = true
			}
		}
	}
	for _, m := range b.Milestones {
		for _, id := range m.Contexts {
			linked[id] = true
		}
	}
	return linked
}

func (s *Service) mergedSources(ctx context.Context, tx pgx.Tx, p identity.Principal, b *TodoBoard, entries []ContextEntry) ([]ContextSource, error) {
	var sources []ContextSource
	for _, x := range entries {
		sources = append(sources, x.Sources...)
	}
	refs, err := NormalizeContextCitations(sources)
	if err != nil {
		return nil, err
	}
	if len(refs) > 20 {
		return nil, identity.Invalid("合并后来源超过 20 项")
	}
	candidate := entries[0]
	candidate.Sources = refs
	if err := s.validateWiki(ctx, tx, p, b, candidate); err != nil {
		return nil, err
	}
	return refs, nil
}

func (s *Service) ContextDuplicates(ctx context.Context, p identity.Principal, f ContextFilter) ([]ContextDuplicateGroup, error) {
	if p.Kind != "session" && p.Kind != "demo" {
		return nil, identity.Denied("此操作需要网页登录")
	}
	out := []ContextDuplicateGroup{}
	err := s.todoTransaction(ctx, p, func(tx pgx.Tx, b *TodoBoard) error {
		entries, err := s.matchingContexts(ctx, tx, p, b, f)
		if err != nil {
			return err
		}
		linked := b.protectedContexts()
		groups := make(map[contextDuplicateKey][]ContextEntry)
		var order []contextDuplicateKey
		for _, x := range entries {
			key, ok := duplicateKey(*b.knowledge(x.ID), x)
			if !ok || !contextWritable(p, x) {
				continue
			}
			if len(groups[key]) == 0 {
				order = append(order, key)
			}
			groups[key] = append(groups[key], x)
		}
		for _, key := range order {
			if len(groups[key]) < 2 {
				continue
			}
			// Preserve the newest linked document, leaving any other linked
			// matches untouched. The rest may be archived after confirmation.
			var group ContextDuplicateGroup
			var candidates []ContextEntry
			for _, x := range groups[key] {
				if linked[x.ID] {
					if group.RequiredTargetID != "" {
						continue
					}
					group.RequiredTargetID = x.ID
					candidates = append([]ContextEntry{x}, candidates...)
				} else {
					candidates = append(candidates, x)
				}
			}
			if len(candidates) < 2 {
				continue
			}
			refs, err := s.mergedSources(ctx, tx, p, b, candidates)
			if err != nil {
				var validation *identity.Error
				if errors.Is(err, store.ErrNotFound) || errors.As(err, &validation) && (validation.Status == 400 || validation.Status == 409) {
					continue
				}
				return err
			}
			preview := []rune(key.Body)
			group.Preview = string(preview[:min(160, len(preview))])
			group.SourceCount = len(refs)
			for _, x := range candidates {
				group.Items = append(group.Items, ContextDuplicate{
					ID: x.ID, Title: x.Title, Revision: x.Revision, UpdatedAt: x.UpdatedAt, CreatorID: x.CreatorID,
					ProjectID: x.ProjectID, Domains: x.Domains, Kind: x.Kind, State: x.State, Visibility: x.Visibility,
					ParentID: x.ParentID, SourceCount: len(x.Sources),
				})
			}
			out = append(out, group)
		}
		return nil
	})
	return out, err
}

func (s *Service) MergeContexts(ctx context.Context, p identity.Principal, in ContextMergeInput) (ContextEntry, error) {
	var out ContextEntry
	if p.Kind != "session" && p.Kind != "demo" {
		return out, identity.Denied("此操作需要网页登录")
	}
	if len(in.Duplicates) == 0 || len(in.Duplicates) >= 1000 {
		return out, identity.Invalid("合并目标或修订无效")
	}
	selection := append([]ContextMergeCopy{{ID: in.TargetID, ExpectedRevision: in.ExpectedRevision}}, in.Duplicates...)
	seen := map[string]bool{}
	for _, item := range selection {
		if item.ID == "" || item.ExpectedRevision < 1 || seen[item.ID] {
			return out, identity.Invalid("合并目标或修订无效")
		}
		seen[item.ID] = true
	}
	err := s.todoTransaction(ctx, p, func(tx pgx.Tx, b *TodoBoard) error {
		// A role may have changed while the request waited for the team
		// lock. Re-check it before examining any replay or editing a copy.
		if tx != nil {
			err := tx.QueryRow(ctx, "SELECT role FROM memberships WHERE team_id=$1 AND user_id=$2 FOR SHARE", p.TeamID, p.UserID).Scan(&p.Role)
			if errors.Is(err, pgx.ErrNoRows) {
				return identity.Denied("无权维护此 Context")
			}
			if err != nil {
				return err
			}
		}
		var savedID string
		replay, err := replayTodo(b, p, in.OperationID, in, &savedID)
		if err != nil {
			return err
		}
		linked := b.protectedContexts()
		var key contextDuplicateKey
		var entries []ContextEntry
		for i, item := range selection {
			raw := b.knowledge(item.ID)
			if raw == nil || !contextVisible(p, *raw) {
				return store.ErrNotFound
			}
			if !contextWritable(p, *raw) {
				return identity.Denied("无权维护此 Context")
			}
			x, err := s.safeContext(ctx, tx, p, b, *raw, false)
			if err != nil {
				return err
			}
			if replay {
				continue
			}
			k, ok := duplicateKey(*raw, x)
			if raw.Revision != item.ExpectedRevision || !ok || i > 0 && (key != k || linked[item.ID]) {
				return contextConflict()
			}
			key = k
			entries = append(entries, x)
		}
		target := b.knowledge(in.TargetID)
		if !replay {
			refs, err := s.mergedSources(ctx, tx, p, b, entries)
			if err != nil {
				return err
			}
			at, err := contextRevisionTime(ctx, tx)
			if err != nil {
				return err
			}
			target.Sources = refs
			contextHistory(p, target, "merge-sources", at)
			for _, item := range in.Duplicates {
				duplicate := b.knowledge(item.ID)
				duplicate.State, duplicate.SupersededBy = "archived", target.ID
				contextHistory(p, duplicate, "merge", at)
			}
			saveTodoReplay(b, p, in.OperationID, in, target.ID)
		}
		out, err = s.safeContext(ctx, tx, p, b, *target, true)
		return err
	})
	return out, err
}
