//! The sync folder (docs/SYNC.md): read what other devices wrote to
//! `ironnote.json`, merge it in, write the merged notebook and the CSV tables back.

use std::fs;
use std::io::Write;
use std::path::Path;

use chrono::TimeZone;
use serde::Serialize;

use crate::csv::{exercises_csv, measurements_csv, workouts_csv};
use crate::model::Db;
use crate::store::{merge_db, normalize, portable};

pub const JSON_FILE: &str = "ironnote.json";
pub const WORKOUTS_FILE: &str = "workouts.csv";
pub const MEASUREMENTS_FILE: &str = "measurements.csv";
pub const EXERCISES_FILE: &str = "exercises.csv";

/// `JSON.stringify(value, null, 1)`: one-space indent, like the prototype.
pub fn to_json(db: &Db) -> String {
    let mut buf = Vec::new();
    let fmt = serde_json::ser::PrettyFormatter::with_indent(b" ");
    let mut ser = serde_json::Serializer::with_formatter(&mut buf, fmt);
    db.serialize(&mut ser).expect("notebook serialises");
    String::from_utf8(buf).expect("serde_json writes UTF-8")
}

pub fn from_json(text: &str) -> Result<Db, serde_json::Error> {
    let db: Db = serde_json::from_str(text)?;
    Ok(normalize(db))
}

/// Writes through a temporary file and a rename, so sync tools and readers
/// never see a half-written file. Unchanged files are left alone.
pub fn write_atomic(path: &Path, text: &str) -> std::io::Result<()> {
    if fs::read(path).map(|old| old == text.as_bytes()).unwrap_or(false) {
        return Ok(());
    }
    let dir = path.parent().unwrap_or(Path::new("."));
    fs::create_dir_all(dir)?;
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("file");
    let tmp = dir.join(format!(".{name}.{}.tmp", uuid::Uuid::new_v4().simple()));
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(text.as_bytes())?;
        f.sync_all()?;
    }
    fs::rename(&tmp, path).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}

/// One sync pass against `dir`. Returns the merged notebook (with this
/// device's sync settings); an unreadable `ironnote.json` is replaced by ours.
pub fn sync_folder<Tz: TimeZone>(db: &Db, dir: &Path, write_csv: bool, tz: &Tz) -> std::io::Result<Db>
where
    Tz::Offset: std::fmt::Display,
{
    if !dir.is_dir() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::NotFound,
            format!("The sync folder {} does not exist or is not reachable.", dir.display()),
        ));
    }
    let json_path = dir.join(JSON_FILE);
    let merged = match fs::read_to_string(&json_path) {
        Ok(text) => match from_json(&text) {
            Ok(other) => merge_db(db, &other),
            Err(_) => db.clone(),
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => db.clone(),
        Err(e) => return Err(e),
    };
    write_atomic(&json_path, &to_json(&portable(&merged)))?;
    if write_csv {
        write_atomic(&dir.join(WORKOUTS_FILE), &workouts_csv(&merged, tz))?;
        write_atomic(&dir.join(MEASUREMENTS_FILE), &measurements_csv(&merged, tz))?;
        write_atomic(&dir.join(EXERCISES_FILE), &exercises_csv(&merged))?;
    }
    Ok(merged)
}
