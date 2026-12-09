import SwiftUI
import IronNoteCore

/// Colours and spacing shared with the other native apps (GiroCrab/DESIGN.md):
/// slate text in three steps, one accent (the system accent), colour only
/// where it means something. Main columns are flat: system surfaces,
/// dividers and typography instead of cards.
enum Theme {
    static let text = Color(light: "#0F172A", dark: "#F1F5F9")
    static let secondary = Color(light: "#4B5A70", dark: "#A3B1C4")
    static let tertiary = Color(light: "#64748B", dark: "#8494AA")
    /// Personal records and finished sets (green, like `inflow`).
    static let positive = Color(light: "#047857", dark: "#34D399")
    static let warning = Color(light: "#B45309", dark: "#F59E0B")
    static let negative = Color(light: "#B91C1C", dark: "#F87171")
    static let selection = Color.accentColor.opacity(0.12)
    static let doneRow = Color(light: "#ECFDF5", dark: "#064E3B").opacity(0.7)

    #if os(macOS)
    static let systemSurface = Color(nsColor: .controlBackgroundColor)
    static let systemBackground = Color(nsColor: .windowBackgroundColor)
    static let systemSeparator = Color(nsColor: .separatorColor)
    #else
    static let systemSurface = Color(uiColor: .secondarySystemBackground)
    static let systemBackground = Color(uiColor: .systemBackground)
    static let systemSeparator = Color(uiColor: .separator)
    #endif
}

enum ViewLayout {
    static let sectionInset: CGFloat = 12
    static let sectionPadding: CGFloat = 8
    static let sectionSpacing: CGFloat = 4
    static let block: CGFloat = 14
    static let controlRadius: CGFloat = 8
    static let insetRadius: CGFloat = 6
}

extension View {
    /// Flat section: no background or frame, standard insets (DESIGN.md › Flat Sections).
    func flatSection() -> some View {
        padding(.horizontal, ViewLayout.sectionInset)
            .padding(.vertical, ViewLayout.sectionPadding)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

extension Color {
    init(hex: String) {
        var s = hex
        if s.hasPrefix("#") { s.removeFirst() }
        var v: UInt64 = 0
        Scanner(string: s).scanHexInt64(&v)
        self.init(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
    }

    /// Light/dark pair that follows the system appearance.
    init(light: String, dark: String) {
        #if os(macOS)
        let l = NSColor(Color(hex: light)), d = NSColor(Color(hex: dark))
        self.init(nsColor: NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? d : l })
        #else
        let l = UIColor(Color(hex: light)), d = UIColor(Color(hex: dark))
        self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? d : l })
        #endif
    }
}

// MARK: - Formatting

/// Weights are stored in kg; the display unit comes from the settings.
struct Units {
    var weightUnit: String = "kg"
    static let kgPerLb = 0.45359237

    var isLb: Bool { weightUnit == "lb" }
    var weightLabel: String { isLb ? "lb" : "kg" }

    func display(_ kg: Double?) -> Double? {
        guard let kg else { return nil }
        return isLb ? (kg / Units.kgPerLb * 10).rounded() / 10 : kg
    }

    func store(_ value: Double?) -> Double? {
        guard let value else { return nil }
        return isLb ? (value * Units.kgPerLb * 1000).rounded() / 1000 : value
    }

    func weight(_ kg: Double?) -> String {
        guard let v = display(kg) else { return "–" }
        return "\(Fmt.number(v)) \(weightLabel)"
    }

    /// "80 kg × 5", "12 reps", "5.2 km · 30:00"
    func setSummary(_ s: SetEntry) -> String {
        var parts: [String] = []
        if let w = s.weight, w > 0 {
            parts.append(s.reps.map { "\(weight(w)) × \(Fmt.number($0))" } ?? weight(w))
        } else if let r = s.reps {
            parts.append("\(Fmt.number(r)) reps")
        }
        if let d = s.distance { parts.append("\(Fmt.number(d)) km") }
        if let sec = s.seconds { parts.append(Fmt.duration(seconds: Int(sec))) }
        return parts.isEmpty ? "–" : parts.joined(separator: " · ")
    }
}

enum Fmt {
    static func number(_ v: Double, maxFraction: Int = 2) -> String {
        v.formatted(.number.precision(.fractionLength(0...maxFraction)))
    }

    static func date(_ ms: Int64) -> Date { Date(timeIntervalSince1970: TimeInterval(ms) / 1000) }

    static func millis(_ date: Date) -> Int64 { Int64((date.timeIntervalSince1970 * 1000).rounded()) }

    static func duration(seconds: Int) -> String {
        let h = seconds / 3600, m = (seconds % 3600) / 60, s = seconds % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%d:%02d", m, s)
    }

    static func workoutDuration(_ w: Workout) -> String {
        guard let end = w.finishedAt else { return "" }
        let minutes = max(1, Int((end - w.startedAt) / 60_000))
        return minutes >= 60 ? "\(minutes / 60) h \(minutes % 60) min" : "\(minutes) min"
    }
}

extension SetKind {
    var label: String {
        switch self {
        case .normal: "Normal"
        case .warmup: "Warm-up"
        case .drop: "Drop set"
        case .failure: "Failure"
        }
    }

    var badgeColor: Color {
        switch self {
        case .normal: Theme.secondary
        case .warmup: Theme.warning
        case .drop: Color.accentColor
        case .failure: Theme.negative
        }
    }
}

extension WorkoutExercise {
    /// Set labels like the CSV's Set Order: W / D / F, otherwise the running number of working sets.
    func setLabels() -> [String] {
        var n = 0
        return sets.map { s in
            switch s.kind {
            case .warmup: return "W"
            case .drop: n += 1; return "D"
            case .failure: n += 1; return "F"
            case .normal: n += 1; return "\(n)"
            }
        }
    }
}

// The core's records win over Foundation.Measurement and SwiftUI.Settings.
typealias Measurement = IronNoteCore.Measurement
typealias Settings = IronNoteCore.Settings
