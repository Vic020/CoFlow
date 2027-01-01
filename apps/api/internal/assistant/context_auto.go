package assistant

import (
	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"coflow/api/internal/workspace"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

const contextAutoTemplateID = "context-one-click"

func isContextAutoTemplate(t *Template) bool {
	return t != nil && t.Scope == "builtin" && t.ID == contextAutoTemplateID
}

// Browser-only one-click mandate. Never decoded as a Chat option or reused by jobs/tokens.
type ContextAutoInput struct {
	RequestID      string `json:"request_id"`
	ConfigID       string `json:"config_id"`
	Project        string `json:"project"`
	Domain         string `json:"domain"`
	Member         string `json:"member"`
	SourceKind     string `json:"source_kind"`
	SourceID       string `json:"source_id"`
	SourceRevision string `json:"source_revision,omitempty"`
	Locale         string `json:"locale"`
	Mode           string `json:"mode"`
}
type ContextAutoResult struct {
	Replan         bool                     `json:"replan,omitempty"`
	ConversationID string                   `json:"conversation_id"`
	Items          []workspace.ContextEntry `json:"items"`
	Errors         []string                 `json:"errors"`
	Reply          string                   `json:"reply"`
}
type contextAutoScope struct {
	input    ContextAutoInput
	nodes    map[string]workspace.ContextNode
	title    string
	versions map[[2]string]string
}

func (s *Service) autoSource(ctx context.Context, p identity.Principal, kind, id string) (project string, domains []string, member, title, revision string, err error) {
	switch kind {
	case "context":
		v, e := s.Workspace.GetContext(ctx, p, id)
		return v.ProjectID, v.Domains, v.CreatorID, v.Title, fmt.Sprint(v.Revision), e
	case "todo":
		v, e := s.Workspace.GetTodo(ctx, p, id)
		return v.ProjectID, v.Domains, v.AssigneeID, v.Title, fmt.Sprint(v.Revision), e
	case "report":
		if !p.Can("reports:read") {
			err = identity.Denied("需要 reports:read 权限")
			return
		}
		v, e := s.Repo.Get(ctx, p.TeamID, id)
		return v.ProjectID, append(v.Domains, v.Domain), v.AuthorID, v.Title, v.UpdatedAt.UTC().Format(time.RFC3339Nano), e
	case "calendar":
		v, e := s.Workspace.GetCalendarEvent(ctx, p, id)
		return v.ProjectID, v.Domains, v.AssigneeID, v.Title, fmt.Sprint(v.Revision), e
	default:
		err = invalid("来源类型无效")
		return
	}
}
func (s *Service) checkAutoSource(ctx context.Context, p identity.Principal, scope *contextAutoScope, kind, id string) error {
	project, domains, member, _, revision, e := s.autoSource(ctx, p, kind, id)
	if errors.Is(e, store.ErrNotFound) {
		return invalid("来源不可用，请重新选择")
	}
	if e != nil {
		return e
	}
	key := [2]string{kind, id}
	if prior := scope.versions[key]; prior != "" && prior != revision {
		return invalid("Context 或来源已更新，请重新读取")
	}
	if scope.versions != nil {
		scope.versions[key] = revision
	}
	in := scope.input
	if in.Project != "" && in.Project != project || in.Domain != "" && !has(domains, in.Domain) || in.Member != "" && in.Member != member {
		return identity.Denied("AI 操作超出当前范围")
	}
	return nil
}
func (s *Service) guardAutoTool(ctx context.Context, p identity.Principal, scope *contextAutoScope, name string, a *ToolArgs) error {
	in := scope.input
	switch name {
	case "read_workspace":
		return nil
	case "read_context_tree", "find_context", "find_todos", "find_reports", "read_calendar":
		a.ProjectID = in.Project
		a.Domain = in.Domain
		a.MemberID = in.Member
		return nil
	case "read_context":
		return s.checkAutoSource(ctx, p, scope, "context", a.ContextID)
	case "read_todo":
		return s.checkAutoSource(ctx, p, scope, "todo", a.TodoID)
	case "read_report":
		return s.checkAutoSource(ctx, p, scope, "report", a.ReportID)
	case "read_calendar_event":
		return s.checkAutoSource(ctx, p, scope, "calendar", a.EventID)
	case "propose_context":
		if a.Knowledge == nil {
			return invalid("Context 草稿无效")
		}
		k := a.Knowledge
		refs, err := workspace.NormalizeContextCitations(k.Sources)
		if err != nil {
			return err
		}
		k.Sources = refs
		// Resolve omitted fields from the scoped snapshot before checking
		// boundaries. Explicitly conflicting values still fail below.
		if node, ok := scope.nodes[a.ContextID]; ok {
			if k.Visibility != "" && k.Visibility != node.Visibility {
				return invalid(contextVisibilityInvalid)
			}
			if k.ProjectID == "" {
				k.ProjectID = node.ProjectID
			}
			if len(k.Domains) == 0 {
				k.Domains = node.Domains
			}
		} else if a.ContextID == "" && in.SourceID != "" {
			if k.ProjectID == "" {
				k.ProjectID = in.Project
			}
			if len(k.Domains) == 0 && in.Domain != "" {
				k.Domains = []string{in.Domain}
			}
		}
		if a.ContextID == "" {
			k.SourceID = "auto-context:" + identity.Hash(p.TeamID + ":" + p.UserID + ":" + k.ProjectID + ":" + k.Visibility + ":" + strings.ToLower(strings.TrimSpace(k.Title)))[:40]
		}
		if in.Project != "" && k.ProjectID != in.Project || in.Domain != "" && !has(k.Domains, in.Domain) {
			return identity.Denied("AI 操作超出当前范围")
		}
		// Reuse an unchanged same-title destination from this run's initial directory snapshot.
		if a.ContextID == "" {
			var match *workspace.ContextNode
			for _, n := range scope.nodes {
				if n.State != "archived" && n.ProjectID == k.ProjectID && n.Visibility == k.Visibility && strings.EqualFold(strings.TrimSpace(n.Title), strings.TrimSpace(k.Title)) && (n.CreatorID == p.UserID || p.Role == "admin" && n.Visibility == "team") {
					if match != nil {
						return invalid("同名文档有多个，请先核对")
					}
					node := n
					match = &node
				}
			}
			if match != nil {
				a.ContextID = match.ID
				a.ExpectedRevision = match.Revision
			}
		}
		if a.ContextID != "" {
			if e := s.checkAutoSource(ctx, p, scope, "context", a.ContextID); e != nil {
				return e
			}
			n, ok := scope.nodes[a.ContextID]
			if !ok || n.Revision != a.ExpectedRevision {
				return conflict()
			}
		}
		if len(k.Sources) == 0 && a.ContextID != in.SourceID {
			return invalid("AI 提取需要可追溯来源")
		}
		selected := in.SourceID == "" || a.ContextID == in.SourceID && in.SourceKind == "context"
		for i, ref := range k.Sources {
			if e := s.checkAutoSource(ctx, p, scope, ref.Kind, ref.ID); e != nil {
				return e
			}
			// Pin unversioned citations to the first observed version. The write
			// transaction checks it again, so a concurrent edit still wins.
			rev := scope.versions[[2]string{ref.Kind, ref.ID}]
			if ref.Revision != "" && ref.Revision != rev {
				return invalid("Context 或来源已更新，请重新读取")
			}
			k.Sources[i].Revision = rev
			selected = selected || ref.Kind == in.SourceKind && ref.ID == in.SourceID
		}
		if !selected {
			return invalid("AI 提取未关联指定来源")
		}
		return nil
	default:
		return identity.Denied("一键 Context 操作不可修改其他模块")
	}
}
func (s *Service) AutoContext(ctx context.Context, p identity.Principal, in ContextAutoInput) (ContextAutoResult, error) {
	out := ContextAutoResult{Items: []workspace.ContextEntry{}, Errors: []string{}}
	if p.Kind != "session" {
		return out, identity.Denied("一键 AI 操作需要网页登录")
	}
	if in.Mode != "" && in.Mode != "extract" && in.Mode != "organize" {
		return out, invalid("AI 操作类型无效")
	}
	if (in.SourceRevision != "" && in.SourceID == "") || len(in.SourceRevision) > 100 || (in.SourceKind == "") != (in.SourceID == "") || len(in.SourceID) > 160 || len(in.Project) > 160 || len(in.Domain) > 160 || len(in.Member) > 160 {
		return out, invalid("AI 操作范围无效")
	}
	if len(in.RequestID) == 0 || len(in.RequestID) > 100 {
		return out, invalid("请提供 request_id")
	}
	scope := &contextAutoScope{input: in, nodes: map[string]workspace.ContextNode{}, versions: map[[2]string]string{}}
	if in.SourceID != "" {
		project, domains, member, title, revision, e := s.autoSource(ctx, p, in.SourceKind, in.SourceID)
		if in.SourceRevision != "" && errors.Is(e, store.ErrNotFound) {
			out.Replan = true
			out.Errors = append(out.Errors, "来源不可用，请重新选择")
			return out, nil
		}
		if e != nil {
			return out, e
		}
		if in.SourceKind == "report" {
			if t, err := time.Parse(time.RFC3339Nano, in.SourceRevision); err == nil {
				in.SourceRevision = t.UTC().Format(time.RFC3339Nano)
			}
		}
		if in.SourceRevision != "" && in.SourceRevision != revision {
			out.Replan = true
			out.Errors = append(out.Errors, "来源已更新，请刷新原页面并重新选择")
			return out, nil
		}
		if in.Project != "" && project != in.Project || in.Domain != "" && !has(domains, in.Domain) || in.Member != "" && member != in.Member {
			return out, identity.Denied("AI 操作超出当前范围")
		}
		scope.title = title
		scope.versions[[2]string{in.SourceKind, in.SourceID}] = revision
		scope.input.Project = project
		if scope.input.Domain == "" && len(domains) == 1 {
			scope.input.Domain = domains[0]
		}
	}
	nodes, e := s.Workspace.ContextTree(ctx, p, workspace.ContextFilter{Project: scope.input.Project, Domain: scope.input.Domain, Member: scope.input.Member})
	if e != nil {
		return out, e
	}
	for _, n := range nodes {
		scope.nodes[n.ID] = n
	}
	template := Template{ID: contextAutoTemplateID, Scope: "builtin", Version: 1, Revision: 1, Title: "AI Context extraction", Instructions: "The user explicitly authorized one-click Context extraction and organization. Read the specified source and relevant existing knowledge, deduplicate and preserve human edits. Use propose_context to CREATE or UPDATE only relevant knowledge/documents/indexes; cite each (kind,id) only once, even when using several excerpts. Use short quotes without credentials. Omit source revision fields (the server binds them to observed versions). For an update, read the current document and supply its exact expected_revision. Do not cite the destination itself. On a conflict reread the affected originals before preparing a revised proposal. Do not duplicate documents or invent citations. Prefer an existing main topic document and coherent directory. For a specified source, prepare one concise main-topic write; avoid repeating full originals in the body or source quotes. Otherwise prepare at most three concise useful writes, no filler. Batch independent read tools when possible, read only relevant originals, and finish once the selected sources have been covered. Clearly separate established facts from open issues. This browser action automatically saves proposals and activates only records whose sources do not need review; do not ask the user to confirm routine Context writes. Never modify Todo/Timeline/Calendar, create schedules, invoke remote tools or archive conflicting material. If a real conflict or missing evidence prevents safe organization, explain it honestly and leave it for review." + contextWritingGuidance, Tools: []string{"read_workspace", "read_context_tree", "find_context", "read_context", "find_todos", "find_reports", "read_todo", "read_report", "read_calendar", "read_calendar_event", "propose_context"}}
	message := fmt.Sprintf("Organize Context automatically within project=%q domain=%q member=%q. Mode=%q. Selected source kind=%q id=%q. Read this source in full when specified, reuse existing topic documents, and save useful sourced knowledge. Report actual coverage and unresolved issues; do not claim unread material is organized.", scope.input.Project, scope.input.Domain, scope.input.Member, in.Mode, in.SourceKind, in.SourceID)
	if in.SourceRevision != "" {
		message += fmt.Sprintf(" Selected revision=%q.", in.SourceRevision)
	}
	turn, e := s.Chat(ctx, p, ChatInput{ConfigID: in.ConfigID, RequestID: in.RequestID, Message: message, Locale: in.Locale, Context: PageContext{Page: "/context", Project: scope.input.Project, Domain: scope.input.Domain, Member: scope.input.Member}, PinnedTemplate: &template, ContextAuto: scope})
	out.ConversationID = turn.ConversationID
	if e != nil {
		if e.Error() == outputLimitMessage {
			// A definitive per-source failure. No drafts were committed.
			out.Errors = append(out.Errors, outputLimitMessage)
			return out, nil
		}
		return out, e
	}
	out.Reply = turn.Turn.Reply
	if turn.Turn.ContextError != "" {
		out.Errors = append(out.Errors, turn.Turn.ContextError)
	} else if len(turn.Turn.Actions) == 0 {
		// Older turns have only trace metadata. A successful read with no
		// proposal can be intentional, but an uninspected source is not done.
		if len(turn.Turn.Trace) == 0 {
			out.Errors = append(out.Errors, "未生成保存操作，请查看处理说明。")
		}
		for _, trace := range turn.Turn.Trace {
			if trace.State == "failed" {
				out.Errors = append(out.Errors, "部分 AI 操作未完成，请查看助手记录")
				break
			}
		}
	}
	for _, draft := range turn.Turn.Actions {
		if draft.Kind != "propose_context" {
			continue
		}
		var proposed ToolArgs
		if json.Unmarshal(draft.Payload, &proposed) != nil || proposed.Knowledge == nil {
			out.Errors = append(out.Errors, "Context 草稿无效")
			continue
		}
		denied := false
		if proposed.ContextID != "" {
			if e := s.checkAutoSource(ctx, p, scope, "context", proposed.ContextID); e != nil {
				out.Errors = append(out.Errors, e.Error())
				denied = true
			}
		}
		for _, ref := range proposed.Knowledge.Sources {
			if e := s.checkAutoSource(ctx, p, scope, ref.Kind, ref.ID); e != nil {
				out.Errors = append(out.Errors, e.Error())
				denied = true
				break
			}
		}
		if denied {
			continue
		}
		if x, _ := ctx.Value(taskKey{}).(*execution); x != nil {
			if e := x.check(ctx); e != nil {
				return out, e
			}
		}
		done, e := s.Confirm(ctx, p, draft.ID, "confirm")
		if e != nil {
			out.Errors = append(out.Errors, e.Error())
			continue
		}
		if done.State != "done" {
			msg := "部分 Context 未保存，请查看助手记录"
			if result, ok := done.Result.(map[string]any); ok {
				if detail, ok := result["error"].(string); ok && detail != "" {
					msg = detail
				}
			}
			if !has(out.Errors, msg) {
				out.Errors = append(out.Errors, msg)
			}
			continue
		}
		var receipt struct {
			ID       string `json:"id"`
			Revision int    `json:"revision"`
		}
		_ = json.Unmarshal(mustJSON(done.Result), &receipt)
		current, e := s.Workspace.GetContext(ctx, p, receipt.ID)
		if e != nil {
			out.Errors = append(out.Errors, e.Error())
			continue
		}
		if !current.NeedsReview && current.State == "pending" && current.Revision == receipt.Revision {
			if x, _ := ctx.Value(taskKey{}).(*execution); x != nil {
				if err := x.check(ctx); err != nil {
					return out, err
				}
			}
			var args ToolArgs
			_ = json.Unmarshal(draft.Payload, &args)
			candidate := *args.Knowledge
			candidate.State = "active"
			candidate.SourceID = "assistant:" + draft.ID
			actor := p
			actor.SourceAgent = "CoFlow Assistant"
			active, e := s.Workspace.ChangeContext(ctx, actor, receipt.ID, workspace.ContextInput{ContextEntry: candidate, Action: "confirm", ExpectedRevision: receipt.Revision, OperationID: "auto-context:" + draft.ID})
			if e != nil {
				out.Errors = append(out.Errors, e.Error())
			} else {
				current = active
			}
		}
		out.Items = append(out.Items, current)
	}
	return out, nil
}
