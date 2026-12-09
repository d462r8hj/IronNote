use chrono::Utc;
use ironnote_core::csv::*;
use ironnote_core::store::*;
use ironnote_core::sync::*;
use ironnote_core::*;

fn set(kind: SetKind, weight: Option<f64>, reps: Option<f64>, done: bool) -> SetEntry {
    SetEntry { id: uid(), kind, weight, reps, distance: None, seconds: None, rpe: None, done }
}

fn workout(id: &str, started: i64, sets: Vec<SetEntry>) -> Workout {
    Workout {
        id: id.into(),
        name: "Push".into(),
        started_at: started,
        finished_at: Some(started + 3_600_000),
        note: None,
        template_id: None,
        exercises: vec![WorkoutExercise {
            id: uid(),
            exercise_id: "ex-bench-press-barbell".into(),
            note: None,
            rest_seconds: 120,
            superset_id: None,
            sets,
        }],
        updated_at: started,
        deleted: false,
    }
}

#[test]
fn library_matches_prototype_ids() {
    let lib = built_in_exercises();
    assert_eq!(lib.len(), 80);
    let ids: Vec<&str> = lib.iter().map(|e| e.id.as_str()).collect();
    for id in ["ex-bench-press-barbell", "ex-pull-up", "ex-bench-press-close-grip-barbell", "ex-calf-raise-machine"] {
        assert!(ids.contains(&id), "{id} missing");
    }
    // every exercise used by the starter templates exists
    let db = empty_db();
    for t in &db.templates {
        for e in &t.exercises {
            assert!(ids.contains(&e.exercise_id.as_str()), "{} missing", e.exercise_id);
        }
    }
}

#[test]
fn slug_like_prototype() {
    assert_eq!(slug("Bench Press - Close Grip (Barbell)"), "bench-press-close-grip-barbell");
    assert_eq!(slug("  Über Curl!! "), "ber-curl");
    assert_eq!(slug("1700000000000|Push Day"), "1700000000000-push-day");
}

#[test]
fn reads_prototype_json_and_writes_same_shape() {
    // Shape as the web prototype wrote it (numbers as doubles, optional fields absent).
    let text = r#"{
 "format": "ironnote", "version": 1, "deviceId": "dev-a",
 "exercises": [{"id": "ex-custom-thing", "name": "Custom Thing", "bodyPart": "Other", "category": "Reps Only", "custom": true, "updatedAt": 5}],
 "workouts": [{"id": "w1", "name": "Push", "startedAt": 1700000000000, "finishedAt": 1700003600000.0, "updatedAt": 1700003600000,
   "exercises": [{"id": "we1", "exerciseId": "ex-bench-press-barbell", "restSeconds": 120,
     "sets": [{"id": "s1", "kind": "warmup", "weight": 40, "reps": 10, "done": true},
              {"id": "s2", "kind": "normal", "weight": 82.5, "reps": 5, "rpe": 8, "done": true}]}]}],
 "templates": [], "folders": [], "measurements": [{"id": "m1", "key": "weight", "value": 81.2, "at": 1700000000000, "updatedAt": 1}],
 "settings": {"profileName": "Lifter", "weightUnit": "kg", "distanceUnit": "km", "sizeUnit": "cm", "weekStart": 1, "theme": "dark",
   "defaultRest": 120, "weeklyGoal": 3, "previousFrom": "any",
   "sync": {"folderEnabled": false, "writeCsv": true, "serverEnabled": false, "serverUrl": "", "serverToken": ""}},
 "settingsUpdatedAt": 0
}"#;
    let db = from_json(text).unwrap();
    assert_eq!(db.device_id, "dev-a");
    assert_eq!(db.exercises.len(), 81, "built-ins are added");
    let w = &db.workouts[0];
    assert_eq!(w.finished_at, Some(1_700_003_600_000));
    assert_eq!(w.exercises[0].sets[0].kind, SetKind::Warmup);
    assert_eq!(w.exercises[0].sets[1].weight, Some(82.5));

    let out: serde_json::Value = serde_json::from_str(&to_json(&db)).unwrap();
    let s = &out["workouts"][0]["exercises"][0]["sets"][1];
    assert_eq!(s["kind"], "normal");
    assert!(s.get("distance").is_none(), "absent optionals stay absent");
    assert!(out["workouts"][0].get("deleted").is_none());
    assert_eq!(out["workouts"][0]["startedAt"], 1_700_000_000_000i64);
    assert_eq!(out["exercises"][0]["custom"], true);
    assert_eq!(out["settings"]["sync"]["writeCsv"], true);
    assert_eq!(out["format"], "ironnote");
}

#[test]
fn merge_newest_wins_and_deletions_travel() {
    let mut a = empty_db();
    let mut b = a.clone();
    b.device_id = "other".into();
    a.workouts.push(workout("w1", 1000, vec![set(SetKind::Normal, Some(100.0), Some(5.0), true)]));
    let mut w1b = a.workouts[0].clone();
    w1b.name = "Renamed".into();
    w1b.updated_at = 2000;
    b.workouts.push(w1b);
    b.workouts.push(workout("w2", 5000, vec![]));
    let mut gone = workout("w3", 7000, vec![]);
    a.workouts.push(gone.clone());
    gone.deleted = true;
    gone.updated_at = 9000;
    b.workouts.push(gone);
    b.settings.profile_name = "Sam".into();
    b.settings.sync.folder_path = Some("/elsewhere".into());
    b.settings_updated_at = 10;
    a.settings.sync.folder_path = Some("/mine".into());

    let m = merge_db(&a, &b);
    assert_eq!(m.device_id, a.device_id);
    assert_eq!(m.workouts.len(), 3);
    assert_eq!(m.workouts.iter().find(|w| w.id == "w1").unwrap().name, "Renamed");
    assert!(m.workouts.iter().find(|w| w.id == "w3").unwrap().deleted);
    assert_eq!(m.settings.profile_name, "Sam");
    assert_eq!(m.settings.sync.folder_path.as_deref(), Some("/mine"), "sync settings stay local");
    // merging is idempotent and symmetric in content
    assert_eq!(merge_db(&m, &b).workouts, m.workouts);
}

#[test]
fn training_maths() {
    assert_eq!(e1rm(Some(100.0), Some(1.0)), 100.0);
    assert!((e1rm(Some(100.0), Some(5.0)) - 116.666).abs() < 0.01);
    assert_eq!(e1rm(None, Some(5.0)), 0.0);
    let w = workout(
        "w",
        0,
        vec![
            set(SetKind::Warmup, Some(40.0), Some(10.0), true),
            set(SetKind::Normal, Some(100.0), Some(5.0), true),
            set(SetKind::Normal, Some(100.0), Some(5.0), false),
        ],
    );
    assert_eq!(ironnote_core::store::workout_volume(&w), 500.0);

    let mut db = empty_db();
    db.workouts.push(workout("old", 1000, vec![set(SetKind::Normal, Some(100.0), Some(5.0), true)]));
    let new = workout("new", 100_000_000, vec![set(SetKind::Normal, Some(105.0), Some(5.0), true)]);
    db.workouts.push(new.clone());
    assert_eq!(count_prs(&db, &new), 2);
    assert_eq!(previous_sets(&db, "ex-bench-press-barbell", 100_000_000)[0].weight, Some(100.0));
    assert_eq!(exercise_history(&db, "ex-bench-press-barbell").len(), 2);
}

#[test]
fn workouts_csv_matches_sync_md() {
    let mut db = empty_db();
    let mut w = workout(
        "w1",
        1_700_000_000_000,
        vec![
            set(SetKind::Warmup, Some(40.0), Some(10.0), true),
            set(SetKind::Normal, Some(82.5), Some(5.0), true),
            set(SetKind::Drop, Some(60.0), Some(8.0), true),
            set(SetKind::Normal, Some(90.0), Some(3.0), false),
        ],
    );
    w.note = Some("felt good, \"easy\"".into());
    db.workouts.push(w);
    let mut open = workout("w2", 1_800_000_000_000, vec![set(SetKind::Normal, Some(1.0), Some(1.0), true)]);
    open.finished_at = None;
    db.workouts.push(open);

    let text = workouts_csv(&db, &Utc);
    let lines: Vec<&str> = text.lines().collect();
    assert_eq!(
        lines[0],
        "Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Weight Unit,Reps,Distance,Seconds,Notes,Workout Notes,RPE,Set Type,Workout Id"
    );
    assert_eq!(lines.len(), 4, "header + 3 done sets of the finished workout");
    assert_eq!(
        lines[1],
        "2023-11-14 22:13:20,Push,3600s,Bench Press (Barbell),W,40,kg,10,,,,\"felt good, \"\"easy\"\"\",,warmup,w1"
    );
    assert!(lines[2].contains(",1,82.5,kg,5,"));
    assert!(lines[3].contains(",D,60,kg,8,") && lines[3].ends_with(",drop,w1"));
    assert!(text.ends_with('\n'));

    db.measurements.push(Measurement {
        id: "m".into(),
        key: "bodyfat".into(),
        value: 15.5,
        at: 1_700_000_000_000,
        updated_at: 1,
        deleted: false,
    });
    assert_eq!(measurements_csv(&db, &Utc), "Date,Measurement,Value,Unit\n2023-11-14 22:13:20,bodyfat,15.5,%\n");
    let ex = exercises_csv(&db);
    assert!(ex.starts_with("Id,Name,Body Part,Category,Custom\n"));
    assert!(ex.contains("\nex-bench-press-barbell,Bench Press (Barbell),Chest,Barbell,no\n"));
}

#[test]
fn csv_parser_handles_quotes_semicolons_and_bom() {
    let rows = parse_csv("\u{feff}a;b;c\r\n\"x;1\";\"he said \"\"hi\"\"\";3\r\n\r\n;;\n4;5;6");
    assert_eq!(rows, vec![vec!["a", "b", "c"], vec!["x;1", "he said \"hi\"", "3"], vec!["4", "5", "6"]]);
}

const STRONG_EXPORT: &str = "Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE
2024-03-01 18:00:00,Push Day,1h 5m,Bench Press (Barbell),W,40,10,0,0,,Good session,
2024-03-01 18:00:00,Push Day,1h 5m,Bench Press (Barbell),1,80,5,0,0,,Good session,8
2024-03-01 18:00:00,Push Day,1h 5m,Cable Lateral Raise,1,\"7,5\",12,0,0,slow,Good session,
2024-03-03 09:30:00,Run,30m,Running (Outdoor),1,0,0,5.2,1800,,,
bad-date,X,,Squat,1,1,1,,,,,
";

#[test]
fn import_strong_style_export() {
    let db = empty_db();
    let r = import_workouts_csv(STRONG_EXPORT, &db, false, &Utc, 42).unwrap();
    assert_eq!(r.skipped, 1);
    assert_eq!(r.workouts.len(), 2);
    let push = &r.workouts[0];
    assert_eq!(push.id, "imp-1709316000000-push-day");
    assert_eq!(push.finished_at.unwrap() - push.started_at, 3_900_000);
    assert_eq!(push.note.as_deref(), Some("Good session"));
    assert_eq!(push.exercises.len(), 2);
    assert_eq!(push.exercises[0].exercise_id, "ex-bench-press-barbell", "existing exercise matched by name");
    assert_eq!(push.exercises[0].sets[0].kind, SetKind::Warmup);
    assert_eq!(push.exercises[0].sets[1].rpe, Some(8.0));
    assert_eq!(push.exercises[1].sets[0].weight, Some(7.5), "decimal comma");
    assert_eq!(push.exercises[1].note.as_deref(), Some("slow"));
    let run = &r.workouts[1].exercises[0].sets[0];
    assert_eq!((run.weight, run.distance, run.seconds), (None, Some(5.2), Some(1800.0)));
    let names: Vec<&str> = r.exercises.iter().map(|e| e.name.as_str()).collect();
    assert_eq!(names, ["Cable Lateral Raise", "Running (Outdoor)"]);
    assert_eq!(r.exercises[0].category, "Machine/Other");
    assert_eq!(r.exercises[1].category, "Cardio");

    let lb = import_workouts_csv(STRONG_EXPORT, &db, true, &Utc, 42).unwrap();
    assert_eq!(lb.workouts[0].exercises[0].sets[1].weight, Some(36.29));

    assert!(import_workouts_csv("foo,bar\n1,2\n", &db, false, &Utc, 0).is_err());
}

#[test]
fn sync_folder_writes_files_and_merges_other_device() {
    let dir = tempfile::tempdir().unwrap();
    let mut a = empty_db();
    a.settings.sync.folder_path = Some("/secret/local/path".into());
    a.workouts.push(workout("wa", 1_700_000_000_000, vec![set(SetKind::Normal, Some(100.0), Some(5.0), true)]));
    let a = sync_folder(&a, dir.path(), true, &Utc).unwrap();
    for f in [JSON_FILE, WORKOUTS_FILE, MEASUREMENTS_FILE, EXERCISES_FILE] {
        assert!(dir.path().join(f).is_file(), "{f} written");
    }
    let shared = std::fs::read_to_string(dir.path().join(JSON_FILE)).unwrap();
    assert!(!shared.contains("/secret/local/path"), "device-local sync settings are not shared");
    assert!(shared.starts_with("{\n \"format\": \"ironnote\""), "one-space indent like the prototype");

    // another device syncs its own workout into the same folder
    let mut b = empty_db();
    b.workouts.push(workout("wb", 1_700_100_000_000, vec![set(SetKind::Normal, Some(60.0), Some(8.0), true)]));
    let b = sync_folder(&b, dir.path(), true, &Utc).unwrap();
    assert_eq!(finished_workouts(&b).len(), 2);

    let a = sync_folder(&a, dir.path(), true, &Utc).unwrap();
    assert_eq!(finished_workouts(&a).len(), 2);
    assert_eq!(a.settings.sync.folder_path.as_deref(), Some("/secret/local/path"));
    let csv = std::fs::read_to_string(dir.path().join(WORKOUTS_FILE)).unwrap();
    assert_eq!(csv.lines().count(), 3);

    // an unreadable ironnote.json is replaced, a missing folder is an error
    std::fs::write(dir.path().join(JSON_FILE), "{ not json").unwrap();
    sync_folder(&a, dir.path(), false, &Utc).unwrap();
    assert!(from_json(&std::fs::read_to_string(dir.path().join(JSON_FILE)).unwrap()).is_ok());
    assert!(sync_folder(&a, &dir.path().join("missing"), true, &Utc).is_err());
}

#[test]
fn notebook_records_workout_and_syncs() {
    let home = tempfile::tempdir().unwrap();
    let folder = tempfile::tempdir().unwrap();
    let path = home.path().join("notebook.json");
    let nb = Notebook::open_at(&path).unwrap();
    assert_eq!(nb.templates().len(), 3);
    nb.set_sync_folder(Some(folder.path().to_string_lossy().into()), true).unwrap();

    let push = nb.templates().into_iter().find(|t| t.name == "Push").unwrap();
    let mut w = nb.start_workout(Some(push.id.clone())).unwrap();
    assert_eq!(nb.active_workout().unwrap().id, w.id);
    assert_eq!(nb.start_workout(None).unwrap().id, w.id, "only one running workout");
    assert!(nb.finish_workout(w.clone()).is_err(), "nothing ticked off yet");
    w.exercises[0].sets[0].weight = Some(80.0);
    w.exercises[0].sets[0].done = true;
    w.exercises[0].sets[1].weight = Some(80.0);
    w.exercises[0].sets[1].done = true;
    nb.save_workout(w.clone()).unwrap();
    let done = nb.finish_workout(w).unwrap();
    assert_eq!(done.exercises.len(), 1);
    assert_eq!(done.exercises[0].sets.len(), 2);
    assert!(nb.active_workout().is_none());
    assert_eq!(nb.workouts().len(), 1);
    nb.add_measurement("weight".into(), 80.5, 1_700_000_000_000).unwrap();
    assert!(nb.add_measurement("height".into(), 1.0, 0).is_err());

    // every change reached the sync folder in the documented format
    let csv = std::fs::read_to_string(folder.path().join(WORKOUTS_FILE)).unwrap();
    assert_eq!(csv.lines().count(), 3);
    assert!(csv.lines().nth(1).unwrap().contains(",Push,"));
    let m = std::fs::read_to_string(folder.path().join(MEASUREMENTS_FILE)).unwrap();
    assert!(m.contains(",weight,80.5,kg"));
    let shared = from_json(&std::fs::read_to_string(folder.path().join(JSON_FILE)).unwrap()).unwrap();
    assert_eq!(finished_workouts(&shared).len(), 1);
    assert_eq!(nb.settings().sync.last_error, None);
    assert!(nb.settings().sync.last_folder_sync.is_some());

    // reopening reads the same notebook; deletion leaves a marker
    let again = Notebook::open_at(&path).unwrap();
    assert_eq!(again.workouts().len(), 1);
    assert_eq!(again.device_id(), nb.device_id());
    again.delete_workout(done.id.clone()).unwrap();
    assert!(again.workouts().is_empty());
    let shared = from_json(&std::fs::read_to_string(folder.path().join(JSON_FILE)).unwrap()).unwrap();
    assert!(shared.workouts.iter().find(|w| w.id == done.id).unwrap().deleted);

    // import twice → no duplicates
    let r1 = again.import_csv(STRONG_EXPORT.into(), false).unwrap();
    let r2 = again.import_csv(STRONG_EXPORT.into(), false).unwrap();
    assert_eq!((r1.workouts_added, r2.workouts_added, r2.workouts_already_present), (2, 0, 2));
    assert_eq!(r1.exercises_added, 2);

    // a broken local file is reported, never overwritten
    std::fs::write(&path, "garbage").unwrap();
    assert!(matches!(Notebook::open_at(&path), Err(CoreError::Format { .. })));
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "garbage");
}
