import Foundation

/// Language of the app: Italian if the first preferred language of the iPhone is Italian, otherwise English.
/// The web page gets the same choice through window.eeglabLanguage (WebView.swift, web/js/lang.js).
enum Language {
    static let code: String = {
        let first = Locale.preferredLanguages.first?.lowercased() ?? "en"
        return first.hasPrefix("it") ? "it" : "en"
    }()

    static var italian: Bool { code == "it" }
}

/// The text in the language of the app: tr("Close", "Chiudi").
func tr(_ english: String, _ italian: String) -> String {
    Language.italian ? italian : english
}
