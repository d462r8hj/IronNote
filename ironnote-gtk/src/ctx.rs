//! Application state: the core `Notebook`, the workout being logged and the
//! hooks the pages register to rebuild themselves.

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;
use std::time::Duration;

use adw::prelude::*;
use gtk::glib;
use ironnote_core::{CoreError, Notebook, SetEntry, Settings, Workout};

use crate::util::Units;

pub struct Ctx {
    pub nb: Notebook,
    pub notebook_path: String,
    pub window: adw::ApplicationWindow,
    pub toasts: adw::ToastOverlay,
    /// The workout being logged; edits land here first and are saved shortly after.
    pub active: RefCell<Option<Workout>>,
    /// Shown once after finishing.
    pub last_finished: RefCell<Option<Workout>>,
    pub previous: RefCell<HashMap<String, Vec<SetEntry>>>,
    refreshers: RefCell<Vec<Box<dyn Fn()>>>,
    /// Labels that show the running workout's volume / set count.
    pub live_stats: RefCell<Option<(gtk::Label, gtk::Label)>>,
    save_generation: Cell<u64>,
}

impl Ctx {
    pub fn new(nb: Notebook, notebook_path: String, window: adw::ApplicationWindow, toasts: adw::ToastOverlay) -> Rc<Self> {
        let active = nb.active_workout();
        let ctx = Rc::new(Self {
            nb,
            notebook_path,
            window,
            toasts,
            active: RefCell::new(active),
            last_finished: RefCell::new(None),
            previous: RefCell::new(HashMap::new()),
            refreshers: RefCell::new(vec![]),
            live_stats: RefCell::new(None),
            save_generation: Cell::new(0),
        });
        ctx.refresh_previous();
        ctx
    }

    pub fn settings(&self) -> Settings {
        self.nb.settings()
    }

    pub fn units(&self) -> Units {
        Units { lb: self.nb.settings().weight_unit == "lb" }
    }

    pub fn exercise_name(&self, id: &str) -> String {
        self.nb.exercises().into_iter().find(|e| e.id == id).map(|e| e.name).unwrap_or_else(|| id.to_string())
    }

    pub fn on_refresh(&self, f: impl Fn() + 'static) {
        self.refreshers.borrow_mut().push(Box::new(f));
    }

    /// Rebuilds every page from the notebook.
    pub fn refresh(&self) {
        // Pages call back into the context while rebuilding; take the list out meanwhile.
        let list = std::mem::take(&mut *self.refreshers.borrow_mut());
        for f in &list {
            f();
        }
        let mut cur = self.refreshers.borrow_mut();
        let added = std::mem::take(&mut *cur);
        *cur = list;
        cur.extend(added);
    }

    pub fn toast(&self, msg: &str) {
        self.toasts.add_toast(adw::Toast::new(msg));
    }

    pub fn alert(&self, heading: &str, body: &str) {
        let d = adw::AlertDialog::new(Some(heading), Some(body));
        d.add_response("ok", "OK");
        d.present(Some(&self.window));
    }

    /// Shows a core error; `None` on failure.
    pub fn ok<T>(&self, r: Result<T, CoreError>) -> Option<T> {
        match r {
            Ok(v) => Some(v),
            Err(e) => {
                self.alert("Something went wrong", &e.to_string());
                None
            }
        }
    }

    pub fn refresh_previous(&self) {
        let Some(w) = self.active.borrow().clone() else { return };
        let mut prev = self.previous.borrow_mut();
        for e in &w.exercises {
            prev.entry(e.exercise_id.clone())
                .or_insert_with(|| self.nb.previous_sets(e.exercise_id.clone(), w.started_at));
        }
    }

    /// Changes the running workout without rebuilding the page, and saves it
    /// after a short pause so typing does not rewrite the sync folder per key.
    pub fn edit_active(self: &Rc<Self>, change: impl FnOnce(&mut Workout)) {
        {
            let mut a = self.active.borrow_mut();
            let Some(w) = a.as_mut() else { return };
            change(w);
        }
        self.update_live_stats();
        let generation = self.save_generation.get() + 1;
        self.save_generation.set(generation);
        let ctx = self.clone();
        glib::timeout_add_local_once(Duration::from_millis(700), move || {
            if ctx.save_generation.get() == generation {
                ctx.flush_active();
            }
        });
    }

    /// Changes the running workout and rebuilds the pages (structure changed).
    pub fn change_active(self: &Rc<Self>, change: impl FnOnce(&mut Workout)) {
        self.edit_active(change);
        self.refresh();
    }

    pub fn flush_active(&self) {
        self.save_generation.set(self.save_generation.get() + 1);
        let Some(w) = self.active.borrow().clone() else { return };
        if let Some(saved) = self.ok(self.nb.save_workout(w))
            && let Some(a) = self.active.borrow_mut().as_mut()
        {
            a.updated_at = saved.updated_at;
        }
    }

    fn update_live_stats(&self) {
        let (Some(w), Some((vol, sets))) = (self.active.borrow().clone(), self.live_stats.borrow().clone()) else {
            return;
        };
        vol.set_text(&self.units().weight(Some(ironnote_core::store::workout_volume(&w))));
        sets.set_text(&w.exercises.iter().flat_map(|e| &e.sets).filter(|s| s.done).count().to_string());
    }

    pub fn start_workout(self: &Rc<Self>, template_id: Option<String>) {
        if self.active.borrow().is_some() {
            return;
        }
        if let Some(w) = self.ok(self.nb.start_workout(template_id)) {
            *self.active.borrow_mut() = Some(w);
            *self.last_finished.borrow_mut() = None;
            self.refresh_previous();
            self.refresh();
        }
    }

    pub fn finish_active(self: &Rc<Self>) {
        let Some(w) = self.active.borrow().clone() else { return };
        if let Some(done) = self.ok(self.nb.finish_workout(w)) {
            *self.active.borrow_mut() = None;
            *self.last_finished.borrow_mut() = Some(done);
            self.refresh();
        }
    }

    pub fn discard_active(self: &Rc<Self>) {
        let Some(w) = self.active.borrow().clone() else { return };
        let id = w.id.clone();
        let _ = self.nb.save_workout(w);
        if self.ok(self.nb.delete_workout(id)).is_some() {
            *self.active.borrow_mut() = None;
            self.refresh();
        }
    }

    /// Merges what other devices wrote and writes ours (docs/SYNC.md).
    /// Quiet unless asked: automatic runs only record the error in the settings.
    pub fn sync(self: &Rc<Self>, user_initiated: bool) {
        if !self.nb.settings().sync.folder_enabled {
            return;
        }
        self.flush_active();
        match self.nb.sync_now() {
            Ok(_) if user_initiated => self.toast("Synced"),
            Ok(_) => {}
            Err(e) if user_initiated => self.alert("Sync failed", &e.to_string()),
            Err(_) => {}
        }
        // Another device may have started, changed, finished or discarded the running workout.
        let remote = self.nb.active_workout();
        let local_id = self.active.borrow().as_ref().map(|w| w.id.clone());
        if remote.as_ref().map(|w| &w.id) != local_id.as_ref() {
            *self.active.borrow_mut() = remote;
            self.refresh_previous();
        } else {
            let local = self.active.borrow().clone();
            if let (Some(r), Some(l)) = (remote, local)
                && r.updated_at > l.updated_at
            {
                *self.active.borrow_mut() = Some(r);
            }
        }
        self.refresh();
    }
}
