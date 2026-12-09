# Ironnote

**An open-source workout notebook — native on macOS, iPhone, Windows and Linux, with automatic sync to files or a database you own.**

> **Status: native rewrite.** The Rust core and the macOS app (SwiftUI) are in place: log workouts, history,
> exercises, measurements, sync folder, CSV import. iPhone, Windows and Linux follow – see [BACKLOG.md](BACKLOG.md).
> The first prototype (React in Electron/Capacitor) is kept at the tag
> [`web-prototype`](https://github.com/d462r8hj/IronNote/tree/web-prototype) as the feature reference.

## What stays

- **[docs/SYNC.md](docs/SYNC.md)** – the sync format (`ironnote.json` plus `workouts.csv`, `measurements.csv`,
  `exercises.csv` in a sync folder; per-record change times, newest wins, deletion markers). The native apps
  keep this format so existing sync folders keep working.
- **[server/](server/)** – the small sync service that mirrors every change into MariaDB / MySQL
  (`docker compose up -d`, see `server/.env.example`).
- **[docs/PRIVACY.md](docs/PRIVACY.md)**

## Architecture

| Part | Where | Status |
| --- | --- | --- |
| Rust core: data model, merging, sync folder, CSV tables and import | [`ironnote-core/`](ironnote-core/) | done, `cargo test` |
| Swift bindings (UniFFI) as a local Swift package | `build-xcframework.sh` → `generated/` | done |
| SwiftUI app, macOS 14+ (views shared with iPhone) | [`IronNoteApp/`](IronNoteApp/) | macOS done, iPhone target open |
| WinUI 3 (Windows), GTK 4 / libadwaita (Linux, Steam Deck) | – | planned, see BACKLOG |

Design follows the shared look of the native apps (`GiroCrab/DESIGN.md`): flat main columns, slate text in
three steps, one accent colour, numbers with tabular digits.

## Build (Mac)

Requirements: Xcode 15+, Rust via rustup (targets `aarch64-apple-darwin`, for iOS also `aarch64-apple-ios`,
`aarch64-apple-ios-sim`).

```bash
cargo test                       # core tests
./package-macos-app.sh --open    # core + bindings + app → dist/IronNote.app
```

During development: `./build-xcframework.sh --macos-only`, then `cd IronNoteApp && swift run IronNoteMac`
(`--data-dir <folder>` uses another notebook folder than `~/Library/Application Support/IronNote`).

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
