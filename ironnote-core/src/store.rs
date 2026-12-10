//! Creating, normalising and merging notebooks, plus the training maths
//! (estimated 1RM, volume, previous sets, personal records).

use std::collections::{HashMap, HashSet};

use crate::model::*;

pub fn uid() -> String {
    uuid::Uuid::new_v4().to_string()
}

pub fn now_ms() -> Millis {
    chrono::Utc::now().timestamp_millis()
}

/// Lower-case, non-alphanumerics collapsed to `-` (same as the prototype).
pub fn slug(s: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in s.chars().flat_map(char::to_lowercase) {
        if c.is_ascii_alphanumeric() {
            if dash && !out.is_empty() {
                out.push('-');
            }
            dash = false;
            out.push(c);
        } else {
            dash = true;
        }
    }
    out
}

const LIBRARY: &str = include_str!("../data/exercises.tsv");

/// The built-in exercise library (ids `ex-<slug>`, `updatedAt` 0).
pub fn built_in_exercises() -> Vec<Exercise> {
    LIBRARY
        .lines()
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(|l| {
            let mut p = l.split('\t');
            let name = p.next().unwrap_or_default().to_string();
            let body_part = p.next().unwrap_or("Other").to_string();
            let category = p.next().unwrap_or("Reps Only").to_string();
            let instructions = p.next().filter(|s| !s.is_empty()).map(str::to_string);
            Exercise {
                id: format!("ex-{}", slug(&name)),
                name,
                body_part,
                category,
                instructions,
                custom: false,
                updated_at: 0,
                deleted: false,
            }
        })
        .collect()
}

fn template_exercise(exercise_id: &str, sets: usize, reps: f64) -> WorkoutExercise {
    WorkoutExercise {
        id: uid(),
        exercise_id: exercise_id.into(),
        note: None,
        rest_seconds: 120,
        superset_id: None,
        sets: (0..sets)
            .map(|_| SetEntry {
                id: uid(),
                kind: SetKind::Normal,
                weight: None,
                reps: Some(reps),
                distance: None,
                seconds: None,
                rpe: None,
                done: false,
            })
            .collect(),
    }
}

/// A fresh notebook with the exercise library and three starter templates.
pub fn empty_db() -> Db {
    let now = now_ms();
    let folder = Folder { id: uid(), name: "My Templates".into(), order: 0, updated_at: now, deleted: false };
    let t = |name: &str, ex: &[(&str, usize, f64)]| Template {
        id: uid(),
        name: name.into(),
        folder_id: Some(folder.id.clone()),
        note: None,
        archived: false,
        exercises: ex.iter().map(|(id, n, r)| template_exercise(id, *n, *r)).collect(),
        updated_at: now,
        deleted: false,
    };
    let templates = vec![
        t("Push", &[
            ("ex-bench-press-barbell", 3, 8.0),
            ("ex-overhead-press-barbell", 3, 8.0),
            ("ex-incline-bench-press-dumbbell", 3, 10.0),
            ("ex-triceps-pushdown-cable", 3, 12.0),
        ]),
        t("Pull", &[
            ("ex-deadlift-barbell", 3, 5.0),
            ("ex-bent-over-row-barbell", 3, 8.0),
            ("ex-pull-up", 3, 8.0),
            ("ex-bicep-curl-barbell", 3, 10.0),
        ]),
        t("Legs", &[
            ("ex-squat-barbell", 3, 5.0),
            ("ex-romanian-deadlift-barbell", 3, 8.0),
            ("ex-leg-press", 3, 10.0),
            ("ex-calf-raise-machine", 3, 12.0),
        ]),
    ];
    Db {
        format: "ironnote".into(),
        version: 1,
        device_id: uid(),
        exercises: built_in_exercises(),
        workouts: vec![],
        templates,
        folders: vec![folder],
        measurements: vec![],
        settings: Settings::default(),
        settings_updated_at: 0,
    }
}

/// Makes sure every built-in exercise exists and a device id is set.
pub fn normalize(mut db: Db) -> Db {
    let have: HashSet<String> = db.exercises.iter().map(|e| e.id.clone()).collect();
    db.exercises.extend(built_in_exercises().into_iter().filter(|e| !have.contains(&e.id)));
    if db.device_id.is_empty() {
        db.device_id = uid();
    }
    db.format = "ironnote".into();
    db
}

/// Union by id; for the same id the record with the larger `updatedAt` wins
/// (ties keep `mine`). Order: mine first, then records only the other side has.
pub fn merge_list<T: Record + Clone>(mine: &[T], other: &[T]) -> Vec<T> {
    let mut out: Vec<T> = mine.to_vec();
    let mut index: HashMap<String, usize> = HashMap::new();
    for (i, r) in out.iter().enumerate() {
        index.insert(r.id().to_string(), i);
    }
    for r in other {
        match index.get(r.id()) {
            Some(&i) => {
                if r.updated_at() > out[i].updated_at() {
                    out[i] = r.clone();
                }
            }
            None => {
                index.insert(r.id().to_string(), out.len());
                out.push(r.clone());
            }
        }
    }
    out
}

/// Merges `other` into `mine`. Shared settings follow the newer side; the
/// device-local sync settings always stay `mine`.
pub fn merge_db(mine: &Db, other: &Db) -> Db {
    let theirs_newer = other.settings_updated_at > mine.settings_updated_at;
    let settings = if theirs_newer {
        Settings { sync: mine.settings.sync.clone(), ..other.settings.clone() }
    } else {
        mine.settings.clone()
    };
    normalize(Db {
        format: mine.format.clone(),
        version: mine.version,
        device_id: mine.device_id.clone(),
        exercises: merge_list(&mine.exercises, &other.exercises),
        workouts: merge_list(&mine.workouts, &other.workouts),
        templates: merge_list(&mine.templates, &other.templates),
        folders: merge_list(&mine.folders, &other.folders),
        measurements: merge_list(&mine.measurements, &other.measurements),
        settings,
        settings_updated_at: mine.settings_updated_at.max(other.settings_updated_at),
    })
}

/// The part that is shared between devices (sync settings reset to defaults).
pub fn portable(db: &Db) -> Db {
    let mut p = db.clone();
    p.settings.sync = SyncSettings::default();
    p
}

pub fn live<T: Record>(xs: &[T]) -> impl Iterator<Item = &T> {
    xs.iter().filter(|x| !x.deleted())
}

// ---------------- training maths ----------------

/// Estimated one-rep max (Epley).
pub fn e1rm(weight: Option<f64>, reps: Option<f64>) -> f64 {
    let (w, r) = (weight.unwrap_or(0.0), reps.unwrap_or(0.0));
    if w <= 0.0 || r <= 0.0 {
        0.0
    } else if r == 1.0 {
        w
    } else {
        w * (1.0 + r / 30.0)
    }
}

pub fn set_volume(s: &SetEntry) -> f64 {
    if s.done && s.kind != SetKind::Warmup {
        s.weight.unwrap_or(0.0) * s.reps.unwrap_or(0.0)
    } else {
        0.0
    }
}

pub fn workout_volume(w: &Workout) -> f64 {
    w.exercises.iter().flat_map(|e| &e.sets).map(set_volume).sum()
}

fn set_score(s: &SetEntry) -> f64 {
    if s.weight.unwrap_or(0.0) > 0.0 {
        e1rm(s.weight, s.reps)
    } else {
        s.reps.unwrap_or(0.0) + s.seconds.unwrap_or(0.0) / 60.0 + s.distance.unwrap_or(0.0)
    }
}

pub fn best_set(sets: &[SetEntry]) -> Option<&SetEntry> {
    let mut best: Option<&SetEntry> = None;
    for s in sets.iter().filter(|s| s.done) {
        if best.is_none_or(|b| set_score(s) > set_score(b)) {
            best = Some(s);
        }
    }
    best
}

/// Finished, not deleted workouts, newest first.
pub fn finished_workouts(db: &Db) -> Vec<&Workout> {
    let mut ws: Vec<&Workout> = live(&db.workouts).filter(|w| w.finished_at.is_some()).collect();
    ws.sort_by_key(|w| std::cmp::Reverse(w.started_at));
    ws
}

/// Done sets of the last finished workout before `before` that contained the exercise.
pub fn previous_sets(db: &Db, exercise_id: &str, before: Millis) -> Vec<SetEntry> {
    for w in finished_workouts(db) {
        if w.started_at >= before {
            continue;
        }
        if let Some(e) = w.exercises.iter().find(|e| e.exercise_id == exercise_id) {
            return e.sets.iter().filter(|s| s.done).cloned().collect();
        }
    }
    vec![]
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPoint {
    pub at: Millis,
    pub workout_id: String,
    pub workout_name: String,
    pub sets: Vec<SetEntry>,
    pub best: Option<SetEntry>,
    pub e1rm: f64,
    pub volume: f64,
    pub max_weight: f64,
}

/// One point per finished workout containing the exercise, newest first.
pub fn exercise_history(db: &Db, exercise_id: &str) -> Vec<HistoryPoint> {
    let mut out = vec![];
    for w in finished_workouts(db) {
        for e in w.exercises.iter().filter(|e| e.exercise_id == exercise_id) {
            let done: Vec<SetEntry> = e.sets.iter().filter(|s| s.done).cloned().collect();
            if done.is_empty() {
                continue;
            }
            out.push(HistoryPoint {
                at: w.started_at,
                workout_id: w.id.clone(),
                workout_name: w.name.clone(),
                best: best_set(&done).cloned(),
                e1rm: done.iter().map(|s| e1rm(s.weight, s.reps)).fold(0.0, f64::max),
                volume: done.iter().map(set_volume).sum(),
                max_weight: done.iter().map(|s| s.weight.unwrap_or(0.0)).fold(0.0, f64::max),
                sets: done,
            });
        }
    }
    out
}

/// Personal records set in a workout: a better estimated 1RM or a heavier
/// weight than every earlier workout with the same exercise.
pub fn count_prs(db: &Db, w: &Workout) -> u32 {
    let mut prs = 0;
    for e in &w.exercises {
        let done: Vec<&SetEntry> = e.sets.iter().filter(|s| s.done && s.weight.is_some()).collect();
        if done.is_empty() {
            continue;
        }
        let hist: Vec<HistoryPoint> =
            exercise_history(db, &e.exercise_id).into_iter().filter(|h| h.at < w.started_at).collect();
        if hist.is_empty() {
            continue;
        }
        let prev_e = hist.iter().map(|h| h.e1rm).fold(0.0, f64::max);
        let prev_w = hist.iter().map(|h| h.max_weight).fold(0.0, f64::max);
        let cur_e = done.iter().map(|s| e1rm(s.weight, s.reps)).fold(0.0, f64::max);
        let cur_w = done.iter().map(|s| s.weight.unwrap_or(0.0)).fold(0.0, f64::max);
        if cur_e > prev_e {
            prs += 1;
        }
        if cur_w > prev_w {
            prs += 1;
        }
    }
    prs
}
