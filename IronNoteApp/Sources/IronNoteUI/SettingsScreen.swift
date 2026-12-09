import SwiftUI
import Charts
import UniformTypeIdentifiers
import IronNoteCore

// MARK: - Measurements

struct MeasurementsScreen: View {
    @Environment(AppModel.self) private var model
    @State private var key = "weight"
    @State private var value: Double?
    @State private var date = Date()

    var body: some View {
        let points = model.measurements.filter { $0.key == key }
        List {
            Section {
                Picker("Measurement", selection: $key) {
                    ForEach(measureKeys(), id: \.self) { Text(measureLabelFor(key: $0)).tag($0) }
                }
                HStack {
                    TextField("Value", value: $value, format: .number.precision(.fractionLength(0...2)))
                        .monospacedDigit()
                    Text(measureUnitFor(key: key)).foregroundStyle(Theme.secondary)
                }
                DatePicker("Date", selection: $date)
                Button("Add measurement") {
                    if let value {
                        model.addMeasurement(key: key, value: value, at: date)
                        self.value = nil
                    }
                }
                .disabled(value == nil)
            }
            if points.count > 1 {
                Section {
                    Chart(points.reversed(), id: \.id) { m in
                        LineMark(x: .value("Date", Fmt.date(m.at)), y: .value(measureLabelFor(key: key), m.value))
                        PointMark(x: .value("Date", Fmt.date(m.at)), y: .value(measureLabelFor(key: key), m.value))
                    }
                    .chartYScale(domain: .automatic(includesZero: false))
                    .frame(height: 160)
                }
            }
            Section(measureLabelFor(key: key)) {
                if points.isEmpty {
                    Text("Nothing recorded yet.").foregroundStyle(Theme.tertiary)
                }
                ForEach(points, id: \.id) { m in
                    HStack {
                        Text(Fmt.date(m.at), format: .dateTime.day().month(.abbreviated).year())
                            .foregroundStyle(Theme.secondary)
                        Spacer()
                        Text("\(Fmt.number(m.value)) \(measureUnitFor(key: m.key))")
                            .monospacedDigit()
                            .fixedSize()
                    }
                    .contextMenu {
                        Button("Delete", role: .destructive) { model.deleteMeasurement(m) }
                    }
                }
            }
        }
        .navigationTitle("Measurements")
    }
}

// MARK: - Sync and settings

struct SettingsScreen: View {
    @Environment(AppModel.self) private var model
    @State private var choosingFolder = false
    @State private var importingCSV = false
    @State private var importInLb = false
    @State private var importReport: ImportReport?

    var body: some View {
        Form {
            syncSection
            Section("Units and goals") {
                Picker("Weight", selection: binding(\.weightUnit, "kg")) {
                    Text("Kilograms (kg)").tag("kg")
                    Text("Pounds (lb)").tag("lb")
                }
                Stepper(value: binding(\.weeklyGoal, UInt32(3)), in: 1...14) {
                    LabeledContent("Weekly goal", value: "\(model.settings?.weeklyGoal ?? 3) workouts")
                }
                Stepper(value: binding(\.defaultRest, UInt32(120)), in: 15...600, step: 15) {
                    LabeledContent("Default rest", value: Fmt.duration(seconds: Int(model.settings?.defaultRest ?? 120)))
                }
                Picker("Week starts on", selection: binding(\.weekStart, UInt8(1))) {
                    Text("Monday").tag(UInt8(1))
                    Text("Sunday").tag(UInt8(0))
                }
            }
            Section {
                Toggle("Weights in the file are in pounds", isOn: $importInLb)
                Button("Import workouts CSV…") { importingCSV = true }
                if let r = importReport {
                    Text("Imported \(r.workoutsAdded) workouts and \(r.exercisesAdded) new exercises"
                         + (r.workoutsAlreadyPresent > 0 ? "; \(r.workoutsAlreadyPresent) were already here" : "")
                         + (r.rowsSkipped > 0 ? "; \(r.rowsSkipped) rows skipped." : "."))
                        .font(.callout)
                        .foregroundStyle(Theme.secondary)
                }
            } header: {
                Text("Import")
            } footer: {
                Text("Per-set exports of other trackers (Date, Workout Name, Exercise Name, Set Order, Weight, Reps, …). Importing the same file twice does not duplicate workouts.")
            }
            Section("This device") {
                LabeledContent("Notebook", value: model.notebookURL.path)
                    .textSelection(.enabled)
            }
        }
        .formStyle(.grouped)
        .navigationTitle("Sync & Settings")
        .fileImporter(isPresented: $choosingFolder, allowedContentTypes: [.folder]) { result in
            if case .success(let url) = result {
                _ = url.startAccessingSecurityScopedResource()
                model.setSyncFolder(url, writeCsv: model.settings?.sync.writeCsv ?? true)
            }
        }
        .fileImporter(isPresented: $importingCSV, allowedContentTypes: [.commaSeparatedText, .plainText, .text]) { result in
            if case .success(let url) = result {
                importReport = model.importCSV(from: url, weightsInLb: importInLb)
            }
        }
    }

    @ViewBuilder private var syncSection: some View {
        let sync = model.settings?.sync
        Section {
            if let path = sync?.folderPath, sync?.folderEnabled == true {
                LabeledContent("Folder") {
                    Text(path).textSelection(.enabled).lineLimit(2).truncationMode(.middle)
                }
                if let err = sync?.lastError {
                    Label(err, systemImage: "exclamationmark.triangle.fill").foregroundStyle(Theme.warning)
                } else if let at = sync?.lastFolderSync {
                    LabeledContent("Last sync") {
                        Text(Fmt.date(at), format: .dateTime.day().month().hour().minute().second())
                            .monospacedDigit()
                    }
                }
                Toggle("Also write CSV tables", isOn: Binding(
                    get: { sync?.writeCsv ?? true },
                    set: { v in model.setSyncFolder(URL(fileURLWithPath: path), writeCsv: v) }
                ))
                HStack {
                    Button("Sync now") { model.syncNow(userInitiated: true) }
                        .keyboardShortcut("r", modifiers: .command)
                    Button("Change folder…") { choosingFolder = true }
                    Spacer()
                    Button("Turn off", role: .destructive) { model.setSyncFolder(nil) }
                }
            } else {
                Button("Choose a sync folder…") { choosingFolder = true }
            }
        } header: {
            Text("Sync folder")
        } footer: {
            Text("Ironnote writes ironnote.json plus workouts.csv, measurements.csv and exercises.csv after every change, once a minute and when the app becomes active. Put the folder in Syncthing, Nextcloud, Dropbox or iCloud Drive and choose the same folder on every device.")
        }
    }

    private func binding<T>(_ path: WritableKeyPath<Settings, T>, _ fallback: T) -> Binding<T> {
        Binding(
            get: { model.settings?[keyPath: path] ?? fallback },
            set: { v in model.updateSettings { $0[keyPath: path] = v } }
        )
    }
}
