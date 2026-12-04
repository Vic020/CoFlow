package migrations

import "testing"

func TestActivityUpgradePreservesHistoricalProjectsAndCommentTargets(t *testing.T) {
	pool := databaseBeforeMigration(t, "migrations/025_")
	ctx := t.Context()
	writes := []string{
		`INSERT INTO teams(id,name) VALUES('space','Synthetic space');
		  INSERT INTO todo_boards(team_id,document) VALUES('space','{"tasks":[{"id":"task","title":"Test","project_id":"A"}]}');
		  INSERT INTO notifications(id,team_id,user_id,actor_id,todo_id,kind,title)
		  VALUES('created','space','author','author','task','own-todo-created','Test')`,
		`UPDATE todo_boards SET document=jsonb_set(document,'{tasks,0,comments}',jsonb_build_array(
		  jsonb_build_object('id','first-comment','author_id','author','created_at',clock_timestamp()))) WHERE team_id='space';
		  INSERT INTO notifications(id,team_id,user_id,actor_id,todo_id,kind,title) VALUES
		  ('first','space','author','author','task','own-todo-comment','Test'),
		  ('notification','space','reader','author','task','todo-comment','Test')`,
		`UPDATE todo_boards SET document=jsonb_set(document,'{tasks,0,project_id}','"B"') WHERE team_id='space';
		  INSERT INTO notifications(id,team_id,user_id,actor_id,todo_id,kind,title)
		  VALUES('move','space','author','author','task','own-todo-updated','Test')`,
	}
	for _, sql := range writes {
		if _, err := pool.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	if err := Apply(ctx, pool); err != nil {
		t.Fatal(err)
	}
	for _, expected := range []struct{ id, project, previous, action, comment string }{
		{"created", "A", "", "", ""}, {"first", "A", "", "", "first-comment"},
		{"notification", "A", "", "", "first-comment"}, {"move", "B", "A", "project-move", ""},
	} {
		got := expected
		err := pool.QueryRow(ctx, "SELECT project_id,previous_project_id,event_action,comment_id FROM notifications WHERE id=$1", expected.id).
			Scan(&got.project, &got.previous, &got.action, &got.comment)
		if err != nil || got != expected {
			t.Fatalf("%s after migration: got %+v, want %+v, err %v", expected.id, got, expected, err)
		}
	}
}
