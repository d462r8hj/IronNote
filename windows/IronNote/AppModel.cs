// State of the window: the running workout (edited here, saved to the core after a
// short pause), cached lists, sync. Pages rebuild on Changed.
using Microsoft.UI.Dispatching;

namespace IronNote;

public sealed class AppModel
{
    public static readonly AppModel Shared = new();

    public event Action? Changed;
    public event Action? LiveChanged;       // volume / set count while typing
    public event Action<string>? Toast;
    public event Action<string, string>? Alert;

    public string NotebookPath { get; private set; } = "";
    public Meta Meta { get; private set; } = new();
    public Workout? Active { get; private set; }
    public Workout? LastFinished { get; set; }
    public Settings Settings { get; private set; } = new();
    readonly Dictionary<string, Exercise> _exercises = new();
    readonly Dictionary<string, List<SetEntry>> _previous = new();
    DispatcherQueueTimer? _saveTimer;

    public void Open(string dataDir)
    {
        Directory.CreateDirectory(dataDir);
        NotebookPath = Path.Combine(dataDir, "notebook.json");
        Core.Call("open", new { path = NotebookPath });
        Meta = Core.Get<Meta>("meta") ?? new Meta();
        Active = Core.Get<Workout>("active_workout");
        Reload();
        RefreshPrevious();
        _saveTimer = DispatcherQueue.GetForCurrentThread().CreateTimer();
        _saveTimer.Interval = TimeSpan.FromMilliseconds(700);
        _saveTimer.IsRepeating = false;
        _saveTimer.Tick += (_, _) => FlushActive();
    }

    void Reload()
    {
        Settings = Core.Get<Settings>("settings") ?? new Settings();
        _exercises.Clear();
        foreach (var e in Core.List<Exercise>("exercises")) _exercises[e.Id] = e;
    }

    public void Refresh()
    {
        Reload();
        Changed?.Invoke();
    }

    public Units Units => new(Settings.WeightUnit == "lb");
    public IEnumerable<Exercise> Exercises => _exercises.Values.OrderBy(e => e.Name, StringComparer.CurrentCultureIgnoreCase);
    public string ExerciseName(string id) => _exercises.TryGetValue(id, out var e) ? e.Name : "Unknown exercise";
    public List<Workout> Workouts() => Core.List<Workout>("workouts");
    public List<Template> Templates() => Core.List<Template>("templates");
    public List<Measurement> Measurements() => Core.List<Measurement>("measurements");
    public List<HistoryPoint> History(string exerciseId) => Core.List<HistoryPoint>("exercise_history", new { exerciseId });
    public int CountPrs(Workout w) => Core.Get<int>("count_prs", new { workout = w });
    public double Volume(Workout w) => Core.Get<double>("workout_volume", new { workout = w });

    /// Runs a core call; errors become an alert instead of an exception.
    public bool Try(Action a, string what = "That did not work")
    {
        try { a(); return true; }
        catch (CoreException e) { Alert?.Invoke(what, e.Message); return false; }
    }

    public void Say(string text) => Toast?.Invoke(text);

    // ---------- running workout ----------

    public List<SetEntry> Previous(string exerciseId) => _previous.TryGetValue(exerciseId, out var p) ? p : new();

    void RefreshPrevious()
    {
        if (Active == null) return;
        foreach (var e in Active.Exercises)
            if (!_previous.ContainsKey(e.ExerciseId))
                _previous[e.ExerciseId] = Core.List<SetEntry>("previous_sets", new { exerciseId = e.ExerciseId, before = Active.StartedAt });
    }

    /// Changes the running workout without rebuilding the page; saved after a short pause
    /// so typing does not rewrite the sync folder per key.
    public void EditActive(Action<Workout> change)
    {
        if (Active == null) return;
        change(Active);
        LiveChanged?.Invoke();
        _saveTimer?.Stop();
        _saveTimer?.Start();
    }

    /// Changes the running workout and rebuilds the pages (structure changed).
    public void ChangeActive(Action<Workout> change)
    {
        EditActive(change);
        Changed?.Invoke();
    }

    public void FlushActive()
    {
        _saveTimer?.Stop();
        if (Active == null) return;
        try
        {
            var saved = Core.Get<Workout>("save_workout", new { workout = Active });
            if (saved != null) Active.UpdatedAt = saved.UpdatedAt;
        }
        catch (CoreException e) { Alert?.Invoke("The workout could not be saved", e.Message); }
    }

    public void StartWorkout(string? templateId)
    {
        if (Active != null) return;
        if (Try(() => Active = Core.Get<Workout>("start_workout", new { templateId }), "The workout could not be started"))
        {
            LastFinished = null;
            RefreshPrevious();
            Refresh();
        }
    }

    public void FinishActive()
    {
        if (Active == null) return;
        _saveTimer?.Stop();
        Workout? done = null;
        if (Try(() => done = Core.Get<Workout>("finish_workout", new { workout = Active }), "The workout could not be finished"))
        {
            Active = null;
            LastFinished = done;
            Refresh();
        }
    }

    public void DiscardActive()
    {
        if (Active == null) return;
        FlushActive();
        var id = Active.Id;
        if (Try(() => Core.Call("delete_workout", new { id })))
        {
            Active = null;
            Refresh();
        }
    }

    public void AddExercises(IEnumerable<string> ids)
    {
        if (Active == null) return;
        var added = new List<WorkoutExercise>();
        foreach (var id in ids)
        {
            var prev = Core.List<SetEntry>("previous_sets", new { exerciseId = id, before = Active.StartedAt });
            _previous[id] = prev;
            var working = prev.Where(s => s.Kind != SetKind.Warmup).ToList();
            var sets = Enumerable.Range(0, Math.Max(1, working.Count)).Select(i =>
            {
                var p = i < working.Count ? working[i] : null;
                return new SetEntry { Id = NewId(), Weight = p?.Weight, Reps = p?.Reps, Distance = p?.Distance, Seconds = p?.Seconds };
            }).ToList();
            added.Add(new WorkoutExercise { Id = NewId(), ExerciseId = id, RestSeconds = Settings.DefaultRest, Sets = sets });
        }
        ChangeActive(w => w.Exercises.AddRange(added));
    }

    public static string NewId() => Guid.NewGuid().ToString();

    // ---------- sync (docs/SYNC.md) ----------

    /// Merges what other devices wrote and writes ours. Quiet unless asked:
    /// automatic runs only record the error in the settings.
    public void Sync(bool userInitiated)
    {
        if (!Settings.Sync.FolderEnabled) return;
        FlushActive();
        try
        {
            Core.Call("sync_now");
            if (userInitiated) Say("Synced");
        }
        catch (CoreException e) { if (userInitiated) Alert?.Invoke("Sync failed", e.Message); }
        // another device may have started, changed, finished or discarded the running workout
        var remote = Core.Get<Workout>("active_workout");
        if (remote?.Id != Active?.Id)
        {
            Active = remote;
            RefreshPrevious();
        }
        else if (remote != null && Active != null && remote.UpdatedAt > Active.UpdatedAt) Active = remote;
        Refresh();
    }

    public void UpdateSettings(Action<Settings> change, bool rebuild = true)
    {
        var s = Core.Get<Settings>("settings") ?? new Settings();
        change(s);
        if (Try(() => Core.Call("update_settings", new { settings = s }), "The setting could not be saved"))
        {
            if (rebuild) Refresh();
            else Settings = s;
        }
    }
}

/// Weights are stored in kg; the display unit comes from the settings.
public readonly record struct Units(bool Lb)
{
    public const double KgPerLb = 0.45359237;
    public string Label => Lb ? "lb" : "kg";
    public double? Display(double? kg) => kg is double v ? (Lb ? Math.Round(v / KgPerLb, 1) : v) : null;
    public double? Store(double? v) => v is double x ? (Lb ? Math.Round(x * KgPerLb, 3) : x) : null;
    public string Weight(double? kg) => Display(kg) is double v ? $"{Fmt.Num(v)} {Label}" : "–";

    /// "80 kg × 5", "12 reps", "5.2 km · 30:00"
    public string SetSummary(SetEntry s)
    {
        var parts = new List<string>();
        var w = s.Weight is > 0 ? s.Weight : null;
        if (w != null && s.Reps != null) parts.Add($"{Weight(w)} × {Fmt.Num(s.Reps.Value)}");
        else if (w != null) parts.Add(Weight(w));
        else if (s.Reps != null) parts.Add($"{Fmt.Num(s.Reps.Value)} reps");
        if (s.Distance is double d) parts.Add($"{Fmt.Num(d)} km");
        if (s.Seconds is double sec) parts.Add(Fmt.Duration((long)sec));
        return parts.Count == 0 ? "–" : string.Join(" · ", parts);
    }
}

public static class Fmt
{
    static readonly System.Globalization.CultureInfo En = System.Globalization.CultureInfo.GetCultureInfo("en-US");

    /// Up to two decimals, no trailing zeros.
    public static string Num(double v) => Math.Round(v, 2).ToString("0.##", En);

    /// Accepts "82,5" and "82.5"; empty means no value.
    public static double? Parse(string? s)
    {
        var t = new string((s ?? "").Where(c => !char.IsWhiteSpace(c)).ToArray());
        if (t.Length == 0) return null;
        int c = t.LastIndexOf(','), d = t.LastIndexOf('.');
        t = c >= 0 && d >= 0 ? (c > d ? t.Replace(".", "").Replace(',', '.') : t.Replace(",", "")) : t.Replace(',', '.');
        return double.TryParse(t, System.Globalization.NumberStyles.Float, En, out var v) && double.IsFinite(v) && v >= 0 ? v : null;
    }

    public static DateTime Local(long ms) => DateTimeOffset.FromUnixTimeMilliseconds(ms).LocalDateTime;

    public static string Duration(long seconds)
    {
        long h = seconds / 3600, m = seconds % 3600 / 60, s = seconds % 60;
        return h > 0 ? $"{h}:{m:00}:{s:00}" : $"{m}:{s:00}";
    }

    public static string WorkoutDuration(Workout w)
    {
        if (w.FinishedAt is not long end) return "";
        var minutes = Math.Max(1, (end - w.StartedAt) / 60_000);
        return minutes >= 60 ? $"{minutes / 60} h {minutes % 60} min" : $"{minutes} min";
    }

    public static string Date(long ms, string format) => Local(ms).ToString(format, En);

    /// W / D / F, otherwise the running number of working sets (as the CSV's Set Order).
    public static List<string> SetLabels(WorkoutExercise e)
    {
        int n = 0;
        return e.Sets.Select(s => s.Kind switch
        {
            SetKind.Warmup => "W",
            SetKind.Drop => (++n, "D").Item2,
            SetKind.Failure => (++n, "F").Item2,
            _ => (++n).ToString(),
        }).ToList();
    }

    public static string KindName(SetKind k) => k switch
    {
        SetKind.Warmup => "Warm-up",
        SetKind.Drop => "Drop set",
        SetKind.Failure => "Failure",
        _ => "Normal",
    };
}
