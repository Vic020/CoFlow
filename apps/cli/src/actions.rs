use crate::{arg, payload, Args, Command, Failure, Result};
use serde_json::{json, Value};

fn revision(args: &Args, flag: &str) -> Result<u64> {
    arg(args, flag)
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|n| (1..=9_007_199_254_740_991).contains(n))
        .ok_or_else(|| Failure::new("INVALID_FLAG", format!("{flag} needs a positive revision.")))
}

// Explicit revisions and operation IDs are supplied by the caller. Never
// silently refresh a stale edit, retry a comment or manufacture acceptance.
pub fn body(name: &str, cmd: &Command, args: &Args, review: bool) -> Result<Option<Value>> {
    let mut value = if let Some(file) = arg(args, "--file") {
        Some(payload(file, cmd, name)?)
    } else {
        arg(args, "--body").map(|text| json!({"body":text}))
    };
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
