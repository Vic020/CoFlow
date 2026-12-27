// Scope preflight and browser drafts use live /meta. No credential material or
// user-supplied IDs belong in the permission review link.
use crate::{arg, limited, Args, Failure, Result};
use serde_json::{json, Value};
use url::Url;

const SCOPES: &[&str] = &[
    "reports:read",
    "reports:write",
    "comments:write",
    "todos:read",
    "todos:write",
    "calendar:read",
    "calendar:write",
    "context:read",
    "context:write",
    "milestones:read",
    "milestones:write",
    "activity:read",
    "activity:write",
];

fn flag<'a>(args: &'a Args, name: &str) -> Result<Vec<&'a str>> {
    let mut scopes = vec![];
    if let Some(value) = arg(args, name) {
        for scope in value.split_whitespace() {
            if !SCOPES.contains(&scope) {
                return Err(
                    Failure::new("INVALID_FLAG", format!("Unknown scope in {name}.")).hint(
                        "Use quoted, space-separated scopes. See coflow help auth permissions.",
                    ),
                );
            }
            if !scopes.contains(&scope) {
                scopes.push(scope);
            }
        }
    }
    Ok(scopes)
}

fn invalid_meta() -> Failure {
    Failure::new(
        "INVALID_RESPONSE",
        "CoFlow did not return valid credential metadata.",
    )
    .hint("Verify the server and account with coflow whoami --json.")
}

fn live(meta: &Value) -> Result<Vec<&str>> {
    for field in [&meta["team"]["id"], &meta["current_user"]] {
        if !field.as_str().is_some_and(|id| {
            !id.is_empty()
                && id.len() <= 128
                && !id.starts_with("cf_")
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        }) {
            return Err(invalid_meta());
        }
    }
    let mut scopes = vec![];
    for item in meta["scopes"].as_array().ok_or_else(invalid_meta)? {
        let scope = item
            .as_str()
            .filter(|s| SCOPES.contains(s))
            .ok_or_else(invalid_meta)?;
        if scopes.contains(&scope) {
            return Err(invalid_meta());
        }
        scopes.push(scope);
    }
    if scopes.is_empty() || meta["mode"] != "team" {
        return Err(invalid_meta());
    }
    Ok(scopes)
}

pub fn device(meta: &Value) -> bool {
    limited(meta) || meta["grant_id"].as_str().is_some_and(|id| !id.is_empty())
}

pub fn check(args: &Args, meta: &Value) -> Result<Value> {
    let required = flag(args, "--scope")?;
    let scopes = live(meta)?;
    let missing: Vec<_> = required
        .iter()
        .copied()
        .filter(|s| !scopes.contains(s))
        .collect();
    let check = json!({"ok":missing.is_empty(),"team_id":meta["team"]["id"],
        "user_id":meta["current_user"],"scopes":scopes,"required_scopes":required,
        "missing_scopes":missing,"limited":limited(meta)});
    if missing.is_empty() {
        return Ok(check);
    }
    let step = if device(meta) {
        "Device grants require new pairing. Project and task restrictions still apply."
    } else {
        "For an authorized change, see coflow help auth permissions."
    };
    let mut failure =
        Failure::new("MISSING_SCOPES", format!("Missing {}.", missing.join(", "))).hint(step);
    failure.scope_check = Some(Box::new(check));
    Err(failure)
}

fn dependencies(scopes: &[&str]) -> Result<()> {
    for module in ["todos", "milestones", "calendar", "context", "activity"] {
        let read = format!("{module}:read");
        let write = format!("{module}:write");
        if scopes.contains(&write.as_str()) && !scopes.contains(&read.as_str()) {
            return Err(
                Failure::new("INVALID_FLAG", format!("{write} requires {read}."))
                    .hint(format!("Include {read} explicitly or remove {write}.")),
            );
        }
    }
    if !scopes
        .iter()
        .any(|s| s.ends_with(":read") && *s != "activity:read")
    {
        return Err(Failure::new(
            "INVALID_FLAG",
            "Keep at least one read scope for reports, todos, milestones, calendar or context.",
        ));
    }
    Ok(())
}

// Return None for a no-op. Retain the order of the server's scope snapshot
// and append only the explicitly requested new scopes.
pub fn change(args: &Args, meta: &Value, target: &Url) -> Result<Option<(String, Value)>> {
    let add = flag(args, "--add")?;
    let remove = flag(args, "--remove")?;
    if add.is_empty() && remove.is_empty() {
        return Err(Failure::new("MISSING_FLAG", "Specify --add or --remove."));
    }
    if add.iter().any(|s| remove.contains(s)) {
        return Err(Failure::new(
            "INVALID_FLAG",
            "A scope cannot be both added and removed.",
        ));
    }
    if !target.path().trim_matches('/').is_empty() {
        return Err(Failure::new(
            "INVALID_SERVER",
            "Use the CoFlow origin without a path.",
        ));
    }
    let id = meta["token_id"]
        .as_str()
        .filter(|id| {
            id.len() == 32
                && id
                    .bytes()
                    .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        })
        .ok_or_else(invalid_meta)?;
    let current = live(meta)?;
    let mut desired: Vec<_> = current
        .iter()
        .copied()
        .filter(|s| !remove.contains(s))
        .collect();
    let expands = add.iter().any(|s| !current.contains(s));
    desired.extend(add.into_iter().filter(|s| !current.contains(s)));
    if desired == current {
        return Ok(None);
    }
    dependencies(&desired)?;
    Ok(Some((
        id.to_owned(),
        json!({"expected_scopes":current,"scopes":desired,
        "confirm_expansion":expands}),
    )))
}
