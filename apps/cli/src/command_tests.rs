use super::*;

#[test]
fn every_command_enforces_declared_flags() {
    let registry: BTreeMap<String, Value> =
        serde_json::from_str(include_str!("../commands.json")).unwrap();
    for (name, raw) in registry {
        let command: Command = serde_json::from_value(raw.clone()).unwrap();
        let required = raw
            .get("required")
            .unwrap_or(&raw["flags"])
            .as_array()
            .unwrap();
        let flags = command.flags(&name);
        let mut args: Vec<_> = flags.iter().map(|flag| format!("{flag}=test")).collect();
        parse_flags(&name, &command, &args).expect(&name);
        for (i, flag) in flags.iter().enumerate() {
            let mut reduced = args.clone();
            reduced.remove(i);
            let result = parse_flags(&name, &command, &reduced);
            if required.iter().any(|item| item == *flag) {
                assert_eq!(result.unwrap_err().code, "MISSING_FLAG", "{name} {flag}");
            } else {
                result.unwrap_or_else(|error| panic!("{name} without {flag}: {error:?}"));
            }
        }
        args.push("--unknown-flag=test".into());
        assert_eq!(
            parse_flags(&name, &command, &args).unwrap_err().code,
            "INVALID_FLAG",
            "{name}"
        );
        assert_eq!(json!(command.scopes), raw["scopes"], "{name}");
        assert_eq!(
            json!(command.requires),
            raw.get("requires").cloned().unwrap_or_else(|| json!([])),
            "{name}"
        );
        assert_eq!(command.browser, raw["browser"] == true, "{name}");
        assert_eq!(command.direct, raw["direct"] == true, "{name}");
        if command.browser {
            assert!(
                command.details().contains("--prepare") || command.details().contains("--submit"),
                "{name}"
            );
        }
    }
}

#[test]
fn registry_rejects_missing_contract_or_misspelled_review_flags() {
    let raw = json!({"usage":"coflow test","description":"test","flags":["--id"],"effect":"write","scopes":[],"browser":true});
    for field in ["flags", "scopes", "effect"] {
        let mut invalid = raw.clone();
        invalid.as_object_mut().unwrap().remove(field);
        assert!(
            serde_json::from_value::<Command>(invalid).is_err(),
            "{field}"
        );
    }
    let mut invalid = raw;
    invalid.as_object_mut().unwrap().remove("browser");
    invalid["brower"] = json!(true);
    assert!(serde_json::from_value::<Command>(invalid).is_err());
}
