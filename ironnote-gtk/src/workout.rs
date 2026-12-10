//! Workout page: start a workout, or log the running one (sets table per exercise).

use std::rc::Rc;

use adw::prelude::*;
use chrono::Datelike;
use gtk::glib;
use ironnote_core::{SetEntry, SetKind, Template, WorkoutExercise, new_id, now_millis};

use crate::ctx::Ctx;
use crate::util::*;

pub fn build(ctx: &Rc<Ctx>) -> adw::ToolbarView {
    let (view, header, content) = page("Workout");
    let finish = gtk::Button::with_label("Finish");
    finish.add_css_class("suggested-action");
    finish.set_tooltip_text(Some("Finish the workout (Ctrl+Return). Sets that are not ticked off are dropped."));
    header.pack_end(&finish);
    {
        let ctx = ctx.clone();
        finish.connect_clicked(move |_| ctx.finish_active());
    }
    let title = adw::WindowTitle::new("Workout", "");
    header.set_title_widget(Some(&title));

    // elapsed time in the subtitle
    {
        let ctx = ctx.clone();
        let title = title.clone();
        glib::timeout_add_seconds_local(1, move || {
            match ctx.active.borrow().as_ref() {
                Some(w) => title.set_subtitle(&duration(((now_millis() - w.started_at) / 1000).max(0))),
                None => title.set_subtitle(""),
            }
            glib::ControlFlow::Continue
        });
    }

    let rebuild = {
        let ctx = ctx.clone();
        let content = content.clone();
        let finish = finish.clone();
        let title = title.clone();
        move || {
            clear(&content);
            let active = ctx.active.borrow().clone();
            finish.set_visible(active.is_some());
            title.set_title(active.as_ref().map(|w| w.name.as_str()).unwrap_or("Workout"));
            *ctx.live_stats.borrow_mut() = None;
            if active.is_some() {
                build_active(&ctx, &content);
            } else if let Some(done) = ctx.last_finished.borrow().clone() {
                let prs = ctx.nb.count_prs(done.clone());
                let mut text = format!(
                    "{} · {} · {}",
                    done.name,
                    workout_duration(&done),
                    ctx.units().weight(Some(ironnote_core::store::workout_volume(&done)))
                );
                if prs > 0 {
                    text += &format!(" · {prs} personal record{}", if prs == 1 { "" } else { "s" });
                }
                let status = empty_state("object-select-symbolic", "Workout saved", &text);
                let ok = gtk::Button::with_label("Done");
                ok.add_css_class("pill");
                ok.add_css_class("suggested-action");
                ok.set_halign(gtk::Align::Center);
                let c = ctx.clone();
                ok.connect_clicked(move |_| {
                    *c.last_finished.borrow_mut() = None;
                    c.refresh();
                });
                status.set_child(Some(&ok));
                content.append(&status);
            } else {
                build_start(&ctx, &content);
            }
        }
    };
    rebuild();
    ctx.on_refresh(rebuild);
    view
}

fn build_start(ctx: &Rc<Ctx>, content: &gtk::Box) {
    let intro = gtk::Box::new(gtk::Orientation::Vertical, 10);
    intro.append(&label("Ready to train?", &["ds-title2"]));

    // workouts this week against the goal
    let s = ctx.settings();
    let goal = s.weekly_goal.max(1) as usize;
    let today = chrono::Local::now().date_naive();
    let week_start_offset = (today.weekday().num_days_from_sunday() as i64 - s.week_start as i64).rem_euclid(7);
    let start = today - chrono::Duration::days(week_start_offset);
    let count = ctx.nb.workouts().iter().filter(|w| local(w.started_at).date_naive() >= start).count();
    let dots = gtk::Box::new(gtk::Orientation::Horizontal, 6);
    for i in 0..goal.max(count) {
        let d = gtk::Label::new(Some("●"));
        d.add_css_class(if i < count { "ds-positive" } else { "ds-text-tertiary" });
        dots.append(&d);
    }
    dots.append(&label(&format!("  {count} of {goal} workouts this week"), &["ds-callout", "ds-text-secondary"]));
    intro.append(&dots);

    let start_btn = gtk::Button::with_label("Start an empty workout");
    start_btn.add_css_class("suggested-action");
    start_btn.add_css_class("pill");
    start_btn.set_halign(gtk::Align::Start);
    start_btn.set_margin_top(6);
    {
        let ctx = ctx.clone();
        start_btn.connect_clicked(move |_| ctx.start_workout(None));
    }
    intro.append(&start_btn);
    content.append(&intro);

    let group = adw::PreferencesGroup::builder().title("Templates").build();
    for t in ctx.nb.templates() {
        group.add(&template_row(ctx, &t));
    }
    content.append(&group);
}

pub fn template_row(ctx: &Rc<Ctx>, t: &Template) -> adw::ActionRow {
    let subtitle = t
        .exercises
        .iter()
        .map(|e| format!("{} × {}", e.sets.len(), ctx.exercise_name(&e.exercise_id)))
        .collect::<Vec<_>>()
        .join(", ");
    let row = adw::ActionRow::builder().title(&t.name).subtitle(glib::markup_escape_text(&subtitle)).build();
    row.set_subtitle_lines(2);
    let b = gtk::Button::with_label("Start");
    b.set_valign(gtk::Align::Center);
    b.set_sensitive(ctx.active.borrow().is_none());
    let (ctx, id) = (ctx.clone(), t.id.clone());
    b.connect_clicked(move |_| ctx.start_workout(Some(id.clone())));
    row.add_suffix(&b);
    row
}

fn build_active(ctx: &Rc<Ctx>, content: &gtk::Box) {
    let Some(w) = ctx.active.borrow().clone() else { return };
    let units = ctx.units();

    // name, stats, note
    let head = gtk::Box::new(gtk::Orientation::Vertical, 8);
    let name = gtk::Entry::builder().text(&w.name).placeholder_text("Workout name").build();
    name.add_css_class("ds-title3");
    {
        let ctx = ctx.clone();
        name.connect_changed(move |e| {
            let v = e.text().to_string();
            ctx.edit_active(|w| w.name = v);
        });
    }
    head.append(&name);
    let stats = gtk::Box::new(gtk::Orientation::Horizontal, 24);
    let vol = stat("Volume", &units.weight(Some(ironnote_core::store::workout_volume(&w))));
    let sets = stat("Sets", &w.exercises.iter().flat_map(|e| &e.sets).filter(|s| s.done).count().to_string());
    stats.append(&vol);
    stats.append(&sets);
    head.append(&stats);
    let value = |b: &gtk::Box| b.last_child().and_downcast::<gtk::Label>().expect("stat value label");
    *ctx.live_stats.borrow_mut() = Some((value(&vol), value(&sets)));
    let note = gtk::Entry::builder().text(w.note.clone().unwrap_or_default()).placeholder_text("Note").build();
    {
        let ctx = ctx.clone();
        note.connect_changed(move |e| {
            let v = e.text().to_string();
            ctx.edit_active(|w| w.note = if v.is_empty() { None } else { Some(v) });
        });
    }
    head.append(&note);
    content.append(&head);

    for e in &w.exercises {
        content.append(&exercise_block(ctx, e));
    }

    let actions = gtk::Box::new(gtk::Orientation::Horizontal, 12);
    let add = gtk::Button::with_label("Add exercises");
    add.add_css_class("pill");
    {
        let ctx = ctx.clone();
        add.connect_clicked(move |_| exercise_picker(&ctx));
    }
    let discard = gtk::Button::with_label("Discard workout");
    discard.add_css_class("destructive-action");
    discard.set_hexpand(true);
    discard.set_halign(gtk::Align::End);
    {
        let ctx = ctx.clone();
        discard.connect_clicked(move |_| {
            let d = adw::AlertDialog::new(Some("Discard this workout?"), Some("Nothing of it is kept."));
            d.add_responses(&[("cancel", "Cancel"), ("discard", "Discard")]);
            d.set_response_appearance("discard", adw::ResponseAppearance::Destructive);
            let c = ctx.clone();
            d.connect_response(Some("discard"), move |_, _| c.discard_active());
            d.present(Some(&ctx.window));
        });
    }
    actions.append(&add);
    actions.append(&discard);
    content.append(&actions);
}

/// Matching set of the last workout for each set: warm-ups to warm-ups, working sets in order.
fn previous_for_sets(e: &WorkoutExercise, prev: &[SetEntry]) -> Vec<Option<SetEntry>> {
    let warm: Vec<&SetEntry> = prev.iter().filter(|s| s.kind == SetKind::Warmup).collect();
    let work: Vec<&SetEntry> = prev.iter().filter(|s| s.kind != SetKind::Warmup).collect();
    let (mut wi, mut ni) = (0, 0);
    e.sets
        .iter()
        .map(|s| {
            if s.kind == SetKind::Warmup {
                wi += 1;
                warm.get(wi - 1).map(|x| (*x).clone())
            } else {
                ni += 1;
                work.get(ni - 1).map(|x| (*x).clone())
            }
        })
        .collect()
}

fn exercise_block(ctx: &Rc<Ctx>, e: &WorkoutExercise) -> gtk::Box {
    let units = ctx.units();
    let block = gtk::Box::new(gtk::Orientation::Vertical, 6);

    let top = gtk::Box::new(gtk::Orientation::Horizontal, 6);
    let title = label(&ctx.exercise_name(&e.exercise_id), &["ds-headline", "ds-link"]);
    title.set_hexpand(true);
    top.append(&title);
    let remove = gtk::Button::from_icon_name("user-trash-symbolic");
    remove.add_css_class("flat");
    remove.set_tooltip_text(Some("Remove exercise"));
    {
        let (ctx, id) = (ctx.clone(), e.id.clone());
        remove.connect_clicked(move |_| ctx.change_active(|w| w.exercises.retain(|x| x.id != id)));
    }
    top.append(&remove);
    block.append(&top);

    let note = gtk::Entry::builder().text(e.note.clone().unwrap_or_default()).placeholder_text("Exercise note").build();
    note.add_css_class("flat");
    {
        let (ctx, id) = (ctx.clone(), e.id.clone());
        note.connect_changed(move |n| {
            let v = n.text().to_string();
            ctx.edit_active(|w| {
                if let Some(x) = w.exercises.iter_mut().find(|x| x.id == id) {
                    x.note = if v.is_empty() { None } else { Some(v) };
                }
            });
        });
    }
    block.append(&note);

    let grid = gtk::Grid::builder().column_spacing(10).row_spacing(4).build();
    for (col, text) in ["Set", "Previous", units.label(), "Reps", "✓"].iter().enumerate() {
        let l = label(text, &["ds-caption", "ds-text-tertiary"]);
        if col >= 2 {
            l.set_xalign(1.0);
        }
        grid.attach(&l, col as i32, 0, 1, 1);
    }
    let prev_all = ctx.previous.borrow().get(&e.exercise_id).cloned().unwrap_or_default();
    let prev = previous_for_sets(e, &prev_all);
    let labels = set_labels(e);
    for (i, s) in e.sets.iter().enumerate() {
        let row = i as i32 + 1;
        let p = prev[i].clone();

        // set label = menu with the set type and delete
        let kind_btn = gtk::MenuButton::builder().label(&labels[i]).build();
        kind_btn.add_css_class("flat");
        kind_btn.add_css_class(kind_class(s.kind));
        let pop = gtk::Box::new(gtk::Orientation::Vertical, 2);
        for (k, name) in [
            (SetKind::Normal, "Normal"),
            (SetKind::Warmup, "Warm-up"),
            (SetKind::Drop, "Drop set"),
            (SetKind::Failure, "Failure"),
        ] {
            let b = gtk::Button::with_label(if k == s.kind { format!("✓ {name}") } else { name.to_string() }.as_str());
            b.add_css_class("flat");
            let (ctx, eid, sid) = (ctx.clone(), e.id.clone(), s.id.clone());
            b.connect_clicked(move |_| ctx.change_active(|w| set_mut(w, &eid, &sid, |s| s.kind = k)));
            pop.append(&b);
        }
        let del = gtk::Button::with_label("Delete set");
        del.add_css_class("flat");
        del.add_css_class("ds-negative");
        {
            let (ctx, eid, sid) = (ctx.clone(), e.id.clone(), s.id.clone());
            del.connect_clicked(move |_| {
                ctx.change_active(|w| {
                    if let Some(x) = w.exercises.iter_mut().find(|x| x.id == eid) {
                        x.sets.retain(|s| s.id != sid);
                    }
                })
            });
        }
        pop.append(&del);
        kind_btn.set_popover(Some(&gtk::Popover::builder().child(&pop).build()));
        grid.attach(&kind_btn, 0, row, 1, 1);

        let prev_label = label(&p.as_ref().map(|p| units.set_summary(p)).unwrap_or_else(|| "–".into()), &[
            "ds-callout",
            "ds-text-tertiary",
            "ds-numeric",
        ]);
        prev_label.set_hexpand(true);
        prev_label.set_ellipsize(gtk::pango::EllipsizeMode::End);
        grid.attach(&prev_label, 1, row, 1, 1);

        let weight = number_entry(units.display(s.weight), p.as_ref().and_then(|p| units.display(p.weight)), 7);
        {
            let (ctx, eid, sid) = (ctx.clone(), e.id.clone(), s.id.clone());
            weight.connect_changed(move |en| {
                let v = units.store(parse_num(&en.text()));
                ctx.edit_active(|w| set_mut(w, &eid, &sid, |s| s.weight = v));
            });
        }
        grid.attach(&weight, 2, row, 1, 1);

        let reps = number_entry(s.reps, p.as_ref().and_then(|p| p.reps), 5);
        {
            let (ctx, eid, sid) = (ctx.clone(), e.id.clone(), s.id.clone());
            reps.connect_changed(move |en| {
                let v = parse_num(&en.text());
                ctx.edit_active(|w| set_mut(w, &eid, &sid, |s| s.reps = v));
            });
        }
        grid.attach(&reps, 3, row, 1, 1);

        let done = gtk::CheckButton::builder().active(s.done).valign(gtk::Align::Center).build();
        done.set_tooltip_text(Some("Done"));
        {
            let (ctx, eid, sid) = (ctx.clone(), e.id.clone(), s.id.clone());
            done.connect_toggled(move |c| {
                let on = c.is_active();
                let p = p.clone();
                // ticking off an empty set takes over the previous values
                ctx.change_active(|w| {
                    set_mut(w, &eid, &sid, |s| {
                        if on
                            && s.weight.is_none()
                            && s.reps.is_none()
                            && let Some(p) = &p
                        {
                            s.weight = p.weight;
                            s.reps = p.reps;
                        }
                        s.done = on;
                    })
                });
            });
        }
        grid.attach(&done, 4, row, 1, 1);
        if s.done {
            for w in [&weight, &reps] {
                w.add_css_class("success");
            }
        }
    }
    block.append(&grid);

    let add_set = gtk::Button::with_label("Add set");
    add_set.add_css_class("flat");
    add_set.set_halign(gtk::Align::Start);
    {
        let (ctx, eid) = (ctx.clone(), e.id.clone());
        add_set.connect_clicked(move |_| {
            ctx.change_active(|w| {
                if let Some(x) = w.exercises.iter_mut().find(|x| x.id == eid) {
                    let last = x.sets.last().cloned();
                    x.sets.push(SetEntry {
                        id: new_id(),
                        kind: SetKind::Normal,
                        weight: last.as_ref().and_then(|s| s.weight),
                        reps: last.as_ref().and_then(|s| s.reps),
                        distance: last.as_ref().and_then(|s| s.distance),
                        seconds: last.as_ref().and_then(|s| s.seconds),
                        rpe: None,
                        done: false,
                    });
                }
            })
        });
    }
    block.append(&add_set);
    block.append(&gtk::Separator::new(gtk::Orientation::Horizontal));
    block
}

fn set_mut(w: &mut ironnote_core::Workout, eid: &str, sid: &str, f: impl FnOnce(&mut SetEntry)) {
    if let Some(s) = w.exercises.iter_mut().find(|x| x.id == eid).and_then(|x| x.sets.iter_mut().find(|s| s.id == sid)) {
        f(s);
    }
}

fn number_entry(value: Option<f64>, placeholder: Option<f64>, chars: i32) -> gtk::Entry {
    let e = gtk::Entry::builder()
        .text(value.map(num).unwrap_or_default())
        .placeholder_text(placeholder.map(num).unwrap_or_else(|| "–".into()))
        .width_chars(chars)
        .max_width_chars(chars)
        .xalign(1.0)
        .input_purpose(gtk::InputPurpose::Number)
        .build();
    e.add_css_class("ds-numeric");
    e
}

/// Dialog to pick one or more exercises (in the order clicked) or create a new one.
pub fn exercise_picker(ctx: &Rc<Ctx>) {
    let dialog = adw::Dialog::builder().title("Add exercises").content_width(460).content_height(600).build();
    let chosen: Rc<std::cell::RefCell<Vec<String>>> = Rc::default();
    let header = adw::HeaderBar::new();
    let add = gtk::Button::with_label("Add");
    add.add_css_class("suggested-action");
    add.set_sensitive(false);
    header.pack_end(&add);
    let new_btn = gtk::Button::with_label("New…");
    header.pack_start(&new_btn);

    let search = gtk::SearchEntry::builder().placeholder_text("Search exercises").build();
    search.set_margin_start(12);
    search.set_margin_end(12);
    search.set_margin_top(6);
    let list = gtk::ListBox::new();
    list.add_css_class("boxed-list");
    list.set_selection_mode(gtk::SelectionMode::None);
    list.set_margin_start(12);
    list.set_margin_end(12);
    list.set_margin_bottom(12);
    let scroll = gtk::ScrolledWindow::builder().child(&list).vexpand(true).build();
    let body = gtk::Box::new(gtk::Orientation::Vertical, 8);
    body.append(&search);
    body.append(&scroll);
    let tv = adw::ToolbarView::new();
    tv.add_top_bar(&header);
    tv.set_content(Some(&body));
    dialog.set_child(Some(&tv));

    let fill: Rc<dyn Fn()> = {
        let (ctx, list, search, chosen, add) = (ctx.clone(), list.clone(), search.clone(), chosen.clone(), add.clone());
        Rc::new(move || {
            while let Some(c) = list.first_child() {
                list.remove(&c);
            }
            let q = search.text().to_lowercase();
            for e in ctx.nb.exercises() {
                if !q.is_empty() && !e.name.to_lowercase().contains(&q) && !e.body_part.to_lowercase().contains(&q) {
                    continue;
                }
                let row = adw::ActionRow::builder()
                    .title(glib::markup_escape_text(&e.name))
                    .subtitle(glib::markup_escape_text(&format!("{} · {}", e.body_part, e.category)))
                    .activatable(true)
                    .build();
                let check = gtk::CheckButton::new();
                check.set_active(chosen.borrow().contains(&e.id));
                check.set_valign(gtk::Align::Center);
                row.add_suffix(&check);
                row.set_activatable_widget(Some(&check));
                let (chosen, add, id) = (chosen.clone(), add.clone(), e.id.clone());
                check.connect_toggled(move |c| {
                    let mut v = chosen.borrow_mut();
                    v.retain(|x| x != &id);
                    if c.is_active() {
                        v.push(id.clone());
                    }
                    add.set_sensitive(!v.is_empty());
                    add.set_label(&if v.is_empty() { "Add".into() } else { format!("Add {}", v.len()) });
                });
                list.append(&row);
            }
        })
    };
    fill();
    {
        let fill = fill.clone();
        search.connect_search_changed(move |_| fill());
    }
    {
        let (ctx, dialog, chosen) = (ctx.clone(), dialog.clone(), chosen.clone());
        add.connect_clicked(move |_| {
            let ids = chosen.borrow().clone();
            add_exercises(&ctx, &ids);
            dialog.close();
        });
    }
    {
        let (ctx, fill, chosen, add, search) = (ctx.clone(), fill.clone(), chosen.clone(), add.clone(), search.clone());
        new_btn.connect_clicked(move |b| {
            let (fill, chosen, add) = (fill.clone(), chosen.clone(), add.clone());
            new_exercise_dialog(&ctx, b, &search.text(), move |id| {
                chosen.borrow_mut().push(id);
                add.set_sensitive(true);
                add.set_label(&format!("Add {}", chosen.borrow().len()));
                fill();
            });
        });
    }
    dialog.present(Some(&ctx.window));
}

fn add_exercises(ctx: &Rc<Ctx>, ids: &[String]) {
    let rest = ctx.settings().default_rest;
    let started = ctx.active.borrow().as_ref().map(|w| w.started_at).unwrap_or_else(now_millis);
    let mut new = vec![];
    for id in ids {
        let prev = ctx.nb.previous_sets(id.clone(), started);
        let working: Vec<&SetEntry> = prev.iter().filter(|s| s.kind != SetKind::Warmup).collect();
        let n = working.len().max(1);
        let sets = (0..n)
            .map(|i| {
                let p = working.get(i);
                SetEntry {
                    id: new_id(),
                    kind: SetKind::Normal,
                    weight: p.and_then(|p| p.weight),
                    reps: p.and_then(|p| p.reps),
                    distance: p.and_then(|p| p.distance),
                    seconds: p.and_then(|p| p.seconds),
                    rpe: None,
                    done: false,
                }
            })
            .collect();
        ctx.previous.borrow_mut().insert(id.clone(), prev);
        new.push(WorkoutExercise {
            id: new_id(),
            exercise_id: id.clone(),
            note: None,
            rest_seconds: rest,
            superset_id: None,
            sets,
        });
    }
    ctx.change_active(|w| w.exercises.extend(new));
}

pub fn new_exercise_dialog(ctx: &Rc<Ctx>, parent: &impl IsA<gtk::Widget>, name: &str, created: impl Fn(String) + 'static) {
    let d = adw::AlertDialog::new(Some("New exercise"), None);
    let group = adw::PreferencesGroup::new();
    let name_row = adw::EntryRow::builder().title("Name").text(name).build();
    let parts = ironnote_core::body_parts();
    let cats = ironnote_core::categories();
    let part_row = adw::ComboRow::builder()
        .title("Body part")
        .model(&gtk::StringList::new(&parts.iter().map(String::as_str).collect::<Vec<_>>()))
        .build();
    part_row.set_selected(parts.iter().position(|p| p == "Other").unwrap_or(0) as u32);
    let cat_row = adw::ComboRow::builder()
        .title("Category")
        .model(&gtk::StringList::new(&cats.iter().map(String::as_str).collect::<Vec<_>>()))
        .build();
    group.add(&name_row);
    group.add(&part_row);
    group.add(&cat_row);
    d.set_extra_child(Some(&group));
    d.add_responses(&[("cancel", "Cancel"), ("create", "Create")]);
    d.set_response_appearance("create", adw::ResponseAppearance::Suggested);
    let ctx2 = ctx.clone();
    d.connect_response(Some("create"), move |_, _| {
        let part = parts[part_row.selected() as usize].clone();
        let cat = cats[cat_row.selected() as usize].clone();
        if let Some(e) = ctx2.ok(ctx2.nb.add_exercise(name_row.text().to_string(), part, cat)) {
            created(e.id);
            ctx2.refresh();
        }
    });
    d.present(Some(parent));
}
