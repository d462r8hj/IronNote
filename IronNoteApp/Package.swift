// swift-tools-version:5.10
// Ironnote – SwiftUI front end (macOS 14+, iOS 17+).
//
// Run ../build-xcframework.sh first: it produces ../generated/IronNoteCorePackage
// (the Rust core + UniFFI Swift bindings).
//
//  * IronNoteUI  – all views and the app model, shared by macOS and iPhone
//  * IronNoteMac – the macOS app (`swift run IronNoteMac`, bundled by
//                  ../package-macos-app.sh)
import PackageDescription

let package = Package(
    name: "IronNoteApp",
    platforms: [.macOS(.v14), .iOS(.v17)],
    products: [
        .library(name: "IronNoteUI", targets: ["IronNoteUI"]),
        .executable(name: "IronNoteMac", targets: ["IronNoteMac"]),
    ],
    dependencies: [
        .package(name: "IronNoteCorePackage", path: "../generated/IronNoteCorePackage"),
    ],
    targets: [
        .target(
            name: "IronNoteUI",
            dependencies: [.product(name: "IronNoteCore", package: "IronNoteCorePackage")],
            path: "Sources/IronNoteUI"
        ),
        .executableTarget(
            name: "IronNoteMac",
            dependencies: ["IronNoteUI"],
            path: "Sources/IronNoteMac",
            resources: [.copy("Resources/icon.png")]
        ),
    ]
)
