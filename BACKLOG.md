# Backlog

State after milestone 1 (December 2026): `ironnote-core` (Rust) plus the SwiftUI app for macOS.
The app logs workouts from templates or empty, keeps them in `~/Library/Application Support/IronNote/notebook.json`
and writes the sync folder from [docs/SYNC.md](docs/SYNC.md) after every change, once a minute and when it
becomes active.

## Next: Apple

- **iPhone app target.** `IronNoteUI` already builds for iOS (`xcodebuild -scheme IronNoteUI -destination
  'generic/platform=iOS Simulator'`); missing is an Xcode project with an iOS app target (`@main` App with
  `RootView()`), signing and an asset catalog with the icon. Follow `GiroCrab/GiroCrabApp/Xcode/`.
  The sync folder on iOS needs a security-scoped bookmark (store it, resolve it on launch) instead of the plain path.
- **Folder picker:** remember the folder as a bookmark on macOS too, once the app is sandboxed.
- **Rest timer** after ticking off a set (`restSeconds` per exercise is already in the model), with a notification.
- **Supersets** (`supersetId` exists in the model, no UI yet), RPE column, distance/time columns for cardio and
  duration exercises (the core stores them, the sets table only shows kg × reps).
- **Templates:** create, edit, archive and folders in the UI (`Template`/`Folder` are in the core; only starting
  from a template exists).
- **Calendar view** in History, weekly dashboard, per-exercise charts for heaviest weight and volume.
- **Database sync** with the service in `server/` (`POST /api/sync` with the portable notebook, merge the answer):
  belongs in the core (`reqwest`, blocking or async through UniFFI), settings fields already exist.
- Release bundle: notarisation, Sparkle updates, Homebrew cask (as GiroCrab).

## Windows: WinUI 3

1. Build `ironnote-core` as `cdylib` for `x86_64-pc-windows-msvc` / `aarch64-pc-windows-msvc` on the Windows machine
   (`git pull`, `cargo build -p ironnote-core --release`).
2. C# bindings: `uniffi-bindgen-cs` (NordSecurity) against the same proc-macro metadata; no UDL needed.
   Alternative if that lags behind uniffi 0.32: a small C ABI with JSON in/out (a `serde` feature as in GiroCrab).
3. WinUI 3 app (`IronNoteWindows/`, Windows App SDK, `NavigationView` with the same sections as the Mac sidebar,
   Mica backdrop, colours from GiroCrab/DESIGN.md as `ThemeResource`s).
4. Data in `%LOCALAPPDATA%\IronNote\notebook.json`; sync folder via `FolderPicker`.
5. CI: `windows-latest` builds the core and the app (`dotnet build`), MSIX package.

## Linux / Steam Deck: GTK 4 + libadwaita

1. Rust front end in the same workspace (`ironnote-gtk`, gtk4-rs + libadwaita-rs): links `ironnote-core` directly,
   no FFI layer needed.
2. `AdwNavigationSplitView` (sidebar + content) on the desktop, collapses to a single pane on narrow windows
   (Steam Deck in game mode); larger hit targets for touch.
3. Data in `$XDG_DATA_HOME/ironnote/notebook.json`; sync folder via the `FileChooser` portal so it works in Flatpak.
4. Flatpak manifest (`io.github.d462r8hj.ironnote`) – the Steam Deck installs it from desktop mode.

## Core

- Merge is per record (newest `updatedAt` wins), as in the prototype. Two devices editing the same running workout
  at once keep only the newer copy; per-set merging would need set-level change times.
- `ironnote.json` written by the prototype keeps unknown fields only if the core knows them; add them to `model.rs`
  before a front end starts writing new ones.
