// The running workout: sets table with previous values, set types, live volume; or the
// start screen with the weekly goal and the templates.
using Microsoft.UI.Dispatching;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;

namespace IronNote;

public sealed class WorkoutPage : IPage
{
    readonly MainWindow _win;
    readonly AppModel _m = AppModel.Shared;
    readonly Grid _page;
    readonly StackPanel _content;
    readonly StackPanel _commands;
    readonly TextBlock _elapsed = Ui.Numeric("", "DsCalloutTextBlockStyle");
    TextBlock? _volume, _sets;

    public UIElement View => _page;

    public WorkoutPage(MainWindow win)
    {
        _win = win;
        (_page, _content, _commands) = Ui.Page("Workout");
        _elapsed.Foreground = Ui.Res("DsTextSecondaryBrush");
        var timer = DispatcherQueue.GetForCurrentThread().CreateTimer();
        timer.Interval = TimeSpan.FromSeconds(1);
        timer.Tick += (_, _) => Tick();
        timer.Start();
        _m.LiveChanged += UpdateStats;
        Rebuild();
    }

    void Tick()
    {
        if (_m.Active is { } w)
            _elapsed.Text = Fmt.Duration(Math.Max(0, (DateTimeOffset.Now.ToUnixTimeMilliseconds() - w.StartedAt) / 1000));
    }

    void UpdateStats()
    {
        if (_m.Active is not { } w || _volume == null || _sets == null) return;
        _volume.Text = _m.Units.Weight(_m.Volume(w));
        _sets.Text = w.Exercises.SelectMany(e => e.Sets).Count(s => s.Done).ToString();
    }

    public void Rebuild()
    {
        _content.Children.Clear();
        _commands.Children.Clear();
        _volume = _sets = null;
        if (_m.Active is { } w) BuildActive(w);
        else BuildStart();
    }

    // ---------- start ----------

    void BuildStart()
    {
        if (_m.LastFinished is { } done)
        {
            var text = Ui.Col(2,
                Ui.Text("Workout saved", "DsHeadlineTextBlockStyle", "DsPositiveBrush"),
                Ui.Secondary($"{done.Name} · {Fmt.WorkoutDuration(done)} · {_m.Units.Weight(_m.Volume(done))}"));
            var close = Ui.IconButton("", "Dismiss", () => { _m.LastFinished = null; Rebuild(); });
            var g = new Grid();
            g.ColumnDefinitions.Add(new ColumnDefinition());
            g.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            g.Children.Add(text);
            Grid.SetColumn(close, 1);
            g.Children.Add(close);
            var card = Ui.Surface(g);
            card.Background = Ui.Res("DsPositiveSoftBrush");
            _content.Children.Add(card);
        }

        var intro = Ui.Col(10, Ui.Text("Ready to train?", "DsTitle2TextBlockStyle"));
        // workouts this week against the goal
        var s = _m.Settings;
        int goal = Math.Max(1, s.WeeklyGoal);
        var today = DateTime.Today;
        int offset = (((int)today.DayOfWeek - s.WeekStart) % 7 + 7) % 7;
        var weekStart = today.AddDays(-offset);
        int count = _m.Workouts().Count(x => Fmt.Local(x.StartedAt) >= weekStart);
        var dots = Ui.Row(6);
        for (int i = 0; i < Math.Max(goal, count); i++)
            dots.Children.Add(new TextBlock { Text = "●", Foreground = Ui.Res(i < count ? "DsPositiveBrush" : "DsTextTertiaryBrush"), VerticalAlignment = VerticalAlignment.Center });
        dots.Children.Add(Ui.Secondary($"  {count} of {goal} workouts this week"));
        intro.Children.Add(dots);
        var startBtn = Ui.Button("Start an empty workout", () => _m.StartWorkout(null), Ui.GlyphAdd, accent: true);
        startBtn.Margin = new Thickness(0, 6, 0, 0);
        intro.Children.Add(startBtn);
        _content.Children.Add(intro);

        var group = Ui.Group("Templates");
        foreach (var t in _m.Templates()) group.Children.Add(TemplateRow(t));
        _content.Children.Add(group);
    }

    public static Border TemplateRow(Template t)
    {
        var m = AppModel.Shared;
        var subtitle = string.Join(", ", t.Exercises.Select(e => $"{e.Sets.Count} × {m.ExerciseName(e.ExerciseId)}"));
        var b = Ui.Button("Start", () => m.StartWorkout(t.Id));
        b.IsEnabled = m.Active == null;
        return Ui.Card(t.Name, subtitle, b);
    }

    // ---------- running workout ----------

    void BuildActive(Workout w)
    {
        _commands.Children.Add(_elapsed);
        var finish = Ui.Button("Finish", () => _m.FinishActive(), Ui.GlyphCheck, accent: true, tip: "Finish the workout (Ctrl+Enter)");
        _commands.Children.Add(finish);
        Tick();

        var name = new TextBox { Text = w.Name, FontSize = 20, FontWeight = FontWeights.SemiBold, PlaceholderText = "Workout name" };
        name.TextChanged += (_, _) => _m.EditActive(x => x.Name = name.Text);
        _content.Children.Add(name);

        _volume = Ui.Numeric(_m.Units.Weight(_m.Volume(w)), "DsHeadlineTextBlockStyle");
        _sets = Ui.Numeric(w.Exercises.SelectMany(e => e.Sets).Count(s => s.Done).ToString(), "DsHeadlineTextBlockStyle");
        _content.Children.Add(Ui.Row(32,
            Ui.Col(0, Ui.Text("Volume", "DsCaptionTextBlockStyle", "DsTextSecondaryBrush"), _volume),
            Ui.Col(0, Ui.Text("Sets", "DsCaptionTextBlockStyle", "DsTextSecondaryBrush"), _sets)));

        var note = new TextBox { Text = w.Note ?? "", PlaceholderText = "Note", AcceptsReturn = true, TextWrapping = TextWrapping.Wrap };
        note.TextChanged += (_, _) => _m.EditActive(x => x.Note = string.IsNullOrWhiteSpace(note.Text) ? null : note.Text);
        _content.Children.Add(note);

        foreach (var e in w.Exercises) _content.Children.Add(ExerciseBlock(e));

        var add = Ui.Button("Add exercises", () => _ = PickExercisesAsync(), Ui.GlyphAdd);
        var discard = Ui.Button("Discard workout", async () =>
        {
            if (await Ui.Ask(_win.XamlRootOf, "Discard this workout?", "The running workout and its sets are deleted.", "Discard", destructive: true))
                _m.DiscardActive();
        });
        discard.Foreground = Ui.Res("DsNegativeBrush");
        var bottom = new Grid { Margin = new Thickness(0, 8, 0, 0) };
        bottom.Children.Add(add);
        discard.HorizontalAlignment = HorizontalAlignment.Right;
        bottom.Children.Add(discard);
        _content.Children.Add(bottom);
    }

    /// Previous sets matched by position: warm-ups to warm-ups, working sets to working sets.
    static List<SetEntry?> PreviousForSets(WorkoutExercise e, List<SetEntry> prev)
    {
        var warm = prev.Where(s => s.Kind == SetKind.Warmup).ToList();
        var work = prev.Where(s => s.Kind != SetKind.Warmup).ToList();
        int wi = 0, ni = 0;
        return e.Sets.Select(s => s.Kind == SetKind.Warmup
            ? (wi < warm.Count ? warm[wi++] : null)
            : (ni < work.Count ? work[ni++] : null)).ToList();
    }

    static void SetMut(Workout w, string eid, string sid, Action<SetEntry> f)
    {
        var s = w.Exercises.FirstOrDefault(e => e.Id == eid)?.Sets.FirstOrDefault(x => x.Id == sid);
        if (s != null) f(s);
    }

    UIElement ExerciseBlock(WorkoutExercise e)
    {
        var units = _m.Units;
        var block = new StackPanel { Spacing = 6 };

        var head = new Grid();
        head.ColumnDefinitions.Add(new ColumnDefinition());
        head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        head.Children.Add(Ui.Text(_m.ExerciseName(e.ExerciseId), "DsHeadlineTextBlockStyle", "DsLinkBrush"));
        var remove = Ui.IconButton(Ui.GlyphDelete, "Remove exercise", () => _m.ChangeActive(w => w.Exercises.RemoveAll(x => x.Id == e.Id)));
        Grid.SetColumn(remove, 1);
        head.Children.Add(remove);
        block.Children.Add(head);

        var note = new TextBox { Text = e.Note ?? "", PlaceholderText = "Exercise note" };
        note.TextChanged += (_, _) => _m.EditActive(w =>
        {
            var x = w.Exercises.FirstOrDefault(y => y.Id == e.Id);
            if (x != null) x.Note = string.IsNullOrWhiteSpace(note.Text) ? null : note.Text;
        });
        block.Children.Add(note);

        var grid = new Grid { ColumnSpacing = 10, RowSpacing = 6 };
        foreach (var width in new[] { new GridLength(56), new GridLength(1, GridUnitType.Star), new GridLength(88), new GridLength(72), new GridLength(40) })
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = width });
        void Put(FrameworkElement el, int row, int col)
        {
            Grid.SetRow(el, row);
            Grid.SetColumn(el, col);
            grid.Children.Add(el);
        }
        grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        string[] heads = { "Set", "Previous", units.Label, "Reps", "✓" };
        for (int c = 0; c < heads.Length; c++)
        {
            var h = Ui.Text(heads[c], "DsCaptionTextBlockStyle", "DsTextSecondaryBrush");
            if (c >= 2) h.HorizontalAlignment = HorizontalAlignment.Right;
            Put(h, 0, c);
        }

        var labels = Fmt.SetLabels(e);
        var prev = PreviousForSets(e, _m.Previous(e.ExerciseId));
        for (int i = 0; i < e.Sets.Count; i++)
        {
            var s = e.Sets[i];
            var p = prev[i];
            int row = i + 1;
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

            // set type menu
            var kindBtn = new DropDownButton { Content = labels[i], MinWidth = 52, Padding = new Thickness(8, 4, 6, 4) };
            kindBtn.Foreground = Ui.Res(s.Kind switch
            {
                SetKind.Warmup => "DsWarningBrush",
                SetKind.Drop => "DsLinkBrush",
                SetKind.Failure => "DsNegativeBrush",
                _ => "DsTextBrush",
            });
            var menu = new MenuFlyout();
            foreach (var k in Enum.GetValues<SetKind>())
            {
                var item = new ToggleMenuFlyoutItem { Text = Fmt.KindName(k), IsChecked = s.Kind == k };
                item.Click += (_, _) => _m.ChangeActive(w => SetMut(w, e.Id, s.Id, x => x.Kind = k));
                menu.Items.Add(item);
            }
            menu.Items.Add(new MenuFlyoutSeparator());
            var del = new MenuFlyoutItem { Text = "Delete set", Icon = new FontIcon { Glyph = Ui.GlyphDelete } };
            del.Click += (_, _) => _m.ChangeActive(w => w.Exercises.FirstOrDefault(x => x.Id == e.Id)?.Sets.RemoveAll(x => x.Id == s.Id));
            menu.Items.Add(del);
            kindBtn.Flyout = menu;
            Put(kindBtn, row, 0);

            Put(Ui.Text(p != null ? units.SetSummary(p) : "–", "DsCalloutTextBlockStyle", "DsTextSecondaryBrush", wrap: false), row, 1);

            var weight = Ui.NumberBox(units.Display(s.Weight), units.Display(p?.Weight), 88,
                v => _m.EditActive(w => SetMut(w, e.Id, s.Id, x => x.Weight = units.Store(v))));
            var reps = Ui.NumberBox(s.Reps, p?.Reps, 72, v => _m.EditActive(w => SetMut(w, e.Id, s.Id, x => x.Reps = v)));
            Put(weight, row, 2);
            Put(reps, row, 3);

            var check = new CheckBox { IsChecked = s.Done, MinWidth = 0, HorizontalAlignment = HorizontalAlignment.Right };
            void Mark(bool done)
            {
                var brush = done ? Ui.Res("DsPositiveSoftBrush") : null;
                weight.Background = brush ?? Ui.Res("TextControlBackground");
                reps.Background = brush ?? Ui.Res("TextControlBackground");
            }
            Mark(s.Done);
            check.Click += (_, _) =>
            {
                bool on = check.IsChecked == true;
                // ticking off an empty set takes over the previous values
                if (on && s.Weight == null && s.Reps == null && p != null)
                {
                    _m.ChangeActive(w => SetMut(w, e.Id, s.Id, x => { x.Weight = p.Weight; x.Reps = p.Reps; x.Done = true; }));
                    return;
                }
                _m.EditActive(w => SetMut(w, e.Id, s.Id, x => x.Done = on));
                Mark(on);
            };
            Put(check, row, 4);
        }
        block.Children.Add(grid);

        var addSet = Ui.Button("Add set", () => _m.ChangeActive(w =>
        {
            var x = w.Exercises.FirstOrDefault(y => y.Id == e.Id);
            if (x == null) return;
            var last = x.Sets.LastOrDefault();
            x.Sets.Add(new SetEntry { Id = AppModel.NewId(), Weight = last?.Weight, Reps = last?.Reps });
        }), Ui.GlyphAdd);
        addSet.Background = Ui.Res("SubtleFillColorTransparentBrush");
        addSet.BorderThickness = new Thickness(0);
        block.Children.Add(addSet);
        return Ui.Surface(block);
    }

    // ---------- exercise picker ----------

    async Task PickExercisesAsync()
    {
        var chosen = new List<string>();
        var search = new AutoSuggestBox { PlaceholderText = "Search exercises", QueryIcon = new SymbolIcon(Symbol.Find) };
        var list = new StackPanel { Spacing = 2 };
        var scroll = new ScrollViewer { Content = list, Height = 380 };
        var newBtn = Ui.Button("New exercise…", () => { }, Ui.GlyphAdd);
        var dialog = new ContentDialog
        {
            XamlRoot = _win.XamlRootOf,
            Title = "Add exercises",
            Content = Ui.Col(10, search, scroll, newBtn),
            PrimaryButtonText = "Add",
            CloseButtonText = "Cancel",
            DefaultButton = ContentDialogButton.Primary,
            IsPrimaryButtonEnabled = false,
        };
        void Fill()
        {
            list.Children.Clear();
            var q = search.Text.Trim();
            foreach (var ex in _m.Exercises)
            {
                if (q.Length > 0 && !ex.Name.Contains(q, StringComparison.CurrentCultureIgnoreCase)
                    && !ex.BodyPart.Contains(q, StringComparison.CurrentCultureIgnoreCase)) continue;
                var cb = new CheckBox
                {
                    Content = Ui.Col(0, Ui.Text(ex.Name), Ui.Text($"{ex.BodyPart} · {ex.Category}", "DsCaptionTextBlockStyle", "DsTextSecondaryBrush")),
                    IsChecked = chosen.Contains(ex.Id),
                };
                cb.Click += (_, _) =>
                {
                    if (cb.IsChecked == true) chosen.Add(ex.Id); else chosen.Remove(ex.Id);
                    dialog.IsPrimaryButtonEnabled = chosen.Count > 0;
                    dialog.PrimaryButtonText = chosen.Count > 1 ? $"Add {chosen.Count}" : "Add";
                };
                list.Children.Add(cb);
            }
        }
        search.TextChanged += (_, _) => Fill();
        bool wantsNew = false;
        newBtn.Click += (_, _) => { wantsNew = true; dialog.Hide(); };
        Fill();
        var result = await dialog.ShowAsync();
        if (wantsNew)
        {
            var id = await NewExerciseAsync(_win.XamlRootOf, search.Text.Trim());
            if (id != null) _m.AddExercises(chosen.Append(id));
            else if (chosen.Count > 0) _m.AddExercises(chosen);
            return;
        }
        if (result == ContentDialogResult.Primary && chosen.Count > 0) _m.AddExercises(chosen);
    }

    /// Asks for a custom exercise; returns its id.
    public static async Task<string?> NewExerciseAsync(XamlRoot root, string name = "")
    {
        var m = AppModel.Shared;
        var nameBox = new TextBox { Header = "Name", Text = name };
        var part = new ComboBox { Header = "Body part", ItemsSource = m.Meta.BodyParts, SelectedIndex = 0, HorizontalAlignment = HorizontalAlignment.Stretch };
        var cat = new ComboBox { Header = "Category", ItemsSource = m.Meta.Categories, SelectedIndex = 0, HorizontalAlignment = HorizontalAlignment.Stretch };
        var dialog = new ContentDialog
        {
            XamlRoot = root,
            Title = "New exercise",
            Content = Ui.Col(12, nameBox, part, cat),
            PrimaryButtonText = "Create",
            CloseButtonText = "Cancel",
            DefaultButton = ContentDialogButton.Primary,
        };
        if (await dialog.ShowAsync() != ContentDialogResult.Primary || string.IsNullOrWhiteSpace(nameBox.Text)) return null;
        Exercise? created = null;
        m.Try(() => created = Core.Get<Exercise>("add_exercise", new
        {
            name = nameBox.Text.Trim(),
            bodyPart = part.SelectedItem as string ?? "Other",
            category = cat.SelectedItem as string ?? "Other",
        }), "The exercise could not be created");
        if (created == null) return null;
        m.Refresh();
        m.Say($"{created.Name} added");
        return created.Id;
    }
}
