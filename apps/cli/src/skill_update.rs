//! A Skill is one versioned set. Never merge a downloaded set into a user's directory.
use crate::{client::stable, Failure, Result};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::{self, Read, Write},
    path::Path,
};

pub const BUNDLED: &str = include_str!("../../../skills/coflow/manifest.json");
const PATHS: [&str; 8] = [
    "SKILL.md",
    "references/calendar.md",
    "references/cli-commands.md",
    "references/cli.md",
    "references/context.md",
    "references/installation.md",
    "references/reporting.md",
    "references/todos.md",
];
// v0.8.2:skills/coflow, before manifests. SHA-256 of each lowercase hex digest
// followed by LF, in PATHS order. No version-only trust for legacy installs.
const LEGACY: &str = "60d10f59c2d8f2877708ac9b22c479a893579b2b889c3b69601c55144419b8b7";
const MAX_DOCUMENT: usize = 1024 * 1024;
type Documents = BTreeMap<String, Vec<u8>>;

#[derive(serde::Deserialize, serde::Serialize, Debug, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Manifest {
    pub version: String,
    pub files: BTreeMap<String, String>,
}

fn invalid() -> Failure {
    Failure::new(
        "SKILL_UPDATE_FAILED",
        "Invalid or incomplete CoFlow Skill bundle.",
    )
}

fn local(_: io::Error) -> Failure {
    Failure::new(
        "SKILL_UPDATE_FAILED",
        "Could not access the local CoFlow Skill.",
    )
}

fn modified() -> Failure {
    Failure::new(
        "SKILL_UPDATE_FAILED",
        "Unrecognized or customized CoFlow Skill. Automatic replacement skipped.",
    )
}

pub fn validate(manifest: &Manifest) -> Result<()> {
    if stable(&manifest.version).is_none()
        || !manifest.files.keys().map(String::as_str).eq(PATHS)
        || manifest.files.values().any(|hash| {
            hash.len() != 64 || !hash.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
        })
    {
        return Err(invalid());
    }
    Ok(())
}

fn fingerprint(files: &Documents) -> Result<Manifest> {
    if !files.keys().map(String::as_str).eq(PATHS)
        || files.values().any(|doc| {
            doc.is_empty() || doc.len() > MAX_DOCUMENT || std::str::from_utf8(doc).is_err()
        })
    {
        return Err(invalid());
    }
    let mut lines = std::str::from_utf8(&files["SKILL.md"])
        .map_err(|_| invalid())?
        .lines();
    if lines.next() != Some("---") || lines.next() != Some("name: coflow") {
        return Err(invalid());
    }
    // Only recognize the published front matter, never version examples in the body.
    let description = lines.next().ok_or_else(invalid)?;
    if !description.starts_with("description: ") || lines.next() != Some("metadata:") {
        return Err(invalid());
    }
    let version = lines
        .next()
        .and_then(|line| line.strip_prefix("  version: \""))
        .and_then(|value| value.strip_suffix('"'))
        .ok_or_else(invalid)?;
    if lines.next() != Some("---") || stable(version).is_none() {
        return Err(invalid());
    }
    Ok(Manifest {
        version: version.to_owned(),
        files: files
            .iter()
            .map(|(path, bytes)| (path.clone(), format!("{:x}", Sha256::digest(bytes))))
            .collect(),
    })
}

fn read_file(path: &Path, limit: usize) -> Result<Vec<u8>> {
    let meta = fs::symlink_metadata(path).map_err(local)?;
    if !meta.is_file() || meta.len() > limit as u64 {
        return Err(modified());
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(local)?
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(local)?;
    if bytes.len() > limit {
        return Err(modified());
    }
    Ok(bytes)
}

fn snapshot(dir: &Path) -> Result<Manifest> {
    if !dir.is_absolute()
        || dir
            .ancestors()
            .any(|p| !fs::symlink_metadata(p).is_ok_and(|m| m.is_dir()))
    {
        return Err(modified());
    }
    let mut docs = Documents::new();
    let mut registered = None;
    for prefix in ["", "references/"] {
        let folder = dir.join(prefix.trim_end_matches('/'));
        if !fs::symlink_metadata(&folder).map_err(local)?.is_dir() {
            return Err(modified());
        }
        for entry in fs::read_dir(folder).map_err(local)? {
            let entry = entry.map_err(local)?;
            let name = entry.file_name().into_string().map_err(|_| modified())?;
            let path = format!("{prefix}{name}");
            match path.as_str() {
                "references" => continue,
                "manifest.json" => {
                    let raw = read_file(&entry.path(), 8192)?;
                    registered =
                        Some(serde_json::from_slice::<Manifest>(&raw).map_err(|_| modified())?);
                }
                key if PATHS.contains(&key) => {
                    docs.insert(path, read_file(&entry.path(), MAX_DOCUMENT)?);
                }
                _ => return Err(modified()),
            }
        }
    }
    let actual = fingerprint(&docs).map_err(|_| modified())?;
    let bundled: Manifest = serde_json::from_str(BUNDLED).map_err(|_| invalid())?;
    let recognized = if actual.version == bundled.version {
        actual == bundled
    } else if actual.version == "1.7.0" {
        let mut hash = Sha256::new();
        for digest in actual.files.values() {
            hash.update(digest);
            hash.update(b"\n");
        }
        format!("{:x}", hash.finalize()) == LEGACY
    } else {
        // Older releases never shipped a manifest, even if one was added locally.
        stable(&actual.version) >= Some([1, 8, 0]) && registered.is_some()
    };
    if !recognized || registered.is_some_and(|saved| saved != actual) {
        return Err(modified());
    }
    Ok(actual)
}

pub fn inspect(dir: &Path) -> Result<String> {
    Ok(snapshot(dir)?.version)
}

fn write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut options = fs::OpenOptions::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.write(true).create_new(true).open(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

fn discard_bundle(dir: &Path) {
    // Never recursively delete a moved user directory or descend through a link.
    if !fs::symlink_metadata(dir).is_ok_and(|m| m.is_dir())
        || !fs::symlink_metadata(dir.join("references")).is_ok_and(|m| m.is_dir())
    {
        return;
    }
    for name in PATHS.into_iter().chain(["manifest.json"]) {
        let _ = fs::remove_file(dir.join(name));
    }
    let _ = fs::remove_dir(dir.join("references"));
    let _ = fs::remove_dir(dir);
}

fn swap(dir: &Path, stage: &Path, previous: &Manifest) -> Result<()> {
    let backup = stage.join("previous");
    fs::rename(dir, &backup).map_err(local)?;
    // Recheck the actual directory moved aside, including any changes during staging.
    let result = snapshot(&backup).and_then(|current| {
        if current != *previous {
            return Err(modified());
        }
        fs::rename(stage.join("next"), dir).map_err(local)
    });
    if result.is_err() {
        fs::rename(&backup, dir).map_err(|_| {
            Failure::new(
                "SKILL_UPDATE_FAILED",
                format!(
                    "Could not restore the previous Skill. Recover it from {}.",
                    backup.display()
                ),
            )
        })?;
    } else {
        discard_bundle(&backup);
    }
    result
}

pub fn install(dir: &Path, manifest: &Manifest, files: &Documents) -> Result<()> {
    validate(manifest)?;
    if fingerprint(files)? != *manifest {
        return Err(invalid());
    }
    let previous = snapshot(dir)?;
    if stable(&manifest.version) <= stable(&previous.version) {
        return Err(Failure::new(
            "SKILL_UPDATE_FAILED",
            "Only a newer Skill can be installed.",
        ));
    }
    let mut builder = tempfile::Builder::new();
    let mut folder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
        builder.permissions(fs::Permissions::from_mode(0o700));
        folder.mode(0o700);
    }
    let stage = builder
        .prefix(".coflow-update-")
        .tempdir_in(dir.parent().ok_or_else(invalid)?)
        .map_err(local)?;
    let next = stage.path().join("next");
    folder.create(&next).map_err(local)?;
    folder.create(next.join("references")).map_err(local)?;
    for (name, bytes) in files {
        write(&next.join(name), bytes).map_err(local)?;
    }
    let data = serde_json::to_vec_pretty(manifest).map_err(|_| invalid())?;
    write(&next.join("manifest.json"), &data).map_err(local)?;
    if snapshot(&next)? != *manifest || snapshot(dir)? != previous {
        return Err(modified());
    }
    // Disarm recursive cleanup before moving the existing directory into staging.
    let stage = stage.into_path();
    let result = swap(dir, &stage, &previous);
    if result.is_err() {
        discard_bundle(&next);
    }
    let _ = fs::remove_dir(stage);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn fixture() -> (tempfile::TempDir, PathBuf, Manifest, Documents) {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().canonicalize().unwrap().join("skills/coflow");
        fs::create_dir_all(dir.join("references")).unwrap();
        let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../skills/coflow");
        let bundled: Manifest = serde_json::from_str(BUNDLED).unwrap();
        let mut docs = Documents::new();
        for path in PATHS {
            let data = fs::read(source.join(path)).unwrap();
            fs::write(dir.join(path), &data).unwrap();
            docs.insert(path.to_owned(), data);
        }
        assert_eq!(snapshot(&dir).unwrap(), bundled);
        let [major, minor, patch] = stable(&bundled.version).unwrap();
        let version = format!("{major}.{minor}.{}", patch + 1);
        let entry =
            std::str::from_utf8(&docs["SKILL.md"])
                .unwrap()
                .replacen(&bundled.version, &version, 1);
        docs.insert("SKILL.md".into(), entry.into_bytes());
        docs.insert("references/cli.md".into(), b"Updated CLI guide".to_vec());
        (root, dir, fingerprint(&docs).unwrap(), docs)
    }

    #[test]
    fn installs_the_whole_set_privately_and_refuses_replacements() {
        let (_root, dir, next, docs) = fixture();
        install(&dir, &next, &docs).unwrap();
        assert_eq!(inspect(&dir).unwrap(), next.version);
        assert_eq!(
            fs::read(dir.join("references/cli.md")).unwrap(),
            b"Updated CLI guide"
        );
        assert!(dir.join("manifest.json").is_file());
        assert!(install(&dir, &next, &docs).is_err());
        let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../skills/coflow");
        let old = PATHS
            .into_iter()
            .map(|path| (path.to_owned(), fs::read(source.join(path)).unwrap()))
            .collect();
        assert!(install(&dir, &fingerprint(&old).unwrap(), &old).is_err());
        assert_eq!(snapshot(&dir).unwrap(), next);
        assert_eq!(fs::read_dir(dir.parent().unwrap()).unwrap().count(), 1);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            for name in [
                "",
                "references",
                "manifest.json",
                "SKILL.md",
                "references/cli.md",
            ] {
                assert_eq!(
                    fs::metadata(dir.join(name)).unwrap().permissions().mode() & 0o077,
                    0
                );
            }
        }
    }

    #[test]
    fn rejects_invalid_versions_hashes_paths_and_mixed_documents() {
        let (_root, dir, mut next, mut docs) = fixture();
        let before = snapshot(&dir).unwrap();
        for version in ["01.2.3", "1.2", "v2.0.0", "1.2.3-beta", "1.2.3.4"] {
            next.version = version.into();
            assert!(validate(&next).is_err());
        }
        next.version = "99.0.0".into();
        assert!(install(&dir, &next, &docs).is_err());
        next = fingerprint(&docs).unwrap();
        docs.insert("references/cli.md".into(), b"Corrupt".to_vec());
        assert!(install(&dir, &next, &docs).is_err());
        next.files.insert("SKILL.md".into(), "A".repeat(64));
        assert!(validate(&next).is_err());
        next.files.remove("SKILL.md");
        next.files.insert("../SKILL.md".into(), "0".repeat(64));
        assert!(validate(&next).is_err());
        assert_eq!(snapshot(&dir).unwrap(), before);
    }

    #[test]
    fn leaves_custom_files_and_modified_copies_untouched() {
        let (_root, dir, next, docs) = fixture();
        let extra = dir.join("references/local.md");
        fs::write(&extra, "My notes").unwrap();
        assert!(install(&dir, &next, &docs).is_err());
        assert_eq!(fs::read_to_string(&extra).unwrap(), "My notes");
        fs::remove_file(extra).unwrap();
        let path = dir.join("references/calendar.md");
        fs::write(&path, "My changes").unwrap();
        assert!(install(&dir, &next, &docs).is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), "My changes");
    }

    #[test]
    fn rejects_unknown_copies_and_mismatched_registration() {
        let (_root, dir, next, docs) = fixture();
        let saved = dir.join("manifest.json");
        fs::write(&saved, serde_json::to_vec(&next).unwrap()).unwrap();
        assert!(inspect(&dir).is_err());
        fs::remove_file(&saved).unwrap();
        install(&dir, &next, &docs).unwrap();
        fs::remove_file(&saved).unwrap();
        assert!(inspect(&dir).is_err());
        fs::write(saved, serde_json::to_vec(&next).unwrap()).unwrap();
        fs::write(dir.join("references/reporting.md"), "Edited").unwrap();
        assert!(inspect(&dir).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_even_when_content_matches() {
        use std::os::unix::fs::symlink;
        let (root, dir, next, docs) = fixture();
        let outside = root.path().join("shared");
        fs::rename(dir.join("references"), &outside).unwrap();
        symlink(&outside, dir.join("references")).unwrap();
        assert!(install(&dir, &next, &docs).is_err());
        assert!(outside.join("cli.md").is_file());
    }

    #[test]
    fn restores_original_directory_if_publish_fails_or_content_changes() {
        let (root, dir, _, _) = fixture();
        let before = snapshot(&dir).unwrap();
        let stage = root.path().canonicalize().unwrap();
        assert!(swap(&dir, &stage, &before).is_err()); // missing next directory
        assert_eq!(snapshot(&dir).unwrap(), before);
        fs::create_dir(stage.join("next")).unwrap();
        fs::write(dir.join("notes"), "Concurrent edit").unwrap();
        assert!(swap(&dir, &stage, &before).is_err());
        assert_eq!(
            fs::read_to_string(dir.join("notes")).unwrap(),
            "Concurrent edit"
        );
    }
}
