use crate::{arg, payload, Args, Command, Failure, Result};
use serde_json::{json, Value};

fn revision(args: &Args, flag: &str) -> Result<u64> {
    arg(args, flag)
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|n| (1..=9_007_199_254_740_991).contains(n))
        .ok_or_else(|| Failure::new("INVALID_FLAG", format!("{flag} needs a positive revision.")))
}

// A browser review is still a request sent to the server under --submit.
// Only allow public MCP metadata there. Legacy bearer credentials stay local.
fn mcp_oauth(input: &Value, submit: bool) -> Result<bool> {
    let invalid = || {
        Failure::new(
            "INVALID_PAYLOAD",
            "Use public MCP metadata only. OAuth needs a public client ID and no credentials.",
        )
        .hint("Use --prepare for a local bearer token draft. See coflow help ai mcp-create.")
    };
    let fields = input.as_object().ok_or_else(invalid)?;
    let oauth = match fields.get("auth_type") {
        None => false,
        Some(v) if v == "bearer" => false,
        Some(v) if v == "oauth" => true,
        _ => {
            return Err(Failure::new(
                "INVALID_PAYLOAD",
                "Use auth_type oauth or bearer.",
            ))
        }
    };
    for (key, value) in fields {
        let allowed = match key.as_str() {
            "id" | "name" | "scope" | "auth_type" => value.is_string(),
            "revision" => value.as_u64().is_some_and(|v| v <= 9_007_199_254_740_991),
            "url" => value.as_str().is_some_and(credential_free_endpoint),
            "oauth_issuer" if oauth => {
                value == "" || value.as_str().is_some_and(credential_free_endpoint)
            }
            "oauth_client_id" | "oauth_scope" if oauth => value.is_string(),
            "token" if !oauth && !submit => value.is_string(),
            _ => false,
        };
        if !allowed {
            return Err(invalid());
        }
    }
    if oauth
        && !input["oauth_client_id"]
            .as_str()
            .is_some_and(|v| !v.trim().is_empty())
    {
        return Err(Failure::new(
            "INVALID_PAYLOAD",
            "Supply oauth_client_id for the public OAuth client.",
        ));
    }
    Ok(oauth)
}

fn credential_free_endpoint(raw: &str) -> bool {
    crate::valid_url(raw).is_some_and(|url| url.scheme() == "https")
}

// Guard local drafts too: older servers may ignore new OAuth fields and
// accidentally turn an OAuth connection into a bearer connection.
pub fn review_capability(
    name: &str,
    body: Option<&Value>,
    submit: bool,
) -> Result<Option<&'static str>> {
    let input = body.unwrap_or(&Value::Null);
    if name.starts_with("ai mcp-oauth-")
        || matches!(name, "ai budget-show" | "ai budget-set")
        || (name == "ai mcp-create" && mcp_oauth(input, submit)?)
    {
        return Ok(Some("ai-review-v1"));
    }
    if submit
        && (name.starts_with("ai config-")
            || name.starts_with("ai web-config-")
            || name == "ai models")
    {
        let sensitive = |(key, value): (&String, &Value)| match key.to_ascii_lowercase().as_str() {
            "api_key" | "verification_token" | "token" | "client_secret" => true,
            "url" | "base_url" | "oauth_issuer" => {
                value != "" && !value.as_str().is_some_and(credential_free_endpoint)
            }
            _ => false,
        };
        if input
            .as_object()
            .is_some_and(|fields| fields.iter().any(sensitive))
        {
            return Err(Failure::new(
                "INVALID_PAYLOAD",
                "Tracked requests cannot include credentials.",
            )
            .hint("Use --prepare for a local configuration draft."));
        }
    }
    Ok(None)
}

// Presence matters even for null and false. Treat invalid conditions as an
// error so they cannot accidentally turn into an unconditional upsert.
pub fn conditional_report(report: &Value) -> Result<bool> {
    match (report.get("create_only"), report.get("expected_updated_at")) {
        (None, None) => Ok(false),
        (Some(Value::Bool(true)), None) => Ok(true),
        (None, Some(Value::String(ts))) if chrono::DateTime::parse_from_rfc3339(ts).is_ok() => {
            Ok(true)
        }
        _ => Err(Failure::new(
            "INVALID_PAYLOAD",
            "Use either create_only: true or the report's RFC 3339 updated_at as expected_updated_at.",
        )
        .hint("Run coflow help report upsert for an example.")),
    }
}

// Explicit revisions and operation IDs are supplied by the caller. Never
// silently refresh a stale edit, retry a comment or manufacture acceptance.
pub fn body(name: &str, cmd: &Command, args: &Args, review: bool) -> Result<Option<Value>> {
    let mut value = if let Some(file) = arg(args, "--file") {
        Some(payload(file, cmd, name)?)
    } else {
        arg(args, "--body").map(|text| json!({"body":text}))
    };
    if let Some(action) = name.strip_prefix("milestone ") {
        if cmd.method.as_deref() == Some("POST") {
            return milestone_change(action, args, value).map(Some);
        }
    }
    if name.starts_with("ai mcp-oauth-") || name == "ai budget-set" {
        let mut input = json!({"expected_revision":revision(args, "--revision")?});
        if name == "ai budget-set" {
            let limit = arg(args, "--limit")
                .filter(|v| v.bytes().all(|b| b.is_ascii_digit()))
                .and_then(|v| v.parse::<u32>().ok())
                .filter(|v| *v <= 1_000_000_000)
                .ok_or_else(|| {
                    Failure::new(
                        "INVALID_FLAG",
                        "--limit needs an integer from 0 to 1000000000.",
                    )
                })?;
            input["limit"] = json!(limit);
        }
        value = Some(input);
    }
    if name == "inbox read" {
        if args.contains_key("--id") && args.contains_key("--file") {
            return Err(Failure::new("INVALID_FLAG", "Choose --id or --file."));
        }
        if let Some(id) = arg(args, "--id") {
            value = Some(json!({"id":id}));
        }
        if value.is_none()
            || (!review
                && !value
                    .as_ref()
                    .and_then(|v| v["id"].as_str())
                    .is_some_and(|id| !id.trim().is_empty()))
        {
            return Err(Failure::new(
                "MISSING_FLAG",
                "Supply one notification ID with --id or --file.",
            ));
        }
    }
    if matches!(name, "activity follow" | "activity unfollow") {
        if !matches!(
            arg(args, "--kind"),
            Some("project" | "member" | "report" | "todo")
        ) {
            return Err(Failure::new(
                "INVALID_FLAG",
                "Choose --kind project, member, report or todo.",
            ));
        }
        value = Some(json!({"following":name=="activity follow"}));
    }
    if name.starts_with("todo ") && cmd.flags.iter().any(|f| f == "--operation-id") {
        let mut input = json!({"operation_id":args["--operation-id"],"expected_revision":revision(args,"--revision")?});
        let action = match name {
            "todo assign" => {
                input["assignee_id"] = json!(args["--member"]);
                "edit"
            }
            "todo unschedule" => {
                input["schedule"] = Value::Null;
                "edit"
            }
            "todo schedule" => {
                let date = |flag: &str| {
                    chrono::NaiveDate::parse_from_str(&args[flag], "%Y-%m-%d")
                        .ok()
                        .filter(|d| d.to_string() == args[flag])
                        .ok_or_else(|| {
                            Failure::new("INVALID_FLAG", format!("{flag} needs a YYYY-MM-DD date."))
                        })
                };
                if date("--end")? < date("--start")? {
                    return Err(Failure::new(
                        "INVALID_FLAG",
                        "The end date precedes the start date.",
                    ));
                }
                input["schedule"] = json!({"kind":"date-range","start_date":args["--start"],"end_date":args["--end"]});
                "edit"
            }
            _ => &name[5..],
        };
        input["action"] = json!(action);
        if let Some(col) = arg(args, "--column") {
            input["column_id"] = json!(col);
        }
        if args.contains_key("--board-revision") {
            input["board_revision"] = json!(revision(args, "--board-revision")?);
        }
        if let Some(body) = arg(args, "--body") {
            input["body"] = json!(body);
        }
        value = Some(input);
    }
    if let Some(input) = &mut value {
        if let Some(parent) = arg(args, "--parent") {
            input["parent_id"] = json!(parent);
        }
        if let Some(list) = arg(args, "--mentions") {
            let members: Vec<_> = list.split(',').map(str::trim).collect();
            if members.contains(&"") {
                return Err(Failure::new(
                    "INVALID_FLAG",
                    "Supply comma-separated member IDs.",
                ));
            }
            input["mentions"] = json!(members);
        }
    }
    Ok(value)
}

// All verbs use the same Go change contract. Never override a conflicting
// action or ID from a file, and never turn a preview into an implicit write.
fn milestone_change(verb: &str, args: &Args, file: Option<Value>) -> Result<Value> {
    let mut change = match file {
        Some(input) => input,
        None => {
            json!({"operation_id":args["--operation-id"], "expected_revision": revision(args,"--revision")?})
        }
    };
    let fields = change
        .as_object_mut()
        .ok_or_else(|| Failure::new("INVALID_PAYLOAD", "Expected a milestone change object."))?;
    if fields.contains_key("change") || fields.contains_key("preview") {
        return Err(Failure::new(
            "INVALID_PAYLOAD",
            "Use a flat change file. Run milestone preview to validate it.",
        ));
    }
    let operation = fields
        .remove("operation_id")
        .ok_or_else(|| Failure::new("INVALID_PAYLOAD", "Provide operation_id."))?;
    if verb != "preview" && verb != "change" {
        if fields.get("action").is_some_and(|action| action != verb) {
            return Err(Failure::new(
                "INVALID_PAYLOAD",
                "The file action conflicts with the command.",
            ));
        }
        fields.insert("action".into(), json!(verb));
    }
    if let Some(id) = arg(args, "--id") {
        if fields.get("id").is_some_and(|v| v != id) {
            return Err(Failure::new(
                "INVALID_PAYLOAD",
                "The file id conflicts with --id.",
            ));
        }
        fields.insert("id".into(), json!(id));
    }
    if matches!(verb, "bind" | "unbind") {
        fields.insert(
            "binding".into(),
            json!({"kind":args["--kind"],"id":args["--target"]}),
        );
    }
    if change["action"] != "create"
        && (!change["id"].as_str().is_some_and(|v| !v.trim().is_empty())
            || !change["expected_revision"]
                .as_u64()
                .is_some_and(|r| r > 0 && r <= 9_007_199_254_740_991))
    {
        return Err(Failure::new(
            "INVALID_PAYLOAD",
            "Provide an id and a positive expected_revision.",
        ));
    }
    Ok(json!({"operation_id":operation,"preview":verb=="preview","change":change}))
}
