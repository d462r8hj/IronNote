// History, exercises, templates, measurements and sync/settings pages.
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Windows.Storage.Pickers;

namespace IronNote;

public sealed class HistoryPage : IPage
{
    readonly Grid _page;
    readonly StackPanel _content;
    readonly AppModel _m = AppModel.Shared;
    public UIElement View => _page;

    public HistoryPage(MainWindow win)
    {
        (_page, _content, _) = Ui.Page("History");
        Rebuild();
    }

    public void Rebuild()
    {
        _content.Children.Clear();
        var ws = _m.Workouts();
        if (ws.Count == 0)
        {
            _content.Children.Add(Ui.Empty(Ui.GlyphHistory, "No workouts yet", "Finished workouts appear here."));
            return;
        }
        foreach (var month in ws.GroupBy(w => Fmt.Date(w.StartedAt, "MMMM yyyy")))
        {
            var group = Ui.Group(month.Key);
            foreach (var w in month) group.Children.Add(WorkoutRow(w));
            _content.Children.Add(group);
        }
    }

    UIElement WorkoutRow(Workout w)
    {
        var units = _m.Units;
        var header = new Grid { ColumnSpacing = 12 };
        header.ColumnDefinitions.Add(new ColumnDefinition());
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        header.Children.Add(Ui.Col(2, Ui.Text(w.Name),
            Ui.Text($"{Fmt.Date(w.StartedAt, "ddd d MMM, HH:mm")} · {Fmt.WorkoutDuration(w)} · {units.Weight(_m.Volume(w))}",
                "DsCaptionTextBlockStyle", "DsTextSecondaryBrush")));
        int prs = _m.CountPrs(w);
        if (prs > 0)
        {
            var pill = Ui.Pill($"{prs} PR", "DsPositiveBrush", "DsPositiveSoftBrush");
            Grid.SetColumn(pill, 1);
            header.Children.Add(pill);
        }

        var body = new StackPanel { Spacing = 10 };
        foreach (var e in w.Exercises)
        {
            var labels = Fmt.SetLabels(e);
            var sets = string.Join("    ", e.Sets.Select((s, i) => $"{labels[i]}: {units.SetSummary(s)}"));
            body.Children.Add(Ui.Col(2, Ui.Text(_m.ExerciseName(e.ExerciseId), "DsHeadlineTextBlockStyle"), Ui.Secondary(sets)));
        }
        if (w.Note != null) body.Children.Add(Ui.Col(2, Ui.Text("Note", "DsHeadlineTextBlockStyle"), Ui.Secondary(w.Note)));
        var del = Ui.Button("Delete workout", () =>
        {
            if (_m.Try(() => Core.Call("delete_workout", new { id = w.Id }))) _m.Refresh();
        }, Ui.GlyphDelete);
        del.Foreground = Ui.Res("DsNegativeBrush");
        body.Children.Add(del);

        return new Expander
        {
            Header = header,
            Content = body,
            HorizontalAlignment = HorizontalAlignment.Stretch,
            HorizontalContentAlignment = HorizontalAlignment.Stretch,
        };
    }
}

public sealed class ExercisesPage : IPage
{
    readonly Grid _page;
    readonly StackPanel _content;
    readonly StackPanel _list = new() { Spacing = 2 };
    readonly AutoSuggestBox _search = new() { PlaceholderText = "Search exercises", QueryIcon = new SymbolIcon(Symbol.Find) };
    readonly AppModel _m = AppModel.Shared;
    public UIElement View => _page;

    public ExercisesPage(MainWindow win)
    {
        StackPanel commands;
        (_page, _content, commands) = Ui.Page("Exercises");
        commands.Children.Add(Ui.Button("New exercise", () => _ = WorkoutPage.NewExerciseAsync(win.XamlRootOf), Ui.GlyphAdd));
        _search.TextChanged += (_, _) => Rebuild();
        _content.Children.Add(_search);
        _content.Children.Add(_list);
        Rebuild();
    }

    public void Rebuild()
    {
        _list.Children.Clear();
        var q = _search.Text.Trim();
        foreach (var e in _m.Exercises)
        {
            if (q.Length > 0 && !e.Name.Contains(q, StringComparison.CurrentCultureIgnoreCase)
                && !e.BodyPart.Contains(q, StringComparison.CurrentCultureIgnoreCase)
                && !e.Category.Contains(q, StringComparison.CurrentCultureIgnoreCase)) continue;
            var body = new StackPanel { Spacing = 8 };
            var ex = new Expander
            {
                Header = Ui.Col(2, Ui.Text(e.Name),
                    Ui.Text($"{e.BodyPart} · {e.Category}{(e.Custom ? " · Custom" : "")}", "DsCaptionTextBlockStyle", "DsTextSecondaryBrush")),
                Content = body,
                HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Stretch,
            };
            // the history is filled in when the row is first opened
            bool filled = false;
            ex.Expanding += (_, _) =>
            {
                if (filled) return;
                filled = true;
                Fill(body, e);
            };
            _list.Children.Add(ex);
        }
    }

    void Fill(StackPanel body, Exercise e)
    {
        var units = _m.Units;
        if (e.Instructions != null) body.Children.Add(Ui.Secondary(e.Instructions));
        var hist = _m.History(e.Id);
        if (hist.Count == 0)
        {
            body.Children.Add(Ui.Secondary("Not trained yet"));
            return;
        }
        body.Children.Add(Ui.Row(32,
            Stat("Best estimated 1RM", units.Weight(hist.Max(h => h.E1rm))),
            Stat("Heaviest", units.Weight(hist.Max(h => h.MaxWeight))),
            Stat("Sessions", hist.Count.ToString())));
        foreach (var h in hist.Take(10))
            body.Children.Add(Ui.Col(0,
                Ui.Text($"{Fmt.Date(h.At, "d MMM yyyy")} · {h.WorkoutName}", "DsCalloutTextBlockStyle"),
                Ui.Text(string.Join("   ", h.Sets.Select(units.SetSummary)), "DsCaptionTextBlockStyle", "DsTextSecondaryBrush")));
    }

    static StackPanel Stat(string title, string value) =>
        Ui.Col(0, Ui.Text(title, "DsCaptionTextBlockStyle", "DsTextSecondaryBrush"), Ui.Numeric(value, "DsHeadlineTextBlockStyle"));
}

public sealed class TemplatesPage : IPage
{
    readonly Grid _page;
    readonly StackPanel _content;
    readonly AppModel _m = AppModel.Shared;
    public UIElement View => _page;

    public TemplatesPage(MainWindow win)
    {
        (_page, _content, _) = Ui.Page("Templates");
        Rebuild();
    }

    public void Rebuild()
    {
        _content.Children.Clear();
        if (_m.Active != null) _content.Children.Add(Ui.Secondary("A workout is running. Finish it to start another."));
        var group = Ui.Group(null);
        foreach (var t in _m.Templates()) group.Children.Add(WorkoutPage.TemplateRow(t));
        _content.Children.Add(group);
    }
}

public sealed class MeasurementsPage : IPage
{
    readonly Grid _page;
    readonly StackPanel _content;
    readonly StackPanel _list = new() { Spacing = 2 };
    readonly ComboBox _key = new() { MinWidth = 220 };
    readonly TextBox _value = new() { Width = 120, TextAlignment = TextAlignment.Right };
    readonly TextBlock _unit = Ui.Secondary("");
    readonly AppModel _m = AppModel.Shared;
    public UIElement View => _page;

    public MeasurementsPage(MainWindow win)
    {
        (_page, _content, _) = Ui.Page("Measurements");
        _key.ItemsSource = _m.Meta.Measures.Select(x => x.Label).ToList();
        _key.SelectedIndex = 0;
        _key.SelectionChanged += (_, _) => Rebuild();
        _value.KeyDown += (_, e) => { if (e.Key == Windows.System.VirtualKey.Enter) Add(); };
        var add = Ui.Button("Add", Add, accent: true);
        _content.Children.Add(Ui.Surface(Ui.Row(12, _key, _value, _unit, add)));
        _content.Children.Add(_list);
        Rebuild();
    }

    MeasureInfo Current => _m.Meta.Measures[Math.Max(0, _key.SelectedIndex)];

    void Add()
    {
        if (Fmt.Parse(_value.Text) is not double v) { _m.Say("Enter a number"); return; }
        if (_m.Try(() => Core.Call("add_measurement", new { key = Current.Key, value = v, at = DateTimeOffset.Now.ToUnixTimeMilliseconds() })))
        {
            _value.Text = "";
            _m.Refresh();
        }
    }

    public void Rebuild()
    {
        _list.Children.Clear();
        if (_m.Meta.Measures.Count == 0) return;
        var info = Current;
        _unit.Text = info.Unit;
        var group = Ui.Group(info.Label);
        var points = _m.Measurements().Where(x => x.Key == info.Key).ToList();
        if (points.Count == 0) group.Children.Add(Ui.Card("Nothing recorded yet"));
        foreach (var p in points)
        {
            var del = Ui.IconButton(Ui.GlyphDelete, "Delete", () =>
            {
                if (_m.Try(() => Core.Call("delete_measurement", new { id = p.Id }))) _m.Refresh();
            });
            group.Children.Add(Ui.Card(Fmt.Date(p.At, "d MMM yyyy, HH:mm"), null, Ui.Numeric($"{Fmt.Num(p.Value)} {info.Unit}"), del));
        }
        _list.Children.Add(group);
    }
}

public sealed class SettingsPage : IPage
{
    readonly MainWindow _win;
    readonly Grid _page;
    readonly StackPanel _content;
    readonly AppModel _m = AppModel.Shared;
    public UIElement View => _page;

    public SettingsPage(MainWindow win)
    {
        _win = win;
        (_page, _content, _) = Ui.Page("Sync & Settings");
        Rebuild();
    }

    public void Rebuild()
    {
        _content.Children.Clear();
        var s = _m.Settings;
        var sync = s.Sync;

        var folder = Ui.Group("Sync folder",
            "Ironnote writes ironnote.json plus workouts.csv, measurements.csv and exercises.csv after every change, " +
            "once a minute and when the window becomes active. Put the folder in OneDrive, Syncthing, Nextcloud or " +
            "Dropbox and choose the same folder on every device.");
        if (sync.FolderEnabled && sync.FolderPath is { } path)
        {
            folder.Children.Add(Ui.Card("Folder", path, Ui.Button("Change…", () => _ = ChooseFolderAsync(sync.WriteCsv))));
            var status = sync.LastError != null
                ? Ui.Card(Ui.Text("Last sync failed", brush: "DsWarningBrush"), sync.LastError, Ui.Button("Sync now", () => _m.Sync(true), Ui.GlyphSync))
                : Ui.Card(sync.LastFolderSync is long at ? "Last sync" : "Not synced yet",
                    sync.LastFolderSync is long at2 ? Fmt.Date(at2, "d MMM, HH:mm:ss") : null,
                    Ui.Button("Sync now", () => _m.Sync(true), Ui.GlyphSync));
            folder.Children.Add(status);
            var csv = new ToggleSwitch { IsOn = sync.WriteCsv, OnContent = "", OffContent = "", MinWidth = 0 };
            csv.Toggled += (_, _) =>
            {
                _m.FlushActive();
                _m.Try(() => Core.Call("set_sync_folder", new { path, writeCsv = csv.IsOn }));
                _m.Refresh();
            };
            folder.Children.Add(Ui.Card("Also write CSV tables", null, csv));
            var off = Ui.Button("Turn off", () =>
            {
                _m.Try(() => Core.Call("set_sync_folder", new { path = (string?)null, writeCsv = true }));
                _m.Refresh();
            });
            off.Foreground = Ui.Res("DsNegativeBrush");
            folder.Children.Add(Ui.Card("Turn off the sync folder", null, off));
        }
        else
        {
            folder.Children.Add(Ui.Card("No sync folder", "The notebook stays on this device.",
                Ui.Button("Choose a folder…", () => _ = ChooseFolderAsync(true), Ui.GlyphFolder, accent: true)));
        }
        _content.Children.Add(folder);

        var units = Ui.Group("Units and goals");
        var weight = new ComboBox { ItemsSource = new[] { "Kilograms (kg)", "Pounds (lb)" }, SelectedIndex = s.WeightUnit == "lb" ? 1 : 0, MinWidth = 180 };
        weight.SelectionChanged += (_, _) => _m.UpdateSettings(x => x.WeightUnit = weight.SelectedIndex == 1 ? "lb" : "kg");
        units.Children.Add(Ui.Card("Weight", null, weight));
        var goal = new NumberBox { Minimum = 1, Maximum = 14, Value = s.WeeklyGoal, SpinButtonPlacementMode = NumberBoxSpinButtonPlacementMode.Inline };
        goal.ValueChanged += (_, e) => { if (!double.IsNaN(e.NewValue)) _m.UpdateSettings(x => x.WeeklyGoal = (int)e.NewValue, rebuild: false); };
        units.Children.Add(Ui.Card("Weekly goal (workouts)", null, goal));
        var rest = new NumberBox { Minimum = 15, Maximum = 600, SmallChange = 15, Value = s.DefaultRest, SpinButtonPlacementMode = NumberBoxSpinButtonPlacementMode.Inline };
        rest.ValueChanged += (_, e) => { if (!double.IsNaN(e.NewValue)) _m.UpdateSettings(x => x.DefaultRest = (int)e.NewValue, rebuild: false); };
        units.Children.Add(Ui.Card("Default rest (seconds)", null, rest));
        var week = new ComboBox { ItemsSource = new[] { "Monday", "Sunday" }, SelectedIndex = s.WeekStart == 0 ? 1 : 0, MinWidth = 180 };
        week.SelectionChanged += (_, _) => _m.UpdateSettings(x => x.WeekStart = week.SelectedIndex == 1 ? 0 : 1);
        units.Children.Add(Ui.Card("Week starts on", null, week));
        _content.Children.Add(units);

        var import = Ui.Group("Import",
            "Per-set exports of other trackers (Date, Workout Name, Exercise Name, Set Order, Weight, Reps, …). " +
            "Importing the same file twice does not duplicate workouts.");
        var lb = new ToggleSwitch { OnContent = "", OffContent = "", MinWidth = 0 };
        import.Children.Add(Ui.Card("Weights in the file are in pounds", null, lb));
        import.Children.Add(Ui.Card("Workouts CSV", null, Ui.Button("Import…", () => _ = ImportAsync(lb.IsOn), Ui.GlyphImport)));
        _content.Children.Add(import);

        var device = Ui.Group("This device");
        device.Children.Add(Ui.Card("Notebook", _m.NotebookPath));
        _content.Children.Add(device);
    }

    async Task ChooseFolderAsync(bool writeCsv)
    {
        var picker = new FolderPicker { SuggestedStartLocation = PickerLocationId.DocumentsLibrary };
        picker.FileTypeFilter.Add("*");
        WinRT.Interop.InitializeWithWindow.Initialize(picker, _win.Hwnd);
        var folder = await picker.PickSingleFolderAsync();
        if (folder == null) return;
        _m.FlushActive();
        if (_m.Try(() => Core.Call("set_sync_folder", new { path = folder.Path, writeCsv }), "This folder cannot be used"))
            _m.Say("Sync folder set");
        _m.Refresh();
    }

    async Task ImportAsync(bool weightsInLb)
    {
        var picker = new FileOpenPicker { SuggestedStartLocation = PickerLocationId.Downloads };
        picker.FileTypeFilter.Add(".csv");
        WinRT.Interop.InitializeWithWindow.Initialize(picker, _win.Hwnd);
        var file = await picker.PickSingleFileAsync();
        if (file == null) return;
        string text;
        try { text = await File.ReadAllTextAsync(file.Path); }
        catch (Exception e) { _m.Say("The file could not be read: " + e.Message); return; }
        ImportReport? r = null;
        if (_m.Try(() => r = Core.Get<ImportReport>("import_csv", new { text, weightsInLb }), "The file could not be imported") && r != null)
        {
            _m.Say($"Imported {r.WorkoutsAdded} workouts, {r.ExercisesAdded} new exercises ({r.WorkoutsAlreadyPresent} already here, {r.RowsSkipped} rows skipped)");
            _m.Refresh();
        }
    }
}
