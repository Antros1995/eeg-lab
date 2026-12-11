import UIKit
import WebKit

/// Bridge between the web page, the board and the files. The contract is also written in web/js/connection.js
/// and web/js/chords/files.js:
///   JS → Swift: window.webkit.messageHandlers.board.postMessage({ action: "connect" | "disconnect" })
///   Swift → JS: window.eegBridge.connected(name), .packet(base64), .status(text),
///               .error(text) (connection failed), .disconnected(reason, or null if asked for)
///   JS → Swift with an answer: window.webkit.messageHandlers.files.postMessage({ op, name, text, header }) → Promise
///               op = "create" | "append" | "close" | "write" | "appendTo" | "list"
/// It is also the WKUIDelegate (alert and confirm of the page; window.open opens Safari) and the
/// WKNavigationDelegate (external links in Safari; if the page changes, board and files are closed).
@MainActor
final class Bridge: NSObject, WKScriptMessageHandler, WKScriptMessageHandlerWithReply, WKUIDelegate,
    WKNavigationDelegate, BoardDelegate
{
    weak var web: WKWebView?
    private let recordings = Recordings()

    private lazy var board: Board = {
        let board = Board()
        board.delegate = self
        return board
    }()

    // MARK: messages from the page

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
        switch action {
        case "connect": board.connect()
        case "disconnect": board.disconnect()
        default: break
        }
    }

    func userContentController(
        _ controller: WKUserContentController, didReceive message: WKScriptMessage,
        replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void
    ) {
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else {
            replyHandler(nil, tr("Invalid message", "Messaggio non valido"))
            return
        }
        let name = body["name"] as? String ?? ""
        let text = body["text"] as? String ?? ""
        do {
            switch op {
            case "create":
                try recordings.create(name, text)
                replyHandler(nil, nil)
            case "append":
                try recordings.append(name, text)
                replyHandler(nil, nil)
            case "close":
                replyHandler(try recordings.close(name), nil)
            case "write":
                try recordings.write(name, text)
                replyHandler(Recordings.location, nil)
            case "appendTo":
                try recordings.appendTo(name, text, header: body["header"] as? String ?? "")
                replyHandler(nil, nil)
            case "list":
                replyHandler(try recordings.list(), nil)
            default:
                replyHandler(nil, tr("Unknown operation: \(op)", "Operazione sconosciuta: \(op)"))
            }
        } catch {
            replyHandler(nil, error.localizedDescription)
        }
    }

    // MARK: BoardDelegate

    func boardStatus(_ text: String) {
        call("status", text)
    }

    func boardConnected(_ name: String) {
        UIApplication.shared.isIdleTimerDisabled = true // screen on while the data arrive
        call("connected", name)
    }

    func boardPacket(_ data: Data) {
        call("packet", data.base64EncodedString())
    }

    func boardError(_ text: String) {
        UIApplication.shared.isIdleTimerDisabled = false
        call("error", text)
    }

    func boardDisconnected(_ reason: String?) {
        UIApplication.shared.isIdleTimerDisabled = false
        call("disconnected", reason)
    }

    /// Calls window.eegBridge.<function>(argument) in the page; the argument goes as a JSON string.
    private func call(_ function: String, _ argument: String?) {
        var value = "null"
        if let argument,
           let json = try? JSONSerialization.data(withJSONObject: argument, options: .fragmentsAllowed),
           let text = String(data: json, encoding: .utf8)
        {
            value = text
        }
        web?.evaluateJavaScript("window.eegBridge && window.eegBridge.\(function)(\(value))", completionHandler: nil)
    }

    // MARK: WKUIDelegate: alert(), confirm(), window.open()

    private func present(_ alert: UIAlertController) {
        var top = web?.window?.rootViewController
        while let other = top?.presentedViewController { top = other }
        top?.present(alert, animated: true)
    }

    func webView(
        _ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo
    ) async {
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in done.resume() })
            present(alert)
        }
    }

    func webView(
        _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo
    ) async -> Bool {
        await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: tr("Cancel", "Annulla"), style: .cancel) { _ in done.resume(returning: false) })
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in done.resume(returning: true) })
            present(alert)
        }
    }

    func webView(
        _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url, ["http", "https"].contains(url.scheme ?? "") {
            UIApplication.shared.open(url)
        }
        return nil
    }

    // MARK: WKNavigationDelegate

    func webView(
        _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction
    ) async -> WKNavigationActionPolicy {
        guard let url = navigationAction.request.url, ["http", "https"].contains(url.scheme ?? "") else {
            return .allow
        }
        await UIApplication.shared.open(url) // the sites outside the app open in Safari
        return .cancel
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        // the page changes or reloads: the new page starts from scratch
        board.disconnect()
        recordings.closeAll()
    }
}
