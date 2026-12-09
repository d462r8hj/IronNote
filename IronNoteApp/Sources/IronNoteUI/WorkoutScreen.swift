import SwiftUI
import IronNoteCore

/// Start a workout, or log the running one: one block per exercise with the
/// sets table (Set · Previous · kg · Reps · ✓).
struct WorkoutScreen: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if model.active != nil {
            ActiveWorkoutView()
        } else if let w = model.lastFinished {
            FinishedView(workout: w) { model.lastFinished = nil }
        } else {
            StartWorkoutView()
        }
    }
}

// MARK: - Start

private struct StartWorkoutView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Ready to train?")
                        .font(.title2.weight(.semibold))
                    WeekSummary()
                    Button {
                        model.startWorkout()
                    } label: {
                        Label("Start an empty workout", systemImage: "plus")
                            .frame(maxWidth: 320)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .keyboardShortcut("n", modifiers: .command)
                }
                .flatSection()
                .padding(.vertical, ViewLayout.sectionPadding)

                Divider()
                Text("Templates")
                    .font(.headline)
                    .flatSection()
                    .padding(.top, 6)
                ForEach(model.templates, id: \.id) { t in
                    TemplateRow(template: t)
                    Divider().padding(.leading, ViewLayout.sectionInset)
                }
            }
        }
        .navigationTitle("Workout")
    }
}

/// Workouts this week against the weekly goal.
private struct WeekSummary: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let goal = Int(model.settings?.weeklyGoal ?? 3)
        var cal = Calendar.current
        cal.firstWeekday = Int(model.settings?.weekStart ?? 1) + 1
        let start = cal.dateInterval(of: .weekOfYear, for: .now)?.start ?? .now
        let count = model.workouts.filter { Fmt.date($0.startedAt) >= start }.count
        return HStack(spacing: 6) {
            ForEach(0..<max(goal, count), id: \.self) { i in
                Circle()
                    .fill(i < count ? Theme.positive : Theme.systemSeparator)
                    .frame(width: 10, height: 10)
            }
            Text("\(count) of \(goal) workouts this week")
                .font(.callout)
                .foregroundStyle(Theme.secondary)
                .padding(.leading, 4)
        }
        .accessibilityElement(children: .combine)
    }
}

struct TemplateRow: View {
    @Environment(AppModel.self) private var model
    let template: Template

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
                Text(template.name).font(.body.weight(.semibold))
                Text(template.exercises.map { "\($0.sets.count) × \(model.exerciseName($0.exerciseId))" }
                    .joined(separator: ", "))
                    .font(.callout)
                    .foregroundStyle(Theme.secondary)
                    .lineLimit(2)
            }
            Spacer()
            Button("Start") { model.startWorkout(template: template) }
                .disabled(model.active != nil)
        }
        .flatSection()
    }
}

// MARK: - Running workout

private struct ActiveWorkoutView: View {
    @Environment(AppModel.self) private var model
    @State private var pickingExercises = false
    @State private var confirmDiscard = false

    var body: some View {
        if let w = model.active {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    header(w)
                    Divider()
                    ForEach(w.exercises, id: \.id) { e in
                        ExerciseBlock(exercise: e)
                        Divider()
                    }
                    HStack(spacing: 12) {
                        Button {
                            pickingExercises = true
                        } label: {
                            Label("Add exercises", systemImage: "plus")
                        }
                        Spacer()
                        Button("Discard", role: .destructive) { confirmDiscard = true }
                    }
                    .flatSection()
                    .padding(.vertical, 8)
                }
            }
            .navigationTitle(w.name)
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        model.lastFinished = model.finishActive()
                    } label: {
                        Label("Finish", systemImage: "checkmark")
                            .labelStyle(.titleAndIcon)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Theme.positive)
                    .keyboardShortcut(.return, modifiers: .command)
                    .help("Finish the workout (⌘↩). Sets that are not ticked off are dropped.")
                }
            }
            .sheet(isPresented: $pickingExercises) {
                ExercisePicker { ids in model.addExercises(ids) }
            }
            .confirmationDialog("Discard this workout?", isPresented: $confirmDiscard) {
                Button("Discard workout", role: .destructive) { model.discardActive() }
            } message: {
                Text("Nothing of it is kept.")
            }
        }
    }

    private func header(_ w: Workout) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            TextField("Workout name", text: Binding(
                get: { model.active?.name ?? "" },
                set: { v in model.updateActive { $0.name = v } }
            ))
            .textFieldStyle(.plain)
            .font(.title2.weight(.semibold))
            HStack(spacing: 18) {
                TimelineView(.periodic(from: .now, by: 1)) { ctx in
                    stat("Time", Fmt.duration(seconds: max(0, Int(ctx.date.timeIntervalSince(Fmt.date(w.startedAt))))))
                }
                stat("Volume", model.units.weight(workoutVolume(workout: w)))
                stat("Sets", "\(w.exercises.flatMap(\.sets).filter(\.done).count)")
            }
            TextField("Note", text: Binding(
                get: { model.active?.note ?? "" },
                set: { v in model.updateActive { $0.note = v.isEmpty ? nil : v } }
            ), axis: .vertical)
            .textFieldStyle(.plain)
            .font(.callout)
            .foregroundStyle(Theme.secondary)
        }
        .flatSection()
        .padding(.vertical, 4)
    }

    private func stat(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label).font(.caption).foregroundStyle(Theme.tertiary)
            Text(value).font(.body.weight(.medium)).monospacedDigit()
        }
    }
}

private struct FinishedView: View {
    @Environment(AppModel.self) private var model
    let workout: Workout
    let done: () -> Void

    var body: some View {
        let prs = model.prCount(workout)
        ContentUnavailableView {
            Label("Workout saved", systemImage: "checkmark.seal")
                .foregroundStyle(Theme.positive)
        } description: {
            Text("\(workout.name) · \(Fmt.workoutDuration(workout)) · \(model.units.weight(workoutVolume(workout: workout)))"
                 + (prs > 0 ? " · \(prs) personal record\(prs == 1 ? "" : "s")" : ""))
        } actions: {
            Button("Done", action: done).buttonStyle(.borderedProminent)
        }
    }
}

// MARK: - Exercise block with its sets

private struct ExerciseBlock: View {
    @Environment(AppModel.self) private var model
    let exercise: WorkoutExercise

    var body: some View {
        let labels = exercise.setLabels()
        let prev = previousForSets(model.previous[exercise.exerciseId] ?? [])
        VStack(alignment: .leading, spacing: ViewLayout.sectionSpacing) {
            HStack {
                Text(model.exerciseName(exercise.exerciseId))
                    .font(.headline)
                    .foregroundStyle(Color.accentColor)
                Spacer()
                Menu {
                    Button("Remove exercise", role: .destructive) {
                        model.updateActive { $0.exercises.removeAll { $0.id == exercise.id } }
                    }
                } label: {
                    Image(systemName: "ellipsis.circle")
                }
                .menuStyle(.borderlessButton)
                .fixedSize()
            }
            TextField("Exercise note", text: Binding(
                get: { exercise.note ?? "" },
                set: { v in update { $0.note = v.isEmpty ? nil : v } }
            ))
            .textFieldStyle(.plain)
            .font(.callout)
            .foregroundStyle(Theme.secondary)

            Grid(alignment: .leading, horizontalSpacing: 8, verticalSpacing: 4) {
                GridRow {
                    Text("Set")
                    Text("Previous")
                    Text(model.units.weightLabel).gridColumnAlignment(.trailing)
                    Text("Reps").gridColumnAlignment(.trailing)
                    Image(systemName: "checkmark").gridColumnAlignment(.center)
                }
                .font(.caption.weight(.semibold))
                .foregroundStyle(Theme.tertiary)

                ForEach(Array(exercise.sets.enumerated()), id: \.element.id) { i, s in
                    SetRow(label: labels[i], set: s, previous: prev[i], units: model.units) { change in
                        update { e in
                            if let j = e.sets.firstIndex(where: { $0.id == s.id }) { change(&e.sets[j]) }
                        }
                    } delete: {
                        update { $0.sets.removeAll { $0.id == s.id } }
                    }
                }
            }

            Button {
                model.addSet(to: exercise.id)
            } label: {
                Label("Add set", systemImage: "plus")
                    .font(.callout)
            }
            .buttonStyle(.borderless)
            .padding(.top, 2)
        }
        .flatSection()
        .padding(.vertical, 4)
    }

    /// The matching set of the last workout for each set: warm-ups to warm-ups,
    /// working sets in order.
    private func previousForSets(_ prev: [SetEntry]) -> [SetEntry?] {
        let warmups = prev.filter { $0.kind == .warmup }
        let working = prev.filter { $0.kind != .warmup }
        var w = 0, n = 0
        return exercise.sets.map { s in
            if s.kind == .warmup { defer { w += 1 }; return warmups[safe: w] }
            defer { n += 1 }
            return working[safe: n]
        }
    }

    private func update(_ change: (inout WorkoutExercise) -> Void) {
        model.updateActive { w in
            if let i = w.exercises.firstIndex(where: { $0.id == exercise.id }) { change(&w.exercises[i]) }
        }
    }
}

private struct SetRow: View {
    let label: String
    let set: SetEntry
    let previous: SetEntry?
    let units: Units
    let change: ((inout SetEntry) -> Void) -> Void
    let delete: () -> Void

    var body: some View {
        GridRow {
            Menu {
                ForEach([SetKind.normal, .warmup, .drop, .failure], id: \.self) { k in
                    Button {
                        change { $0.kind = k }
                    } label: {
                        if k == set.kind { Label(k.label, systemImage: "checkmark") } else { Text(k.label) }
                    }
                }
                Divider()
                Button("Delete set", role: .destructive, action: delete)
            } label: {
                Text(label)
                    .font(.callout.weight(.semibold))
                    .monospacedDigit()
                    .foregroundStyle(set.kind.badgeColor)
                    .frame(minWidth: 22)
            }
            .menuStyle(.borderlessButton)
            .menuIndicator(.hidden)
            .fixedSize()
            .help("Set type")

            Text(previous.map(units.setSummary) ?? "–")
                .frame(minWidth: 120, maxWidth: .infinity, alignment: .leading)
                .font(.callout)
                .monospacedDigit()
                .foregroundStyle(Theme.tertiary)
                .lineLimit(1)

            NumberField(prompt: previous.flatMap { units.display($0.weight) }, value: Binding(
                get: { units.display(set.weight) },
                set: { v in change { $0.weight = units.store(v) } }
            ))
            .frame(width: 84)
            NumberField(prompt: previous?.reps, value: Binding(
                get: { set.reps },
                set: { v in change { $0.reps = v } }
            ))
            .frame(width: 64)

            Button {
                change { s in
                    // ticking off an empty set takes over the previous values
                    if !s.done, s.weight == nil, s.reps == nil, let p = previous {
                        s.weight = p.weight
                        s.reps = p.reps
                    }
                    s.done.toggle()
                }
            } label: {
                Image(systemName: set.done ? "checkmark.square.fill" : "square")
                    .font(.title3)
                    .foregroundStyle(set.done ? Theme.positive : Theme.tertiary)
            }
            .buttonStyle(.borderless)
            .accessibilityLabel(set.done ? "Done" : "Not done")
        }
        .padding(.vertical, 2)
        .background(set.done ? Theme.doneRow : .clear, in: RoundedRectangle(cornerRadius: ViewLayout.insetRadius))
    }
}

/// Right-aligned numeric field; empty means "no value". Accepts both
/// decimal separators ("82,5" and "82.5") whatever the locale.
struct NumberField: View {
    var prompt: Double?
    @Binding var value: Double?
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        TextField("", text: $text, prompt: Text(prompt.map { Fmt.number($0) } ?? "–"))
            .multilineTextAlignment(.trailing)
            .monospacedDigit()
            .textFieldStyle(.roundedBorder)
            .focused($focused)
            #if os(iOS)
            .keyboardType(.decimalPad)
            #endif
            .onAppear { text = format(value) }
            .onChange(of: value) { _, v in if !focused { text = format(v) } }
            .onChange(of: text) { _, t in
                let parsed = NumberField.parse(t)
                if parsed != value, parsed != nil || t.trimmingCharacters(in: .whitespaces).isEmpty { value = parsed }
            }
            .onChange(of: focused) { _, f in if !f { text = format(value) } }
            .onSubmit { text = format(value) }
    }

    private func format(_ v: Double?) -> String { v.map { Fmt.number($0) } ?? "" }

    static func parse(_ s: String) -> Double? {
        var t = s.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: " ", with: "")
        guard !t.isEmpty else { return nil }
        // "1.234,5" / "1,234.5": the last separator is the decimal one.
        if let lastComma = t.lastIndex(of: ","), let lastDot = t.lastIndex(of: ".") {
            let decimal: Character = lastComma > lastDot ? "," : "."
            t = t.filter { $0 != (decimal == "," ? "." : ",") }
        }
        t = t.replacingOccurrences(of: ",", with: ".")
        guard let v = Double(t), v.isFinite, v >= 0 else { return nil }
        return v
    }
}

// MARK: - Exercise picker

struct ExercisePicker: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var chosen: [String] = []
    @State private var creating = false
    let onAdd: ([String]) -> Void

    var body: some View {
        NavigationStack {
            List {
                ForEach(filtered, id: \.id) { e in
                    Button {
                        if let i = chosen.firstIndex(of: e.id) { chosen.remove(at: i) } else { chosen.append(e.id) }
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(e.name).foregroundStyle(Theme.text)
                                Text("\(e.bodyPart) · \(e.category)")
                                    .font(.caption)
                                    .foregroundStyle(Theme.tertiary)
                            }
                            Spacer()
                            if let n = chosen.firstIndex(of: e.id) {
                                Text("\(n + 1)")
                                    .font(.caption.weight(.bold))
                                    .foregroundStyle(.white)
                                    .frame(width: 20, height: 20)
                                    .background(Circle().fill(Color.accentColor))
                            }
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .searchable(text: $query, prompt: "Search exercises")
            .navigationTitle("Add exercises")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(chosen.isEmpty ? "Add" : "Add \(chosen.count)") {
                        onAdd(chosen)
                        dismiss()
                    }
                    .disabled(chosen.isEmpty)
                }
                ToolbarItem(placement: .automatic) {
                    Button("New exercise…") { creating = true }
                }
            }
            .sheet(isPresented: $creating) {
                NewExerciseForm(initialName: query) { e in chosen.append(e.id) }
            }
        }
        .frame(minWidth: 420, minHeight: 520)
    }

    private var filtered: [Exercise] {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard !q.isEmpty else { return model.exercises }
        return model.exercises.filter { $0.name.localizedCaseInsensitiveContains(q) || $0.bodyPart.localizedCaseInsensitiveContains(q) }
    }
}

struct NewExerciseForm: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State var name: String
    @State private var bodyPart = "Other"
    @State private var category = "Barbell"
    let onCreate: (Exercise) -> Void

    init(initialName: String = "", onCreate: @escaping (Exercise) -> Void = { _ in }) {
        _name = State(initialValue: initialName)
        self.onCreate = onCreate
    }

    var body: some View {
        NavigationStack {
            Form {
                TextField("Name", text: $name)
                Picker("Body part", selection: $bodyPart) {
                    ForEach(bodyParts(), id: \.self) { Text($0) }
                }
                Picker("Category", selection: $category) {
                    ForEach(categories(), id: \.self) { Text($0) }
                }
            }
            .formStyle(.grouped)
            .navigationTitle("New exercise")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Create") {
                        if let e = model.addExercise(name: name, bodyPart: bodyPart, category: category) {
                            onCreate(e)
                            dismiss()
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
        .frame(minWidth: 360, minHeight: 260)
    }
}
