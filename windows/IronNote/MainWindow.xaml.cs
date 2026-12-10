// Main window: navigation like the Mac sidebar, pages, toasts, timers, shortcuts.
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using Microsoft.UI.Dispatching;
using DispatcherQueueTimer = Microsoft.UI.Dispatching.DispatcherQueueTimer;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media.Imaging;
using Windows.Graphics.Imaging;
using Windows.Storage.Streams;
using Windows.System;

namespace IronNote;

/// A page that rebuilds itself from the model.
public interface IPage
{
    UIElement View { get; }
    void Rebuild();
}

public sealed partial class MainWindow : Window
{
    public readonly AppModel Model = AppModel.Shared;
    readonly Dictionary<string, IPage> _pages = new();
    readonly HashSet<string> _stale = new();
    string _current = "workout";
    readonly DispatcherQueueTimer _syncTimer;
    DispatcherQueueTimer? _toastTimer;

    public IntPtr Hwnd => WinRT.Interop.WindowNative.GetWindowHandle(this);
    public XamlRoot XamlRootOf => Root.XamlRoot;

    public MainWindow()
    {
        InitializeComponent();
        ExtendsContentIntoTitleBar = true;
        SetTitleBar(AppTitleBar);
        AppWindow.Resize(new Windows.Graphics.SizeInt32(1180, 820));
        AppWindow.SetIcon(Path.Combine(AppContext.BaseDirectory, "Assets", "app.ico"));

        Model.Toast += Say;
        Model.Alert += (title, text) => _ = ShowAlert(title, text);
        Model.Changed += OnChanged;

        var dir = App.DataDir ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Ironnote");
        try { Model.Open(dir); }
        catch (Exception e)
        {
            Host.Content = Ui.Empty("", "The notebook could not be opened", e.Message);
            _syncTimer = DispatcherQueue.CreateTimer();
            return;
        }

        _pages["workout"] = new WorkoutPage(this);
        _pages["history"] = new HistoryPage(this);
        _pages["exercises"] = new ExercisesPage(this);
        _pages["templates"] = new TemplatesPage(this);
        _pages["measurements"] = new MeasurementsPage(this);
        _pages["settings"] = new SettingsPage(this);

        Root.KeyboardAccelerators.Add(Ui.Accel(VirtualKey.Enter, VirtualKeyModifiers.Control, () => Model.FinishActive()));
        Root.KeyboardAccelerators.Add(Ui.Accel(VirtualKey.F5, VirtualKeyModifiers.None, () => Model.Sync(true)));

        // sync once a minute and when the window becomes active (docs/SYNC.md)
        _syncTimer = DispatcherQueue.CreateTimer();
        _syncTimer.Interval = TimeSpan.FromSeconds(60);
        _syncTimer.Tick += (_, _) => Model.Sync(false);
        _syncTimer.Start();
        Activated += (_, e) =>
        {
            if (e.WindowActivationState != WindowActivationState.Deactivated) Model.Sync(false);
        };
        Closed += (_, _) => { _syncTimer.Stop(); Model.FlushActive(); };

        var start = App.StartPage ?? "workout";
        // the sync status fits only next to the open pane
        Nav.PaneOpening += (_, _) => SyncStatus.Visibility = Visibility.Visible;
        Nav.PaneClosing += (_, _) => SyncStatus.Visibility = Visibility.Collapsed;
        Nav.DisplayModeChanged += (_, _) => SyncStatus.Visibility = Nav.IsPaneOpen ? Visibility.Visible : Visibility.Collapsed;
        Root.Loaded += async (_, _) =>
        {
            SyncStatus.Visibility = Nav.IsPaneOpen ? Visibility.Visible : Visibility.Collapsed;
            Model.Sync(false); // pick up what other devices wrote since the last start
            Select(start);
            UpdateChrome();
            if (App.Screenshot != null) await CaptureAsync(App.Screenshot);
        };
    }

    public void Select(string tag)
    {
        foreach (var item in Nav.MenuItems.Concat(Nav.FooterMenuItems).OfType<NavigationViewItem>())
            if ((string)item.Tag == tag) { Nav.SelectedItem = item; return; }
    }

    void Nav_SelectionChanged(NavigationView sender, NavigationViewSelectionChangedEventArgs args)
    {
        if (args.SelectedItem is not NavigationViewItem item || !_pages.TryGetValue((string)item.Tag, out var page)) return;
        _current = (string)item.Tag;
        if (_stale.Remove(_current)) page.Rebuild();
        Host.Content = page.View;
    }

    void OnChanged()
    {
        foreach (var (tag, page) in _pages)
        {
            if (tag == _current) page.Rebuild();
            else _stale.Add(tag);
        }
        UpdateChrome();
    }

    void UpdateChrome()
    {
        NavWorkout.InfoBadge = Model.Active != null ? new InfoBadge() : null;
        var s = Model.Settings.Sync;
        SyncStatus.Text = !s.FolderEnabled ? "Sync folder off"
            : s.LastError != null ? "⚠ " + s.LastError
            : s.LastFolderSync is long at ? "Synced at " + Fmt.Date(at, "HH:mm")
            : "Not synced yet";
    }

    public void Say(string text)
    {
        ToastText.Text = text;
        ToastBar.Visibility = Visibility.Visible;
        _toastTimer?.Stop();
        _toastTimer = DispatcherQueue.CreateTimer();
        _toastTimer.Interval = TimeSpan.FromSeconds(3.5);
        _toastTimer.IsRepeating = false;
        _toastTimer.Tick += (_, _) => ToastBar.Visibility = Visibility.Collapsed;
        _toastTimer.Start();
    }

    async Task ShowAlert(string title, string text)
    {
        if (Root.XamlRoot == null) return;
        try { await new ContentDialog { XamlRoot = Root.XamlRoot, Title = title, Content = text, CloseButtonText = "OK" }.ShowAsync(); }
        catch (COMException) { Say(title + ": " + text); } // another dialog is open
    }

    // ---------- screenshots for checks ----------

    public void ShowInBackground()
    {
        AppWindow.Show(false); // shown, but without taking the focus
        SetWindowPos(Hwnd, new IntPtr(1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010);
    }

    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);

    async Task CaptureAsync(string path)
    {
        await Task.Delay(1500);
        // Mica is transparent for RenderTargetBitmap: paint the base colour for the picture.
        Root.Background = Ui.Res("SolidBackgroundFillColorBaseBrush");
        await Task.Delay(300);
        var rtb = new RenderTargetBitmap();
        await rtb.RenderAsync(Root);
        var pixels = await rtb.GetPixelsAsync();
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path))!);
        using var stream = new InMemoryRandomAccessStream();
        var enc = await BitmapEncoder.CreateAsync(BitmapEncoder.PngEncoderId, stream);
        enc.SetPixelData(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Premultiplied, (uint)rtb.PixelWidth, (uint)rtb.PixelHeight, 96, 96, pixels.ToArray());
        await enc.FlushAsync();
        stream.Seek(0);
        var bytes = new byte[stream.Size];
        using (var reader = new DataReader(stream)) { await reader.LoadAsync((uint)stream.Size); reader.ReadBytes(bytes); }
        await File.WriteAllBytesAsync(path, bytes);
        Application.Current.Exit();
    }
}
