// Small helpers to build WinUI controls in code: Windows 11 theme resources plus the
// shared design system (Ds* keys from DesignSystem.xaml).
using Microsoft.UI;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Windows.System;

namespace IronNote;

public static class Ui
{
    public static Brush Res(string key) => (Brush)Application.Current.Resources[key];
    public static Style Sty(string key) => (Style)Application.Current.Resources[key];

    public static TextBlock Text(string text, string style = "DsBodyTextBlockStyle", string? brush = null, bool wrap = true)
    {
        var t = new TextBlock { Text = text, Style = Sty(style), TextWrapping = wrap ? TextWrapping.Wrap : TextWrapping.NoWrap, VerticalAlignment = VerticalAlignment.Center };
        if (brush != null) t.Foreground = Res(brush);
        return t;
    }

    public static TextBlock Secondary(string text, string style = "DsCalloutTextBlockStyle") => Text(text, style, "DsTextSecondaryBrush");
    public static TextBlock Numeric(string text, string style = "DsBodyTextBlockStyle")
    {
        var t = Text(text, style, wrap: false);
        return t;
    }

    public static FontIcon Icon(string glyph, double size = 16) => new() { Glyph = glyph, FontSize = size };

    public static Button Button(string label, Action onClick, string? glyph = null, bool accent = false, string? tip = null)
    {
        var b = new Button();
        if (accent) b.Style = Sty("AccentButtonStyle");
        b.Content = glyph == null ? label : Row(8, Icon(glyph, 14), new TextBlock { Text = label, VerticalAlignment = VerticalAlignment.Center });
        b.Click += (_, _) => onClick();
        if (tip != null) ToolTipService.SetToolTip(b, tip);
        return b;
    }

    public static Button IconButton(string glyph, string tip, Action onClick)
    {
        var b = new Button { Content = Icon(glyph, 14), Padding = new Thickness(8), Background = new SolidColorBrush(Colors.Transparent), BorderThickness = new Thickness(0) };
        ToolTipService.SetToolTip(b, tip);
        Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(b, tip);
        b.Click += (_, _) => onClick();
        return b;
    }

    public static StackPanel Row(double spacing, params UIElement[] children)
    {
        var p = new StackPanel { Orientation = Orientation.Horizontal, Spacing = spacing };
        foreach (var c in children) p.Children.Add(c);
        return p;
    }

    public static StackPanel Col(double spacing, params UIElement[] children)
    {
        var p = new StackPanel { Spacing = spacing };
        foreach (var c in children) p.Children.Add(c);
        return p;
    }

    /// A page: title, optional commands on the right, scrolling content no wider than 860.
    public static (Grid page, StackPanel content, StackPanel commands) Page(string title)
    {
        var grid = new Grid();
        grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        grid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        var head = new Grid { Padding = new Thickness(36, 20, 36, 12), MaxWidth = 932 };
        head.ColumnDefinitions.Add(new ColumnDefinition());
        head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        head.Children.Add(Text(title, "TitleTextBlockStyle"));
        var commands = Row(8);
        commands.VerticalAlignment = VerticalAlignment.Center;
        Grid.SetColumn(commands, 1);
        head.Children.Add(commands);
        grid.Children.Add(head);
        var content = new StackPanel { Spacing = 20, MaxWidth = 860, Margin = new Thickness(36, 0, 36, 36) };
        var scroll = new ScrollViewer { Content = content, HorizontalScrollMode = ScrollMode.Disabled };
        Grid.SetRow(scroll, 1);
        grid.Children.Add(scroll);
        return (grid, content, commands);
    }

    /// A titled group of rows on one card (like the settings pages of Windows 11).
    public static StackPanel Group(string? title, string? description = null)
    {
        var p = new StackPanel { Spacing = 2 };
        if (title != null) p.Children.Add(new TextBlock { Text = title, Style = Sty("DsHeadlineTextBlockStyle"), Margin = new Thickness(2, 0, 0, description == null ? 6 : 2) });
        if (description != null)
        {
            var d = Secondary(description);
            d.Margin = new Thickness(2, 0, 0, 8);
            p.Children.Add(d);
        }
        return p;
    }

    /// One row of a group: title, optional subtitle, controls on the right.
    public static Border Card(string title, string? subtitle = null, params UIElement[] right) => Card(Text(title), subtitle, right);

    public static Border Card(UIElement title, string? subtitle, params UIElement[] right)
    {
        var g = new Grid { ColumnSpacing = 12, MinHeight = 44 };
        g.ColumnDefinitions.Add(new ColumnDefinition());
        g.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var left = Col(2, title);
        if (subtitle != null)
        {
            var s = Text(subtitle, "DsCaptionTextBlockStyle", "DsTextSecondaryBrush");
            s.IsTextSelectionEnabled = true;
            left.Children.Add(s);
        }
        left.VerticalAlignment = VerticalAlignment.Center;
        g.Children.Add(left);
        var r = Row(8, right);
        r.VerticalAlignment = VerticalAlignment.Center;
        Grid.SetColumn(r, 1);
        g.Children.Add(r);
        return Surface(g, new Thickness(16, 8, 16, 8));
    }

    public static Border Surface(UIElement child, Thickness? padding = null) => new()
    {
        Child = child,
        Padding = padding ?? new Thickness(16),
        CornerRadius = new CornerRadius(8),
        Background = Res("CardBackgroundFillColorDefaultBrush"),
        BorderBrush = Res("CardStrokeColorDefaultBrush"),
        BorderThickness = new Thickness(1),
    };

    public static Border Pill(string text, string brush, string soft) => new()
    {
        Child = new TextBlock { Text = text, Style = Sty("DsCaptionTextBlockStyle"), Foreground = Res(brush), FontWeight = FontWeights.SemiBold },
        Background = Res(soft),
        CornerRadius = new CornerRadius(10),
        Padding = new Thickness(8, 2, 8, 2),
        VerticalAlignment = VerticalAlignment.Center,
    };

    public static UIElement Empty(string glyph, string title, string text) => new StackPanel
    {
        Spacing = 8,
        Margin = new Thickness(0, 64, 0, 0),
        HorizontalAlignment = HorizontalAlignment.Center,
        Children =
        {
            new FontIcon { Glyph = glyph, FontSize = 40, Foreground = Res("DsTextTertiaryBrush") },
            new TextBlock { Text = title, Style = Sty("DsHeadlineTextBlockStyle"), HorizontalAlignment = HorizontalAlignment.Center },
            new TextBlock { Text = text, Style = Sty("DsCalloutTextBlockStyle"), Foreground = Res("DsTextSecondaryBrush"), HorizontalAlignment = HorizontalAlignment.Center },
        },
    };

    public static Microsoft.UI.Xaml.Input.KeyboardAccelerator Accel(VirtualKey key, VirtualKeyModifiers mod, Action onInvoked)
    {
        var a = new Microsoft.UI.Xaml.Input.KeyboardAccelerator { Key = key, Modifiers = mod };
        a.Invoked += (_, e) => { onInvoked(); e.Handled = true; };
        return a;
    }

    public static async Task<bool> Ask(XamlRoot root, string title, string message, string primary, bool destructive = false)
    {
        var d = new ContentDialog
        {
            XamlRoot = root,
            Title = title,
            Content = message,
            PrimaryButtonText = primary,
            CloseButtonText = "Cancel",
            DefaultButton = destructive ? ContentDialogButton.Close : ContentDialogButton.Primary,
        };
        return await d.ShowAsync() == ContentDialogResult.Primary;
    }

    /// A number box that accepts "82,5" and "82.5" whatever the system locale says.
    public static TextBox NumberBox(double? value, double? placeholder, double width, Action<double?> changed)
    {
        var t = new TextBox
        {
            Text = value is double v ? Fmt.Num(v) : "",
            PlaceholderText = placeholder is double p ? Fmt.Num(p) : "",
            Width = width,
            TextAlignment = TextAlignment.Right,
            InputScope = new Microsoft.UI.Xaml.Input.InputScope { Names = { new Microsoft.UI.Xaml.Input.InputScopeName(Microsoft.UI.Xaml.Input.InputScopeNameValue.Number) } },
        };
        t.TextChanged += (_, _) => changed(Fmt.Parse(t.Text));
        return t;
    }

    // Segoe Fluent Icons
    public const string GlyphWorkout = "";   // lightning bolt
    public const string GlyphHistory = "";   // calendar
    public const string GlyphList = "";
    public const string GlyphTemplates = ""; // grid
    public const string GlyphMeasure = "";   // edit
    public const string GlyphSync = "";
    public const string GlyphAdd = "";
    public const string GlyphDelete = "";
    public const string GlyphCheck = "";
    public const string GlyphMore = "";
    public const string GlyphSearch = "";
    public const string GlyphFolder = "";
    public const string GlyphImport = "";
}
