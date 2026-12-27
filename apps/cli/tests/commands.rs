use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    process::{Command, Output, Stdio},
    thread,
};
use tempfile::TempDir;

const MANUAL: &str = "cf_synthetic_manual";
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
    assert_eq!(entries.len(), 154);
    let whoami = entries
        .iter()
        .find(|entry| entry["name"] == "whoami")
        .unwrap();
    assert_eq!(whoami["effect"], "read");
    let guide = whoami["details"].as_str().unwrap();
    assert!(guide.contains("My credentials → Edit permissions"));
    assert!(guide.contains("all copies"));
    assert!(guide.contains("Device grants require new pairing"));
    let permissions = entries
        .iter()
        .find(|item| item["name"] == "auth permissions")
        .unwrap();
    assert_eq!(permissions["confirmation"], "browser");
    assert_eq!(
        permissions["review_flags"],
        json!(["--prepare", "--submit"])
    );
    assert!(!permissions["parameters"]
        .as_array()
        .unwrap()
        .iter()
        .any(|p| p["flag"] == "--id"));
    for name in [
        "ai budget-show",
        "ai budget-set",
        "ai mcp-oauth-start",
        "ai mcp-oauth-refresh",
        "ai mcp-oauth-disconnect",
        "ai mcp-oauth-revoke",
    ] {
        let entry = entries.iter().find(|entry| entry["name"] == name).unwrap();
        assert_eq!(entry["confirmation"], "browser");
        assert_eq!(entry["review_flags"], json!(["--prepare", "--submit"]));
        assert!(entry["details"].as_str().unwrap().contains("ai-review-v1"));
    }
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
fn whoami_reads_current_scopes_and_identifies_limited_grants() {
    let home = TempDir::new().unwrap();
    let mut reads = 0;
    let (server, worker) = serve(6, move |req| {
        assert_eq!(req.method, "GET");
        if req.path == "/api/v1/health" {
            assert!(req.auth.is_none());
            return (200, json!({"mode":"team"}));
        }
        assert_eq!(req.path, "/api/v1/meta");
        reads += 1;
        let mut info = meta();
        if reads <= 2 {
            assert_eq!(req.auth, Some(format!("Bearer {MANUAL}")));
            info["grant_id"] = json!("");
            if reads == 2 {
                info["scopes"] = json!(["todos:read", "todos:write"]);
            }
        } else {
            auth(&req);
            info["todo_id"] = json!("todo-1");
        }
        (200, info)
    });
    for scopes in [json!(["todos:read"]), json!(["todos:read", "todos:write"])] {
        let data = value(
            command(&home)
                .env("COFLOW_TOKEN", MANUAL)
                .env("COFLOW_URL", &server)
                .args(["whoami", "--json"])
                .output()
                .unwrap(),
        );
        assert_eq!(data["scopes"], scopes);
        assert!(data.get("grant_id").is_none());
        assert!(!data.to_string().contains(MANUAL));
    }
    let data = value(invoke(&home, &server, &["whoami"], true, ""));
    assert_eq!(data["grant_id"], "grant-1");
    assert_eq!(data["todo_id"], "todo-1");
    worker.join().unwrap();
}

#[test]
fn forbidden_distinguishes_scope_checks_from_record_access() {
    let home = TempDir::new().unwrap();
    let (server, worker) = serve(1, |req| {
        auth(&req);
        assert_eq!(req.path, "/api/v1/reports");
        (403, json!({"error":"forbidden"}))
    });
    let out = invoke(&home, &server, &["list"], true, "");
    let failure: Value = serde_json::from_slice(&out.stderr).unwrap();
    let hint = failure["next_steps"][0].as_str().unwrap();
    assert!(hint.contains("coflow whoami --json"));
    assert!(hint.contains("coflow help list --json"));
    assert!(hint.contains("record access"));
    assert!(!hint.contains(TOKEN));
    error(out, 4, "FORBIDDEN");
    worker.join().unwrap();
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

const AI_CAPS: &[&str] = &["ai-review-v1", "cli-requests-v1"];
const MCP_PUBLIC: &str = r#"{"name":"Docs","scope":"personal","url":"https://mcp.example.test/mcp","auth_type":"oauth","oauth_client_id":"public-client","oauth_scope":"read"}"#;

// Only the identity checks and, when expected, registration are permitted.
// No review may call an assistant endpoint with the CLI credential.
fn ai_review(args: &[&str], input: &str, capabilities: &[&str], tracked: bool) -> Output {
    let home = TempDir::new().unwrap();
    let mut identity = meta();
    identity["agent_capabilities"] = json!(capabilities);
    let (server, worker) = serve(2 + usize::from(tracked), move |req| {
        match req.path.as_str() {
            "/api/v1/health" => (200, json!({"mode":"team"})),
            "/api/v1/meta" => {
                auth(&req);
                (200, identity.clone())
            }
            "/api/v1/cli/requests" if tracked => {
                auth(&req);
                assert_eq!(req.method, "POST");
                assert!(!req.body.contains("private-test"));
                let draft: Value = serde_json::from_str(&req.body).unwrap();
                assert_eq!(draft["team_id"], "team-1");
                assert_eq!(draft["user_id"], "user-1");
                assert!(draft.get("request_id").is_none());
                (
                    201,
                    json!({"command":draft["command"],"request_id":"00000000000000000000000000000001",
                "status":"pending","expires_at":"2026-12-15T00:30:00Z"}),
                )
            }
            _ => panic!("unexpected {}", req.path),
        }
    });
    let out = invoke(&home, &server, args, true, input);
    if tracked {
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
    }
    worker.join().unwrap();
    out
}

#[test]
fn ai_review_encodes_oauth_and_budget_without_direct_execution() {
    for mode in ["--prepare", "--submit"] {
        let run = |args: &[&str], input: &str| {
            let mut words = vec!["ai", mode];
            words.extend_from_slice(args);
            let draft = value(ai_review(&words, input, AI_CAPS, mode == "--submit"));
            assert_eq!(draft["command"], format!("ai {}", args[0]));
            assert_eq!(draft.get("status").is_some(), mode == "--submit");
            if mode == "--submit" {
                assert_eq!(draft["status"], "pending");
                assert_eq!(
                    draft["review_url"],
                    format!(
                        "{}/credentials?tab=review",
                        draft["server"].as_str().unwrap()
                    )
                );
            }
            draft
        };
        let create = run(&["mcp-create", "--file", "-"], MCP_PUBLIC);
        assert_eq!(create["path"], "/assistant/mcp");
        assert_eq!(
            create["body"],
            serde_json::from_str::<Value>(MCP_PUBLIC).unwrap()
        );
        for verb in ["start", "refresh", "disconnect", "revoke"] {
            let draft = run(
                &[
                    &format!("mcp-oauth-{verb}"),
                    "--id",
                    "am_1",
                    "--revision",
                    "2",
                ],
                "",
            );
            assert_eq!(draft["method"], "POST");
            assert_eq!(draft["path"], format!("/assistant/mcp/am_1/oauth/{verb}"));
            assert_eq!(draft["body"], json!({"expected_revision": 2}));
        }
        let show = run(&["budget-show", "--id", "ac_1"], "");
        assert_eq!(show["method"], "GET");
        assert_eq!(show["path"], "/assistant/configs/ac_1/budget");
        assert!(show.get("body").is_none());
        for limit in [0, 1_000_000_000] {
            let set = run(
                &[
                    "budget-set",
                    "--id",
                    "ac_1",
                    "--limit",
                    &limit.to_string(),
                    "--revision",
                    "7",
                ],
                "",
            );
            assert_eq!(set["method"], "PUT");
            assert_eq!(set["path"], show["path"]);
            assert_eq!(set["body"], json!({"expected_revision":7,"limit":limit}));
        }
    }
}

#[test]
fn ai_review_requires_both_features_for_tracking_and_keeps_legacy_bearer_local() {
    for (args, input) in [
        (vec!["ai", "mcp-create", "--file", "-"], MCP_PUBLIC),
        (
            vec!["ai", "mcp-oauth-start", "--id", "am_1", "--revision", "2"],
            "",
        ),
        (vec!["ai", "budget-show", "--id", "ac_1"], ""),
        (
            vec![
                "ai",
                "budget-set",
                "--id",
                "ac_1",
                "--limit",
                "2",
                "--revision",
                "7",
            ],
            "",
        ),
    ] {
        let home = TempDir::new().unwrap();
        error(
            invoke(&home, "http://127.0.0.1:1", &args, false, input),
            6,
            "BROWSER_CONFIRMATION_REQUIRED",
        );
        for mode in ["--prepare", "--submit"] {
            let mut words = args.clone();
            words.push(mode);
            let old = ai_review(&words, input, &["cli-requests-v1"], false);
            assert!(String::from_utf8_lossy(&old.stderr).contains("ai-review-v1"));
            error(old, 1, "CAPABILITY_UNAVAILABLE");
            let local = ai_review(&words, input, &["ai-review-v1"], false);
            if mode == "--prepare" {
                assert!(value(local).get("request_id").is_none());
            } else {
                assert!(String::from_utf8_lossy(&local.stderr).contains("cli-requests-v1"));
                error(local, 1, "CAPABILITY_UNAVAILABLE");
            }
        }
    }
    let bearer = r#"{"name":"Docs","url":"https://mcp.example.test/mcp","scope":"personal","token":"private-test"}"#;
    let draft = value(ai_review(
        &["ai", "mcp-create", "--file", "-", "--prepare"],
        bearer,
        &[],
        false,
    ));
    assert_eq!(draft["body"]["token"], "private-test");
    let blocked = ai_review(
        &["ai", "mcp-create", "--file", "-", "--submit"],
        bearer,
        AI_CAPS,
        false,
    );
    assert!(!String::from_utf8_lossy(&blocked.stderr).contains("private-test"));
    error(blocked, 2, "INVALID_PAYLOAD");
}

#[test]
fn ai_review_preserves_workspace_and_route_boundaries() {
    let home = TempDir::new().unwrap();
    let (server, worker) = serve(4, |req| match req.path.as_str() {
        "/api/v1/health" => (200, json!({"mode":"team"})),
        "/api/v1/meta" => {
            auth(&req);
            let mut identity = meta();
            identity["agent_capabilities"] = json!(AI_CAPS);
            identity["project_id"] = json!("project-1");
            (200, identity)
        }
        _ => panic!("Scoped login attempted {}", req.path),
    });
    for mode in ["--prepare", "--submit"] {
        let args = ["ai", "budget-show", "--id", "ac_1", mode];
        error(invoke(&home, &server, &args, true, ""), 4, "FORBIDDEN");
    }
    worker.join().unwrap();
    let traversal = ["ai", "budget-show", "--id", "../configs", "--submit"];
    error(ai_review(&traversal, "", AI_CAPS, false), 2, "INVALID_ID");
}

#[test]
fn ai_review_rejects_credentials_and_out_of_range_values_before_registration() {
    for (field, data) in [
        ("token", json!("private-test")),
        ("refresh_token", json!("private-test")),
        ("client_secret", json!("private-test")),
        ("api_key", json!("private-test")),
        ("oauth_client_id", json!("")),
        ("oauth_scope", json!({"token":"private-test"})),
        ("url", json!("https://private-test@mcp.example.test/")),
        (
            "oauth_issuer",
            json!("https://auth.example.test/?code=private-test"),
        ),
    ] {
        let mut body = serde_json::from_str::<Value>(MCP_PUBLIC).unwrap();
        body[field] = data;
        for mode in ["--prepare", "--submit"] {
            let out = ai_review(
                &["ai", "mcp-create", "--file", "-", mode],
                &body.to_string(),
                AI_CAPS,
                false,
            );
            assert!(!String::from_utf8_lossy(&out.stderr).contains("private-test"));
            error(out, 2, "INVALID_PAYLOAD");
        }
    }
    for command in ["config-create", "web-config-verify", "models"] {
        error(
            ai_review(
                &["ai", command, "--file", "-", "--submit"],
                r#"{"api_key":"private-test"}"#,
                AI_CAPS,
                false,
            ),
            2,
            "INVALID_PAYLOAD",
        );
    }
    for limit in ["-1", "1.0", "1e3", "1000000001", "99999999999999999999"] {
        error(
            ai_review(
                &[
                    "ai",
                    "budget-set",
                    "--id",
                    "ac_1",
                    "--revision",
                    "7",
                    "--limit",
                    limit,
                    "--submit",
                ],
                "",
                AI_CAPS,
                false,
            ),
            2,
            "INVALID_FLAG",
        );
    }
    for rev in ["0", "9007199254740992", "-1"] {
        error(
            ai_review(
                &[
                    "ai",
                    "mcp-oauth-revoke",
                    "--id",
                    "am_1",
                    "--revision",
                    rev,
                    "--prepare",
                ],
                "",
                AI_CAPS,
                false,
            ),
            2,
            "INVALID_FLAG",
        );
    }
    let home = TempDir::new().unwrap();
    for args in [
        vec![
            "ai",
            "budget-set",
            "--id",
            "ac_1",
            "--limit",
            "0",
            "--submit",
        ],
        vec![
            "ai",
            "budget-set",
            "--id",
            "ac_1",
            "--revision",
            "7",
            "--submit",
        ],
        vec!["ai", "mcp-oauth-start", "--id", "am_1", "--prepare"],
    ] {
        error(
            invoke(&home, "http://127.0.0.1:1", &args, false, ""),
            2,
            "MISSING_FLAG",
        );
    }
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

fn manual_meta() -> Value {
    let mut identity = meta();
    identity["agent_capabilities"] = json!(["token-permissions-v1", "cli-requests-v1"]);
    identity["token_id"] = json!("1234567890abcdef1234567890abcdef");
    identity["grant_id"] = json!("");
    identity["scopes"] = json!(["todos:read", "reports:read", "todos:write"]);
    identity
}

fn permission_command(identity: Value, args: &[&str], submit: bool) -> Output {
    let home = TempDir::new().unwrap();
    let (server, worker) = serve(2 + usize::from(submit), move |req| {
        if req.path == "/api/v1/health" {
            assert!(req.auth.is_none());
            return (200, json!({"mode":"team", "version":"0.9.0"}));
        }
        assert_eq!(req.auth, Some(format!("Bearer {MANUAL}")));
        if req.path == "/api/v1/meta" {
            assert_eq!(req.method, "GET");
            return (200, identity.clone());
        }
        assert!(submit);
        assert_eq!(req.path, "/api/v1/cli/requests");
        assert_eq!(req.method, "POST");
        assert!(!req.body.contains(MANUAL));
        let draft: Value = serde_json::from_str(&req.body).unwrap();
        assert_eq!(draft["command"], "auth permissions");
        assert_eq!(draft["method"], "PATCH");
        assert_eq!(draft["path"], "/tokens/1234567890abcdef1234567890abcdef");
        assert_eq!(draft["body"]["expected_scopes"], identity["scopes"]);
        assert!(draft.get("review_url").is_none());
        (
            201,
            json!({"command":draft["command"],"request_id":"00000000000000000000000000000001",
              "status":"pending","expires_at":"2026-12-15T00:30:00Z","extra":MANUAL}),
        )
    });
    let output = command(&home)
        .env("COFLOW_URL", &server)
        .env("COFLOW_TOKEN", MANUAL)
        .args(["auth", "--json"])
        .args(args)
        .output()
        .unwrap();
    worker.join().unwrap();
    for data in [&output.stdout, &output.stderr] {
        assert!(!String::from_utf8_lossy(data).contains(MANUAL));
    }
    output
}

#[test]
fn auth_check_reports_missing_scopes_without_permission_edit_support() {
    let mut legacy = manual_meta();
    legacy.as_object_mut().unwrap().remove("token_id");
    legacy["agent_capabilities"] = json!([]);
    let present = value(permission_command(
        legacy.clone(),
        &["check", "--scope", "todos:read todos:write"],
        false,
    ));
    assert_eq!(present["ok"], true);
    assert_eq!(present["missing_scopes"], json!([]));
    let absent = permission_command(
        legacy.clone(),
        &[
            "check",
            "--scope",
            "todos:read milestones:read milestones:write",
        ],
        false,
    );
    let body: Value = serde_json::from_slice(&absent.stderr).unwrap();
    assert_eq!(body["team_id"], "team-1");
    assert_eq!(body["user_id"], "user-1");
    assert_eq!(body["ok"], false);
    assert_eq!(
        body["missing_scopes"],
        json!(["milestones:read", "milestones:write"])
    );
    error(absent, 4, "MISSING_SCOPES");
    error(
        permission_command(
            legacy,
            &["permissions", "--submit", "--add", "milestones:read"],
            false,
        ),
        1,
        "CAPABILITY_UNAVAILABLE",
    );
}

#[test]
fn permission_review_uses_exact_live_scopes_and_private_fragment() {
    for mode in ["--prepare", "--submit"] {
        let tracked = mode == "--submit";
        let mut draft = value(permission_command(
            manual_meta(),
            &[
                "permissions",
                mode,
                "--add",
                "milestones:read milestones:write milestones:read todos:read",
                "--remove",
                "todos:write",
            ],
            tracked,
        ));
        assert_eq!(
            draft["body"],
            json!({"expected_scopes":["todos:read","reports:read","todos:write"],
            "scopes":["todos:read","reports:read","milestones:read","milestones:write"],"confirm_expansion":true})
        );
        if tracked {
            let link = draft.as_object_mut().unwrap().remove("review_url").unwrap();
            let url = url::Url::parse(link.as_str().unwrap()).unwrap();
            assert_eq!(url.origin().ascii_serialization(), draft["server"]);
            assert_eq!(url.path(), "/credentials");
            assert_eq!(url.query(), Some("tab=review"));
            let (key, data) = url::form_urlencoded::parse(url.fragment().unwrap().as_bytes())
                .next()
                .unwrap();
            assert_eq!(key, "permissions");
            assert_eq!(serde_json::from_str::<Value>(&data).unwrap(), draft);
            assert_eq!(draft["status"], "pending");
        } else {
            assert!(draft.get("review_url").is_none() && draft.get("request_id").is_none());
        }
    }
    let remove = value(permission_command(
        manual_meta(),
        &["permissions", "--remove", "todos:write", "--prepare"],
        false,
    ));
    assert_eq!(remove["body"]["confirm_expansion"], false);
    assert_eq!(
        remove["body"]["scopes"],
        json!(["todos:read", "reports:read"])
    );
    let unchanged = value(permission_command(
        manual_meta(),
        &["permissions", "--add", "todos:read", "--submit"],
        false,
    ));
    assert_eq!(unchanged["status"], "unchanged");
    assert!(unchanged.get("request_id").is_none());
}

#[test]
fn permission_review_rejects_missing_dependencies_foreign_targets_and_device_grants() {
    let home = TempDir::new().unwrap();
    error(
        invoke(
            &home,
            "http://127.0.0.1:1",
            &["auth", "permissions", "--add", "context:read", "--prepare"],
            false,
            "",
        ),
        3,
        "UNAUTHENTICATED",
    );
    error(
        invoke(
            &home,
            "http://127.0.0.1:1",
            &["auth", "permissions", "--add", "context:read"],
            true,
            "",
        ),
        6,
        "BROWSER_CONFIRMATION_REQUIRED",
    );
    error(
        invoke(
            &home,
            "http://127.0.0.1:1",
            &[
                "auth",
                "permissions",
                "--id",
                "other",
                "--add",
                "context:read",
                "--submit",
            ],
            true,
            "",
        ),
        2,
        "INVALID_FLAG",
    );
    let valid = ["permissions", "--add", "context:read", "--submit"];
    error(permission_command(meta(), &valid, false), 4, "FORBIDDEN");
    error(
        permission_command(
            manual_meta(),
            &[
                "permissions",
                "--add",
                "context:read",
                "--submit",
                "--space",
                "other-team",
            ],
            false,
        ),
        1,
        "IDENTITY_MISMATCH",
    );
    for args in [
        vec!["permissions", "--submit", "--add", "milestones:write"],
        vec!["permissions", "--submit", "--remove", "todos:read"],
        vec![
            "permissions",
            "--submit",
            "--remove",
            "todos:read todos:write reports:read",
        ],
        vec![
            "permissions",
            "--submit",
            "--add",
            "todos:read",
            "--remove",
            "todos:read",
        ],
        vec!["permissions", "--submit", "--add", MANUAL],
    ] {
        error(
            permission_command(manual_meta(), &args, false),
            2,
            "INVALID_FLAG",
        );
    }
    for (key, invalid) in [
        ("token_id", json!("../other")),
        ("scopes", json!(["todos:read", MANUAL])),
        ("current_user", json!("/home/private")),
    ] {
        let mut info = manual_meta();
        info[key] = invalid;
        error(
            permission_command(info, &valid, false),
            1,
            "INVALID_RESPONSE",
        );
    }
}
