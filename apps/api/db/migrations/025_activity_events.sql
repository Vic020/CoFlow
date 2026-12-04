ALTER TABLE notifications
 ADD COLUMN project_id text NOT NULL DEFAULT '',
 ADD COLUMN previous_project_id text NOT NULL DEFAULT '',
 ADD COLUMN event_action text NOT NULL DEFAULT '';

-- Recover the project from the object's change in the same transaction when possible.
-- Otherwise freeze the last recorded project (or the migration-time project for older data).
CREATE INDEX agent_changes_object_time ON agent_changes(team_id,kind,object_id,created_at DESC);
WITH objects AS (
 SELECT n.id,n.team_id,n.created_at,n.xmin AS writer,
   CASE WHEN todo_id<>'' THEN 'todo' WHEN calendar_event_id<>'' THEN 'calendar' ELSE 'report' END AS kind,
   COALESCE(NULLIF(todo_id,''),NULLIF(calendar_event_id,''),report_id) AS object_id
 FROM notifications n
), snapshots AS (
 SELECT o.id, COALESCE(w.project_id,h.project_id,r.project_id,e.document->>'project_id',t.project_id,'') AS project_id,
   CASE WHEN w.previous_project_id<>w.project_id THEN w.previous_project_id ELSE '' END AS previous_project_id
 FROM objects o
 LEFT JOIN LATERAL (SELECT a.project_id,a.previous_project_id FROM agent_changes a
   WHERE (a.team_id,a.kind,a.object_id)=(o.team_id,o.kind,o.object_id) AND a.xmin=o.writer
   ORDER BY a.seq DESC LIMIT 1) w ON true
 LEFT JOIN LATERAL (SELECT a.project_id FROM agent_changes a
   WHERE (a.team_id,a.kind,a.object_id)=(o.team_id,o.kind,o.object_id) AND a.created_at<=o.created_at
   ORDER BY a.created_at DESC,a.seq DESC LIMIT 1) h ON w.project_id IS NULL
 LEFT JOIN reports r ON o.kind='report' AND r.team_id=o.team_id AND r.id=o.object_id
 LEFT JOIN calendar_events e ON o.kind='calendar' AND e.team_id=o.team_id AND e.id=o.object_id
 LEFT JOIN (SELECT b.team_id, task->>'id' AS id,task->>'project_id' AS project_id
   FROM todo_boards b CROSS JOIN LATERAL jsonb_array_elements(NULLIF(b.document->'tasks','null')) task) t
   ON o.kind='todo' AND t.team_id=o.team_id AND t.id=o.object_id
)
UPDATE notifications n SET project_id=s.project_id, previous_project_id=s.previous_project_id,
 event_action=CASE WHEN s.previous_project_id<>'' THEN 'project-move' ELSE '' END,
 title=CASE WHEN s.previous_project_id<>'' AND n.kind IN ('own-report','report')
   THEN regexp_replace(n.title,'^(更新进展|简报已更新)：','') ELSE n.title END
FROM snapshots s WHERE s.id=n.id;

-- Legacy Todo comment notifications had no comment ID. Link only unambiguous
-- matches between consecutive comment transactions for the same author and task.
WITH events AS (
 SELECT team_id,todo_id,actor_id,created_at,
        lead(created_at) OVER (PARTITION BY team_id,todo_id,actor_id ORDER BY created_at,id) AS next_at
 FROM notifications WHERE kind='own-todo-comment'
), matches AS (
 SELECT e.team_id,e.todo_id,e.actor_id,e.created_at,min(c->>'id') AS comment_id
 FROM events e JOIN todo_boards b ON b.team_id=e.team_id
 CROSS JOIN LATERAL jsonb_array_elements(NULLIF(b.document->'tasks','null')) task
 CROSS JOIN LATERAL jsonb_array_elements(NULLIF(task->'comments','null')) c
 WHERE task->>'id'=e.todo_id AND c->>'author_id'=e.actor_id
   AND (c->>'created_at')::timestamptz >= e.created_at
   AND (e.next_at IS NULL OR (c->>'created_at')::timestamptz < e.next_at)
 GROUP BY e.team_id,e.todo_id,e.actor_id,e.created_at HAVING count(*)=1
)
UPDATE notifications n SET comment_id=m.comment_id FROM matches m
WHERE (n.team_id,n.todo_id,n.actor_id,n.created_at)=(m.team_id,m.todo_id,m.actor_id,m.created_at)
 AND n.kind IN ('own-todo-comment','todo-comment') AND n.comment_id='';
