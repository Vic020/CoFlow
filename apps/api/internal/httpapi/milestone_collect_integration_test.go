package httpapi

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
)

func TestMilestoneCollectionApprovalAndAtomicity(t *testing.T) {
	type obj = map[string]any
	args := obj{}
	owner, guest, repo := assistantFixture(t, "propose_milestone", args)
	cfg := configureAI(owner, "personal")
	const path = "/api/v1/milestones"
	project := owner.call("POST", "/api/v1/catalog/project", obj{"name": "Collection", "state": "active"}, 201)["id"]
	other := owner.call("POST", "/api/v1/catalog/project", obj{"name": "Elsewhere", "state": "active"}, 201)["id"]
	report := func(project any, title string) string {
		return owner.call("POST", "/api/v1/reports", obj{"title": title, "body": title, "source_id": store.ID(), "project_id": project}, 200)["id"].(string)
	}
	old := report(project, "Jun 1: 0")
	daily := report(project, "Jun 2: 12")
	note := report(project, "Measurement review")
	foreign := report(other, "Foreign report")
	request := func(c obj) obj { return obj{"operation_id": store.ID(), "change": c} }
	spec := obj{"kind": "goal", "project_id": project, "title": "Daily total", "metric": "Users", "target": 100, "start": "2026-06-01", "end": "2026-06-30", "report_ids": []string{old}, "changelog": "Keep this"}
	id := owner.call("POST", path, request(obj{"action": "create", "spec": spec}), 200)["id"].(string)
	read := func() obj { return owner.call("GET", path+"?id="+id, nil, 200)["items"].([]any)[0].(obj) }
	a := obj{"date": "2026-06-01", "value": 0, "report_id": old}
	b := obj{"date": "2026-06-02", "value": 12, "report_id": daily}
	owner.call("POST", path, request(obj{"action": "checkin", "id": id, "expected_revision": 1, "point": a}), 200)
	change := obj{"action": "collect", "id": id, "expected_revision": 2, "report_ids": []string{old, note, note}, "points": []obj{b, a, b}}
	owner.call("POST", path, request(change), 403)
	scope := obj{"page": "/milestone", "project": project, "milestone": id, "milestone_action": "collect"}
	owner.call("POST", "/api/v1/assistant/chat", obj{"request_id": store.ID(), "config_id": cfg, "context": scope, "message": "Collect", "approval_mode": "auto"}, 400)
	var thread string
	cards := func(c obj) []any {
		args["milestone"] = c
		res := owner.call("POST", "/api/v1/assistant/chat", obj{"request_id": store.ID(), "config_id": cfg, "context": scope, "message": "Collect the latest reports", "approval_mode": "manual"}, 200)
		thread = res["conversation_id"].(string)
		return res["turn"].(obj)["actions"].([]any)
	}
	for _, bad := range []obj{
		{"report_ids": []string{foreign}, "points": []obj{b}},
		{"report_ids": []string{note}, "points": []obj{{"date": "2026-06-01", "value": 1, "report_id": daily}}},
		{"report_ids": []string{note}, "spec": spec},
	} {
		bad["action"], bad["id"], bad["expected_revision"] = "collect", id, 2
		if len(cards(bad)) != 0 {
			t.Fatalf("unsafe collection passed preview %v", bad)
		}
	}
	normalized := cards(obj{"action": "checkin", "id": id, "expected_revision": 2, "points": []obj{b}})
	if len(normalized) != 1 || normalized[0].(obj)["payload"].(obj)["milestone"].(obj)["action"] != "collect" {
		t.Fatal("expected one additive proposal for a measured check-in")
	}
	drafts := cards(change)
	if len(drafts) != 1 || drafts[0].(obj)["state"] != "pending" || read()["revision"] != float64(2) {
		t.Fatalf("expected one unexecuted draft: %v", drafts)
	}
	payload := drafts[0].(obj)["payload"].(obj)
	if len(payload["collected_reports"].([]any)) != 2 || len(payload["milestone"].(obj)["points"].([]any)) != 1 {
		t.Fatal("preview must list new sources and measurements only", payload)
	}
	url := "/api/v1/assistant/actions/" + drafts[0].(obj)["id"].(string)
	guest.call("POST", url, obj{"decision": "confirm"}, 404)
	for range 2 {
		receipt := owner.call("POST", url, obj{"decision": "confirm"}, 200)
		if receipt["state"] != "done" || receipt["result"].(obj)["linked_count"] != float64(2) || receipt["result"].(obj)["recorded_count"] != float64(1) {
			t.Fatal(receipt)
		}
	}
	m := read()
	if m["revision"] != float64(3) || m["changelog"] != "Keep this" || len(m["report_ids"].([]any)) != 3 || len(m["points"].([]any)) != 2 || m["current"] != float64(12) {
		t.Fatalf("incorrect projection: %v", m)
	}
	confirmed := thread
	change["expected_revision"] = 3
	if len(cards(change)) != 0 {
		t.Fatal("repeated collection proposed duplicates")
	}
	client := &http.Client{Transport: modelTransport(func(r *http.Request) (*http.Response, error) {
		var request obj
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Fatal(err)
		}
		evidence := request["messages"].([]any)[1].(obj)["content"].(string)
		if request["tools"] != nil || !strings.Contains(evidence, `"proposed_report_count":2`) || !strings.Contains(evidence, `"linked_count":2`) || strings.Contains(evidence, "Measurement review") {
			t.Fatal("expected only proposed and confirmed link counts in diagnosis")
		}
		return modelReply(obj{"role": "assistant", "content": "Two links confirmed."}), nil
	})}
	owner.h = NewWithConfig(repo, Config{Identity: identity.New(repo.Pool()), AIEncryptionKey: base64.StdEncoding.EncodeToString(make([]byte, 32)), AIClient: client})
	owner.call("POST", "/api/v1/assistant/chat", obj{"request_id": store.ID(), "conversation_id": confirmed, "config_id": cfg, "message": "Check collection", "diagnose_turn": 1}, 200)
}

func TestMilestoneCollectionFindsReportsByOtherAuthors(t *testing.T) {
	type obj = map[string]any
	args := obj{}
	owner, guest, _ := assistantFixture(t, "find_reports", args)
	cfg := configureAI(owner, "personal")
	project := owner.call("POST", "/api/v1/catalog/project", obj{"name": "Collection", "state": "active"}, 201)["id"]
	member := guest.call("GET", "/api/v1/meta", nil, 200)["current_user"]
	report := owner.call("POST", "/api/v1/reports", obj{"title": "Synthetic measurements", "body": "Tests: 22", "source_id": store.ID(), "project_id": project}, 200)["id"].(string)
	query := func(page string) []any {
		scope := obj{"page": page, "project": project, "member": member}
		res := owner.call("POST", "/api/v1/assistant/chat", obj{"request_id": store.ID(), "config_id": cfg, "context": scope, "message": "Find latest reports"}, 200)
		return res["turn"].(obj)["links"].([]any)
	}
	if links := query("/milestone"); len(links) != 1 || links[0].(obj)["url"] != "/?report="+report {
		t.Fatal("milestone owner was mistaken for report author", links)
	}
	if len(query("/")) != 0 {
		t.Fatal("lost the Timeline author filter")
	}
	args["member_id"] = member
	if len(query("/milestone")) != 0 {
		t.Fatal("ignored an explicit author filter")
	}
}

func TestMilestoneOrganizerScopeAndDuplicates(t *testing.T) {
	type obj = map[string]any
	args := obj{}
	owner, _, _ := assistantFixture(t, "propose_milestone", args)
	cfg := configureAI(owner, "personal")
	const path = "/api/v1/milestones"
	project := owner.call("POST", "/api/v1/catalog/project", obj{"name": "Collection", "state": "active"}, 201)["id"]
	other := owner.call("POST", "/api/v1/catalog/project", obj{"name": "Elsewhere", "state": "active"}, 201)["id"]
	report := owner.call("POST", "/api/v1/reports", obj{"title": "Synthetic measurements", "body": "Tests: 22", "source_id": store.ID(), "project_id": project}, 200)["id"].(string)
	request := func(c obj) obj { return obj{"operation_id": store.ID(), "change": c} }
	spec := obj{"kind": "goal", "project_id": project, "title": "Daily total", "metric": "Users", "target": 100, "start": "2026-06-01", "end": "2026-06-30"}
	id := owner.call("POST", path, request(obj{"action": "create", "spec": spec}), 200)["id"].(string)
	scope := obj{"page": "/milestone", "project": project, "milestone": id, "milestone_action": "collect"}
	change := obj{"action": "collect", "id": id, "expected_revision": 1, "report_ids": []string{report}}
	cards := func(c obj) []any {
		args["milestone"] = c
		res := owner.call("POST", "/api/v1/assistant/chat", obj{"request_id": store.ID(), "config_id": cfg, "context": scope, "message": "Organize milestones", "approval_mode": "manual"}, 200)
		return res["turn"].(obj)["actions"].([]any)
	}
	for key, value := range (obj{"project": other, "milestone": store.ID(), "member": store.ID()}) {
		initial := scope[key]
		scope[key] = value
		if len(cards(change)) != 0 {
			t.Fatalf("collected outside %s scope", key)
		}
		scope[key] = initial
	}
	if len(cards(obj{"action": "create", "spec": spec})) != 0 ||
		len(cards(obj{"action": "finish", "id": id, "expected_revision": 1})) != 0 {
		t.Fatal("collection must never create or finish milestones")
	}
	scope["milestone"], scope["milestone_action"] = "", "organize"
	spec["title"] = "Different label"
	if len(cards(obj{"action": "create", "spec": spec})) != 0 {
		t.Fatal("duplicate metric passed preview")
	}
	spec["metric"] = "Subscribers"
	create := cards(obj{"action": "create", "spec": spec})
	if len(create) != 1 || create[0].(obj)["state"] != "pending" {
		t.Fatal("new goal must require confirmation")
	}
	// A matching milestone arrived after preview, before confirmation.
	spec["metric"] = "Sign-ups"
	owner.call("POST", path, request(obj{"action": "create", "spec": spec}), 200)
	url := "/api/v1/assistant/actions/" + create[0].(obj)["id"].(string)
	if got := owner.call("POST", url, obj{"decision": "confirm"}, 200); got["state"] != "failed" {
		t.Fatal("duplicate title passed confirmation")
	}
}

func TestMilestoneButtonsRejectOtherWriteTools(t *testing.T) {
	type obj = map[string]any
	args := obj{"title": "Unexpected task", "column_id": "backlog"}
	owner, _, _ := assistantFixture(t, "propose_todo", args)
	cfg := configureAI(owner, "personal")
	for _, scope := range []obj{
		{"milestone_action": "collect", "milestone": store.ID()},
		{"milestone_action": "organize"},
	} {
		input := obj{"request_id": store.ID(), "config_id": cfg, "context": scope, "message": "Check milestones", "approval_mode": "manual"}
		res := owner.call("POST", "/api/v1/assistant/chat", input, 200)
		if len(res["turn"].(obj)["actions"].([]any)) != 0 {
			t.Fatal("unexpected task draft")
		}
	}
	if len(proposal(owner, cfg)["turn"].(obj)["actions"].([]any)) != 1 {
		t.Fatal("ordinary chat lost task proposals")
	}
}
