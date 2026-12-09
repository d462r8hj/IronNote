import Foundation
import Observation
import SwiftUI
import IronNoteCore

/// The app's state: a thin layer over the Rust `Notebook`. Every change goes
/// through the core, which saves the local notebook and writes the sync
/// folder; afterwards the model reloads what the views show.
@MainActor
@Observable
public final class AppModel {
    public private(set) var notebook: Notebook?
    public private(set) var loadError: String?

    var exercises: [Exercise] = []
    var exerciseByID: [String: Exercise] = [:]
    var templates: [Template] = []
    var workouts: [Workout] = []
    var measurements: [Measurement] = []
    var settings: Settings?
    /// The workout being logged. Edited here, saved to the core shortly after each change.
    var active: Workout?
    /// Shown once after finishing (summary with PRs).
    var lastFinished: Workout?
    /// Done sets of the last workout per exercise id (the "Previous" column).
    var previous: [String: [SetEntry]] = [:]

    var errorMessage: String?
    var lastSync: SyncReport?

    var units: Units { Units(weightUnit: settings?.weightUnit ?? "kg") }

    public let notebookURL: URL
    @ObservationIgnored private var pendingSave: Task<Void, Never>?
    @ObservationIgnored private var syncTimer: Timer?

    /// Opens (or creates) `notebook.json` in `dataDirectory`.
    public init(dataDirectory: URL) {
        notebookURL = dataDirectory.appendingPathComponent("notebook.json")
        do {
            try FileManager.default.createDirectory(at: dataDirectory, withIntermediateDirectories: true)
            notebook = try Notebook.open(path: notebookURL.path)
            reload()
            active = notebook?.activeWorkout()
            refreshPrevious()
        } catch {
            loadError = error.localizedDescription
        }
    }

    /// `~/Library/Application Support/IronNote` (macOS) or the app's Application Support (iOS).
    nonisolated public static var defaultDataDirectory: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSTemporaryDirectory())
        return base.appendingPathComponent("IronNote", isDirectory: true)
    }

    func reload() {
        guard let nb = notebook else { return }
        exercises = nb.exercises()
        exerciseByID = Dictionary(exercises.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        templates = nb.templates()
        workouts = nb.workouts()
        measurements = nb.measurements()
        settings = nb.settings()
    }

    func exerciseName(_ id: String) -> String { exerciseByID[id]?.name ?? id }

    private func run<T>(_ body: (Notebook) throws -> T) -> T? {
        guard let nb = notebook else { return nil }
        do {
            return try body(nb)
        } catch {
            errorMessage = error.localizedDescription
            return nil
        }
    }

    // MARK: Logging a workout

    func startWorkout(template: Template? = nil) {
        guard active == nil else { return }
        if let w = run({ try $0.startWorkout(templateId: template?.id) }) {
            active = w
            refreshPrevious()
            reload()
        }
    }

    /// Changes the running workout and saves it after a short pause, so typing
    /// a weight does not rewrite the sync folder on every key press.
    func updateActive(_ change: (inout Workout) -> Void) {
        guard var w = active else { return }
        change(&w)
        active = w
        pendingSave?.cancel()
        pendingSave = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(700))
            guard !Task.isCancelled else { return }
            self?.flushActive()
        }
    }

    public func flushActive() {
        pendingSave?.cancel()
        pendingSave = nil
        guard let w = active else { return }
        if let saved = run({ try $0.saveWorkout(workout: w) }), active?.id == saved.id {
            // keep local edits made meanwhile; only adopt the new change time
            active?.updatedAt = saved.updatedAt
        }
    }

    func addExercises(_ ids: [String]) {
        let rest = settings?.defaultRest ?? 120
        updateActive { w in
            for id in ids {
                let prev = previous[id] ?? notebook?.previousSets(exerciseId: id, before: w.startedAt) ?? []
                let count = max(prev.filter { $0.kind != .warmup }.count, 1)
                let sets = (0..<count).map { i -> SetEntry in
                    let p = prev.filter { $0.kind != .warmup }[safe: i]
                    return SetEntry(id: newId(), kind: .normal, weight: nil, reps: nil, distance: nil,
                                    seconds: nil, rpe: nil, done: false)
                        .with(placeholderFrom: p)
                }
                w.exercises.append(WorkoutExercise(id: newId(), exerciseId: id, note: nil, restSeconds: rest,
                                                   supersetId: nil, sets: sets))
            }
        }
        refreshPrevious()
    }

    func addSet(to exerciseID: String) {
        updateActive { w in
            guard let i = w.exercises.firstIndex(where: { $0.id == exerciseID }) else { return }
            let last = w.exercises[i].sets.last
            w.exercises[i].sets.append(SetEntry(id: newId(), kind: .normal, weight: last?.weight, reps: last?.reps,
                                                distance: last?.distance, seconds: last?.seconds, rpe: nil, done: false))
        }
    }

    func finishActive() -> Workout? {
        guard let w = active else { return nil }
        pendingSave?.cancel()
        guard let done = run({ try $0.finishWorkout(workout: w) }) else { return nil }
        active = nil
        reload()
        return done
    }

    func discardActive() {
        guard let w = active else { return }
        pendingSave?.cancel()
        // An unsaved new workout may not exist in the core yet; save first so the deletion marker syncs.
        _ = run { try $0.saveWorkout(workout: w) }
        if run({ try $0.deleteWorkout(id: w.id) }) != nil {
            active = nil
            reload()
        }
    }

    func refreshPrevious() {
        guard let nb = notebook, let w = active else { return }
        for e in w.exercises where previous[e.exerciseId] == nil {
            previous[e.exerciseId] = nb.previousSets(exerciseId: e.exerciseId, before: w.startedAt)
        }
    }

    // MARK: History, exercises, measurements

    func deleteWorkout(_ w: Workout) {
        if run({ try $0.deleteWorkout(id: w.id) }) != nil { reload() }
    }

    func history(for exerciseID: String) -> [HistoryPoint] {
        notebook?.exerciseHistory(exerciseId: exerciseID) ?? []
    }

    func prCount(_ w: Workout) -> UInt32 { notebook?.countPrs(workout: w) ?? 0 }

    @discardableResult
    func addExercise(name: String, bodyPart: String, category: String) -> Exercise? {
        let e = run { try $0.addExercise(name: name, bodyPart: bodyPart, category: category) }
        if e != nil { reload() }
        return e
    }

    func addMeasurement(key: String, value: Double, at date: Date) {
        if run({ try $0.addMeasurement(key: key, value: value, at: Fmt.millis(date)) }) != nil { reload() }
    }

    func deleteMeasurement(_ m: Measurement) {
        if run({ try $0.deleteMeasurement(id: m.id) }) != nil { reload() }
    }

    // MARK: Settings and sync

    func updateSettings(_ change: (inout Settings) -> Void) {
        guard var s = settings else { return }
        change(&s)
        if run({ try $0.updateSettings(settings: s) }) != nil { reload() }
    }

    func setSyncFolder(_ url: URL?, writeCsv: Bool = true) {
        flushActive()
        let report = run { try $0.setSyncFolder(path: url?.path, writeCsv: writeCsv) }
        if let report { lastSync = report }
        reload()
    }

    /// Merges what other devices wrote and writes ours. Quiet unless asked:
    /// automatic runs only record the error in the settings.
    func syncNow(userInitiated: Bool = false) {
        guard let nb = notebook, settings?.sync.folderEnabled == true else { return }
        flushActive()
        do {
            lastSync = try nb.syncNow()
        } catch {
            if userInitiated { errorMessage = error.localizedDescription }
        }
        reload()
        // Another device may have started, changed, finished or discarded the running workout.
        let remote = nb.activeWorkout()
        if remote?.id != active?.id {
            active = remote
            refreshPrevious()
        } else if let r = remote, let w = active, r.updatedAt > w.updatedAt {
            active = r
        }
    }

    /// Sync once a minute (docs/SYNC.md); the app also syncs when it becomes active.
    public func startAutoSync() {
        syncTimer?.invalidate()
        syncTimer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.syncNow() }
        }
    }

    public func appBecameActive() { syncNow() }

    func importCSV(from url: URL, weightsInLb: Bool) -> ImportReport? {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let text: String
        do {
            text = try String(contentsOf: url, encoding: .utf8)
        } catch {
            errorMessage = "The file could not be read (\(error.localizedDescription))."
            return nil
        }
        let report = run { try $0.importCsv(text: text, weightsInLb: weightsInLb) }
        reload()
        return report
    }
}

extension SetEntry {
    /// A new set that starts with the weight and reps of the matching previous set.
    func with(placeholderFrom p: SetEntry?) -> SetEntry {
        guard let p else { return self }
        var s = self
        s.weight = p.weight
        s.reps = p.reps
        s.distance = p.distance
        s.seconds = p.seconds
        return s
    }
}

extension Array {
    subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}
