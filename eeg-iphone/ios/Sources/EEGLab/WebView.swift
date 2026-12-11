import SwiftUI
import WebKit

/// The web page of the app. The files are in the web/ folder inside the app and open from the address
/// eeglab://app/…, not from file://, because WebKit does not load JavaScript modules from file://.
struct WebView: UIViewRepresentable {
    static let startAddress = URL(string: "eeglab://app/index.html")!

    func makeCoordinator() -> Bridge {
        Bridge()
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(AppFiles(), forURLScheme: "eeglab")
        configuration.userContentController.add(context.coordinator, name: "board")
        configuration.userContentController.addScriptMessageHandler(
            context.coordinator, contentWorld: .page, name: "files"
        )
        // the language of the iPhone, read by web/js/lang.js before any other script
        configuration.userContentController.addUserScript(WKUserScript(
            source: "window.eeglabLanguage = \"\(Language.code)\";",
            injectionTime: .atDocumentStart, forMainFrameOnly: false
        ))
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = [] // for the beeps of the experiments

        let web = WKWebView(frame: .zero, configuration: configuration)
        web.isOpaque = false
        web.backgroundColor = .systemBackground
        web.scrollView.contentInsetAdjustmentBehavior = .never // the margins are done by the CSS (safe-area)
        web.isInspectable = true
        web.uiDelegate = context.coordinator
        web.navigationDelegate = context.coordinator
        context.coordinator.web = web
        web.load(URLRequest(url: Self.startAddress))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {}
}

/// Serves the files of the web/ folder of the app at the addresses eeglab://app/<path>,
/// and the saved recordings and sessions (Documents folder) at the addresses eeglab://app/recordings/<path>.
@MainActor
final class AppFiles: NSObject, WKURLSchemeHandler {
    private let root: URL? = Bundle.module.url(forResource: "web", withExtension: nil)?.standardizedFileURL

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        let url = task.request.url ?? WebView.startAddress
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }

        if path.hasPrefix("/recordings/") {
            let name = String(path.dropFirst("/recordings/".count))
            if let file = Recordings.path(name), let data = try? Data(contentsOf: file) {
                respond(task, url, data, Self.type(file.pathExtension))
                return
            }
        } else if let root {
            let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
            // no way out of the web/ folder (e.g. ../)
            if file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) {
                respond(task, url, data, Self.type(file.pathExtension))
                return
            }
        }
        task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil)!)
        task.didReceive(Data("Not found: \(path)".utf8))
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}

    private func respond(_ task: any WKURLSchemeTask, _ url: URL, _ data: Data, _ type: String) {
        let headers = [
            "Content-Type": type,
            "Content-Length": String(data.count),
            "Cache-Control": "no-store",
        ]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    static func type(_ fileExtension: String) -> String {
        switch fileExtension.lowercased() {
        case "html": "text/html; charset=utf-8"
        case "js", "mjs": "text/javascript; charset=utf-8"
        case "css": "text/css; charset=utf-8"
        case "json": "application/json"
        case "svg": "image/svg+xml"
        case "png": "image/png"
        case "wav": "audio/wav"
        case "woff2": "font/woff2"
        case "csv": "text/csv; charset=utf-8"
        case "txt": "text/plain; charset=utf-8"
        default: "application/octet-stream"
        }
    }
}
