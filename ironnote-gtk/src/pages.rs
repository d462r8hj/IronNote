//! History, exercises, templates, measurements and sync/settings pages.

use std::collections::BTreeMap;
use std::rc::Rc;

use adw::prelude::*;
use gtk::{gio, glib};
use ironnote_core::{Workout, measure_keys, measure_label_for, measure_unit_for, now_millis};

use crate::ctx::Ctx;
use crate::util::*;

// ---------------- history ----------------

pub fn history(ctx: &Rc<Ctx>) -> adw::ToolbarView {
    let (view, _, content) = page("History");
    let rebuild = {
        let (ctx, content) = (ctx.clone(), content.clone());
        move || {
            clear(&content);
            let ws = ctx.nb.workouts();
            if ws.is_empty() {
                content.append(&empty_state("x-office-calendar-symbolic", "No workouts yet", "Finished workouts appear here."));
                return;
            }
            let mut months: BTreeMap<(i32, u32), Vec<Workout>> = BTreeMap::new();
            for w in ws {
                let d = local(w.started_at);
                months.entry((chrono::Datelike::year(&d), chrono::Datelike::month(&d))).or_default().push(w);
            }
            for ((_, _), list) in months.into_iter().rev() {
                let title = local(list[0].started_at).format("%B %Y").to_string();
                let group = adw::PreferencesGroup::builder().title(title).build();
                for w in list {
                    group.add(&workout_row(&ctx, &w));
                }
                content.append(&group);
            }
        }
    };
    rebuild();
    ctx.on_refresh(rebuild);
    view
}

fn workout_row(ctx: &Rc<Ctx>, w: &Workout) -> adw::ExpanderRow {
    let units = ctx.units();
    let subtitle = format!(
        "{} · {} · {}",
        local(w.started_at).format("%a %-d %b, %H:%M"),
        workout_duration(w),
        units.weight(Some(ironnote_core::store::workout_volume(w)))
    );
    let row = adw::ExpanderRow::builder().title(glib::markup_escape_text(&w.name)).subtitle(subtitle).build();
    let prs = ctx.nb.count_prs(w.clone());
    if prs > 0 {
        let badge = label(&format!("{prs} PR"), &["ds-badge-positive", "ds-caption"]);
        badge.set_valign(gtk::Align::Center);
        row.add_suffix(&badge);
    }
    for e in &w.exercises {
        let labels = set_labels(e);
        let sets = e
            .sets
            .iter()
            .zip(&labels)
            .map(|(s, l)| format!("{l}: {}", units.set_summary(s)))
            .collect::<Vec<_>>()
            .join("    ");
        let r = adw::ActionRow::builder()
            .title(glib::markup_escape_text(&ctx.exercise_name(&e.exercise_id)))
            .subtitle(glib::markup_escape_text(&sets))
            .build();
        r.set_subtitle_lines(3);
        row.add_row(&r);
    }
    if let Some(n) = &w.note {
        row.add_row(&adw::ActionRow::builder().title("Note").subtitle(glib::markup_escape_text(n)).build());
    }
    let del = adw::ActionRow::builder().title("Delete workout").build();
    del.add_css_class("ds-negative");
    let btn = gtk::Button::from_icon_name("user-trash-symbolic");
    btn.add_css_class("flat");
    btn.set_valign(gtk::Align::Center);
    del.add_suffix(&btn);
    del.set_activatable_widget(Some(&btn));
    let (c, id) = (ctx.clone(), w.id.clone());
    btn.connect_clicked(move |_| {
        if c.ok(c.nb.delete_workout(id.clone())).is_some() {
            c.refresh();
        }
    });
    row.add_row(&del);
    row
}

// ---------------- exercises ----------------

pub fn exercises(ctx: &Rc<Ctx>) -> adw::ToolbarView {
    let (view, header, content) = page("Exercises");
    let add = gtk::Button::from_icon_name("list-add-symbolic");
    add.set_tooltip_text(Some("New exercise"));
    header.pack_end(&add);
    let search = gtk::SearchEntry::builder().placeholder_text("Search exercises").build();
    let list_box = gtk::Box::new(gtk::Orientation::Vertical, 0);
    content.append(&search);
    content.append(&list_box);
    let rebuild: Rc<dyn Fn()> = {
        let (ctx, list_box, search) = (ctx.clone(), list_box.clone(), search.clone());
        Rc::new(move || {
            clear(&list_box);
            let q = search.text().to_lowercase();
            let units = ctx.units();
            let group = adw::PreferencesGroup::new();
            for e in ctx.nb.exercises() {
                if !q.is_empty()
                    && !e.name.to_lowercase().contains(&q)
                    && !e.body_part.to_lowercase().contains(&q)
                    && !e.category.to_lowercase().contains(&q)
                {
                    continue;
                }
                let sub = format!("{} · {}{}", e.body_part, e.category, if e.custom { " · Custom" } else { "" });
                let row = adw::ExpanderRow::builder()
                    .title(glib::markup_escape_text(&e.name))
                    .subtitle(glib::markup_escape_text(&sub))
                    .build();
                let (ctx2, id, row2, instr) = (ctx.clone(), e.id.clone(), row.clone(), e.instructions.clone());
                // history is filled in when the row is first opened
                row.connect_expanded_notify(move |r| {
                    if !r.is_expanded() || r.widget_name() == "filled" {
                        return;
                    }
                    r.set_widget_name("filled");
                    if let Some(how) = &instr {
                        let a = adw::ActionRow::builder().title(glib::markup_escape_text(how)).build();
                        a.set_title_lines(0);
                        row2.add_row(&a);
                    }
                    let hist = ctx2.nb.exercise_history(id.clone());
                    if hist.is_empty() {
                        row2.add_row(&adw::ActionRow::builder().title("Not trained yet").build());
                        return;
                    }
                    let best = hist.iter().map(|h| h.e1rm).fold(0.0, f64::max);
                    let heaviest = hist.iter().map(|h| h.max_weight).fold(0.0, f64::max);
                    row2.add_row(
                        &adw::ActionRow::builder()
                            .title("Best estimated 1RM · heaviest · sessions")
                            .subtitle(format!(
                                "{} · {} · {}",
                                units.weight(Some(best)),
                                units.weight(Some(heaviest)),
                                hist.len()
                            ))
                            .build(),
                    );
                    for h in hist.iter().take(10) {
                        let sets = h.sets.iter().map(|s| units.set_summary(s)).collect::<Vec<_>>().join("   ");
                        let r = adw::ActionRow::builder()
                            .title(format!("{} · {}", local(h.at).format("%-d %b %Y"), glib::markup_escape_text(&h.workout_name)))
                            .subtitle(glib::markup_escape_text(&sets))
                            .build();
                        r.set_subtitle_lines(2);
                        row2.add_row(&r);
                    }
                });
                group.add(&row);
            }
            list_box.append(&group);
        })
    };
    rebuild();
    {
        let rebuild = rebuild.clone();
        search.connect_search_changed(move |_| rebuild());
    }
    {
        let (c, rebuild) = (ctx.clone(), rebuild.clone());
        add.connect_clicked(move |b| crate::workout::new_exercise_dialog(&c, b, "", |_| {}));
        ctx.on_refresh(move || rebuild());
    }
    view
}

// ---------------- templates ----------------

pub fn templates(ctx: &Rc<Ctx>) -> adw::ToolbarView {
    let (view, _, content) = page("Templates");
    let rebuild = {
        let (ctx, content) = (ctx.clone(), content.clone());
        move || {
            clear(&content);
            if ctx.active.borrow().is_some() {
                content.append(&label("A workout is running. Finish it to start another.", &["ds-callout", "ds-text-secondary"]));
            }
            let group = adw::PreferencesGroup::new();
            for t in ctx.nb.templates() {
                group.add(&crate::workout::template_row(&ctx, &t));
            }
            content.append(&group);
        }
    };
    rebuild();
    ctx.on_refresh(rebuild);
    view
}

// ---------------- measurements ----------------

pub fn measurements(ctx: &Rc<Ctx>) -> adw::ToolbarView {
    let (view, _, content) = page("Measurements");
    let keys = measure_keys();
    let labels: Vec<String> = keys.iter().map(|k| measure_label_for(k.clone())).collect();
    let add_group = adw::PreferencesGroup::new();
    let key_row = adw::ComboRow::builder()
        .title("Measurement")
        .model(&gtk::StringList::new(&labels.iter().map(String::as_str).collect::<Vec<_>>()))
        .build();
    let value_row = adw::EntryRow::builder().title(format!("Value ({})", measure_unit_for(keys[0].clone()))).build();
    value_row.set_input_purpose(gtk::InputPurpose::Number);
    let add = gtk::Button::with_label("Add");
    add.add_css_class("suggested-action");
    add.set_valign(gtk::Align::Center);
    value_row.add_suffix(&add);
    add_group.add(&key_row);
    add_group.add(&value_row);
    content.append(&add_group);
    let list_box = gtk::Box::new(gtk::Orientation::Vertical, 0);
    content.append(&list_box);

    let rebuild: Rc<dyn Fn()> = {
        let (ctx, list_box, key_row, keys, value_row) = (ctx.clone(), list_box.clone(), key_row.clone(), keys.clone(), value_row.clone());
        Rc::new(move || {
            clear(&list_box);
            let key = keys[key_row.selected() as usize].clone();
            let unit = measure_unit_for(key.clone());
            value_row.set_title(&format!("Value ({unit})"));
            let group = adw::PreferencesGroup::builder().title(measure_label_for(key.clone())).build();
            let points: Vec<_> = ctx.nb.measurements().into_iter().filter(|m| m.key == key).collect();
            if points.is_empty() {
                group.add(&adw::ActionRow::builder().title("Nothing recorded yet").build());
            }
            for m in points {
                let row = adw::ActionRow::builder().title(local(m.at).format("%-d %b %Y, %H:%M").to_string()).build();
                let v = label(&format!("{} {unit}", num(m.value)), &["ds-numeric"]);
                row.add_suffix(&v);
                let del = gtk::Button::from_icon_name("user-trash-symbolic");
                del.add_css_class("flat");
                del.set_valign(gtk::Align::Center);
                let (c, id) = (ctx.clone(), m.id.clone());
                del.connect_clicked(move |_| {
                    if c.ok(c.nb.delete_measurement(id.clone())).is_some() {
                        c.refresh();
                    }
                });
                row.add_suffix(&del);
                group.add(&row);
            }
            list_box.append(&group);
        })
    };
    rebuild();
    {
        let rebuild = rebuild.clone();
        key_row.connect_selected_notify(move |_| rebuild());
    }
    {
        let (ctx, keys, key_row, entry) = (ctx.clone(), keys.clone(), key_row.clone(), value_row.clone());
        let value_row = entry.clone();
        let submit = move || {
            let Some(v) = parse_num(&value_row.text()) else {
                ctx.toast("Enter a number");
                return;
            };
            let key = keys[key_row.selected() as usize].clone();
            if ctx.ok(ctx.nb.add_measurement(key, v, now_millis())).is_some() {
                value_row.set_text("");
                ctx.refresh();
            }
        };
        let submit = Rc::new(submit);
        let s2 = submit.clone();
        add.connect_clicked(move |_| s2());
        entry.connect_entry_activated(move |_| submit());
    }
    ctx.on_refresh(move || rebuild());
    view
}

// ---------------- sync and settings ----------------

pub fn settings(ctx: &Rc<Ctx>) -> adw::ToolbarView {
    let (view, _, content) = page("Sync & Settings");
    let rebuild = {
        let (ctx, content) = (ctx.clone(), content.clone());
        move || {
            clear(&content);
            let s = ctx.settings();
            let sync = s.sync.clone();

            let group = adw::PreferencesGroup::builder()
                .title("Sync folder")
                .description(
                    "Ironnote writes ironnote.json plus workouts.csv, measurements.csv and exercises.csv after every \
                     change, once a minute and when the window becomes active. Put the folder in Syncthing, \
                     Nextcloud or Dropbox and choose the same folder on every device.",
                )
                .build();
            match sync.folder_path.clone().filter(|_| sync.folder_enabled) {
                Some(path) => {
                    let row = adw::ActionRow::builder().title("Folder").subtitle(glib::markup_escape_text(&path)).build();
                    row.set_subtitle_selectable(true);
                    let change = gtk::Button::with_label("Change…");
                    change.set_valign(gtk::Align::Center);
                    connect_choose_folder(&ctx, &change, sync.write_csv);
                    row.add_suffix(&change);
                    group.add(&row);
                    let status = match (&sync.last_error, sync.last_folder_sync) {
                        (Some(e), _) => adw::ActionRow::builder().title("Last sync failed").subtitle(glib::markup_escape_text(e)).build(),
                        (None, Some(at)) => adw::ActionRow::builder()
                            .title("Last sync")
                            .subtitle(local(at).format("%-d %b, %H:%M:%S").to_string())
                            .build(),
                        _ => adw::ActionRow::builder().title("Not synced yet").build(),
                    };
                    if sync.last_error.is_some() {
                        status.add_css_class("ds-warning");
                    }
                    let now = gtk::Button::with_label("Sync now");
                    now.set_valign(gtk::Align::Center);
                    let c = ctx.clone();
                    now.connect_clicked(move |_| c.sync(true));
                    status.add_suffix(&now);
                    group.add(&status);
                    let csv = adw::SwitchRow::builder().title("Also write CSV tables").active(sync.write_csv).build();
                    let (c, p) = (ctx.clone(), path.clone());
                    csv.connect_active_notify(move |r| {
                        c.flush_active();
                        let _ = c.ok(c.nb.set_sync_folder(Some(p.clone()), r.is_active()));
                        c.refresh();
                    });
                    group.add(&csv);
                    let off = adw::ActionRow::builder().title("Turn off the sync folder").build();
                    let b = gtk::Button::with_label("Turn off");
                    b.add_css_class("destructive-action");
                    b.set_valign(gtk::Align::Center);
                    let c = ctx.clone();
                    b.connect_clicked(move |_| {
                        let _ = c.ok(c.nb.set_sync_folder(None, true));
                        c.refresh();
                    });
                    off.add_suffix(&b);
                    group.add(&off);
                }
                None => {
                    let row = adw::ActionRow::builder().title("No sync folder").subtitle("The notebook stays on this device.").build();
                    let b = gtk::Button::with_label("Choose a folder…");
                    b.add_css_class("suggested-action");
                    b.set_valign(gtk::Align::Center);
                    connect_choose_folder(&ctx, &b, true);
                    row.add_suffix(&b);
                    group.add(&row);
                }
            }
            content.append(&group);

            let units = adw::PreferencesGroup::builder().title("Units and goals").build();
            let weight = adw::ComboRow::builder()
                .title("Weight")
                .model(&gtk::StringList::new(&["Kilograms (kg)", "Pounds (lb)"]))
                .selected(if s.weight_unit == "lb" { 1 } else { 0 })
                .build();
            let c = ctx.clone();
            weight.connect_selected_notify(move |r| {
                let mut s = c.settings();
                s.weight_unit = if r.selected() == 1 { "lb" } else { "kg" }.into();
                if c.ok(c.nb.update_settings(s)).is_some() {
                    c.refresh();
                }
            });
            units.add(&weight);
            let goal = adw::SpinRow::with_range(1.0, 14.0, 1.0);
            goal.set_title("Weekly goal (workouts)");
            goal.set_value(s.weekly_goal as f64);
            let c = ctx.clone();
            goal.connect_value_notify(move |r| {
                let mut s = c.settings();
                s.weekly_goal = r.value() as u32;
                let _ = c.ok(c.nb.update_settings(s));
            });
            units.add(&goal);
            let rest = adw::SpinRow::with_range(15.0, 600.0, 15.0);
            rest.set_title("Default rest (seconds)");
            rest.set_value(s.default_rest as f64);
            let c = ctx.clone();
            rest.connect_value_notify(move |r| {
                let mut s = c.settings();
                s.default_rest = r.value() as u32;
                let _ = c.ok(c.nb.update_settings(s));
            });
            units.add(&rest);
            let week = adw::ComboRow::builder()
                .title("Week starts on")
                .model(&gtk::StringList::new(&["Monday", "Sunday"]))
                .selected(if s.week_start == 0 { 1 } else { 0 })
                .build();
            let c = ctx.clone();
            week.connect_selected_notify(move |r| {
                let mut s = c.settings();
                s.week_start = if r.selected() == 1 { 0 } else { 1 };
                if c.ok(c.nb.update_settings(s)).is_some() {
                    c.refresh();
                }
            });
            units.add(&week);
            content.append(&units);

            let import = adw::PreferencesGroup::builder()
                .title("Import")
                .description(
                    "Per-set exports of other trackers (Date, Workout Name, Exercise Name, Set Order, Weight, Reps, …). \
                     Importing the same file twice does not duplicate workouts.",
                )
                .build();
            let lb = adw::SwitchRow::builder().title("Weights in the file are in pounds").build();
            import.add(&lb);
            let row = adw::ActionRow::builder().title("Workouts CSV").build();
            let b = gtk::Button::with_label("Import…");
            b.set_valign(gtk::Align::Center);
            let c = ctx.clone();
            b.connect_clicked(move |_| {
                let dialog = gtk::FileDialog::builder().title("Import workouts CSV").build();
                let (c, lb) = (c.clone(), lb.clone());
                dialog.open(Some(&c.window.clone()), None::<&gio::Cancellable>, move |res| {
                    let Ok(file) = res else { return };
                    let Some(path) = file.path() else { return };
                    match std::fs::read_to_string(&path) {
                        Ok(text) => {
                            if let Some(r) = c.ok(c.nb.import_csv(text, lb.is_active())) {
                                c.toast(&format!(
                                    "Imported {} workouts, {} new exercises ({} already here, {} rows skipped)",
                                    r.workouts_added, r.exercises_added, r.workouts_already_present, r.rows_skipped
                                ));
                                c.refresh();
                            }
                        }
                        Err(e) => c.alert("The file could not be read", &e.to_string()),
                    }
                });
            });
            row.add_suffix(&b);
            import.add(&row);
            content.append(&import);

            let device = adw::PreferencesGroup::builder().title("This device").build();
            let r = adw::ActionRow::builder().title("Notebook").subtitle(glib::markup_escape_text(&ctx.notebook_path)).build();
            r.set_subtitle_selectable(true);
            device.add(&r);
            content.append(&device);
        }
    };
    rebuild();
    ctx.on_refresh(rebuild);
    view
}

fn connect_choose_folder(ctx: &Rc<Ctx>, button: &gtk::Button, write_csv: bool) {
    let ctx = ctx.clone();
    button.connect_clicked(move |_| {
        let dialog = gtk::FileDialog::builder().title("Choose a sync folder").build();
        let c = ctx.clone();
        dialog.select_folder(Some(&ctx.window.clone()), None::<&gio::Cancellable>, move |res| {
            let Ok(folder) = res else { return };
            let Some(path) = folder.path() else {
                c.alert("This folder cannot be used", "Choose a folder on this computer or a mounted share.");
                return;
            };
            c.flush_active();
            if c.ok(c.nb.set_sync_folder(Some(path.to_string_lossy().into_owned()), write_csv)).is_some() {
                c.toast("Sync folder set");
            }
            c.refresh();
        });
    });
}
