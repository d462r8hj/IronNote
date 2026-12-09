import SwiftUI
import IronNoteCore

enum SidebarItem: String, CaseIterable, Identifiable, Hashable {
    case workout, history, exercises, templates, measurements, settings
    var id: String { rawValue }

    var title: String {
        switch self {
        case .workout: "Workout"
        case .history: "History"
        case .exercises: "Exercises"
        case .templates: "Templates"
        case .measurements: "Measurements"
        case .settings: "Sync & Settings"
        }
    }

    var symbol: String {
        switch self {
        case .workout: "figure.strengthtraining.traditional"
        case .history: "calendar"
        case .exercises: "dumbbell"
        case .templates: "list.bullet.rectangle"
        case .measurements: "ruler"
        case .settings: "arrow.triangle.2.circlepath"
        }
    }
}

/// Mac: sidebar + content. iPhone: the same sections in a tab bar.
public struct RootView: View {
    @Environment(AppModel.self) private var model
    @State private var selection: SidebarItem? = .workout
    @Environment(\.scenePhase) private var scenePhase

    public init() {}

    public var body: some View {
        @Bindable var model = model
        Group {
            if let error = model.loadError {
                ContentUnavailableView {
                    Label("The notebook could not be opened", systemImage: "exclamationmark.triangle")
                } description: {
                    Text(error)
                }
            } else {
                content
            }
        }
        .alert("Something went wrong", isPresented: Binding(
            get: { model.errorMessage != nil }, set: { if !$0 { model.errorMessage = nil } }
        )) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model.errorMessage ?? "")
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { model.appBecameActive() }
            if phase == .background { model.flushActive() }
        }
    }

    @ViewBuilder private var content: some View {
        #if os(macOS)
        NavigationSplitView {
            List(selection: $selection) {
                Section {
                    ForEach(SidebarItem.allCases) { item in
                        SidebarRow(item: item).tag(item)
                    }
                }
            }
            .navigationSplitViewColumnWidth(min: 190, ideal: 210)
            .safeAreaInset(edge: .bottom) { SyncStatusFooter() }
        } detail: {
            NavigationStack {
                detail(for: selection ?? .workout)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .ironnoteShowWorkout)) { _ in selection = .workout }
        #else
        TabView {
            ForEach([SidebarItem.workout, .history, .exercises, .measurements, .settings]) { item in
                NavigationStack { detail(for: item) }
                    .tabItem { Label(item == .settings ? "Sync" : item.title, systemImage: item.symbol) }
            }
        }
        #endif
    }

    @ViewBuilder private func detail(for item: SidebarItem) -> some View {
        switch item {
        case .workout: WorkoutScreen()
        case .history: HistoryScreen()
        case .exercises: ExercisesScreen()
        case .templates: TemplatesScreen()
        case .measurements: MeasurementsScreen()
        case .settings: SettingsScreen()
        }
    }
}

public extension Notification.Name {
    static let ironnoteShowWorkout = Notification.Name("ironnoteShowWorkout")
}

private struct SidebarRow: View {
    @Environment(AppModel.self) private var model
    let item: SidebarItem

    var body: some View {
        HStack {
            Label(item.title, systemImage: item.symbol)
            Spacer(minLength: 4)
            if item == .workout, let w = model.active {
                TimelineView(.periodic(from: .now, by: 1)) { ctx in
                    Text(Fmt.duration(seconds: max(0, Int(ctx.date.timeIntervalSince(Fmt.date(w.startedAt))))))
                        .font(.subheadline)
                        .monospacedDigit()
                        .foregroundStyle(Theme.positive)
                }
            } else if item == .history {
                Text("\(model.workouts.count)")
                    .font(.subheadline)
                    .monospacedDigit()
                    .foregroundStyle(Theme.tertiary)
            }
        }
        .frame(minHeight: 28)
    }
}

/// Last sync time or error under the sidebar.
struct SyncStatusFooter: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if let s = model.settings?.sync {
            VStack(alignment: .leading, spacing: 2) {
                Divider().padding(.bottom, 6)
                if !s.folderEnabled {
                    Label("Sync folder off", systemImage: "icloud.slash")
                        .foregroundStyle(Theme.tertiary)
                } else if let err = s.lastError {
                    Label(err, systemImage: "exclamationmark.triangle.fill")
                        .foregroundStyle(Theme.warning)
                        .lineLimit(2)
                } else if let at = s.lastFolderSync {
                    Label {
                        Text("Synced at \(Fmt.date(at), format: .dateTime.hour().minute())")
                    } icon: {
                        Image(systemName: "checkmark.circle")
                    }
                    .foregroundStyle(Theme.secondary)
                }
            }
            .font(.caption)
            .padding(.horizontal, ViewLayout.sectionInset)
            .padding(.bottom, ViewLayout.sectionPadding)
        }
    }
}
