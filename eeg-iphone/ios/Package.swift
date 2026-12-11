// swift-tools-version: 6.0

// Swift shell of the iPhone app "EEG Lab" (xtool project).
// The Sources/EEGLab/web folder is NOT here: tools/install_iphone.sh copies it from eeg-iphone/web
// before building, so there is only one page for the iPhone app and for Chrome.

import PackageDescription

let package = Package(
    name: "EEGLab",
    platforms: [
        .iOS(.v17),
        .macOS(.v14),
    ],
    products: [
        // An xtool project contains only one library product: the app.
        .library(
            name: "EEGLab",
            targets: ["EEGLab"]
        ),
    ],
    targets: [
        .target(
            name: "EEGLab",
            resources: [.copy("web")]
        ),
    ]
)
