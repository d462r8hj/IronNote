//! C ABI for front ends without UniFFI bindings (the WinUI 3 app): one JSON
//! request in, one JSON answer out, the same pattern as Recipe-Journal's core.
//!
//! Request:  `{"cmd": "start_workout", "templateId": "…"}`
//! Answer:   `{"ok": true, "data": …}` or `{"ok": false, "error": "…"}`
//!
//! Records use the camelCase JSON of `ironnote.json` (see docs/SYNC.md).
//! `open` must come first; it opens (or creates) the notebook file.

use std::ffi::{CStr, CString, c_char};
use std::sync::Mutex;

use ironnote_core::{Notebook, Settings, Workout};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

static NOTEBOOK: Mutex<Option<Notebook>> = Mutex::new(None);

fn arg<T: DeserializeOwned>(req: &Value, key: &str) -> Result<T, String> {
    serde_json::from_value(req.get(key).cloned().unwrap_or(Value::Null)).map_err(|e| format!("\"{key}\": {e}"))
}

fn to<T: serde::Serialize>(v: T) -> Result<Value, String> {
    serde_json::to_value(v).map_err(|e| e.to_string())
}

fn handle(req: &Value) -> Result<Value, String> {
    let cmd = req.get("cmd").and_then(Value::as_str).ok_or("missing \"cmd\"")?;
    // commands that need no notebook
    match cmd {
        "open" => {
            let path: String = arg(req, "path")?;
            let nb = Notebook::open_at(std::path::Path::new(&path)).map_err(|e| e.to_string())?;
            let id = nb.device_id();
            *NOTEBOOK.lock().unwrap_or_else(|p| p.into_inner()) = Some(nb);
            return to(id);
        }
        "meta" => {
            let measures: Vec<Value> = ironnote_core::MEASURE_KEYS
                .iter()
                .map(|k| json!({"key": k, "label": ironnote_core::measure_label(k), "unit": ironnote_core::measure_unit(k)}))
                .collect();
            return Ok(json!({
                "bodyParts": ironnote_core::body_parts(),
                "categories": ironnote_core::categories(),
                "measures": measures,
            }));
        }
        "new_id" => return to(ironnote_core::new_id()),
        "workout_volume" => return to(ironnote_core::store::workout_volume(&arg::<Workout>(req, "workout")?)),
        "e1rm" => return to(ironnote_core::store::e1rm(arg(req, "weight")?, arg(req, "reps")?)),
        _ => {}
    }
    let guard = NOTEBOOK.lock().unwrap_or_else(|p| p.into_inner());
    let nb = guard.as_ref().ok_or("The notebook is not open.")?;
    let core = |r: Result<Value, ironnote_core::CoreError>| r.map_err(|e| e.to_string());
    match cmd {
        "exercises" => to(nb.exercises()),
        "templates" => to(nb.templates()),
        "folders" => to(nb.folders()),
        "workouts" => to(nb.workouts()),
        "active_workout" => to(nb.active_workout()),
        "measurements" => to(nb.measurements()),
        "settings" => to(nb.settings()),
        "start_workout" => core(nb.start_workout(arg(req, "templateId")?).map(|w| json!(w))),
        "save_workout" => core(nb.save_workout(arg(req, "workout")?).map(|w| json!(w))),
        "finish_workout" => core(nb.finish_workout(arg(req, "workout")?).map(|w| json!(w))),
        "delete_workout" => core(nb.delete_workout(arg(req, "id")?).map(|_| Value::Null)),
        "add_exercise" => core(
            nb.add_exercise(arg(req, "name")?, arg(req, "bodyPart")?, arg(req, "category")?).map(|e| json!(e)),
        ),
        "add_measurement" => {
            core(nb.add_measurement(arg(req, "key")?, arg(req, "value")?, arg(req, "at")?).map(|m| json!(m)))
        }
        "delete_measurement" => core(nb.delete_measurement(arg(req, "id")?).map(|_| Value::Null)),
        "update_settings" => core(nb.update_settings(arg::<Settings>(req, "settings")?).map(|_| Value::Null)),
        "set_sync_folder" => {
            let write_csv = req.get("writeCsv").and_then(Value::as_bool).unwrap_or(true);
            core(nb.set_sync_folder(arg(req, "path")?, write_csv).map(|r| json!(r)))
        }
        "sync_now" => core(nb.sync_now().map(|r| json!(r))),
        "import_csv" => {
            let lb = req.get("weightsInLb").and_then(Value::as_bool).unwrap_or(false);
            core(nb.import_csv(arg(req, "text")?, lb).map(|r| json!(r)))
        }
        "previous_sets" => to(nb.previous_sets(arg(req, "exerciseId")?, arg(req, "before")?)),
        "exercise_history" => to(nb.exercise_history(arg(req, "exerciseId")?)),
        "count_prs" => to(nb.count_prs(arg(req, "workout")?)),
        other => Err(format!("unknown command \"{other}\"")),
    }
}

/// Handles one JSON request and returns the JSON answer.
pub fn call(request: &str) -> String {
    let answer = match serde_json::from_str::<Value>(request) {
        Ok(req) => match std::panic::catch_unwind(|| handle(&req)) {
            Ok(Ok(data)) => json!({"ok": true, "data": data}),
            Ok(Err(e)) => json!({"ok": false, "error": e}),
            Err(_) => json!({"ok": false, "error": "Internal error in the core"}),
        },
        Err(e) => json!({"ok": false, "error": format!("Invalid request: {e}")}),
    };
    answer.to_string()
}

/// C entry point. Release the returned string with `in_free`.
///
/// # Safety
/// `request` must be a valid NUL-terminated UTF-8 string (or null).
#[unsafe(no_mangle)]
#[allow(unsafe_code)]
pub unsafe extern "C" fn in_call(request: *const c_char) -> *mut c_char {
    let req = if request.is_null() { "" } else { unsafe { CStr::from_ptr(request) }.to_str().unwrap_or("") };
    CString::new(call(req)).unwrap_or_default().into_raw()
}

/// Releases a string returned by `in_call`.
///
/// # Safety
/// `s` must come from `in_call` and be released only once.
#[unsafe(no_mangle)]
#[allow(unsafe_code)]
pub unsafe extern "C" fn in_free(s: *mut c_char) {
    if !s.is_null() {
        drop(unsafe { CString::from_raw(s) });
    }
}

#[cfg(test)]
mod tests {
    use super::call;
    use serde_json::Value;

    fn ok(req: &str) -> Value {
        let v: Value = serde_json::from_str(&call(req)).unwrap();
        assert_eq!(v["ok"], true, "{req} → {v}");
        v["data"].clone()
    }

    #[test]
    fn workout_round_trip_over_json() {
        let dir = std::env::temp_dir().join(format!("ironnote-ffi-{}", std::process::id()));
        let sync = dir.join("sync");
        std::fs::create_dir_all(&sync).unwrap();
        let path = dir.join("notebook.json");
        ok(&serde_json::json!({"cmd": "open", "path": path}).to_string());
        assert_eq!(ok(r#"{"cmd":"templates"}"#).as_array().unwrap().len(), 3);
        ok(&serde_json::json!({"cmd": "set_sync_folder", "path": sync, "writeCsv": true}).to_string());

        let mut w = ok(r#"{"cmd":"start_workout","templateId":null}"#);
        w["exercises"] = serde_json::json!([{
            "id": "we1", "exerciseId": "ex-squat-barbell", "restSeconds": 120,
            "sets": [{"id": "s1", "kind": "normal", "weight": 100, "reps": 5, "done": true}]
        }]);
        let done = ok(&serde_json::json!({"cmd": "finish_workout", "workout": w}).to_string());
        assert!(done["finishedAt"].is_number());
        assert_eq!(ok(r#"{"cmd":"workouts"}"#).as_array().unwrap().len(), 1);
        let csv = std::fs::read_to_string(sync.join("workouts.csv")).unwrap();
        assert!(csv.contains(",Squat (Barbell),1,100,kg,5,"));

        let err: Value = serde_json::from_str(&call(r#"{"cmd":"nope"}"#)).unwrap();
        assert_eq!(err["ok"], false);
        assert!(ok(r#"{"cmd":"meta"}"#)["measures"].as_array().unwrap().len() == 18);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
