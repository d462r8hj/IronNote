//! CSV tables for the sync folder (`workouts.csv`, `measurements.csv`,
//! `exercises.csv`, see docs/SYNC.md) and the per-set CSV import.

use std::collections::HashMap;

use chrono::{DateTime, LocalResult, NaiveDate, NaiveDateTime, TimeZone};

use crate::model::*;
use crate::store::{live, slug, uid};

pub const WORKOUTS_HEADER: [&str; 15] = [
    "Date", "Workout Name", "Duration", "Exercise Name", "Set Order", "Weight", "Weight Unit", "Reps",
    "Distance", "Seconds", "Notes", "Workout Notes", "RPE", "Set Type", "Workout Id",
];
pub const MEASUREMENTS_HEADER: [&str; 4] = ["Date", "Measurement", "Value", "Unit"];
pub const EXERCISES_HEADER: [&str; 5] = ["Id", "Name", "Body Part", "Category", "Custom"];

// ---------- writing ----------

fn esc(s: &str) -> String {
    if s.contains(['"', ',', '\n', ';']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

fn row<S: AsRef<str>>(xs: &[S]) -> String {
    xs.iter().map(|x| esc(x.as_ref())).collect::<Vec<_>>().join(",")
}

/// Numbers as JavaScript prints them (`100`, `62.5`).
fn num(v: f64) -> String {
    if v.is_finite() && v.fract() == 0.0 && v.abs() < 1e15 {
        format!("{}", v as i64)
    } else {
        format!("{v}")
    }
}

fn opt(v: Option<f64>) -> String {
    v.map(num).unwrap_or_default()
}

/// `YYYY-MM-DD HH:MM:SS` in the given time zone.
fn iso<Tz: TimeZone>(tz: &Tz, ms: Millis) -> String
where
    Tz::Offset: std::fmt::Display,
{
    match DateTime::from_timestamp_millis(ms) {
        Some(d) => d.with_timezone(tz).format("%Y-%m-%d %H:%M:%S").to_string(),
        None => String::new(),
    }
}

fn kind_code(s: &SetEntry, n: u32) -> String {
    match s.kind {
        SetKind::Warmup => "W".into(),
        SetKind::Drop => "D".into(),
        SetKind::Failure => "F".into(),
        SetKind::Normal => n.to_string(),
    }
}

/// One row per completed set of every finished workout, oldest first.
pub fn workouts_csv<Tz: TimeZone>(db: &Db, tz: &Tz) -> String
where
    Tz::Offset: std::fmt::Display,
{
    let names: HashMap<&str, &str> = db.exercises.iter().map(|e| (e.id.as_str(), e.name.as_str())).collect();
    let mut out = vec![row(&WORKOUTS_HEADER)];
    let mut ws: Vec<&Workout> = live(&db.workouts).filter(|w| w.finished_at.is_some()).collect();
    ws.sort_by_key(|w| w.started_at);
    for w in ws {
        let dur = ((w.finished_at.unwrap_or(w.started_at) - w.started_at) as f64 / 1000.0).round() as i64;
        for e in &w.exercises {
            let mut n = 0;
            for s in e.sets.iter().filter(|s| s.done) {
                if s.kind != SetKind::Warmup {
                    n += 1;
                }
                out.push(row(&[
                    iso(tz, w.started_at),
                    w.name.clone(),
                    format!("{dur}s"),
                    names.get(e.exercise_id.as_str()).copied().unwrap_or(&e.exercise_id).to_string(),
                    kind_code(s, n),
                    opt(s.weight),
                    "kg".into(),
                    opt(s.reps),
                    opt(s.distance),
                    opt(s.seconds),
                    e.note.clone().unwrap_or_default(),
                    w.note.clone().unwrap_or_default(),
                    opt(s.rpe),
                    s.kind.as_str().into(),
                    w.id.clone(),
                ]));
            }
        }
    }
    out.join("\n") + "\n"
}

pub fn measurements_csv<Tz: TimeZone>(db: &Db, tz: &Tz) -> String
where
    Tz::Offset: std::fmt::Display,
{
    let mut out = vec![row(&MEASUREMENTS_HEADER)];
    let mut ms: Vec<&Measurement> = live(&db.measurements).collect();
    ms.sort_by_key(|m| m.at);
    for m in ms {
        out.push(row(&[iso(tz, m.at), m.key.clone(), num(m.value), measure_unit(&m.key).into()]));
    }
    out.join("\n") + "\n"
}

pub fn exercises_csv(db: &Db) -> String {
    let mut out = vec![row(&EXERCISES_HEADER)];
    for e in live(&db.exercises) {
        out.push(row(&[
            e.id.as_str(),
            e.name.as_str(),
            e.body_part.as_str(),
            e.category.as_str(),
            if e.custom { "yes" } else { "no" },
        ]));
    }
    out.join("\n") + "\n"
}

// ---------- reading ----------

/// Parses CSV with `,` or `;` (whichever the header line has more of),
/// quoted fields with `""` escapes and CRLF or LF line ends. Empty rows are dropped.
pub fn parse_csv(text: &str) -> Vec<Vec<String>> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let first = text.split(['\n', '\r']).next().unwrap_or("");
    let delim = if first.matches(';').count() > first.matches(',').count() { ';' } else { ',' };
    let mut rows = vec![];
    let mut cur: Vec<String> = vec![];
    let mut field = String::new();
    let mut quoted = false;
    let mut chars = text.chars().peekable();
    let push_row = |cur: &mut Vec<String>, rows: &mut Vec<Vec<String>>| {
        if cur.iter().any(|x| !x.trim().is_empty()) {
            rows.push(std::mem::take(cur));
        } else {
            cur.clear();
        }
    };
    while let Some(c) = chars.next() {
        if quoted {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    field.push('"');
                    chars.next();
                } else {
                    quoted = false;
                }
            } else {
                field.push(c);
            }
        } else if c == '"' {
            quoted = true;
        } else if c == delim {
            cur.push(std::mem::take(&mut field));
        } else if c == '\n' || c == '\r' {
            if c == '\r' && chars.peek() == Some(&'\n') {
                chars.next();
            }
            cur.push(std::mem::take(&mut field));
            push_row(&mut cur, &mut rows);
        } else {
            field.push(c);
        }
    }
    cur.push(field);
    push_row(&mut cur, &mut rows);
    rows
}

/// `90s`, `90`, `1h 5m`, `45m 10s` → seconds.
fn parse_duration(s: &str) -> i64 {
    let s = s.trim();
    if s.is_empty() {
        return 0;
    }
    if let Ok(n) = s.trim_end_matches('s').parse::<i64>() {
        return n;
    }
    let mut total = 0;
    let mut digits = String::new();
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c.is_ascii_digit() {
            digits.push(c);
            continue;
        }
        if c.is_whitespace() && !digits.is_empty() {
            continue;
        }
        let n: i64 = digits.parse().unwrap_or(0);
        match c {
            'h' => total += n * 3600,
            'm' if chars.peek() != Some(&'s') => total += n * 60,
            's' => total += n,
            _ => {}
        }
        digits.clear();
    }
    total
}

fn guess_category(name: &str) -> &'static str {
    let n = name.to_lowercase();
    let word = |w: &str| n.split(|c: char| !c.is_alphanumeric()).any(|x| x == w);
    if n.contains("barbell") {
        "Barbell"
    } else if n.contains("dumbbell") || n.contains("kettlebell") {
        "Dumbbell"
    } else if n.contains("machine") || n.contains("cable") {
        "Machine/Other"
    } else if n.contains("assisted") {
        "Assisted Bodyweight"
    } else if n.contains("run") || n.contains("cycl") || word("row") || word("rowing") || n.contains("walk") {
        "Cardio"
    } else {
        "Reps Only"
    }
}

fn parse_num(s: Option<&String>) -> Option<f64> {
    let s = s?.trim();
    if s.is_empty() {
        return None;
    }
    s.replace(',', ".").parse::<f64>().ok().filter(|n| n.is_finite())
}

/// Dates as trackers write them, read as local time in `tz`.
pub fn parse_date<Tz: TimeZone>(s: &str, tz: &Tz) -> Option<Millis> {
    let s = s.trim();
    if let Ok(d) = DateTime::parse_from_rfc3339(s) {
        return Some(d.timestamp_millis());
    }
    const FORMATS: [&str; 8] = [
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%dT%H:%M",
        "%Y-%m-%dT%H:%M:%S%.f",
        "%d %b %Y, %H:%M",
        "%d.%m.%Y %H:%M:%S",
        "%d.%m.%Y %H:%M",
    ];
    let naive = FORMATS
        .iter()
        .find_map(|f| NaiveDateTime::parse_from_str(s, f).ok())
        .or_else(|| {
            ["%Y-%m-%d", "%d.%m.%Y"]
                .iter()
                .find_map(|f| NaiveDate::parse_from_str(s, f).ok())
                .and_then(|d| d.and_hms_opt(0, 0, 0))
        })?;
    match tz.from_local_datetime(&naive) {
        LocalResult::Single(d) | LocalResult::Ambiguous(d, _) => Some(d.timestamp_millis()),
        LocalResult::None => None,
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ImportResult {
    pub workouts: Vec<Workout>,
    pub exercises: Vec<Exercise>,
    pub skipped: u32,
}

const LB: f64 = 0.45359237;

/// Reads a per-set CSV export (`Date, Workout Name, Duration, Exercise Name,
/// Set Order, Weight, Reps, Distance, Seconds, Notes, Workout Notes, RPE`).
/// Columns are matched by name. Workout ids are derived from date and name, so
/// importing the same file twice yields the same ids.
pub fn import_workouts_csv<Tz: TimeZone>(
    text: &str,
    db: &Db,
    lbs: bool,
    tz: &Tz,
    now: Millis,
) -> Result<ImportResult, String> {
    let rows = parse_csv(text);
    if rows.len() < 2 {
        return Ok(ImportResult { workouts: vec![], exercises: vec![], skipped: 0 });
    }
    let head: Vec<String> = rows[0].iter().map(|h| h.trim().to_lowercase()).collect();
    let col = |names: &[&str]| head.iter().position(|h| names.contains(&h.as_str()));
    let c_date = col(&["date"]);
    let c_name = col(&["workout name", "workout"]);
    let c_dur = col(&["duration"]);
    let c_ex = col(&["exercise name", "exercise"]);
    let c_order = col(&["set order", "set"]);
    let c_w = col(&["weight", "weight (kg)", "weight (lbs)"]);
    let c_r = col(&["reps"]);
    let c_d = col(&["distance"]);
    let c_s = col(&["seconds", "duration (s)"]);
    let c_n = col(&["notes"]);
    let c_wn = col(&["workout notes"]);
    let c_rpe = col(&["rpe"]);
    let c_unit = col(&["weight unit"]);
    let (Some(c_date), Some(c_ex)) = (c_date, c_ex) else {
        return Err("This file has no \"Date\" and \"Exercise Name\" columns.".into());
    };
    let factor = if lbs || c_w.map(|i| head[i] == "weight (lbs)").unwrap_or(false) { LB } else { 1.0 };
    let cell = |r: &Vec<String>, c: Option<usize>| c.and_then(|i| r.get(i)).map(|s| s.trim().to_string());

    let mut by_name: HashMap<String, Exercise> =
        db.exercises.iter().filter(|e| !e.deleted).map(|e| (e.name.to_lowercase(), e.clone())).collect();
    let mut new_ex: Vec<Exercise> = vec![];
    let mut order: Vec<String> = vec![];
    let mut groups: HashMap<String, Workout> = HashMap::new();
    let mut skipped = 0;

    for r in &rows[1..] {
        let date = cell(r, Some(c_date)).unwrap_or_default();
        let ex_name = cell(r, Some(c_ex)).unwrap_or_default();
        if date.is_empty() || ex_name.is_empty() {
            skipped += 1;
            continue;
        }
        let Some(ts) = parse_date(&date, tz) else {
            skipped += 1;
            continue;
        };
        let w_name = cell(r, c_name).filter(|s| !s.is_empty()).unwrap_or_else(|| "Workout".into());
        let key = format!("{ts}|{w_name}");
        let w = groups.entry(key.clone()).or_insert_with(|| {
            order.push(key.clone());
            let dur = parse_duration(&cell(r, c_dur).unwrap_or_default());
            Workout {
                id: format!("imp-{}", slug(&key)),
                name: w_name.clone(),
                started_at: ts,
                finished_at: Some(ts + dur.max(60) * 1000),
                note: cell(r, c_wn).filter(|s| !s.is_empty()),
                template_id: None,
                exercises: vec![],
                updated_at: now,
                deleted: false,
            }
        });
        let ex = by_name
            .entry(ex_name.to_lowercase())
            .or_insert_with(|| {
                let e = Exercise {
                    id: format!("ex-{}", slug(&ex_name)),
                    name: ex_name.clone(),
                    body_part: "Other".into(),
                    category: guess_category(&ex_name).into(),
                    instructions: None,
                    custom: true,
                    updated_at: now,
                    deleted: false,
                };
                new_ex.push(e.clone());
                e
            })
            .clone();
        if w.exercises.last().is_none_or(|we| we.exercise_id != ex.id) {
            w.exercises.push(WorkoutExercise {
                id: uid(),
                exercise_id: ex.id.clone(),
                note: cell(r, c_n).filter(|s| !s.is_empty()),
                rest_seconds: db.settings.default_rest,
                superset_id: None,
                sets: vec![],
            });
        }
        let we = w.exercises.last_mut().expect("just pushed");
        let set_order = cell(r, c_order).unwrap_or_default().to_uppercase();
        let row_factor = if cell(r, c_unit).is_some_and(|u| u.to_lowercase().contains("lb")) { LB } else { factor };
        let weight = parse_num(r.get(c_w.unwrap_or(usize::MAX)))
            .map(|w| (w * row_factor * 100.0).round() / 100.0)
            .filter(|w| *w != 0.0);
        let positive = |v: Option<f64>| v.filter(|x| *x != 0.0);
        we.sets.push(SetEntry {
            id: uid(),
            kind: match set_order.as_str() {
                "W" => SetKind::Warmup,
                "D" => SetKind::Drop,
                "F" => SetKind::Failure,
                _ => SetKind::Normal,
            },
            weight,
            reps: c_r.and_then(|i| parse_num(r.get(i))),
            distance: positive(c_d.and_then(|i| parse_num(r.get(i)))),
            seconds: positive(c_s.and_then(|i| parse_num(r.get(i)))),
            rpe: c_rpe.and_then(|i| parse_num(r.get(i))),
            done: true,
        });
    }
    let workouts = order.into_iter().filter_map(|k| groups.remove(&k)).collect();
    Ok(ImportResult { workouts, exercises: new_ex, skipped })
}
