// macOS entry point: `swift run IronNoteMac`, or the bundle built by
// ../package-macos-app.sh.
//
//   IronNoteMac --data-dir <folder>   use another notebook folder
//                                     (default ~/Library/Application Support/IronNote)
#if os(macOS)
import AppKit
import SwiftUI
import IronNoteUI

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        // Needed when started as a plain executable (swift run) instead of a bundle.
        NSApp.setActivationPolicy(.regular)
        if Bundle.main.bundleIdentifier == nil, let icon = Bundle.module.image(forResource: "icon") {
            NSApp.applicationIconImage = icon
        }
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

enum LaunchOptions {
    static var dataDirectory: URL {
        let args = CommandLine.arguments
        if let i = args.firstIndex(of: "--data-dir"), i + 1 < args.count {
            return URL(fileURLWithPath: (args[i + 1] as NSString).expandingTildeInPath, isDirectory: true)
        }
        if let env = ProcessInfo.processInfo.environment["IRONNOTE_DATA_DIR"], !env.isEmpty {
            return URL(fileURLWithPath: env, isDirectory: true)
        }
        return AppModel.defaultDataDirectory
    }
}

@main
struct IronNoteMacApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @State private var model = AppModel(dataDirectory: LaunchOptions.dataDirectory)

    var body: some Scene {
        WindowGroup("Ironnote") {
            RootView()
                .environment(model)
                .frame(minWidth: 820, minHeight: 560)
                .onAppear { model.startAutoSync() }
                .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
                    model.appBecameActive()
                }
                .onReceive(NotificationCenter.default.publisher(for: NSApplication.willTerminateNotification)) { _ in
                    model.flushActive()
                }
        }
        .defaultSize(width: 1100, height: 760)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("Show Workout") {
                    NotificationCenter.default.post(name: .ironnoteShowWorkout, object: nil)
                }
                .keyboardShortcut("1", modifiers: .command)
            }
        }
    }
}
#else
@main
enum IronNoteMacUnavailable { static func main() {} }
#endif
