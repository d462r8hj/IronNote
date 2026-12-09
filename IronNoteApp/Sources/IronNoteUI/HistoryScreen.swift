import SwiftUI
import Charts
import IronNoteCore

// MARK: - History

struct HistoryScreen: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Group {
            if model.workouts.isEmpty {
                ContentUnavailableView("No workouts yet", systemImage: "calendar",
                                       description: Text("Finished workouts appear here."))
            } else {
                List {
                    ForEach(months, id: \.0) { month, ws in
                        Section(month.formatted(.dateTime.month(.wide).year())) {
                            ForEach(ws, id: \.id) { w in
                                NavigationLink(value: w.id) { WorkoutRow(workout: w) }
                                    .contextMenu {
                                        Button("Delete workout", role: .destructive) { model.deleteWorkout(w) }
                                    }
                            }
                        }
                    }
                }
                .navigationDestination(for: String.self) { id in
                    if let w = model.workouts.first(where: { $0.id == id }) { WorkoutDetail(workout: w) }
                }
            }
        }
        .navigationTitle("History")
    }

    private var months: [(Date, [Workout])] {
        let cal = Calendar.current
        let groups = Dictionary(grouping: model.workouts) {
            cal.dateInterval(of: .month, for: Fmt.date($0.startedAt))?.start ?? .distantPast
        }
        return groups.sorted { $0.key > $1.key }
    }
}

private struct WorkoutRow: View {
    @Environment(AppModel.self) private var model
    let workout: Workout

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
                Text(workout.name).font(.body.weight(.semibold))
                Text(workout.exercises.map { "\($0.sets.count) × \(model.exerciseName($0.exerciseId))" }
                    .joined(separator: ", "))
                    .font(.callout)
                    .foregroundStyle(Theme.secondary)
                    .lineLimit(1)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 2) {
                Text(Fmt.date(workout.startedAt), format: .dateTime.weekday(.abbreviated).day().month(.abbreviated))
                    .font(.subheadline)
                    .monospacedDigit()
                Text(Fmt.workoutDuration(workout))
                    .font(.caption)
                    .foregroundStyle(Theme.tertiary)
            }
            .fixedSize()
        }
        .padding(.vertical, 3)
    }
}

struct WorkoutDetail: View {
    @Environment(AppModel.self) private var model
    let workout: Workout

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(Fmt.date(workout.startedAt), format: .dateTime.weekday(.wide).day().month(.wide).year().hour().minute())
                        .foregroundStyle(Theme.secondary)
                    HStack(spacing: 18) {
                        stat("Duration", Fmt.workoutDuration(workout))
                        stat("Volume", model.units.weight(workoutVolume(workout: workout)))
                        let prs = model.prCount(workout)
                        if prs > 0 {
                            stat("Records", "\(prs)", color: Theme.positive)
                        }
                    }
                    if let note = workout.note {
                        Text(note).font(.callout).foregroundStyle(Theme.secondary)
                    }
                }
                .flatSection()
                Divider()
                ForEach(workout.exercises, id: \.id) { e in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(model.exerciseName(e.exerciseId)).font(.headline)
                        if let note = e.note { Text(note).font(.callout).foregroundStyle(Theme.secondary) }
                        let labels = e.setLabels()
                        ForEach(Array(e.sets.enumerated()), id: \.element.id) { i, s in
                            HStack {
                                Text(labels[i])
                                    .foregroundStyle(s.kind.badgeColor)
                                    .frame(width: 22, alignment: .leading)
                                Text(model.units.setSummary(s))
                                Spacer()
                                if s.weight != nil {
                                    Text("1RM \(model.units.weight(estimatedOneRepMax(weight: s.weight, reps: s.reps)))")
                                        .font(.caption)
                                        .foregroundStyle(Theme.tertiary)
                                }
                            }
                            .font(.callout)
                            .monospacedDigit()
                        }
                    }
                    .flatSection()
                    Divider()
                }
            }
        }
        .navigationTitle(workout.name)
    }

    private func stat(_ label: String, _ value: String, color: Color = Theme.text) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label).font(.caption).foregroundStyle(Theme.tertiary)
            Text(value).font(.body.weight(.medium)).monospacedDigit().foregroundStyle(color)
        }
    }
}

// MARK: - Exercises

struct ExercisesScreen: View {
    @Environment(AppModel.self) private var model
    @State private var query = ""
    @State private var creating = false

    var body: some View {
        List {
            ForEach(filtered, id: \.id) { e in
                NavigationLink(value: e.id) {
                    HStack {
                        Text(e.name)
                        if e.custom {
                            Text("Custom").font(.caption).foregroundStyle(Theme.tertiary)
                        }
                        Spacer()
                        Text(e.bodyPart).font(.callout).foregroundStyle(Theme.secondary)
                    }
                }
            }
        }
        .searchable(text: $query, prompt: "Search exercises")
        .navigationTitle("Exercises")
        .navigationDestination(for: String.self) { id in
            if let e = model.exerciseByID[id] { ExerciseDetail(exercise: e) }
        }
        .toolbar {
            Button { creating = true } label: { Label("New exercise", systemImage: "plus") }
        }
        .sheet(isPresented: $creating) { NewExerciseForm() }
    }

    private var filtered: [Exercise] {
        let q = query.trimmingCharacters(in: .whitespaces)
        return q.isEmpty ? model.exercises : model.exercises.filter {
            $0.name.localizedCaseInsensitiveContains(q) || $0.bodyPart.localizedCaseInsensitiveContains(q)
                || $0.category.localizedCaseInsensitiveContains(q)
        }
    }
}

struct ExerciseDetail: View {
    @Environment(AppModel.self) private var model
    let exercise: Exercise

    var body: some View {
        let history = model.history(for: exercise.id)
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("\(exercise.bodyPart) · \(exercise.category)").foregroundStyle(Theme.secondary)
                    if let how = exercise.instructions { Text(how).font(.callout) }
                }
                .flatSection()
                Divider()
                if history.isEmpty {
                    Text("Not trained yet.").foregroundStyle(Theme.tertiary).flatSection()
                } else {
                    let best = history.max { $0.e1rm < $1.e1rm }
                    HStack(spacing: 18) {
                        stat("Best estimated 1RM", model.units.weight(best?.e1rm))
                        stat("Heaviest", model.units.weight(history.map(\.maxWeight).max()))
                        stat("Sessions", "\(history.count)")
                    }
                    .flatSection()
                    if history.contains(where: { $0.e1rm > 0 }) {
                        Chart(history.reversed().filter { $0.e1rm > 0 }, id: \.workoutId) { p in
                            LineMark(x: .value("Date", Fmt.date(p.at)),
                                     y: .value("Estimated 1RM", model.units.display(p.e1rm) ?? 0))
                            PointMark(x: .value("Date", Fmt.date(p.at)),
                                      y: .value("Estimated 1RM", model.units.display(p.e1rm) ?? 0))
                        }
                        .chartYAxisLabel("Estimated 1RM (\(model.units.weightLabel))")
                        .frame(height: 180)
                        .flatSection()
                    }
                    Divider()
                    ForEach(history, id: \.workoutId) { p in
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text(p.workoutName).font(.body.weight(.semibold))
                                Spacer()
                                Text(Fmt.date(p.at), format: .dateTime.day().month(.abbreviated).year())
                                    .font(.subheadline).monospacedDigit().foregroundStyle(Theme.secondary)
                            }
                            Text(p.sets.map { model.units.setSummary($0) }.joined(separator: "   "))
                                .font(.callout).monospacedDigit().foregroundStyle(Theme.secondary)
                        }
                        .flatSection()
                        Divider().padding(.leading, ViewLayout.sectionInset)
                    }
                }
            }
        }
        .navigationTitle(exercise.name)
    }

    private func stat(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label).font(.caption).foregroundStyle(Theme.tertiary)
            Text(value).font(.body.weight(.medium)).monospacedDigit()
        }
    }
}

// MARK: - Templates

struct TemplatesScreen: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if model.active != nil {
                    Label("A workout is running. Finish it to start another.", systemImage: "info.circle")
                        .font(.callout)
                        .foregroundStyle(Theme.secondary)
                        .flatSection()
                    Divider()
                }
                ForEach(model.templates, id: \.id) { t in
                    TemplateRow(template: t)
                    Divider().padding(.leading, ViewLayout.sectionInset)
                }
            }
        }
        .navigationTitle("Templates")
    }
}
