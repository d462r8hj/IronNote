# Ironnote for Linux (GTK 4 / libadwaita)

Rust front end on `ironnote-core`, no FFI layer. Needs GTK 4.14+ and libadwaita 1.5+
(Ubuntu 24.04, Fedora 40, current Arch / SteamOS distrobox).

```bash
cargo build -p ironnote-gtk --release        # → target/release/ironnote
./target/release/ironnote                     # notebook in $XDG_DATA_HOME/ironnote
./target/release/ironnote --data-dir /tmp/x --page history --screenshot shot.png
```

On the Steam Deck it builds in the `build` distrobox (`~/Projects/deck-build.sh`).
Colours and type steps come from the shared design system: `data/style.css` and
`data/style-dark.css` are copies of `DesignSystem/out/gtk/` – regenerate there, then copy.
