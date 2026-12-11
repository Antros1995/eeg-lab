import AVFoundation
import SwiftUI

/// App "EEG Lab": a web page (eeg-iphone/web) inside a WKWebView.
/// Swift does the Bluetooth (Board.swift), because on the iPhone the browser has no Web Bluetooth.
@main
struct EEGLabApp: App {
    init() {
        // The beeps of the tests (bell, Oddball tones, LED sound) must be heard even with the silent switch on;
        // "mixWithOthers" does not stop the music of other apps.
        try? AVAudioSession.sharedInstance().setCategory(.playback, options: [.mixWithOthers])
    }

    var body: some Scene {
        WindowGroup {
            WebView()
                .ignoresSafeArea()
                .background(Color(uiColor: .systemBackground))
        }
    }
}
