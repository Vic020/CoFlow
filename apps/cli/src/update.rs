//! Release traffic is public and deliberately separate from the workspace client.
use crate::{
    client, print, settings,
    skill_update::{self, Manifest},
    Failure, Result, VERSION,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    env, fs,
    io::{self, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{SystemTime, UNIX_EPOCH},
};

const INTERVAL: u64 = 86400;
const MARKER: &str = ".coflow-managed";
const CACHE: &str = "updates.json";
const SKILLS: &[&str] = &[
    ".agents/skills/coflow",
    ".codex/skills/coflow",
    ".claude/skills/coflow",
    ".cursor/skills/coflow",
    ".gemini/skills/coflow",
    ".coflow/skills/coflow",
    ".config/opencode/skills/coflow",
];

fn enabled() -> bool {
    !matches!(
        env::var("COFLOW_AUTO_UPDATE")
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase()
            .as_str(),
        "0" | "false" | "no" | "off"
    )
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn failure(message: &str) -> Failure {
    Failure::new("UPDATE_FAILED", message)
        .hint("Run coflow update check to inspect available versions.")
}

fn checksum(file: &Path) -> Result<String> {
    let mut sha = Sha256::new();
    io::copy(&mut fs::File::open(file)?, &mut sha)?;
    Ok(format!("{:x}", sha.finalize()))
}

// A Cargo build or a locally replaced binary must never overwrite itself.
fn fingerprint(exe: &Path) -> Option<String> {
    let marker = exe.with_file_name(MARKER);
    if exe.file_name()? != "coflow" || !fs::symlink_metadata(exe).ok()?.is_file() {
        return None;
    }
    let meta = fs::symlink_metadata(&marker).ok()?;
    if !meta.is_file() || meta.len() > 65 {
        return None;
    }
    let data = fs::read_to_string(marker).ok()?;
    let digest = checksum(exe).ok()?;
    (digest == data.trim()).then_some(digest)
}

fn promote(exe: &Path, bin: &Path, original: &str) -> Result<()> {
    let staged = bin.join("coflow");
    if fingerprint(&staged).is_none() || fingerprint(exe).as_deref() != Some(original) {
        return Err(failure(
            "The CLI changed during the update. The existing installation was preserved.",
        ));
    }
    let marker = exe.with_file_name(MARKER);
    // Both files live on the destination volume. A failed binary rename leaves
    // the original executable usable even if marker restoration also fails.
    let backup = bin.join("previous-marker");
    fs::copy(&marker, &backup)?;
    fs::rename(bin.join(MARKER), &marker)?;
    if fs::rename(staged, exe).is_err() {
        if fs::rename(backup, marker).is_err() {
            return Err(failure("The previous CLI is intact, but its marker could not be restored. Re-run the official installer to re-enable updates."));
        }
        return Err(failure("Could not replace the installed CLI."));
    }
    Ok(())
}

fn install_cli(exe: &Path, original: &str, version: &str) -> Result<()> {
    let stage = tempfile::tempdir_in(
        exe.parent()
            .ok_or_else(|| failure("Invalid CLI location."))?,
    )?;
    // Execute only the installer compiled into this client. It verifies the
    // platform archive and --version in isolation. Never download shell code.
    let result = Command::new("/bin/bash")
        .env_clear()
        .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
        .env("HOME", stage.path())
        .current_dir(stage.path())
        .args([
            "--noprofile",
            "--norc",
            "-c",
            include_str!("../../../scripts/install-cli.sh"),
            "coflow-installer",
            "--no-path",
            "--version",
            version,
            "--bin-dir",
        ])
        .arg(stage.path())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
    if !result.is_ok_and(|status| status.success()) {
        return Err(failure(
            "CLI download or verification failed. Check the release assets for this platform.",
        ));
    }
    promote(exe, stage.path(), original)
}

struct Github(ureq::Agent);

trait Source {
    fn latest(&self) -> Result<(String, &'static str)>;
    fn file(&self, release: &str, path: &str) -> Result<Vec<u8>>;
}

impl Source for Github {
    fn latest(&self) -> Result<(String, &'static str)> {
        client::latest()
    }

    fn file(&self, release: &str, path: &str) -> Result<Vec<u8>> {
        // The tag is stable semver only and paths are from the validated allowlist.
        let url = format!(
            "https://raw.githubusercontent.com/Vic020/CoFlow/v{release}/skills/coflow/{path}"
        );
        let error = || failure("The published Skill could not be downloaded.");
        let response = self
            .0
            .get(&url)
            .set("User-Agent", "CoFlow-CLI")
            .call()
            .map_err(|_| error())?;
        if response.status() != 200 {
            return Err(error());
        }
        let mut bytes = Vec::new();
        response
            .into_reader()
            .take(1_048_577)
            .read_to_end(&mut bytes)
            .map_err(|_| error())?;
        if bytes.len() > 1_048_576 {
            return Err(error());
        }
        Ok(bytes)
    }
}

fn manifest(source: &impl Source, tag: &str) -> Result<Manifest> {
    let data = source.file(tag, "manifest.json")?;
    let parsed =
        serde_json::from_slice(&data).map_err(|_| failure("The Skill manifest is invalid."))?;
    skill_update::validate(&parsed)?;
    Ok(parsed)
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
struct State {
    checked: u64,
    registered: Vec<String>,
    last: Value,
}

impl State {
    fn read(dir: &Path) -> Self {
        let file = dir.join(CACHE);
        if settings::private(&file, false).is_err() {
            return Self::default();
        }
        let mut state: Self = fs::read(file)
            .ok()
            .and_then(|v| serde_json::from_slice(&v).ok())
            .unwrap_or_default();
        state
            .registered
            .retain(|key| SKILLS.contains(&key.as_str()));
        state
    }

    // Migrate known official installs from before registration existed.
    // Never recurse into a project or trust a user-authored manifest for discovery.
    fn discover(&mut self, home: &Path) {
        let Ok(bundled) = serde_json::from_str::<Manifest>(skill_update::BUNDLED) else {
            return;
        };
        for &key in SKILLS {
            if self.registered.iter().any(|old| old == key) {
                continue;
            }
            if skill_update::inspect(&home.join(key))
                .is_ok_and(|v| v == "1.7.0" || v == bundled.version)
            {
                self.registered.push(key.to_owned());
            }
        }
    }

    fn fresh(&self) -> bool {
        now()
            .checked_sub(self.checked)
            .is_some_and(|age| age < INTERVAL)
    }
}

struct Lock(PathBuf);
impl Lock {
    fn acquire(dir: &Path) -> Result<Option<Self>> {
        let path = dir.join("updates.lock");
        if let Ok(info) = fs::symlink_metadata(&path) {
            if !info.is_file() || info.modified()?.elapsed().unwrap_or_default().as_secs() < 900 {
                return Ok(None);
            }
            settings::remove(&path)?;
        }
        match settings::write(&path, "", true) {
            Ok(()) => Ok(Some(Self(path))),
            Err(_) if path.exists() => Ok(None),
            Err(error) => Err(error),
        }
    }
}
impl Drop for Lock {
    fn drop(&mut self) {
        let _ = settings::remove(&self.0);
    }
}

fn skill_key(home: &Path, path: &Path) -> Result<&'static str> {
    SKILLS.iter().copied().find(|key| home.join(key) == path && path.is_absolute())
        .ok_or_else(|| Failure::new("INVALID_FLAG", "Use an absolute user-level coflow Skill directory under ~/.agents, ~/.codex, ~/.claude, ~/.cursor, ~/.gemini, ~/.config/opencode or ~/.coflow."))
}

fn update_skills(
    source: &impl Source,
    latest: &str,
    home: &Path,
    keys: &[String],
    apply: bool,
) -> Result<Value> {
    // This was the final release before manifests. It can be reported but
    // never used as a download source.
    let legacy = latest == "0.8.2";
    let remote = if legacy {
        None
    } else {
        Some(manifest(source, latest)?)
    };
    let version = remote.as_ref().map_or("1.7.0", |m| &m.version);
    let mut bundle = None;
    let mut items = Vec::new();
    for key in keys {
        let dir = home.join(key);
        let Ok(current) = skill_update::inspect(&dir) else {
            items.push(json!({"location":key, "status":"preserved"}));
            continue;
        };
        let status = match client::stable(&current).cmp(&client::stable(version)) {
            std::cmp::Ordering::Greater => "ahead",
            std::cmp::Ordering::Equal => "current",
            std::cmp::Ordering::Less if apply && !legacy => {
                let m = remote.as_ref().expect("non-legacy manifest");
                let files = bundle.get_or_insert_with(|| {
                    m.files
                        .keys()
                        .map(|path| Ok((path.clone(), source.file(latest, path)?)))
                        .collect::<Result<BTreeMap<_, _>>>()
                });
                let result = match files {
                    Ok(data) => skill_update::install(&dir, m, data).map_err(|err| err.message),
                    Err(err) => Err(err.message.clone()),
                };
                if let Err(message) = result {
                    items.push(json!({"location":key,"current":current,"status":"failed","message":message}));
                    continue;
                }
                "updated"
            }
            _ => "available",
        };
        items.push(json!({"location":key, "current":current, "status":status}));
    }
    let available = items
        .iter()
        .any(|item| item["status"] == "available" || item["status"] == "failed");
    Ok(json!({"latest":version, "installations":items, "update_available":available}))
}

fn compare(
    source: &impl Source,
    home: &Path,
    exe: &Path,
    keys: &[String],
    apply: bool,
) -> Result<Value> {
    let (latest, status) = source.latest()?;
    let original = fingerprint(exe);
    let mut steps = Vec::new();
    let mut failed = false;
    let mut outcome = status;
    if status == "available" {
        if let Some(digest) = &original {
            if apply {
                match install_cli(exe, digest, &latest) {
                    Ok(()) => outcome = "updated",
                    Err(err) => {
                        failed = true;
                        steps.push(err.message);
                    }
                }
            } else {
                steps.push("Run coflow update apply to install the CLI.".into());
            }
        } else {
            steps.push("Update this unmanaged CLI using its original installation method or the official installer.".into());
        }
    }
    let skill = update_skills(source, &latest, home, keys, apply).unwrap_or_else(|err| {
        failed = true;
        steps.push(err.message);
        json!({"status":"unavailable", "latest":null,"installations":[]})
    });
    for item in skill["installations"].as_array().unwrap() {
        let hint = match item["status"].as_str() {
            Some("updated") => "Reload the updated CoFlow Skill in your agent.",
            Some("failed") => {
                failed = true;
                item["message"]
                    .as_str()
                    .unwrap_or("Skill verification failed.")
            }
            Some("preserved") => {
                "A missing or modified Skill was skipped. Review it before reinstalling."
            }
            Some("available") => "Run coflow update apply to install the Skill.",
            _ => continue,
        };
        if !steps.iter().any(|s| s == hint) {
            steps.push(hint.to_owned());
        }
    }
    Ok(
        json!({"current":VERSION,"latest":latest,"status":outcome,"managed":original.is_some(),
        "update_available":outcome=="available" || skill["update_available"] == true,
        "cli_update_available":outcome=="available", "auto_update":enabled(),"failed":failed,"skill":skill,
        "release_url":format!("https://github.com/Vic020/CoFlow/releases/tag/v{latest}"),
        "server_compatibility":"unknown","next_steps":steps}),
    )
}

fn execute(
    source: &impl Source,
    home: &Path,
    exe: &Path,
    name: &str,
    requested: Option<&Path>,
) -> Result<Value> {
    let sync = name == "update sync";
    if !home.is_absolute() {
        return Err(failure(
            "An absolute home directory is required for updates.",
        ));
    }
    let dir = home.join(".config/coflow/cli");
    let key = requested.map(|p| skill_key(home, p)).transpose()?;
    if name == "update check" {
        let keys = key.map(|k| vec![k.to_owned()]).unwrap_or_else(|| {
            let mut state = State::read(&dir);
            state.discover(home);
            state.registered
        });
        return compare(source, home, exe, &keys, false);
    }
    let Some(_guard) = Lock::acquire(&dir)? else {
        return Ok(json!({"status":"busy"}));
    };
    let mut state = State::read(&dir);
    let mut new_skill = false;
    if let Some(key) = key {
        if !state.registered.iter().any(|v| v == key) {
            skill_update::inspect(&home.join(key))?;
            state.registered.push(key.to_owned());
            new_skill = true;
        }
    }
    if sync && !new_skill && state.fresh() {
        return Ok(json!({"status":"cached","checked_at":state.checked,"last":state.last}));
    }
    if key.is_none() {
        state.discover(home);
    }
    let requested_only = key.map(|k| [k.to_owned()]);
    let keys = if sync {
        &state.registered[..]
    } else {
        requested_only
            .as_ref()
            .map_or(&state.registered[..], |a| &a[..])
    };
    let result = compare(source, home, exe, keys, true);
    state.checked = now();
    state.last = match &result {
        Ok(summary) => summary.clone(),
        Err(err) => {
            json!({"status":"unavailable","failed":true,"message":err.message,"next_steps":err.steps})
        }
    };
    settings::write(&dir.join(CACHE), &json!(state).to_string(), false)?;
    if sync {
        Ok(state.last)
    } else {
        result
    }
}

fn notice(summary: &Value) -> Option<&'static str> {
    if summary["failed"] == true {
        return Some("CoFlow could not finish the daily update. Run coflow update apply to retry.");
    }
    let any = |status: &str| {
        summary["skill"]["installations"]
            .as_array()
            .is_some_and(|items| items.iter().any(|v| v["status"] == status))
    };
    if any("available") {
        return Some("A CoFlow Skill update is available. Run coflow update apply.");
    }
    if any("updated") && summary["status"] == "updated" {
        return Some("CoFlow CLI and Skill updated. Reload the Skill in your agent.");
    }
    if any("updated") {
        return Some("CoFlow Skill updated. Reload it in your agent.");
    }
    if summary["status"] == "updated" {
        return Some("CoFlow CLI updated. Run coflow --version for the installed version.");
    }
    if summary["status"] == "available" {
        return Some(
            "A CLI update is available. Run coflow update check for installation details.",
        );
    }
    if any("preserved") {
        return Some("CoFlow kept a missing or modified Skill unchanged. Run coflow update check for details.");
    }
    None
}

pub fn run(name: &str, requested: Option<&str>, machine: bool) -> Result<()> {
    let result = if name == "update sync" && !enabled() {
        json!({"status":"disabled","auto_update":false})
    } else {
        execute(
            &Github(client::agent(10)),
            &settings::home()?,
            &env::current_exe()?,
            name,
            requested.map(Path::new),
        )?
    };
    if name == "update sync"
        && env::var_os("COFLOW_UPDATE_WORKER").is_some()
        && notice(&result).is_some()
    {
        settings::write(&settings::dir()?.join("updates.notice"), "", false)?;
    }
    if machine {
        print(&result);
    } else if let Some(latest) = result["latest"].as_str() {
        println!(
            "CLI {VERSION} · latest {latest} · {}",
            result["status"].as_str().unwrap_or_default()
        );
        let skill = &result["skill"];
        println!(
            "Skill · latest {}",
            skill["latest"].as_str().unwrap_or("unknown")
        );
        if let Some(items) = skill["installations"].as_array() {
            if items.is_empty() {
                println!("No registered Skill. Use coflow update sync --skill-dir DIRECTORY to register one.");
            }
            for item in items {
                println!(
                    "  ~/{} · {} · {}",
                    item["location"].as_str().unwrap_or_default(),
                    item["current"].as_str().unwrap_or("—"),
                    item["status"].as_str().unwrap_or_default()
                );
            }
        }
        if let Some(steps) = result["next_steps"].as_array() {
            for step in steps {
                eprintln!("{}", step.as_str().unwrap_or_default());
            }
        }
        println!("https://github.com/Vic020/CoFlow/releases/tag/v{latest}");
    } else {
        println!(
            "{}",
            match result["status"].as_str() {
                Some("disabled") => "Automatic updates are disabled (COFLOW_AUTO_UPDATE=0).",
                Some("cached") =>
                    "Already checked today. Use coflow update check to compare versions now.",
                Some("busy") => "Another update is in progress.",
                _ => "Could not check for updates. Run coflow update check to retry.",
            }
        );
    }
    if name == "update apply" && result["failed"] == true {
        return Err(failure(
            "One or more updates failed. See the individual results.",
        ));
    }
    Ok(())
}

// Business results and exit codes never depend on GitHub or an installer.
// The child receives neither credentials nor the project's working directory.
pub fn automatic(quiet: bool) {
    if !enabled() {
        return;
    }
    let (Ok(exe), Ok(home), Ok(dir)) = (env::current_exe(), settings::home(), settings::dir())
    else {
        return;
    };
    let state = State::read(&dir);
    let pending = dir.join("updates.notice");
    if !quiet && settings::private(&pending, false).is_ok() && settings::remove(&pending).is_ok() {
        if let Some(message) = notice(&state.last) {
            eprintln!("{message}");
        }
    }
    if state.fresh() || (state.registered.is_empty() && fingerprint(&exe).is_none()) {
        return;
    }
    let _ = Command::new(exe)
        .args(["update", "sync", "--json"])
        .env_clear()
        .env("HOME", home)
        .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
        .env("COFLOW_UPDATE_WORKER", "1")
        .current_dir("/")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

#[cfg(test)]
mod tests;
