use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    process::{Command, Output, Stdio},
    thread,
};
use tempfile::TempDir;

const TOKEN: &str = concat!("cf_cli_", "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx");
const DEVICE: &str = "cd_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ";

fn command(home: &TempDir) -> Command {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_coflow"));
    cmd.env("HOME", home.path())
        .env("USERPROFILE", home.path())
        .env("COFLOW_CREDENTIAL_STORE", "file")
        .current_dir(home.path());
    for key in [
        "COFLOW_URL",
        "COFLOW_TOKEN",
        "COFLOW_EXPECT_TEAM",
        "COFLOW_EXPECT_USER",
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "http_proxy",
        "https_proxy",
        "all_proxy",
    ] {
        cmd.env_remove(key);
    }
    cmd
}
fn value(output: Output) -> Value {
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    serde_json::from_slice(&output.stdout).unwrap()
}
fn error(output: Output, status: i32, code: &str) {
    assert_eq!(
        output.status.code(),
        Some(status),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(output.stdout.is_empty());
    let body: Value = serde_json::from_slice(&output.stderr).unwrap();
    assert_eq!(body["code"], code);
}
fn invoke(home: &TempDir, server: &str, args: &[&str], token: bool, input: &str) -> Output {
    let mut cmd = command(home);
    cmd.env("COFLOW_URL", server).args(args).arg("--json");
    if token {
        cmd.env("COFLOW_TOKEN", TOKEN);
    }
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(input.as_bytes())
        .unwrap();
    child.wait_with_output().unwrap()
}
struct Request {
    method: String,
    path: String,
    auth: Option<String>,
    body: String,
}
fn serve(
    count: usize,
    mut respond: impl FnMut(Request) -> (u16, Value) + Send + 'static,
) -> (String, thread::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    let task = thread::spawn(move || {
        for incoming in listener.incoming().take(count) {
            let mut socket = incoming.unwrap();
            let mut reader = BufReader::new(&mut socket);
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            let mut words = line.split_whitespace();
            let (method, path) = (
                words.next().unwrap().to_owned(),
                words.next().unwrap().to_owned(),
            );
            let (mut auth, mut size) = (None, 0);
            loop {
                line.clear();
                reader.read_line(&mut line).unwrap();
                if line.trim().is_empty() {
                    break;
                }
                let (key, val) = line.split_once(':').unwrap();
                if key.eq_ignore_ascii_case("authorization") {
                    auth = Some(val.trim().to_owned());
                }
                if key.eq_ignore_ascii_case("content-length") {
                    size = val.trim().parse().unwrap();
                }
            }
            let mut bytes = vec![0; size];
            reader.read_exact(&mut bytes).unwrap();
            let (status, value) = respond(Request {
                method,
                path,
                auth,
                body: String::from_utf8(bytes).unwrap(),
            });
            let body = value.to_string();
            write!(socket, "HTTP/1.1 {status} Test\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}", body.len()).unwrap();
        }
    });
    (format!("http://{addr}"), task)
}
fn meta() -> Value {
    json!({"mode":"team","team":{"id":"team-1"},"current_user":"user-1","role":"member",
        "agent_capabilities":["context-v1","changes-v1"],"scopes":["todos:read"],"grant_id":"grant-1"})
}
fn auth(request: &Request) {
    assert_eq!(
        request.auth.as_deref(),
        Some(format!("Bearer {TOKEN}").as_str())
    );
}

#[test]
fn command_registry_help_and_typo_contract() {
    let home = TempDir::new().unwrap();
    let data = value(command(&home).args(["help", "--json"]).output().unwrap());
    assert_eq!(data["version"], env!("CARGO_PKG_VERSION"));
    let entries = data["commands"].as_array().unwrap();
    assert_eq!(entries.len(), 146);
    let item = entries
        .iter()
        .find(|entry| entry["name"] == "catalog merge")
        .unwrap();
    assert_eq!(item["confirmation"], "browser");
    let upsert = entries
        .iter()
        .find(|entry| entry["name"] == "report upsert")
        .unwrap();
    assert_eq!(upsert["conditional_path"], "/reports/conditional");
    assert_eq!(upsert["scopes"], json!(["reports:write"]));
    assert!(upsert.get("confirmation").is_none());
    for condition in ["create_only", "expected_updated_at"] {
        assert!(upsert["details"].as_str().unwrap().contains(condition));
    }
    let output = command(&home).args(["lsit", "--json"]).output().unwrap();
    assert!(String::from_utf8_lossy(&output.stderr).contains("coflow list"));
    error(output, 2, "UNKNOWN_COMMAND");
}

#[test]
fn conditional_reports_preserve_preconditions_and_never_fall_back() {
    let home = TempDir::new().unwrap();
    let args = ["report", "upsert", "--file", "-"];
    let (server, thread) = serve(6, |req| {
        auth(&req);
        assert_eq!(req.method, "POST");
        assert_eq!(req.path, "/api/v1/reports/conditional");
        let report: Value = serde_json::from_str(&req.body).unwrap();
        let status = match report["source_id"].as_str().unwrap() {
            "new" => 201,
            "edit" => 200,
            "stale" => 409,
            "invalid" => 400,
            "legacy" => 404,
            "unsupported" => 405,
            _ => panic!("Unexpected report"),
        };
        (status, report)
    });
    let create = json!({"source_id":"new","create_only":true,"title":"QA","body":"Checked.","todo_ids":["one"]});
    let edit = json!({"source_id":"edit","expected_updated_at":"2026-11-04T10:15:01.123456+08:00","title":"Updated","body":"Verified."});
    for report in [create, edit] {
        assert_eq!(
            value(invoke(&home, &server, &args, true, &report.to_string())),
            report
        );
    }
    for (source, status, code, exit) in [
        ("stale", 409, "CONFLICT", 5),
        ("invalid", 400, "INVALID_REQUEST", 1),
        ("legacy", 404, "NOT_FOUND", 1),
        ("unsupported", 405, "HTTP_ERROR", 1),
    ] {
        let report = json!({"source_id":source, "expected_updated_at":"2026-11-04T02:15:01Z"});
        let out = invoke(&home, &server, &args, true, &report.to_string());
        let failure: Value = serde_json::from_slice(&out.stderr).unwrap();
        assert_eq!(failure["http_status"], status);
        if status != 400 {
            assert!(failure["next_steps"][0]
                .as_str()
                .unwrap()
                .contains("conditional"));
        }
        error(out, exit, code);
    }
    thread.join().unwrap();
}

#[test]
fn invalid_report_conditions_fail_before_sending_any_write() {
    let home = TempDir::new().unwrap();
    for report in [
        json!({"create_only":true}),
        json!({"source_id":" ", "expected_updated_at":"2026-11-04T02:15:01Z"}),
        json!({"source_id":"a","create_only":false}),
        json!({"source_id":"a","create_only":"true"}),
        json!({"source_id":"a","create_only":null}),
        json!({"source_id":"a","expected_updated_at":null}),
        json!({"source_id":"a","expected_updated_at":"2026-02-30T02:15:01Z"}),
        json!({"source_id":"a","create_only":true,"expected_updated_at":"2026-11-04T02:15:01Z"}),
    ] {
        let out = invoke(
            &home,
            "http://127.0.0.1:0",
            &["report", "upsert", "--file", "-"],
            true,
            &report.to_string(),
        );
        error(out, 2, "INVALID_PAYLOAD");
    }
}

#[test]
fn writes_conflicts_and_browser_review_transport() {
    let home = TempDir::new().unwrap();
    let (server, thread) = serve(4, |req| match req.path.as_str() {
        "/api/v1/health" => {
            assert!(req.auth.is_none());
            (200, json!({"mode":"team","version":"0.6.0"}))
        }
        "/api/v1/meta" => {
            auth(&req);
            (200, meta())
        }
        "/api/v1/reports" => {
            auth(&req);
            assert_eq!(req.method, "POST");
            (200, serde_json::from_str(&req.body).unwrap())
        }
        "/api/v1/todos/task-1" => {
            auth(&req);
            assert_eq!(req.method, "PATCH");
            (409, json!({"error":"stale"}))
        }
        _ => panic!("Unexpected request {}", req.path),
    });
    let report = r#"{"source_id":"weekly","title":"Example"}"#;
    assert_eq!(
        value(invoke(
            &home,
            &server,
            &["report", "upsert", "--file", "-"],
            true,
            report
        ))["source_id"],
        "weekly"
    );
    let stale = invoke(
        &home,
        &server,
        &["todo", "change", "--id", "task-1", "--file", "-"],
        true,
        r#"{"operation_id":"move-1","expected_revision":2}"#,
    );
    assert!(String::from_utf8_lossy(&stale.stderr).contains("coflow todo show"));
    error(stale, 5, "CONFLICT");
    error(
        invoke(
            &home,
            &server,
            &["todo", "show", "--id", "%2e%2e"],
            true,
            "",
        ),
        2,
        "INVALID_ID",
    );
    let draft = value(invoke(
        &home,
        &server,
        &[
            "catalog",
            "merge",
            "--kind",
            "project",
            "--id",
            "old",
            "--file",
            "-",
            "--prepare",
        ],
        true,
        r#"{"target_id":"new"}"#,
    ));
    assert_eq!(
        draft,
        json!({"command":"catalog merge","server":server,"team_id":"team-1","user_id":"user-1",
        "path":"/catalog/project/old/merge","method":"POST","body":{"target_id":"new"}})
    );
    thread.join().unwrap();
}

#[test]
fn browser_login_and_legacy_file_are_compatible() {
    let home = TempDir::new().unwrap();
    let (server, thread) = serve(6, |req| match req.path.as_str() {
        "/api/v1/health" => {
            assert!(req.auth.is_none());
            (200, json!({"mode":"team","version":"0.6.0"}))
        }
        "/api/v1/meta" => {
            auth(&req);
            (200, meta())
        }
        "/api/v1/oauth/device" => {
            assert!(
                req.auth.is_none()
                    && req.body.contains("client_id=coflow-cli")
                    && req.body.contains("team_id=team-1")
            );
            (
                200,
                json!({"verification_uri":"http://127.0.0.1:3000/credentials","user_code":"BCDF-GHJK",
                "device_code":DEVICE,"interval":5,"expires_in":600}),
            )
        }
        "/api/v1/oauth/token" => {
            assert!(req.auth.is_none() && req.body.contains(DEVICE));
            (
                200,
                json!({"token_type":"Bearer","access_token":TOKEN,"expires_in":86400,"user_id":"user-1","team_id":"team-1","scope":"todos:read"}),
            )
        }
        "/api/v1/cli/revoke" => {
            auth(&req);
            (200, json!({"ok":true}))
        }
        _ => panic!("Unexpected request {}", req.path),
    });
    error(
        invoke(
            &home,
            &server,
            &["auth", "login", "--non-interactive"],
            false,
            "",
        ),
        6,
        "BROWSER_CONFIRMATION_REQUIRED",
    );
    let login = invoke(
        &home,
        &server,
        &[
            "auth",
            "login",
            "--space",
            "team-1",
            "--scope",
            "todos:read",
        ],
        false,
        "",
    );
    let err = String::from_utf8_lossy(&login.stderr);
    assert!(err.contains("BCDF-GHJK") && !err.contains(DEVICE));
    assert!(!String::from_utf8_lossy(&login.stdout).contains(TOKEN));
    assert_eq!(value(login)["team_id"], "team-1");

    // Recreate the on-disk shape used by the previous implementation before checking status.
    let dir = home.path().join(".config/coflow/cli");
    let file = std::fs::read_dir(&dir)
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    std::fs::write(
        file,
        json!({"token":TOKEN,"user_id":"user-1","team_id":"team-1",
        "scope":"todos:read","expires_at":"2030-01-01T00:00:00.000Z"})
        .to_string(),
    )
    .unwrap();
    assert_eq!(
        value(invoke(
            &home,
            &server,
            &["space", "use", "--space", "team-1"],
            false,
            ""
        ))["current_space"],
        "team-1"
    );
    assert_eq!(
        value(invoke(&home, &server, &["auth", "status"], false, ""))["logged_in"],
        true
    );
    assert_eq!(
        value(invoke(&home, &server, &["auth", "logout"], false, ""))["logged_in"],
        false
    );
    assert_eq!(
        value(invoke(&home, &server, &["auth", "status"], false, ""))["logged_in"],
        false
    );
    thread.join().unwrap();
}

#[test]
fn directory_pin_and_checkpoint_stay_in_scope() {
    let home = TempDir::new().unwrap();
    let (server, thread) = serve(10, |req| {
        if req.path == "/api/v1/health" {
            assert!(req.auth.is_none());
            return (200, json!({"mode":"team","version":"0.6.0"}));
        }
        auth(&req);
        if req.path == "/api/v1/meta" {
            return (200, meta());
        }
        assert!(req.path.starts_with("/api/v1/agent/changes?"));
        let query = req.path.split_once('?').unwrap().1;
        let parsed: std::collections::HashMap<_, _> =
            url::form_urlencoded::parse(query.as_bytes()).collect();
        (
            200,
            json!({"cursor":parsed.get("cursor"),"next_cursor":"page-one"}),
        )
    });
    let output = command(&home)
        .args([
            "workspace",
            "bind",
            "--server",
            &server,
            "--space",
            "team-1",
            "--json",
        ])
        .env("COFLOW_TOKEN", TOKEN)
        .output()
        .unwrap();
    assert_eq!(value(output)["user_id"], "user-1");
    let args = [
        "handoff",
        "changes",
        "--project",
        "project-a",
        "--checkpoint",
        "review",
    ];
    let run = |args: &[&str]| {
        value(
            command(&home)
                .args(args)
                .arg("--json")
                .env("COFLOW_TOKEN", TOKEN)
                .output()
                .unwrap(),
        )
    };
    assert_eq!(run(&args)["cursor"], Value::Null);
    let mut save = args.to_vec();
    save.extend(["--save-cursor", "page-one"]);
    assert_eq!(run(&save)["saved"], true);
    assert_eq!(run(&args)["cursor"], "page-one");
    thread.join().unwrap();
}

#[test]
fn activity_and_receipts_use_advertised_capabilities() {
    let home = TempDir::new().unwrap();
    let (server, worker) = serve(15, |req| {
        if req.path == "/api/v1/health" {
            return (200, json!({"mode":"team"}));
        }
        auth(&req);
        match req.path.as_str() {
            "/api/v1/meta" => {
                let mut m = meta();
                m["agent_capabilities"] = json!(["activity-v1", "cli-requests-v1"]);
                (200, m)
            }
            "/api/v1/activity?limit=2&project=p&view=starred" => {
                (200, json!({"items":[],"next_cursor":"next"}))
            }
            "/api/v1/activity/follows/todo/item" => {
                assert_eq!(req.method, "PUT");
                assert_eq!(req.body, r#"{"following":true}"#);
                (200, json!({"following":true}))
            }
            "/api/v1/notifications/read" => {
                assert_eq!(req.body, r#"{"id":"one"}"#);
                (200, json!({"ok":true}))
            }
            "/api/v1/cli/requests" => {
                assert_eq!(req.method, "POST");
                let draft: Value = serde_json::from_str(&req.body).unwrap();
                assert_eq!(draft["path"], "/catalog/project");
                assert_eq!(draft["body"]["name"], "Sample");
                (
                    201,
                    json!({"command":"catalog create","request_id":"00000000000000000000000000000001","status":"pending","expires_at":"2026-12-15T00:30:00Z"}),
                )
            }
            "/api/v1/cli/requests/00000000000000000000000000000001" => {
                assert_eq!(req.method, "GET");
                (200, json!({"status":"succeeded","result":{"ok":true}}))
            }
            _ => panic!("unexpected {}", req.path),
        }
    });
    let call = |args: &[&str], input: &str| value(invoke(&home, &server, args, true, input));
    assert_eq!(
        call(
            &[
                "activity",
                "list",
                "--view",
                "starred",
                "--limit",
                "2",
                "--project",
                "p"
            ],
            ""
        )["next_cursor"],
        "next"
    );
    assert_eq!(
        call(
            &["activity", "follow", "--kind", "todo", "--id", "item"],
            ""
        )["following"],
        true
    );
    assert_eq!(call(&["inbox", "read", "--id", "one"], "")["ok"], true);
    let draft = call(
        &[
            "catalog", "create", "--kind", "project", "--file", "-", "--submit",
        ],
        r#"{"name":"Sample"}"#,
    );
    assert_eq!(
        draft["review_url"],
        format!("{server}/credentials?tab=review")
    );
    assert_eq!(
        call(
            &[
                "request",
                "status",
                "--id",
                draft["request_id"].as_str().unwrap()
            ],
            ""
        )["result"]["ok"],
        true
    );
    worker.join().unwrap();
    let (old, worker) = serve(2, |req| {
        if req.path.ends_with("/health") {
            (200, json!({"mode":"team"}))
        } else {
            (200, meta())
        }
    });
    error(
        invoke(&home, &old, &["activity", "list"], true, ""),
        1,
        "CAPABILITY_UNAVAILABLE",
    );
    worker.join().unwrap();
}

#[test]
fn todo_actions_preserve_concurrency_and_assignment_fields() {
    let home = TempDir::new().unwrap();
    let (server, worker) = serve(11, |req| {
        auth(&req);
        assert_eq!(req.method, "PATCH");
        assert_eq!(req.path, "/api/v1/todos/task");
        let body: Value = serde_json::from_str(&req.body).unwrap();
        assert_eq!(body["expected_revision"], 2);
        assert_eq!(body["operation_id"], "op");
        (200, body)
    });
    let run = |action: &str, extra: &[&str]| {
        let mut args = vec![
            "todo",
            action,
            "--id",
            "task",
            "--revision",
            "2",
            "--operation-id",
            "op",
        ];
        args.extend_from_slice(extra);
        invoke(&home, &server, &args, true, "")
    };
    error(
        run(
            "schedule",
            &["--start", "2026-12-20", "--end", "2026-12-17"],
        ),
        2,
        "INVALID_FLAG",
    );
    let schedule = value(run(
        "schedule",
        &["--start", "2026-12-15", "--end", "2026-12-20"],
    ));
    assert_eq!(schedule["action"], "edit");
    assert_eq!(
        schedule["schedule"],
        json!({"kind":"date-range","start_date":"2026-12-15","end_date":"2026-12-20"})
    );
    assert_eq!(
        value(run("assign", &["--member", "user"]))["assignee_id"],
        "user"
    );
    assert_eq!(
        value(run("comment", &["--body", "Ready", "--mentions", "x,y"]))["mentions"],
        json!(["x", "y"])
    );
    assert_eq!(
        value(run("submit-review", &["--body", "Evidence"]))["action"],
        "submit-review"
    );
    assert_eq!(
        value(run("move", &["--board-revision", "7", "--column", "doing"]))["column_id"],
        "doing"
    );
    assert_eq!(
        value(run("withdraw-review", &[]))["action"],
        "withdraw-review"
    );
    assert_eq!(
        value(run("request-changes", &["--body", "Fix"]))["body"],
        "Fix"
    );
    assert_eq!(
        value(run("unschedule", &[])).get("schedule"),
        Some(&Value::Null)
    );
    for name in ["complete", "reopen", "approve-review"] {
        let body = value(run(name, &["--board-revision", "7"]));
        assert_eq!(body["action"], name);
        assert_eq!(body["board_revision"], 7);
    }
    worker.join().unwrap();
}

#[test]
fn milestone_commands_preserve_action_revision_and_preview_boundary() {
    let home = TempDir::new().unwrap();
    let (server, thread) = serve(16, |req| match req.path.as_str() {
        "/api/v1/health" => (200, json!({"mode":"team"})),
        "/api/v1/meta" => {
            auth(&req);
            let mut m = meta();
            m["agent_capabilities"] = json!(["milestones-v1"]);
            m["scopes"] = json!(["milestones:read", "milestones:write", "todos:read"]);
            (200, m)
        }
        "/api/v1/milestones?id=ms-1" => {
            auth(&req);
            (200, json!({"items":[{"id":"ms-1","revision":2}]}))
        }
        "/api/v1/milestones" => {
            auth(&req);
            assert_eq!(req.method, "POST");
            (200, serde_json::from_str(&req.body).unwrap())
        }
        _ => panic!("Unexpected request {}", req.path),
    });
    let show = value(invoke(
        &home,
        &server,
        &["milestone", "show", "--id", "ms-1"],
        true,
        "",
    ));
    assert_eq!(show["revision"], 2);
    let file = r#"{"action":"checkin","operation_id":"op","id":"ms-1","expected_revision":2,"point":{"date":"2026-12-01","value":0}}"#;
    let preview = value(invoke(
        &home,
        &server,
        &["milestone", "preview", "--file", "-"],
        true,
        file,
    ));
    let saved = value(invoke(
        &home,
        &server,
        &["milestone", "checkin", "--id", "ms-1", "--file", "-"],
        true,
        file,
    ));
    assert_eq!(preview["preview"], true);
    assert_eq!(saved["preview"], false);
    assert_eq!(preview["change"], saved["change"]);
    assert_eq!(saved["change"]["point"]["value"], 0);
    assert_eq!(saved["operation_id"], "op");
    let bound = value(invoke(
        &home,
        &server,
        &[
            "milestone",
            "bind",
            "--id",
            "ms-1",
            "--kind",
            "todo",
            "--target",
            "t",
            "--revision",
            "3",
            "--operation-id",
            "op2",
        ],
        true,
        "",
    ));
    assert_eq!(
        bound["change"],
        json!({"action":"bind","binding":{"kind":"todo","id":"t"},"id":"ms-1","expected_revision":3})
    );
    for verb in ["create", "edit"] {
        let mut args = vec!["milestone", verb, "--file", "-"];
        if verb == "edit" {
            args.extend(["--id", "ms-1"])
        }
        error(
            invoke(&home, &server, &args, true, file),
            2,
            "INVALID_PAYLOAD",
        );
    }
    thread.join().unwrap();
}

#[test]
fn milestone_preview_never_posts_to_an_older_server() {
    let home = TempDir::new().unwrap();
    let (server, thread) = serve(2, |req| match req.path.as_str() {
        "/api/v1/health" => (200, json!({"mode":"team"})),
        "/api/v1/meta" => (200, meta()),
        _ => panic!("Unexpected write"),
    });
    error(
        invoke(
            &home,
            &server,
            &["milestone", "preview", "--file", "-"],
            true,
            r#"{"operation_id":"op","action":"create"}"#,
        ),
        1,
        "CAPABILITY_UNAVAILABLE",
    );
    thread.join().unwrap();
}

#[test]
fn updater_opt_out_is_offline_and_does_not_touch_configuration() {
    let home = TempDir::new().unwrap();
    let output = command(&home)
        .env("COFLOW_AUTO_UPDATE", "0")
        .args(["update", "sync", "--json"])
        .output()
        .unwrap();
    assert!(output.stderr.is_empty());
    assert_eq!(value(output)["status"], "disabled");
    let invalid = command(&home)
        .args([
            "update",
            "check",
            "--server",
            "https://example.invalid",
            "--json",
        ])
        .output()
        .unwrap();
    error(invalid, 2, "INVALID_FLAG");
    let unsafe_path = command(&home)
        .args([
            "update",
            "apply",
            "--skill-dir",
            "./skills/coflow",
            "--json",
        ])
        .output()
        .unwrap();
    error(unsafe_path, 2, "INVALID_FLAG");
    assert!(!home.path().join(".config").exists());
}
