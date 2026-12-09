# Ironnote

**An open-source workout notebook — native on macOS, iPhone, Windows and Linux, with automatic sync to files or a database you own.**

> **Status: native rewrite.** The first prototype was a React web app wrapped in Electron and Capacitor.
> It has been removed from `main`; the last state is kept at the tag
> [`web-prototype`](https://github.com/d462r8hj/IronNote/tree/web-prototype) as the feature reference.

## What stays

- **[docs/SYNC.md](docs/SYNC.md)** – the sync format (`ironnote.json` plus `workouts.csv`, `measurements.csv`,
  `exercises.csv` in a sync folder; per-record change times, newest wins, deletion markers). The native apps
  keep this format so existing sync folders keep working.
- **[server/](server/)** – the small sync service that mirrors every change into MariaDB / MySQL
  (`docker compose up -d`, see `server/.env.example`).
- **[docs/PRIVACY.md](docs/PRIVACY.md)**

## Planned architecture

A shared Rust core (data model, CSV import, sync folder and database sync) with a native UI per platform:
SwiftUI for macOS and iPhone, WinUI 3 for Windows and GTK 4 / libadwaita for Linux.

## Features to carry over (from the prototype)

- Fast workout logging: sets table with previous / weight / reps / ✓, warm-up, drop and failure sets,
  supersets, notes, rest timer, keyboard-driven focus mode
- Templates and folders, history and calendar, PRs and best sets
- 80+ built-in exercises plus custom ones, per-exercise charts (estimated 1RM, heaviest weight, volume)
- Measurements (body weight, body fat, calories, 15 body parts) with charts, weekly dashboard
- Import from a per-set CSV export of another tracker
- Dark and light themes, kg / lb, cm / in

## License

MIT, see [LICENSE](LICENSE).
