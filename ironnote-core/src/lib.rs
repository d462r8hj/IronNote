//! Ironnote core: the workout notebook shared by every native front end.
//!
//! * [`model`] – exercises, workouts, sets, templates, folders, measurements,
//!   in the `ironnote.json` shape from docs/SYNC.md
//! * [`store`] – new notebooks, merging, training maths
//! * [`csv`] – the CSV tables of the sync folder and the per-set CSV import
//! * [`sync`] – one sync pass against a sync folder
//! * [`Notebook`] – the UniFFI object the apps use: keeps the notebook in a
//!   local JSON file and syncs it after every change.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

pub mod csv;
pub mod model;
pub mod store;
pub mod sync;

pub use model::*;
pub use store::HistoryPoint;

uniffi::setup_scaffolding!();

#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum CoreError {
    #[error("{message}")]
    Io { message: String },
    #[error("{message}")]
    Format { message: String },
    #[error("{message}")]
    NotFound { message: String },
    #[error("{message}")]
    Invalid { message: String },
}

impl From<std::io::Error> for CoreError {
    fn from(e: std::io::Error) -> Self {
        CoreError::Io { message: e.to_string() }
    }
}

type Result<T> = std::result::Result<T, CoreError>;

#[derive(Debug, Clone, PartialEq, serde::Serialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub at: Millis,
    pub folder: String,
    pub workouts: u32,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub workouts_added: u32,
    pub workouts_already_present: u32,
    pub exercises_added: u32,
    pub rows_skipped: u32,
}

struct State {
    db: model::Db,
    path: PathBuf,
}

/// A notebook stored in a local JSON file (same shape as `ironnote.json`,
/// including this device's sync settings).
#[derive(uniffi::Object)]
pub struct Notebook {
    state: Mutex<State>,
}

fn find<'a, T: Record>(xs: &'a mut [T], id: &str) -> Option<&'a mut T> {
    xs.iter_mut().find(|x| x.id() == id)
}

impl Notebook {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Opens without UniFFI's `Arc`, for Rust callers and tests.
    pub fn open_at(path: &Path) -> Result<Self> {
        let db = match std::fs::read_to_string(path) {
            Ok(text) => sync::from_json(&text).map_err(|e| CoreError::Format {
                message: format!("{} cannot be read ({e}). It was left untouched.", path.display()),
            })?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let db = store::empty_db();
                sync::write_atomic(path, &sync::to_json(&db))?;
                db
            }
            Err(e) => return Err(e.into()),
        };
        Ok(Self { state: Mutex::new(State { db, path: path.to_path_buf() }) })
    }

    /// Applies a change, saves the notebook and syncs the folder if one is set.
    /// A failed sync is recorded in `settings.sync.lastError`, not returned.
    fn change<T>(&self, f: impl FnOnce(&mut model::Db, Millis) -> Result<T>) -> Result<T> {
        let mut st = self.lock();
        let now = store::now_ms();
        let out = f(&mut st.db, now)?;
        Self::persist(&mut st)?;
        if st.db.settings.sync.folder_enabled {
            let _ = Self::sync_locked(&mut st);
        }
        Ok(out)
    }

    fn persist(st: &mut State) -> Result<()> {
        let text = sync::to_json(&st.db);
        sync::write_atomic(&st.path, &text)?;
        Ok(())
    }

    fn sync_locked(st: &mut State) -> Result<SyncReport> {
        let Some(folder) = st.db.settings.sync.folder_path.clone().filter(|p| !p.is_empty()) else {
            return Err(CoreError::Invalid { message: "Choose a sync folder first.".into() });
        };
        let result = sync::sync_folder(&st.db, Path::new(&folder), st.db.settings.sync.write_csv, &chrono::Local);
        let now = store::now_ms();
        match result {
            Ok(merged) => {
                st.db = merged;
                st.db.settings.sync.last_folder_sync = Some(now);
                st.db.settings.sync.last_error = None;
                Self::persist(st)?;
                Ok(SyncReport { at: now, folder, workouts: store::finished_workouts(&st.db).len() as u32 })
            }
            Err(e) => {
                st.db.settings.sync.last_error = Some(e.to_string());
                Self::persist(st)?;
                Err(e.into())
            }
        }
    }
}

#[uniffi::export]
impl Notebook {
    /// Opens the notebook at `path`, creating a fresh one (exercise library and
    /// starter templates) if the file does not exist yet.
    #[uniffi::constructor]
    pub fn open(path: String) -> Result<Arc<Self>> {
        Ok(Arc::new(Self::open_at(Path::new(&path))?))
    }

    pub fn device_id(&self) -> String {
        self.lock().db.device_id.clone()
    }

    /// Exercises that are not deleted, sorted by name.
    pub fn exercises(&self) -> Vec<Exercise> {
        let st = self.lock();
        let mut v: Vec<Exercise> = store::live(&st.db.exercises).cloned().collect();
        v.sort_by_key(|e| e.name.to_lowercase());
        v
    }

    pub fn templates(&self) -> Vec<Template> {
        let st = self.lock();
        let mut v: Vec<Template> = store::live(&st.db.templates).filter(|t| !t.archived).cloned().collect();
        v.sort_by_key(|t| t.name.to_lowercase());
        v
    }

    pub fn folders(&self) -> Vec<Folder> {
        let st = self.lock();
        let mut v: Vec<Folder> = store::live(&st.db.folders).cloned().collect();
        v.sort_by_key(|f| f.order);
        v
    }

    /// Finished workouts, newest first.
    pub fn workouts(&self) -> Vec<Workout> {
        store::finished_workouts(&self.lock().db).into_iter().cloned().collect()
    }

    /// The workout in progress (not finished, not deleted), if any.
    pub fn active_workout(&self) -> Option<Workout> {
        let st = self.lock();
        store::live(&st.db.workouts).filter(|w| w.finished_at.is_none()).max_by_key(|w| w.started_at).cloned()
    }

    /// Measurements, newest first.
    pub fn measurements(&self) -> Vec<Measurement> {
        let st = self.lock();
        let mut v: Vec<Measurement> = store::live(&st.db.measurements).cloned().collect();
        v.sort_by_key(|m| std::cmp::Reverse(m.at));
        v
    }

    pub fn settings(&self) -> Settings {
        self.lock().db.settings.clone()
    }

    /// Starts a workout, empty or from a template (sets copied, not done).
    /// Returns the running workout if there already is one.
    pub fn start_workout(&self, template_id: Option<String>) -> Result<Workout> {
        if let Some(w) = self.active_workout() {
            return Ok(w);
        }
        self.change(|db, now| {
            let template = match &template_id {
                Some(id) => Some(
                    store::live(&db.templates)
                        .find(|t| &t.id == id)
                        .cloned()
                        .ok_or_else(|| CoreError::NotFound { message: "This template no longer exists.".into() })?,
                ),
                None => None,
            };
            let exercises = template
                .as_ref()
                .map(|t| {
                    t.exercises
                        .iter()
                        .map(|e| WorkoutExercise {
                            id: store::uid(),
                            sets: e
                                .sets
                                .iter()
                                .map(|s| SetEntry { id: store::uid(), done: false, ..s.clone() })
                                .collect(),
                            ..e.clone()
                        })
                        .collect()
                })
                .unwrap_or_default();
            let w = Workout {
                id: store::uid(),
                name: template.as_ref().map(|t| t.name.clone()).unwrap_or_else(|| default_workout_name(now)),
                started_at: now,
                finished_at: None,
                note: None,
                template_id,
                exercises,
                updated_at: now,
                deleted: false,
            };
            db.workouts.push(w.clone());
            Ok(w)
        })
    }

    /// Saves a workout (new or changed); its `updatedAt` becomes now.
    pub fn save_workout(&self, workout: Workout) -> Result<Workout> {
        self.change(|db, now| {
            let w = Workout { updated_at: now, ..workout };
            match find(&mut db.workouts, &w.id) {
                Some(slot) => *slot = w.clone(),
                None => db.workouts.push(w.clone()),
            }
            Ok(w)
        })
    }

    /// Finishes a workout: drops sets that were not ticked off and exercises
    /// left without sets, and sets `finishedAt` to now.
    pub fn finish_workout(&self, workout: Workout) -> Result<Workout> {
        let mut w = workout;
        for e in &mut w.exercises {
            e.sets.retain(|s| s.done);
        }
        w.exercises.retain(|e| !e.sets.is_empty());
        if w.exercises.is_empty() {
            return Err(CoreError::Invalid { message: "Tick off at least one set before finishing.".into() });
        }
        w.finished_at = Some(store::now_ms().max(w.started_at));
        self.save_workout(w)
    }

    /// Marks a workout as deleted (the marker syncs to other devices).
    pub fn delete_workout(&self, id: String) -> Result<()> {
        self.change(|db, now| {
            let w = find(&mut db.workouts, &id)
                .ok_or_else(|| CoreError::NotFound { message: "This workout no longer exists.".into() })?;
            w.deleted = true;
            w.updated_at = now;
            Ok(())
        })
    }

    pub fn add_exercise(&self, name: String, body_part: String, category: String) -> Result<Exercise> {
        let name = name.trim().to_string();
        if name.is_empty() {
            return Err(CoreError::Invalid { message: "Give the exercise a name.".into() });
        }
        self.change(|db, now| {
            if store::live(&db.exercises).any(|e| e.name.eq_ignore_ascii_case(&name)) {
                return Err(CoreError::Invalid { message: format!("\"{name}\" already exists.") });
            }
            let mut id = format!("ex-{}", store::slug(&name));
            if db.exercises.iter().any(|e| e.id == id) {
                id = format!("{id}-{}", &store::uid()[..8]);
            }
            let e = Exercise {
                id,
                name,
                body_part,
                category,
                instructions: None,
                custom: true,
                updated_at: now,
                deleted: false,
            };
            db.exercises.push(e.clone());
            Ok(e)
        })
    }

    pub fn add_measurement(&self, key: String, value: f64, at: Millis) -> Result<Measurement> {
        if !MEASURE_KEYS.contains(&key.as_str()) {
            return Err(CoreError::Invalid { message: format!("Unknown measurement \"{key}\".") });
        }
        if !value.is_finite() {
            return Err(CoreError::Invalid { message: "Enter a number.".into() });
        }
        self.change(|db, now| {
            let m = Measurement { id: store::uid(), key, value, at, updated_at: now, deleted: false };
            db.measurements.push(m.clone());
            Ok(m)
        })
    }

    pub fn delete_measurement(&self, id: String) -> Result<()> {
        self.change(|db, now| {
            let m = find(&mut db.measurements, &id)
                .ok_or_else(|| CoreError::NotFound { message: "This measurement no longer exists.".into() })?;
            m.deleted = true;
            m.updated_at = now;
            Ok(())
        })
    }

    /// Saves the shared settings. The sync settings in `settings` are ignored;
    /// use `set_sync_folder` for those.
    pub fn update_settings(&self, settings: Settings) -> Result<()> {
        self.change(|db, now| {
            db.settings = Settings { sync: db.settings.sync.clone(), ..settings };
            db.settings_updated_at = now;
            Ok(())
        })
    }

    /// Sets (or with `None` turns off) the sync folder and syncs right away.
    pub fn set_sync_folder(&self, path: Option<String>, write_csv: bool) -> Result<Option<SyncReport>> {
        let mut st = self.lock();
        let path = path.filter(|p| !p.trim().is_empty());
        let s = &mut st.db.settings.sync;
        s.folder_enabled = path.is_some();
        s.folder_name = path.as_deref().map(|p| {
            Path::new(p).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| p.to_string())
        });
        s.folder_path = path;
        s.write_csv = write_csv;
        s.last_error = None;
        Self::persist(&mut st)?;
        if st.db.settings.sync.folder_enabled { Self::sync_locked(&mut st).map(Some) } else { Ok(None) }
    }

    /// Merges what other devices wrote to the sync folder and writes ours back.
    pub fn sync_now(&self) -> Result<SyncReport> {
        Self::sync_locked(&mut self.lock())
    }

    /// Imports a per-set CSV export. Workouts already in the notebook (same
    /// date and name, so the same id) are not imported again.
    pub fn import_csv(&self, text: String, weights_in_lb: bool) -> Result<ImportReport> {
        self.change(|db, now| {
            let r = csv::import_workouts_csv(&text, db, weights_in_lb, &chrono::Local, now)
                .map_err(|message| CoreError::Format { message })?;
            let mut report = ImportReport {
                workouts_added: 0,
                workouts_already_present: 0,
                exercises_added: 0,
                rows_skipped: r.skipped,
            };
            for e in r.exercises {
                if !db.exercises.iter().any(|x| x.id == e.id) {
                    db.exercises.push(e);
                    report.exercises_added += 1;
                }
            }
            for w in r.workouts {
                if db.workouts.iter().any(|x| x.id == w.id && !x.deleted) {
                    report.workouts_already_present += 1;
                } else {
                    match find(&mut db.workouts, &w.id) {
                        Some(slot) => *slot = w,
                        None => db.workouts.push(w),
                    }
                    report.workouts_added += 1;
                }
            }
            Ok(report)
        })
    }

    /// Done sets of the last finished workout before `before` with this exercise.
    pub fn previous_sets(&self, exercise_id: String, before: Millis) -> Vec<SetEntry> {
        store::previous_sets(&self.lock().db, &exercise_id, before)
    }

    /// Newest first.
    pub fn exercise_history(&self, exercise_id: String) -> Vec<HistoryPoint> {
        store::exercise_history(&self.lock().db, &exercise_id)
    }

    pub fn count_prs(&self, workout: Workout) -> u32 {
        store::count_prs(&self.lock().db, &workout)
    }
}

fn default_workout_name(now: Millis) -> String {
    use chrono::Timelike;
    let hour = chrono::DateTime::from_timestamp_millis(now)
        .map(|d| d.with_timezone(&chrono::Local).hour())
        .unwrap_or(12);
    match hour {
        5..=11 => "Morning Workout",
        12..=16 => "Afternoon Workout",
        17..=21 => "Evening Workout",
        _ => "Night Workout",
    }
    .into()
}

// ---------------- free functions for the front ends ----------------

#[uniffi::export]
pub fn new_id() -> String {
    store::uid()
}

#[uniffi::export]
pub fn now_millis() -> Millis {
    store::now_ms()
}

#[uniffi::export]
pub fn workout_volume(workout: Workout) -> f64 {
    store::workout_volume(&workout)
}

/// Estimated one-rep max (Epley); 0 without weight or reps.
#[uniffi::export]
pub fn estimated_one_rep_max(weight: Option<f64>, reps: Option<f64>) -> f64 {
    store::e1rm(weight, reps)
}

#[uniffi::export]
pub fn measure_keys() -> Vec<String> {
    MEASURE_KEYS.iter().map(|s| s.to_string()).collect()
}

#[uniffi::export]
pub fn measure_label_for(key: String) -> String {
    model::measure_label(&key).into()
}

#[uniffi::export]
pub fn measure_unit_for(key: String) -> String {
    model::measure_unit(&key).into()
}

#[uniffi::export]
pub fn body_parts() -> Vec<String> {
    ["Core", "Arms", "Back", "Chest", "Legs", "Shoulders", "Other", "Olympic", "Full Body", "Cardio"]
        .map(String::from)
        .to_vec()
}

#[uniffi::export]
pub fn categories() -> Vec<String> {
    [
        "Barbell", "Dumbbell", "Machine/Other", "Weighted Bodyweight", "Assisted Bodyweight", "Reps Only", "Cardio",
        "Duration",
    ]
    .map(String::from)
    .to_vec()
}
