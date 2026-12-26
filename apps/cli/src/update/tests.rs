use super::*;
use std::cell::Cell;

#[derive(Default)]
struct Fixture {
    files: BTreeMap<String, Vec<u8>>,
    checks: Cell<usize>,
    offline: bool,
}

impl Source for Fixture {
    fn latest(&self) -> Result<(String, &'static str)> {
        self.checks.set(self.checks.get() + 1);
        if self.offline {
            return Err(failure("Offline"));
        }
        Ok((VERSION.to_owned(), "current"))
    }

    fn file(&self, tag: &str, name: &str) -> Result<Vec<u8>> {
        assert_eq!(tag, VERSION);
        self.files
            .get(name)
            .cloned()
            .ok_or_else(|| failure("Missing release file"))
    }
}

fn setup(home: &Path) -> (Fixture, PathBuf, String) {
    let dir = home.join(SKILLS[0]);
    fs::create_dir_all(dir.join("references")).unwrap();
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../skills/coflow");
    let mut m: Manifest = serde_json::from_str(skill_update::BUNDLED).unwrap();
    let [major, minor, patch] = client::stable(&m.version).unwrap();
    let next = format!("{major}.{minor}.{}", patch + 1);
    let mut mock = Fixture::default();
    for (path, digest) in &mut m.files {
        let file = fs::read_to_string(source.join(path)).unwrap();
        fs::write(dir.join(path), &file).unwrap();
        let new = file.replacen(&m.version, &next, 1);
        *digest = settings::hash(&new);
        mock.files.insert(path.clone(), new.into_bytes());
    }
    m.version = next.clone();
    mock.files
        .insert("manifest.json".into(), serde_json::to_vec(&m).unwrap());
    (mock, dir, next)
}

#[test]
fn check_is_read_only_and_reports_skill_only_updates() {
    let tmp = tempfile::tempdir().unwrap();
    let home = tmp.path().canonicalize().unwrap();
    let (source, dir, next) = setup(&home);
    let result = execute(
        &source,
        &home,
        &home.join("coflow"),
        "update check",
        Some(&dir),
    )
    .unwrap();
    assert_eq!(result["update_available"], true);
    assert_eq!(result["cli_update_available"], false);
    assert_eq!(result["skill"]["latest"], next);
    assert!(notice(&result).unwrap().contains("Skill"));
    assert!(!home.join(".config").exists());
    assert_ne!(skill_update::inspect(&dir).unwrap(), next);
}

#[test]
fn sync_registers_updates_and_caches_apply_forces_a_fresh_check() {
    let tmp = tempfile::tempdir().unwrap();
    let home = tmp.path().canonicalize().unwrap();
    let (source, dir, next) = setup(&home);
    let exe = home.join("coflow");
    let first = execute(&source, &home, &exe, "update sync", Some(&dir)).unwrap();
    assert_eq!(first["skill"]["installations"][0]["status"], "updated");
    assert_eq!(skill_update::inspect(&dir).unwrap(), next);
    let again = execute(&source, &home, &exe, "update sync", None).unwrap();
    assert_eq!(again["status"], "cached");
    assert_eq!(source.checks.get(), 1);
    let manual = execute(&source, &home, &exe, "update apply", None).unwrap();
    assert_eq!(manual["skill"]["installations"][0]["status"], "current");
    assert_eq!(source.checks.get(), 2);
    assert!(!State {
        checked: now() - INTERVAL,
        ..State::default()
    }
    .fresh());
}

#[test]
fn failed_daily_check_keeps_registration_and_old_files_for_manual_retry() {
    let tmp = tempfile::tempdir().unwrap();
    let home = tmp.path().canonicalize().unwrap();
    let (mut source, dir, next) = setup(&home);
    let exe = home.join("coflow");
    let current = skill_update::inspect(&dir).unwrap();
    source.offline = true;
    let result = execute(&source, &home, &exe, "update sync", Some(&dir)).unwrap();
    assert_eq!(result["status"], "unavailable");
    source.offline = false;
    let original = source.files.remove("references/todos.md").unwrap();
    let partial = execute(&source, &home, &exe, "update apply", None).unwrap();
    assert_eq!(partial["failed"], true);
    assert_eq!(partial["skill"]["installations"][0]["status"], "failed");
    assert_eq!(skill_update::inspect(&dir).unwrap(), current);
    source.files.insert("references/todos.md".into(), original);
    execute(&source, &home, &exe, "update apply", None).unwrap();
    assert_eq!(skill_update::inspect(&dir).unwrap(), next);
}

#[test]
fn no_network_on_busy_or_unsupported_destination() {
    let tmp = tempfile::tempdir().unwrap();
    let home = tmp.path().canonicalize().unwrap();
    let exe = home.join("coflow");
    let source = Fixture::default();
    let _guard = Lock::acquire(&home.join(".config/coflow/cli"))
        .unwrap()
        .unwrap();
    let result = execute(&source, &home, &exe, "update apply", None).unwrap();
    assert_eq!(result["status"], "busy");
    let project = home.join("src/.agents/skills/coflow");
    assert!(execute(&source, &home, &exe, "update apply", Some(&project)).is_err());
    assert_eq!(source.checks.get(), 0);
}

#[test]
fn managed_cli_swap_protects_intervening_edits_and_manual_installs() {
    let tmp = tempfile::tempdir().unwrap();
    let exe = tmp.path().join("coflow");
    let stage = tempfile::tempdir_in(tmp.path()).unwrap();
    fs::write(&exe, "old").unwrap();
    assert_eq!(fingerprint(&exe), None);
    let old = checksum(&exe).unwrap();
    fs::write(tmp.path().join(MARKER), &old).unwrap();
    fs::write(stage.path().join("coflow"), "new").unwrap();
    fs::write(stage.path().join(MARKER), settings::hash("new")).unwrap();
    fs::write(&exe, "local replacement").unwrap();
    assert!(promote(&exe, stage.path(), &old).is_err());
    assert_eq!(fs::read_to_string(&exe).unwrap(), "local replacement");
    fs::write(&exe, "old").unwrap();
    promote(&exe, stage.path(), &old).unwrap();
    assert_eq!(fingerprint(&exe), Some(settings::hash("new")));
}

#[test]
fn default_discovery_only_enrolls_known_intact_user_bundles() {
    let tmp = tempfile::tempdir().unwrap();
    let home = tmp.path().canonicalize().unwrap();
    let (source, dir, next) = setup(&home);
    let exe = home.join("coflow");
    let custom = home.join(SKILLS[1]);
    fs::create_dir_all(custom.join("references")).unwrap();
    let m: Manifest = serde_json::from_str(skill_update::BUNDLED).unwrap();
    for file in m.files.keys() {
        fs::copy(dir.join(file), custom.join(file)).unwrap();
    }
    fs::write(custom.join("SKILL.md"), "private edits").unwrap();
    let check = execute(&source, &home, &exe, "update check", None).unwrap();
    assert_eq!(check["skill"]["installations"].as_array().unwrap().len(), 1);
    assert!(!home.join(".config").exists());
    execute(&source, &home, &exe, "update sync", None).unwrap();
    assert_eq!(skill_update::inspect(&dir).unwrap(), next);
    assert_eq!(
        fs::read_to_string(custom.join("SKILL.md")).unwrap(),
        "private edits"
    );
    assert_eq!(
        State::read(&home.join(".config/coflow/cli")).registered,
        [SKILLS[0]]
    );
}
