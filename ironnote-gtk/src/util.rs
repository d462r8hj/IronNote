//! Formatting and small widget helpers shared by the pages.

use adw::prelude::*;
use chrono::{DateTime, Local};
use ironnote_core::{SetEntry, SetKind, Workout, WorkoutExercise};

pub const KG_PER_LB: f64 = 0.45359237;

/// Weights are stored in kg; the display unit comes from the settings.
#[derive(Clone, Copy)]
pub struct Units {
    pub lb: bool,
}

impl Units {
    pub fn label(self) -> &'static str {
        if self.lb { "lb" } else { "kg" }
    }

    pub fn display(self, kg: Option<f64>) -> Option<f64> {
        kg.map(|v| if self.lb { (v / KG_PER_LB * 10.0).round() / 10.0 } else { v })
    }

    pub fn store(self, v: Option<f64>) -> Option<f64> {
        v.map(|v| if self.lb { (v * KG_PER_LB * 1000.0).round() / 1000.0 } else { v })
    }

    pub fn weight(self, kg: Option<f64>) -> String {
        match self.display(kg) {
            Some(v) => format!("{} {}", num(v), self.label()),
            None => "–".into(),
        }
    }

    /// "80 kg × 5", "12 reps", "5.2 km · 30:00"
    pub fn set_summary(self, s: &SetEntry) -> String {
        let mut parts = vec![];
        match (s.weight.filter(|w| *w > 0.0), s.reps) {
            (Some(w), Some(r)) => parts.push(format!("{} × {}", self.weight(Some(w)), num(r))),
            (Some(w), None) => parts.push(self.weight(Some(w))),
            (None, Some(r)) => parts.push(format!("{} reps", num(r))),
            _ => {}
        }
        if let Some(d) = s.distance {
            parts.push(format!("{} km", num(d)));
        }
        if let Some(sec) = s.seconds {
            parts.push(duration(sec as i64));
        }
        if parts.is_empty() { "–".into() } else { parts.join(" · ") }
    }
}

/// Up to two decimals, no trailing zeros.
pub fn num(v: f64) -> String {
    let s = format!("{:.2}", v);
    s.trim_end_matches('0').trim_end_matches('.').to_string()
}

/// Accepts "82,5" and "82.5"; empty means no value.
pub fn parse_num(s: &str) -> Option<f64> {
    let t: String = s.trim().chars().filter(|c| !c.is_whitespace()).collect();
    if t.is_empty() {
        return None;
    }
    let t = match (t.rfind(','), t.rfind('.')) {
        (Some(c), Some(d)) if c > d => t.replace('.', "").replace(',', "."),
        (Some(_), Some(_)) => t.replace(',', ""),
        _ => t.replace(',', "."),
    };
    t.parse::<f64>().ok().filter(|v| v.is_finite() && *v >= 0.0)
}

pub fn local(ms: i64) -> DateTime<Local> {
    DateTime::from_timestamp_millis(ms).unwrap_or_default().with_timezone(&Local)
}

pub fn duration(seconds: i64) -> String {
    let (h, m, s) = (seconds / 3600, (seconds % 3600) / 60, seconds % 60);
    if h > 0 { format!("{h}:{m:02}:{s:02}") } else { format!("{m}:{s:02}") }
}

pub fn workout_duration(w: &Workout) -> String {
    let Some(end) = w.finished_at else { return String::new() };
    let minutes = ((end - w.started_at) / 60_000).max(1);
    if minutes >= 60 { format!("{} h {} min", minutes / 60, minutes % 60) } else { format!("{minutes} min") }
}

/// W / D / F, otherwise the running number of working sets (as the CSV's Set Order).
pub fn set_labels(e: &WorkoutExercise) -> Vec<String> {
    let mut n = 0;
    e.sets
        .iter()
        .map(|s| match s.kind {
            SetKind::Warmup => "W".into(),
            SetKind::Drop => {
                n += 1;
                "D".into()
            }
            SetKind::Failure => {
                n += 1;
                "F".into()
            }
            SetKind::Normal => {
                n += 1;
                n.to_string()
            }
        })
        .collect()
}

pub fn kind_class(k: SetKind) -> &'static str {
    match k {
        SetKind::Normal => "ds-text-secondary",
        SetKind::Warmup => "ds-warning",
        SetKind::Drop => "ds-link",
        SetKind::Failure => "ds-negative",
    }
}

pub fn label(text: &str, classes: &[&str]) -> gtk::Label {
    let l = gtk::Label::new(Some(text));
    l.set_xalign(0.0);
    for c in classes {
        l.add_css_class(c);
    }
    l
}

pub fn clear(b: &gtk::Box) {
    while let Some(c) = b.first_child() {
        b.remove(&c);
    }
}

/// A page: header bar with title, scrollable clamped column.
pub fn page(title: &str) -> (adw::ToolbarView, adw::HeaderBar, gtk::Box) {
    let header = adw::HeaderBar::new();
    header.set_title_widget(Some(&adw::WindowTitle::new(title, "")));
    let content = gtk::Box::new(gtk::Orientation::Vertical, 18);
    content.set_margin_top(18);
    content.set_margin_bottom(24);
    content.set_margin_start(12);
    content.set_margin_end(12);
    let clamp = adw::Clamp::builder().maximum_size(860).child(&content).build();
    let scroll = gtk::ScrolledWindow::builder().hscrollbar_policy(gtk::PolicyType::Never).child(&clamp).build();
    scroll.set_vexpand(true);
    let view = adw::ToolbarView::new();
    view.add_top_bar(&header);
    view.set_content(Some(&scroll));
    (view, header, content)
}

pub fn empty_state(icon: &str, title: &str, text: &str) -> adw::StatusPage {
    adw::StatusPage::builder().icon_name(icon).title(title).description(text).build()
}

pub fn stat(title: &str, value: &str) -> gtk::Box {
    let b = gtk::Box::new(gtk::Orientation::Vertical, 1);
    b.append(&label(title, &["ds-caption", "ds-text-tertiary"]));
    let v = label(value, &["ds-headline", "ds-numeric"]);
    v.set_widget_name("value");
    b.append(&v);
    b
}
