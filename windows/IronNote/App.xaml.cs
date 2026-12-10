// Ironnote – Windows front end (WinUI 3). MIT.
using Microsoft.UI.Xaml;

namespace IronNote;

public partial class App : Application
{
    public static MainWindow? Window { get; private set; }

    /// --data-dir <folder>, --page <name>, --screenshot <file.png> (render and quit, for checks)
    public static string? DataDir { get; private set; }
    public static string? StartPage { get; private set; }
    public static string? Screenshot { get; private set; }

    public App()
    {
        InitializeComponent();
        UnhandledException += (_, e) =>
        {
            try { File.AppendAllText(Path.Combine(Path.GetTempPath(), "ironnote-crash.log"), DateTime.Now + " " + e.Exception + "\n"); } catch { }
        };
    }

    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
        var argv = Environment.GetCommandLineArgs().Skip(1).ToList();
        for (int i = 0; i < argv.Count; i++)
        {
            string? Next() => i + 1 < argv.Count ? argv[++i] : null;
            switch (argv[i])
            {
                case "--data-dir": DataDir = Next(); break;
                case "--page": StartPage = Next(); break;
                case "--screenshot": Screenshot = Next() ?? "screenshot.png"; break;
            }
        }
        DataDir ??= Environment.GetEnvironmentVariable("IRONNOTE_DATA_DIR");
        Window = new MainWindow();
        if (Screenshot == null) Window.Activate();
        else Window.ShowInBackground();
    }
}
