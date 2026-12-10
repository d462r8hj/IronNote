# Ironnote for Windows (WinUI 3)

Native Windows front end on the shared Rust core (`ironnote_ffi.dll`, JSON interface `in_call`, see
[`ironnote-ffi/src/lib.rs`](../ironnote-ffi/src/lib.rs)). C# / .NET 8, Windows App SDK 1.6, unpackaged and
self-contained.

```powershell
powershell -ExecutionPolicy Bypass -File windows\build.ps1             # release build (x64)
powershell -ExecutionPolicy Bypass -File windows\build.ps1 -Publish    # self-contained folder in target\winui-publish\
```

Command line: `--data-dir <folder>` (default `%LOCALAPPDATA%\Ironnote`), `--page workout|history|exercises|templates|measurements|settings`,
`--screenshot <file.png>` renders the window and quits (for checks; needs the interactive desktop session).

Design: Mica, title bar in the window, `NavigationView` with the sections of the Mac sidebar, settings as cards,
Segoe Fluent icons, light/dark from the system. Colours and type steps come from the shared design system –
`IronNote/DesignSystem/DesignSystem.xaml` is a copy of `DesignSystem/out/winui/`; regenerate there, then copy.

| Shortcut | Action |
| --- | --- |
| Ctrl+Enter | Finish the running workout |
| F5 | Sync now |
