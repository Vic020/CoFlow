package httpapi

import (
	"context"
	"testing"

	"coflow/api/internal/store"
)

func TestPersonalInboxFollowReplyAndActivity(t *testing.T) {
	owner, guest, repo := assistantFixture(t, "read_workspace", nil)
	todo := owner.call("POST", "/api/v1/todos", map[string]any{
		"title": "Synthetic watched task", "operation_id": store.ID(), "source_id": "watch-test", "column_id": "backlog",
	}, 200)
	todoID := todo["id"].(string)
	todoPath := "/api/v1/todos/" + todoID
	guest.call("PUT", todoPath+"/follow", map[string]any{"following": true}, 200)
	update := map[string]any{"action": "edit", "title": "Changed watched task", "operation_id": store.ID(), "expected_revision": todo["revision"]}
	owner.call("PATCH", todoPath, update, 200)
	owner.call("PATCH", todoPath, update, 200)
	items := func(c *authClient, query string) []any {
		return c.call("GET", "/api/v1/notifications"+query, nil, 200)["items"].([]any)
	}
	if got := items(guest, ""); len(got) != 1 || got[0].(map[string]any)["todo_id"] != todoID {
		t.Fatal("missing or duplicated follow notification", got)
	}
	if len(items(owner, "")) != 0 || len(items(owner, "?view=activity")) != 2 {
		t.Fatal("personal activity mixed into received notifications")
	}
	guest.call("POST", "/api/v1/notifications/read", map[string]any{}, 200)
	if items(guest, "")[0].(map[string]any)["read_at"] == nil {
		t.Fatal("notification was not marked read")
	}
	guest.call("PUT", todoPath+"/follow", map[string]any{"following": false}, 200)
	update["expected_revision"] = todo["revision"].(float64) + 1
	update["operation_id"] = store.ID()
	update["title"] = "Unwatched"
	owner.call("PATCH", todoPath, update, 200)
	if len(items(guest, "")) != 1 {
		t.Fatal("unfollow did not stop future notifications")
	}
	report := owner.call("POST", "/api/v1/reports", map[string]any{"source_id": "inbox-report", "title": "Synthetic report", "body": "Synthetic progress"}, 200)
	comments := "/api/v1/reports/" + report["id"].(string) + "/comments"
	comment := guest.call("POST", comments, map[string]any{"body": "Synthetic feedback"}, 201)
	reply := owner.call("POST", comments, map[string]any{"body": "Synthetic reply", "parent_id": comment["id"]}, 201)
	owner.call("POST", comments, map[string]any{"body": "Invalid parent", "parent_id": "missing"}, 404)
	found := false
	for _, raw := range items(guest, "") {
		item := raw.(map[string]any)
		if item["kind"] == "reply" && item["comment_id"] == reply["id"] && item["needs_response"] == true {
			found = true
		}
	}
	if !found {
		t.Fatal("direct reply notification missing")
	}
	guestID := guest.call("GET", "/api/v1/auth/me", nil, 200)["user"].(map[string]any)["id"]
	event := owner.call("POST", "/api/v1/calendar/events", map[string]any{
		"title": "Synthetic milestone", "kind": "big_day", "source_id": "inbox-event", "operation_id": store.ID(),
		"assignee_id": guestID, "schedule": map[string]any{"kind": "date-range", "start_date": "2026-11-28", "end_date": "2026-11-28"},
	}, 200)
	found = false
	for _, raw := range items(guest, "") {
		item := raw.(map[string]any)
		if item["kind"] == "calendar" && item["calendar_event_id"] == event["id"] {
			found = true
		}
	}
	if !found {
		t.Fatal("calendar notification missing")
	}
	feed := func(client *authClient, view string) []any {
		return client.call("GET", "/api/v1/activity?view="+view, nil, 200)["items"].([]any)
	}
	if got := feed(guest, "recent"); len(got) != 7 {
		t.Fatal("activity should include each tracked workspace change once", got)
	}
	if got := feed(owner, "recent"); len(got) != 7 {
		t.Fatal("recent activity must include other members' changes for the owner too", got)
	}
	if got := feed(guest, "mine"); len(got) != 1 || got[0].(map[string]any)["comment_id"] != comment["id"] {
		t.Fatal("personal activity did not include the comment", got)
	}
	projectFollow := "/api/v1/activity/follows/project/general"
	ownerID := owner.call("GET", "/api/v1/auth/me", nil, 200)["user"].(map[string]any)["id"].(string)
	guest.call("PUT", projectFollow, map[string]any{}, 400)
	guest.call("PUT", projectFollow, map[string]any{"following": true}, 200)
	guest.call("PUT", "/api/v1/activity/follows/member/"+ownerID, map[string]any{"following": true}, 200)
	if len(guest.call("GET", "/api/v1/activity/follows", nil, 200)["items"].([]any)) != 2 ||
		len(owner.call("GET", "/api/v1/activity/follows", nil, 200)["items"].([]any)) != 0 {
		t.Fatal("activity stars were not isolated by person")
	}
	found = false
	for _, raw := range feed(guest, "starred") {
		item := raw.(map[string]any)
		if item["comment_id"] == reply["id"] && item["kind"] == "comment-reply" {
			found = true
		}
	}
	if !found {
		t.Fatal("reply to comment missing from starred feed")
	}
	guest.call("PUT", projectFollow, map[string]any{"following": false}, 200)
	if got := feed(guest, "starred"); len(got) != 6 {
		t.Fatal("member star should only include the followed member's activity", got)
	}
	private := owner.call("POST", "/api/v1/context", map[string]any{
		"title": "Synthetic private Context", "body": "Private test content", "kind": "document",
		"state": "pending", "visibility": "personal", "project_id": "general", "operation_id": store.ID(), "source_id": "private-activity-test",
	}, 200)
	shared := owner.call("POST", "/api/v1/context", map[string]any{
		"title": "Synthetic shared Context", "body": "Shared test content", "kind": "document",
		"state": "pending", "visibility": "team", "project_id": "general", "operation_id": store.ID(), "source_id": "shared-activity-test",
	}, 200)
	found = false
	for _, raw := range feed(guest, "starred") {
		item := raw.(map[string]any)
		if item["context_id"] == private["id"] {
			t.Fatal("another member's private Context was visible")
		}
		found = found || item["context_id"] == shared["id"]
	}
	if !found {
		t.Fatal("shared Context change missing from starred feed")
	}
	guest.call("PUT", "/api/v1/activity/follows/member/"+ownerID, map[string]any{"following": false}, 200)
	reportFollow := "/api/v1/activity/follows/report/" + report["id"].(string)
	guest.call("PUT", reportFollow, map[string]any{"following": true}, 200)
	if got := feed(guest, "starred"); len(got) != 3 {
		t.Fatal("report star should surface the report, comment and reply", got)
	}
	if got := feed(owner, "starred"); len(got) != 0 {
		t.Fatal("report star leaked to another member", got)
	}
	if _, err := repo.Pool().Exec(context.Background(), "UPDATE notifications SET created_at=now()-interval '31 days' WHERE report_id=$1", report["id"]); err != nil {
		t.Fatal(err)
	}
	if got := feed(guest, "starred"); len(got) != 1 || got[0].(map[string]any)["kind"] != "starred-report" {
		t.Fatal("older starred report was omitted", got)
	}
	guest.call("PUT", reportFollow, map[string]any{"following": false}, 200)
	if got := feed(guest, "starred"); len(got) != 0 {
		t.Fatal("unstarred report remained in starred view", got)
	}
	project := owner.call("POST", "/api/v1/catalog/project", map[string]any{"name": "Activity catalog project"}, 201)["id"].(string)
	catalogFollow := "/api/v1/activity/follows/project/" + project
	catalogReport := owner.call("POST", "/api/v1/reports", map[string]any{
		"source_id": "catalog-activity", "title": "Existing progress on catalog project", "project_id": project,
	}, 200)
	guest.call("PUT", catalogFollow, map[string]any{"following": true}, 200)
	if got := guest.call("GET", "/api/v1/activity/follows", nil, 200)["items"].([]any); len(got) != 1 || got[0].(map[string]any)["target_id"] != project {
		t.Fatal("catalog project star did not persist", got)
	}
	if got := feed(guest, "starred"); len(got) != 1 || got[0].(map[string]any)["report_id"] != catalogReport["id"] {
		t.Fatal("new project star must include activity that predates the follow", got)
	}
	guest.call("PUT", catalogFollow, map[string]any{"following": false}, 200)
	if got := feed(guest, "starred"); len(got) != 0 {
		t.Fatal("unfollowed project remained in starred view", got)
	}
	guest.call("POST", "/api/v1/teams", map[string]any{"name": "Other inbox space"}, 201)
	guest.call("PUT", reportFollow, map[string]any{"following": true}, 404)
	guest.call("PUT", catalogFollow, map[string]any{"following": true}, 404)
	if len(items(guest, "")) != 0 || len(items(guest, "?view=activity")) != 0 {
		t.Fatal("inbox data leaked across spaces")
	}
	if len(feed(guest, "recent")) != 0 || len(guest.call("GET", "/api/v1/activity/follows", nil, 200)["items"].([]any)) != 0 {
		t.Fatal("feed or stars leaked across spaces")
	}
}

func TestActivityProjectHistoryAndFollowedTask(t *testing.T) {
	owner, reader, _ := assistantFixture(t, "read_workspace", nil)
	a := owner.call("POST", "/api/v1/catalog/project", map[string]any{"name": "First project"}, 201)["id"].(string)
	b := owner.call("POST", "/api/v1/catalog/project", map[string]any{"name": "Second project"}, 201)["id"].(string)
	task := owner.call("POST", "/api/v1/todos", map[string]any{"title": "Tracked task", "project_id": a, "column_id": "backlog", "source_id": "tracked", "operation_id": store.ID()}, 200)
	id := task["id"].(string)
	taskPath := "/api/v1/todos/" + id
	agent := agentWithScopes(reader, "todos:read", "activity:read", "activity:write")
	followPath := "/api/v1/activity/follows/todo/" + id
	agentWithScopes(reader, "todos:read", "activity:read").call("PUT", followPath, map[string]any{"following": true}, 403)
	agentWithScopes(reader, "reports:read", "activity:read", "activity:write").call("PUT", followPath, map[string]any{"following": true}, 403)
	agent.call("PUT", followPath, map[string]any{"following": true}, 200)
	if items := reader.call("GET", "/api/v1/activity/follows", nil, 200)["items"].([]any); len(items) != 1 || items[0].(map[string]any)["target_id"] != id {
		t.Fatal(items)
	}
	edit := owner.call("PATCH", taskPath, map[string]any{"action": "comment", "body": "Follow up", "expected_revision": task["revision"], "operation_id": store.ID()}, 200)
	comment := edit["comments"].([]any)[0].(map[string]any)["id"]
	feed := func() []any { return reader.call("GET", "/api/v1/activity?view=starred", nil, 200)["items"].([]any) }
	if got := feed(); len(got) != 2 || got[0].(map[string]any)["comment_id"] != comment {
		t.Fatal("task follow or comment target missing", got)
	}
	follows := reader.call("GET", "/api/v1/activity/follows", nil, 200)["items"].([]any)
	if len(follows) != 1 || follows[0].(map[string]any)["title"] != "Tracked task" {
		t.Fatal("task missing from manager", follows)
	}
	reader.call("PUT", "/api/v1/activity/follows/todo/"+id, map[string]any{"following": false}, 200)
	if len(feed()) != 0 || reader.call("GET", taskPath+"/follow", nil, 200)["following"] != false {
		t.Fatal("task remained followed")
	}
	// A task in A has two past events. Switching project and task stars
	// must refresh immediately, including overlaps and repeated settings.
	paths := []string{"/api/v1/activity/follows/project/" + a, "/api/v1/activity/follows/project/" + b, followPath}
	for mask := range 1 << len(paths) {
		for bit, path := range paths {
			reader.call("PUT", path, map[string]any{"following": mask&(1<<bit) != 0}, 200)
		}
		want := 0
		if mask&5 != 0 {
			want = 2
		}
		got := feed()
		if len(got) != want {
			t.Fatalf("stars=%03b: got %d events, want %d", mask, len(got), want)
		}
	}
	reader.call("PUT", followPath, map[string]any{"following": false}, 200)
	reader.call("PUT", paths[1], map[string]any{"following": false}, 200)
	reader.call("PUT", "/api/v1/activity/follows/project/"+a, map[string]any{"following": true}, 200)
	owner.call("PATCH", taskPath, map[string]any{"action": "edit", "project_id": b, "expected_revision": edit["revision"], "operation_id": store.ID()}, 200)
	got := feed()
	if len(got) != 3 {
		t.Fatal("move lost historical events", got)
	}
	for project, want := range map[string]int{a: 3, b: 1} {
		page := agent.call("GET", "/api/v1/activity?project="+project, nil, 200)
		if items := page["items"].([]any); len(items) != want || items[0].(map[string]any)["action"] != "project-move" {
			t.Fatal(items)
		}
	}
	move := got[0].(map[string]any)
	if move["action"] != "project-move" || move["previous_project_id"] != a || move["project_id"] != b || got[1].(map[string]any)["project_id"] != a {
		t.Fatal("wrong project snapshots", got)
	}
	reader.call("PUT", "/api/v1/activity/follows/project/"+a, map[string]any{"following": false}, 200)
	reader.call("PUT", "/api/v1/activity/follows/project/"+b, map[string]any{"following": true}, 200)
	if len(feed()) != 1 {
		t.Fatal("old events incorrectly attributed to new project")
	}
	doc := map[string]any{"title": "Moving document", "body": "Synthetic", "kind": "document", "visibility": "team", "state": "active", "project_id": a, "source_id": "moving-doc", "operation_id": store.ID()}
	entry := owner.call("POST", "/api/v1/context", doc, 200)
	doc["project_id"], doc["action"], doc["operation_id"], doc["expected_revision"] = b, "edit", store.ID(), entry["revision"]
	owner.call("PATCH", "/api/v1/context/"+entry["id"].(string), doc, 200)
	if rows := feed(); len(rows) != 2 || rows[0].(map[string]any)["action"] != "project-move" || rows[0].(map[string]any)["previous_project_id"] != a {
		t.Fatal("Context move missing from destination", rows)
	}
	reader.call("PUT", "/api/v1/activity/follows/project/"+b, map[string]any{"following": false}, 200)
	reader.call("PUT", "/api/v1/activity/follows/project/"+a, map[string]any{"following": true}, 200)
	if rows := feed(); len(rows) != 5 || rows[0].(map[string]any)["context_id"] != entry["id"] {
		t.Fatal("Context move or history missing from original project", rows)
	}
}

func TestInboxFilterBeforePaginationAndOpenResponses(t *testing.T) {
	owner, reader, repo := assistantFixture(t, "read_workspace", nil)
	user := reader.call("GET", "/api/v1/auth/me", nil, 200)["user"].(map[string]any)["id"]
	report := owner.call("POST", "/api/v1/reports", map[string]any{"source_id": "inbox-pagination", "title": "Synthetic report"}, 200)
	collab := owner.call("POST", "/api/v1/collaborations", map[string]any{"report_id": report["id"], "assignee_id": user, "title": "Please review"}, 201)
	_, err := repo.Pool().Exec(t.Context(), `INSERT INTO notifications(id,team_id,user_id,report_id,kind,title,created_at,read_at)
	SELECT 'filler-'||i,team_id,$2,id,'comment','Read item',now(),now() FROM reports CROSS JOIN generate_series(1,200) i WHERE id=$1`, report["id"], user)
	if err != nil {
		t.Fatal(err)
	}
	page := func(query string) map[string]any { return reader.call("GET", "/api/v1/notifications?"+query, nil, 200) }
	first := page("view=all")
	if len(first["items"].([]any)) != 200 || first["unread_count"] != float64(1) || first["response_count"] != float64(1) {
		t.Fatal("incorrect totals")
	}
	next := page("cursor=" + first["next_cursor"].(string))
	if rows := next["items"].([]any); len(rows) != 1 || rows[0].(map[string]any)["request_id"] != collab["id"] {
		t.Fatal("pagination lost older request", next)
	}
	if rows := page("view=unread")["items"].([]any); len(rows) != 1 || rows[0].(map[string]any)["request_id"] != collab["id"] {
		t.Fatal("unread request hidden")
	}
	agent := agentWithScopes(reader, "reports:read", "activity:read", "activity:write")
	hidden := agentWithScopes(reader, "todos:read", "activity:read", "activity:write")
	if got := hidden.call("GET", "/api/v1/notifications", nil, 200); len(got["items"].([]any)) != 0 || got["unread_count"] != float64(0) || got["response_count"] != float64(0) {
		t.Fatal("unauthorized totals", got)
	}
	rows := agent.call("GET", "/api/v1/notifications?cursor="+first["next_cursor"].(string), nil, 200)["items"].([]any)
	if len(rows) != 1 {
		t.Fatal(rows)
	}
	ack := map[string]any{"id": rows[0].(map[string]any)["id"]}
	hidden.call("POST", "/api/v1/notifications/read", ack, 404)
	agent.call("POST", "/api/v1/notifications/read", map[string]any{}, 400)
	agent.call("POST", "/api/v1/notifications/read", ack, 200)
	if len(agent.call("GET", "/api/v1/notifications?view=response", nil, 200)["items"].([]any)) != 1 {
		t.Fatal("already read request lost")
	}
	reader.call("POST", "/api/v1/notifications/read", map[string]any{}, 200)
	if len(page("view=unread")["items"].([]any)) != 0 || len(page("view=response")["items"].([]any)) != 1 {
		t.Fatal("reading resolved business request")
	}
	reader.call("PATCH", "/api/v1/collaborations/"+collab["id"].(string), map[string]any{"status": "done"}, 200)
	if len(page("view=response")["items"].([]any)) != 0 {
		t.Fatal("closed request remains actionable")
	}
	reader.call("GET", "/api/v1/notifications?cursor=invalid", nil, 400)
}

func TestInboxResponseFollowsTaskAndReplyState(t *testing.T) {
	owner, reader, _ := assistantFixture(t, "read_workspace", nil)
	user := reader.call("GET", "/api/v1/auth/me", nil, 200)["user"].(map[string]any)["id"]
	assertResponse := func(kinds ...string) {
		t.Helper()
		page := reader.call("GET", "/api/v1/notifications?view=response", nil, 200)
		items := page["items"].([]any)
		if len(items) != len(kinds) || page["response_count"] != float64(len(kinds)) {
			t.Fatal("unexpected response count", page)
		}
		for i, kind := range kinds {
			if items[i].(map[string]any)["kind"] != kind {
				t.Fatal("unexpected response kind", items[i])
			}
		}
	}
	task := owner.call("POST", "/api/v1/todos", map[string]any{"title": "Process delivery", "column_id": "backlog", "source_id": "response-task", "operation_id": store.ID(), "assignee_id": user, "review": map[string]any{"criteria": "Check evidence", "reviewer_id": user}}, 200)
	path := "/api/v1/todos/" + task["id"].(string)
	assertResponse("todo-assigned")
	task = owner.call("PATCH", path, map[string]any{"action": "submit-review", "body": "Ready", "expected_revision": task["revision"], "operation_id": store.ID()}, 200)
	assertResponse("todo-review", "todo-assigned")
	reader.call("POST", "/api/v1/notifications/read", map[string]any{}, 200)
	assertResponse("todo-review", "todo-assigned")
	task = reader.call("PATCH", path, map[string]any{"action": "request-changes", "body": "Add evidence", "expected_revision": task["revision"], "operation_id": store.ID()}, 200)
	assertResponse("todo-assigned")
	owner.call("PATCH", path, map[string]any{"action": "archive", "expected_revision": task["revision"], "operation_id": store.ID()}, 200)
	assertResponse()
	report := owner.call("POST", "/api/v1/reports", map[string]any{"source_id": "reply-state", "title": "Delivery"}, 200)
	comments := "/api/v1/reports/" + report["id"].(string) + "/comments"
	first := reader.call("POST", comments, map[string]any{"body": "Question"}, 201)
	reply := owner.call("POST", comments, map[string]any{"body": "Please check", "parent_id": first["id"]}, 201)
	assertResponse("reply")
	reader.call("POST", comments, map[string]any{"body": "Checked", "parent_id": reply["id"]}, 201)
	assertResponse()
}

func TestActivityContextFollowsSourceVisibility(t *testing.T) {
	owner, reader, _ := assistantFixture(t, "read_workspace", nil)
	report := owner.call("POST", "/api/v1/reports", map[string]any{"source_id": "evidence", "title": "Synthetic evidence"}, 200)
	input := map[string]any{"title": "Sourced document", "body": "Test", "kind": "document", "visibility": "team", "state": "active", "source_id": "visible-history", "operation_id": store.ID(), "sources": []any{map[string]any{"kind": "report", "id": report["id"]}}}
	entry := owner.call("POST", "/api/v1/context", input, 200)
	contextPath := "/api/v1/context/" + entry["id"].(string)
	reader.call("GET", contextPath, nil, 200)
	limited := agentWithScopes(reader, "activity:read", "context:read")
	if rows := limited.call("GET", "/api/v1/activity", nil, 200)["items"].([]any); len(rows) != 0 {
		t.Fatal("leaked restricted source", rows)
	}
	agent := agentWithScopes(reader, "activity:read", "context:read", "reports:read")
	first := agent.call("GET", "/api/v1/activity?limit=1", nil, 200)
	second := agent.call("GET", "/api/v1/activity?limit=1&cursor="+first["next_cursor"].(string), nil, 200)
	if first["items"].([]any)[0].(map[string]any)["context_id"] != entry["id"] || second["items"].([]any)[0].(map[string]any)["report_id"] != report["id"] {
		t.Fatal(first, second)
	}
	feed := func() []any { return reader.call("GET", "/api/v1/activity", nil, 200)["items"].([]any) }
	if rows := feed(); len(rows) != 2 || rows[0].(map[string]any)["action"] != "context-create" {
		t.Fatal("source-backed event missing", rows)
	}
	owner.call("DELETE", "/api/v1/reports/"+report["id"].(string), map[string]any{"expected_updated_at": report["updated_at"]}, 200)
	reader.call("GET", contextPath, nil, 404)
	if rows := feed(); len(rows) != 0 {
		t.Fatal("feed disagrees with detail visibility")
	}
	// Once the invalid reference is removed only the visible revision may reappear.
	input["sources"] = []any{}
	input["title"] = "New title"
	input["action"] = "edit"
	input["expected_revision"] = entry["revision"]
	input["operation_id"] = store.ID()
	owner.call("PATCH", contextPath, input, 200)
	if rows := feed(); len(rows) != 1 || rows[0].(map[string]any)["title"] != "New title" {
		t.Fatal("unavailable historical revision reappeared", rows)
	}
}
