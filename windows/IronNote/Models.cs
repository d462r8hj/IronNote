// Records as the core sends them. Unknown fields are kept (Extra) so a round trip
// through this app never drops data newer versions of the core added.
using System.Text.Json;
using System.Text.Json.Serialization;

namespace IronNote;

public enum SetKind { Normal, Warmup, Drop, Failure }

public sealed class Exercise
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string BodyPart { get; set; } = "";
    public string Category { get; set; } = "";
    public string? Instructions { get; set; }
    public bool Custom { get; set; }
    public long UpdatedAt { get; set; }
    [JsonExtensionData] public Dictionary<string, JsonElement>? Extra { get; set; }
}

public sealed class SetEntry
{
    public string Id { get; set; } = "";
    public SetKind Kind { get; set; }
    public double? Weight { get; set; }
    public double? Reps { get; set; }
    public double? Distance { get; set; }
    public double? Seconds { get; set; }
    public double? Rpe { get; set; }
    public bool Done { get; set; }
    [JsonExtensionData] public Dictionary<string, JsonElement>? Extra { get; set; }
}

public sealed class WorkoutExercise
{
    public string Id { get; set; } = "";
    public string ExerciseId { get; set; } = "";
    public string? Note { get; set; }
    public int RestSeconds { get; set; } = 120;
    public string? SupersetId { get; set; }
    public List<SetEntry> Sets { get; set; } = new();
    [JsonExtensionData] public Dictionary<string, JsonElement>? Extra { get; set; }
}

public sealed class Workout
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public long StartedAt { get; set; }
    public long? FinishedAt { get; set; }
    public string? Note { get; set; }
    public string? TemplateId { get; set; }
    public List<WorkoutExercise> Exercises { get; set; } = new();
    public long UpdatedAt { get; set; }
    [JsonExtensionData] public Dictionary<string, JsonElement>? Extra { get; set; }
}

public sealed class Template
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string? FolderId { get; set; }
    public string? Note { get; set; }
    public bool Archived { get; set; }
    public List<WorkoutExercise> Exercises { get; set; } = new();
    [JsonExtensionData] public Dictionary<string, JsonElement>? Extra { get; set; }
}

public sealed class Measurement
{
    public string Id { get; set; } = "";
    public string Key { get; set; } = "";
    public double Value { get; set; }
    public long At { get; set; }
    [JsonExtensionData] public Dictionary<string, JsonElement>? Extra { get; set; }
}

public sealed class SyncSettings
{
    public bool FolderEnabled { get; set; }
    public string? FolderPath { get; set; }
    public bool WriteCsv { get; set; } = true;
    public long? LastFolderSync { get; set; }
    public string? LastError { get; set; }
    [JsonExtensionData] public Dictionary<string, JsonElement>? Extra { get; set; }
}

public sealed class Settings
{
    public string WeightUnit { get; set; } = "kg";
    public int WeekStart { get; set; } = 1;
    public int DefaultRest { get; set; } = 120;
    public int WeeklyGoal { get; set; } = 3;
    public SyncSettings Sync { get; set; } = new();
    [JsonExtensionData] public Dictionary<string, JsonElement>? Extra { get; set; }
}

public sealed class HistoryPoint
{
    public string WorkoutId { get; set; } = "";
    public string WorkoutName { get; set; } = "";
    public long At { get; set; }
    public List<SetEntry> Sets { get; set; } = new();
    public double E1rm { get; set; }
    public double MaxWeight { get; set; }
    public double Volume { get; set; }
}

public sealed class ImportReport
{
    public int WorkoutsAdded { get; set; }
    public int WorkoutsAlreadyPresent { get; set; }
    public int ExercisesAdded { get; set; }
    public int RowsSkipped { get; set; }
}

public sealed class MeasureInfo
{
    public string Key { get; set; } = "";
    public string Label { get; set; } = "";
    public string Unit { get; set; } = "";
}

public sealed class Meta
{
    public List<string> BodyParts { get; set; } = new();
    public List<string> Categories { get; set; } = new();
    public List<MeasureInfo> Measures { get; set; } = new();
}
