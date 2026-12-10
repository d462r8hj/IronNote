//! Ironnote for Linux: GTK 4 / libadwaita front end on `ironnote-core`.
//!
//!   ironnote [--data-dir <folder>]      notebook folder (default $XDG_DATA_HOME/ironnote)
//!            [--page <name>]            start page: workout, history, exercises, templates,
//!                                       measurements, settings
//!            [--screenshot <file.png>]  render the window to a PNG and quit (for checks)

mod ctx;
mod pages;
mod util;
mod workout;

use std::path::PathBuf;
use std::rc::Rc;
use std::time::Duration;

use adw::prelude::*;
use gtk::{gdk, glib};
use ironnote_core::Notebook;

use ctx::Ctx;

const APP_ID: &str = "io.github.d462r8hj.ironnote";
const STYLE: &str = include_str!("../data/style.css");
const STYLE_DARK: &str = include_str!("../data/style-dark.css");
const APP_STYLE: &str = "
.ironnote-sidebar-count { font-feature-settings: \"tnum\"; }
entry.success { background-color: alpha(@ds_positive, 0.12); }
";

const PAGES: [(&str, &str, &str); 6] = [
    ("workout", "Workout", "applications-science-symbolic"),
    ("history", "History", "x-office-calendar-symbolic"),
    ("exercises", "Exercises", "view-list-bullet-symbolic"),
    ("templates", "Templates", "view-grid-symbolic"),
    ("measurements", "Measurements", "document-edit-symbolic"),
    ("settings", "Sync & Settings", "emblem-synchronizing-symbolic"),
];

#[derive(Default, Clone)]
struct Options {
    data_dir: Option<PathBuf>,
    page: Option<String>,
    screenshot: Option<PathBuf>,
}

fn main() -> glib::ExitCode {
    let mut opts = Options::default();
    let mut args = std::env::args();
    let argv0 = args.next().unwrap_or_else(|| "ironnote".into());
    let mut rest = vec![argv0];
    while let Some(a) = args.next() {
        match a.as_str() {
            "--data-dir" => opts.data_dir = args.next().map(PathBuf::from),
            "--page" => opts.page = args.next(),
            "--screenshot" => opts.screenshot = args.next().map(PathBuf::from),
            _ => rest.push(a),
        }
    }
    let app = adw::Application::builder().application_id(APP_ID).build();
    if opts.screenshot.is_some() {
        // a second instance for checks must not hand over to a running one
        app.set_flags(gtk::gio::ApplicationFlags::NON_UNIQUE);
    }
    app.connect_activate(move |app| activate(app, &opts));
    app.run_with_args(&rest)
}

fn load_css() {
    let Some(display) = gdk::Display::default() else { return };
    let base = gtk::CssProvider::new();
    base.load_from_string(&(STYLE.to_string() + APP_STYLE));
    gtk::style_context_add_provider_for_display(&display, &base, gtk::STYLE_PROVIDER_PRIORITY_APPLICATION);
    let dark = gtk::CssProvider::new();
    dark.load_from_string(STYLE_DARK);
    let apply = move |is_dark: bool| {
        if is_dark {
            gtk::style_context_add_provider_for_display(&display, &dark, gtk::STYLE_PROVIDER_PRIORITY_APPLICATION + 1);
        } else {
            gtk::style_context_remove_provider_for_display(&display, &dark);
        }
    };
    let sm = adw::StyleManager::default();
    apply(sm.is_dark());
    sm.connect_dark_notify(move |sm| apply(sm.is_dark()));
}

fn activate(app: &adw::Application, opts: &Options) {
    if let Some(w) = app.active_window() {
        w.present();
        return;
    }
    load_css();
    let data_dir = opts.data_dir.clone().unwrap_or_else(|| glib::user_data_dir().join("ironnote"));
    let window = adw::ApplicationWindow::builder()
        .application(app)
        .title("Ironnote")
        .default_width(1080)
        .default_height(760)
        .width_request(360)
        .height_request(480)
        .build();
    let toasts = adw::ToastOverlay::new();
    window.set_content(Some(&toasts));

    let _ = std::fs::create_dir_all(&data_dir);
    let path = data_dir.join("notebook.json");
    let nb = match Notebook::open_at(&path) {
        Ok(nb) => nb,
        Err(e) => {
            let status = adw::StatusPage::builder()
                .icon_name("dialog-error-symbolic")
                .title("The notebook could not be opened")
                .description(glib::markup_escape_text(&e.to_string()))
                .build();
            toasts.set_child(Some(&status));
            window.present();
            return;
        }
    };
    let ctx = Ctx::new(nb, path.display().to_string(), window.clone(), toasts.clone());

    // content pages
    let stack = gtk::Stack::new();
    stack.set_transition_type(gtk::StackTransitionType::Crossfade);
    stack.add_named(&workout::build(&ctx), Some("workout"));
    stack.add_named(&pages::history(&ctx), Some("history"));
    stack.add_named(&pages::exercises(&ctx), Some("exercises"));
    stack.add_named(&pages::templates(&ctx), Some("templates"));
    stack.add_named(&pages::measurements(&ctx), Some("measurements"));
    stack.add_named(&pages::settings(&ctx), Some("settings"));

    // sidebar
    let list = gtk::ListBox::new();
    list.add_css_class("navigation-sidebar");
    let mut counters = vec![];
    for (name, title, icon) in PAGES {
        let row_box = gtk::Box::new(gtk::Orientation::Horizontal, 12);
        row_box.set_margin_top(6);
        row_box.set_margin_bottom(6);
        row_box.append(&gtk::Image::from_icon_name(icon));
        let l = util::label(title, &[]);
        l.set_hexpand(true);
        row_box.append(&l);
        let count = util::label("", &["ds-subheadline", "ds-text-tertiary", "ironnote-sidebar-count"]);
        row_box.append(&count);
        counters.push((name, count));
        let row = gtk::ListBoxRow::builder().child(&row_box).name(name).build();
        list.append(&row);
    }
    let footer = util::label("", &["ds-caption", "ds-text-tertiary"]);
    footer.set_margin_start(12);
    footer.set_margin_end(12);
    footer.set_margin_bottom(10);
    footer.set_wrap(true);
    let sidebar_box = gtk::Box::new(gtk::Orientation::Vertical, 0);
    let sidebar_scroll = gtk::ScrolledWindow::builder().child(&list).vexpand(true).build();
    sidebar_box.append(&sidebar_scroll);
    sidebar_box.append(&footer);
    let sidebar_view = adw::ToolbarView::new();
    sidebar_view.add_top_bar(&adw::HeaderBar::builder().title_widget(&adw::WindowTitle::new("Ironnote", "")).build());
    sidebar_view.set_content(Some(&sidebar_box));

    let split = adw::NavigationSplitView::new();
    split.set_min_sidebar_width(200.0);
    split.set_sidebar(Some(&adw::NavigationPage::new(&sidebar_view, "Ironnote")));
    let content_page = adw::NavigationPage::new(&stack, "Workout");
    split.set_content(Some(&content_page));
    toasts.set_child(Some(&split));

    // narrow windows (Steam Deck in game mode, phones): one pane at a time
    let bp = adw::Breakpoint::new(adw::BreakpointCondition::new_length(
        adw::BreakpointConditionLengthType::MaxWidth,
        640.0,
        adw::LengthUnit::Sp,
    ));
    bp.add_setter(&split, "collapsed", Some(&true.to_value()));
    window.add_breakpoint(bp);

    {
        let (stack, split, content_page) = (stack.clone(), split.clone(), content_page.clone());
        list.connect_row_selected(move |_, row| {
            let Some(row) = row else { return };
            let name = row.widget_name();
            stack.set_visible_child_name(&name);
            if let Some((_, title, _)) = PAGES.iter().find(|p| p.0 == name.as_str()) {
                content_page.set_title(title);
            }
            split.set_show_content(true);
        });
    }
    let start = opts.page.clone().unwrap_or_else(|| "workout".into());
    let idx = PAGES.iter().position(|p| p.0 == start).unwrap_or(0);
    list.select_row(list.row_at_index(idx as i32).as_ref());

    // sidebar counters and sync status follow every change
    {
        let c = ctx.clone();
        let update = move || {
            for (name, l) in &counters {
                match *name {
                    "history" => l.set_text(&c.nb.workouts().len().to_string()),
                    "workout" => l.set_text(if c.active.borrow().is_some() { "running" } else { "" }),
                    _ => {}
                }
            }
            let s = c.settings().sync;
            footer.set_text(&match (s.folder_enabled, &s.last_error, s.last_folder_sync) {
                (false, _, _) => "Sync folder off".to_string(),
                (true, Some(e), _) => format!("⚠ {e}"),
                (true, None, Some(at)) => format!("Synced at {}", util::local(at).format("%H:%M")),
                (true, None, None) => "Not synced yet".to_string(),
            });
        };
        update();
        ctx.on_refresh(update);
    }

    // Ctrl+Return finishes the running workout
    let finish = gtk::ShortcutController::new();
    {
        let c = ctx.clone();
        finish.add_shortcut(gtk::Shortcut::new(
            gtk::ShortcutTrigger::parse_string("<Control>Return"),
            Some(gtk::CallbackAction::new(move |_, _| {
                c.finish_active();
                glib::Propagation::Stop
            })),
        ));
    }
    window.add_controller(finish);

    // sync once a minute and when the window becomes active (docs/SYNC.md)
    {
        let c = ctx.clone();
        glib::timeout_add_seconds_local(60, move || {
            c.sync(false);
            glib::ControlFlow::Continue
        });
    }
    {
        let c = ctx.clone();
        window.connect_is_active_notify(move |w| {
            if w.is_active() {
                c.sync(false);
            }
        });
    }
    {
        let c = ctx.clone();
        window.connect_close_request(move |_| {
            c.flush_active();
            glib::Propagation::Proceed
        });
    }

    window.present();
    if let Some(png) = opts.screenshot.clone() {
        let (window, app) = (window.clone(), app.clone());
        glib::timeout_add_local_once(Duration::from_millis(1500), move || {
            if let Err(e) = screenshot(&window, &png) {
                eprintln!("screenshot failed: {e}");
            } else {
                println!("wrote {}", png.display());
            }
            app.quit();
        });
    }
    let _keep: Rc<Ctx> = ctx;
}

fn screenshot(window: &adw::ApplicationWindow, png: &std::path::Path) -> Result<(), String> {
    let (w, h) = (window.width() as f64, window.height() as f64);
    let paintable = gtk::WidgetPaintable::new(Some(window));
    let snapshot = gtk::Snapshot::new();
    paintable.snapshot(&snapshot, w, h);
    let node = snapshot.to_node().ok_or("nothing rendered")?;
    let renderer = window.native().and_then(|n| n.renderer()).ok_or("no renderer")?;
    let texture = renderer.render_texture(&node, None);
    texture.save_to_png(png).map_err(|e| e.to_string())
}
