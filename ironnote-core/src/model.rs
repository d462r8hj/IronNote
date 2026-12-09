//! The notebook data model. Field names and shapes match `ironnote.json` as
//! described in docs/SYNC.md (and as written by the web prototype): camelCase,
//! optional values left out, times in milliseconds since the epoch, weights in
//! kilograms, distances in kilometres.
//!
//! Every top-level record carries `updatedAt` and an optional `deleted` flag so
//! copies on different machines can be merged record by record.

use serde::{Deserialize, Deserializer, Serialize};

/// Milliseconds since the Unix epoch.
pub type Millis = i64;

fn is_false(b: &bool) -> bool {
    !*b
}

/// Accepts integers and floats (JavaScript writes every number as a double).
fn de_millis<'de, D: Deserializer<'de>>(d: D) -> Result<Millis, D::Error> {
    let v = Option::<f64>::deserialize(d)?;
    Ok(v.map(|f| f.round() as i64).unwrap_or(0))
}

fn de_opt_millis<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Millis>, D::Error> {
    let v = Option::<f64>::deserialize(d)?;
    Ok(v.map(|f| f.round() as i64))
}

fn de_u32<'de, D: Deserializer<'de>>(d: D) -> Result<u32, D::Error> {
    let v = Option::<f64>::deserialize(d)?;
    Ok(v.map(|f| f.max(0.0).round() as u32).unwrap_or(0))
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct Exercise {
    pub id: String,
    pub name: String,
    /// Core, Arms, Back, Chest, Legs, Shoulders, Other, Olympic, Full Body, Cardio
    pub body_part: String,
    /// Barbell, Dumbbell, Machine/Other, Weighted Bodyweight, Assisted Bodyweight,
    /// Reps Only, Cardio, Duration
    pub category: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instructions: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub custom: bool,
    #[serde(default, deserialize_with = "de_millis")]
    pub updated_at: Millis,
    #[serde(default, skip_serializing_if = "is_false")]
    pub deleted: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize, uniffi::Enum)]
#[serde(rename_all = "lowercase")]
pub enum SetKind {
    #[default]
    Normal,
    Warmup,
    Drop,
    Failure,
}

impl SetKind {
    pub fn as_str(self) -> &'static str {
        match self {
            SetKind::Normal => "normal",
            SetKind::Warmup => "warmup",
            SetKind::Drop => "drop",
            SetKind::Failure => "failure",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct SetEntry {
    pub id: String,
    #[serde(default)]
    pub kind: SetKind,
    /// Kilograms.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weight: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reps: Option<f64>,
    /// Kilometres.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub distance: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seconds: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rpe: Option<f64>,
    #[serde(default)]
    pub done: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct WorkoutExercise {
    pub id: String,
    pub exercise_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default = "default_rest", deserialize_with = "de_u32")]
    pub rest_seconds: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub superset_id: Option<String>,
    #[serde(default)]
    pub sets: Vec<SetEntry>,
}

fn default_rest() -> u32 {
    120
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct Workout {
    pub id: String,
    pub name: String,
    #[serde(deserialize_with = "de_millis")]
    pub started_at: Millis,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "de_opt_millis")]
    pub finished_at: Option<Millis>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template_id: Option<String>,
    #[serde(default)]
    pub exercises: Vec<WorkoutExercise>,
    #[serde(default, deserialize_with = "de_millis")]
    pub updated_at: Millis,
    #[serde(default, skip_serializing_if = "is_false")]
    pub deleted: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct Template {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub archived: bool,
    #[serde(default)]
    pub exercises: Vec<WorkoutExercise>,
    #[serde(default, deserialize_with = "de_millis")]
    pub updated_at: Millis,
    #[serde(default, skip_serializing_if = "is_false")]
    pub deleted: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub order: i32,
    #[serde(default, deserialize_with = "de_millis")]
    pub updated_at: Millis,
    #[serde(default, skip_serializing_if = "is_false")]
    pub deleted: bool,
}

/// One measurement. `key` is one of [`MEASURE_KEYS`]; body weight is in kg,
/// body fat in %, calories in kcal, all body parts in cm.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase")]
pub struct Measurement {
    pub id: String,
    pub key: String,
    pub value: f64,
    #[serde(deserialize_with = "de_millis")]
    pub at: Millis,
    #[serde(default, deserialize_with = "de_millis")]
    pub updated_at: Millis,
    #[serde(default, skip_serializing_if = "is_false")]
    pub deleted: bool,
}

pub const MEASURE_KEYS: [&str; 18] = [
    "weight", "bodyfat", "calories", "neck", "shoulders", "chest", "bicepL", "bicepR", "forearmL",
    "forearmR", "upperAbs", "waist", "lowerAbs", "hips", "thighL", "thighR", "calfL", "calfR",
];

pub fn measure_unit(key: &str) -> &'static str {
    match key {
        "weight" => "kg",
        "bodyfat" => "%",
        "calories" => "kcal",
        _ => "cm",
    }
}

pub fn measure_label(key: &str) -> &'static str {
    match key {
        "weight" => "Body weight",
        "bodyfat" => "Body fat",
        "calories" => "Calorie intake",
        "neck" => "Neck",
        "shoulders" => "Shoulders",
        "chest" => "Chest",
        "bicepL" => "Left biceps",
        "bicepR" => "Right biceps",
        "forearmL" => "Left forearm",
        "forearmR" => "Right forearm",
        "upperAbs" => "Upper abs",
        "waist" => "Waist",
        "lowerAbs" => "Lower abs",
        "hips" => "Hips",
        "thighL" => "Left thigh",
        "thighR" => "Right thigh",
        "calfL" => "Left calf",
        "calfR" => "Right calf",
        _ => "Measurement",
    }
}

/// Device-local sync settings. Never shared through the sync folder: the
/// portable copy always carries the defaults.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase", default)]
pub struct SyncSettings {
    pub folder_enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder_path: Option<String>,
    pub write_csv: bool,
    pub server_enabled: bool,
    pub server_url: String,
    pub server_token: String,
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "de_opt_millis")]
    pub last_folder_sync: Option<Millis>,
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "de_opt_millis")]
    pub last_server_sync: Option<Millis>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_error: Option<String>,
}

impl Default for SyncSettings {
    fn default() -> Self {
        Self {
            folder_enabled: false,
            folder_name: None,
            folder_path: None,
            write_csv: true,
            server_enabled: false,
            server_url: String::new(),
            server_token: String::new(),
            last_folder_sync: None,
            last_server_sync: None,
            last_error: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, uniffi::Record)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub profile_name: String,
    /// "kg" or "lb" (display only; files always hold kg).
    pub weight_unit: String,
    /// "km" or "mi".
    pub distance_unit: String,
    /// "cm" or "in".
    pub size_unit: String,
    /// 0 = Sunday, 1 = Monday.
    pub week_start: u8,
    /// "dark", "light" or "system".
    pub theme: String,
    #[serde(deserialize_with = "de_u32")]
    pub default_rest: u32,
    #[serde(deserialize_with = "de_u32")]
    pub weekly_goal: u32,
    /// "any" or "template".
    pub previous_from: String,
    pub sync: SyncSettings,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            profile_name: "Lifter".into(),
            weight_unit: "kg".into(),
            distance_unit: "km".into(),
            size_unit: "cm".into(),
            week_start: 1,
            theme: "system".into(),
            default_rest: 120,
            weekly_goal: 3,
            previous_from: "any".into(),
            sync: SyncSettings::default(),
        }
    }
}

/// The whole notebook, as stored locally and as `ironnote.json` in a sync folder.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Db {
    #[serde(default = "format_name")]
    pub format: String,
    #[serde(default = "format_version")]
    pub version: u32,
    #[serde(default)]
    pub device_id: String,
    #[serde(default)]
    pub exercises: Vec<Exercise>,
    #[serde(default)]
    pub workouts: Vec<Workout>,
    #[serde(default)]
    pub templates: Vec<Template>,
    #[serde(default)]
    pub folders: Vec<Folder>,
    #[serde(default)]
    pub measurements: Vec<Measurement>,
    #[serde(default)]
    pub settings: Settings,
    #[serde(default, deserialize_with = "de_millis")]
    pub settings_updated_at: Millis,
}

fn format_name() -> String {
    "ironnote".into()
}
fn format_version() -> u32 {
    1
}

/// Records that take part in record-by-record merging.
pub trait Record {
    fn id(&self) -> &str;
    fn updated_at(&self) -> Millis;
    fn deleted(&self) -> bool;
}

macro_rules! record {
    ($($t:ty),*) => {$(
        impl Record for $t {
            fn id(&self) -> &str { &self.id }
            fn updated_at(&self) -> Millis { self.updated_at }
            fn deleted(&self) -> bool { self.deleted }
        }
    )*};
}
record!(Exercise, Workout, Template, Folder, Measurement);
