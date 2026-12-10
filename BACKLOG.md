# Backlog

State in December 2026: `ironnote-core` (Rust) plus native apps for macOS (SwiftUI), Windows (WinUI 3, on
`ironnote-ffi`) and Linux / Steam Deck (GTK 4 / libadwaita). All three log workouts from templates or empty and
write the sync folder from [docs/SYNC.md](docs/SYNC.md) after every change, once a minute and when the window
becomes active. Checked on each platform with the same test notebook: the CSV tables came out byte-identical, `ironnote.json`
differed only in one change time.

The feature items below (rest timer, supersets, template editor, charts, database sync) apply to all three apps.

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

## Windows (WinUI 3) – open

- Packaging: MSI or ZIP from `windows\build.ps1 -Publish` (as Recipe-Journal's `scripts\make-msi.ps1`), ARM64 build.
- Accent set from the design system (`DesignSystem.Accent.*.xaml`) instead of the system accent colour.
- CI: `windows-latest` builds `ironnote-ffi` and the app.
- The C ABI (`ironnote-ffi`, JSON) was chosen over `uniffi-bindgen-cs`, which does not support uniffi 0.32 yet.

## Linux / Steam Deck (GTK 4) – open

- Flatpak manifest (`io.github.d462r8hj.ironnote`) with `.desktop` file and icon, so the Deck installs it from
  desktop mode; the folder chooser already uses the portal-capable `GtkFileDialog`.
- Larger hit targets for touch in game mode (the window already collapses to one pane below 640 sp).

## Core

- Merge is per record (newest `updatedAt` wins), as in the prototype. Two devices editing the same running workout
  at once keep only the newer copy; per-set merging would need set-level change times.
- `ironnote.json` written by the prototype keeps unknown fields only if the core knows them; add them to `model.rs`
  before a front end starts writing new ones.
