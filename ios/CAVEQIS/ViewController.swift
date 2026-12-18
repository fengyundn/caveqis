import UIKit
import WebKit

final class ViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private var webView: WKWebView!
    private var server: LocalAssetServer?
    private var mcpServer: LocalMcpServer?
    private var serverOrigin: String?
    private var appDarkOverride: Bool?
    private var lastKeyboardHeight: Int = -1

    private var systemIsDark: Bool {
        UIScreen.main.traitCollection.userInterfaceStyle == .dark
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        applyBackgroundTheme()
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleEnterBackground),
            name: UIApplication.didEnterBackgroundNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleKeyboardWillChangeFrame(_:)),
            name: UIResponder.keyboardWillChangeFrameNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleKeyboardWillHide),
            name: UIResponder.keyboardWillHideNotification,
            object: nil
        )

        let contentController = WKUserContentController()
        contentController.add(self, name: "caveqis")

        let isDark = systemIsDark
        let savedStorage = UserDefaults.standard.dictionary(forKey: "caveqis.web.storage") as? [String: String] ?? [:]
        let storageJson: String = {
            if let data = try? JSONSerialization.data(withJSONObject: savedStorage),
               let text = String(data: data, encoding: .utf8) {
                return text
            }
            return "{}"
        }()
        let bootstrap = WKUserScript(
            source: "window.__caveqisIOS = true; window.__caveqisSystemDark = \(isDark ? "true" : "false"); window.__caveqisBootstrapStorage = \(storageJson);",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        contentController.addUserScript(bootstrap)

        let config = WKWebViewConfiguration()
        config.userContentController = contentController
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.allowsInlineMediaPlayback = true

        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)

        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])

        guard let webRoot = Bundle.main.resourceURL?.appendingPathComponent("Web") else { return }
        let assetServer = LocalAssetServer(rootURL: webRoot)
        self.server = assetServer
        assetServer.start { [weak self] result in
            guard let self else { return }
            if case .success(let port) = result {
                let origin = "http://127.0.0.1:\(port)"
                self.serverOrigin = origin
                if let url = URL(string: "\(origin)/index.html") {
                    self.webView.load(URLRequest(url: url))
                }
            }
        }
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        mcpServer?.stop()
        server?.stop()
    }

    @objc private func handleEnterBackground() {
        mcpServer?.stop()
        mcpServer = nil
        dispatchMcpStatus(id: 0, json: "{\"enabled\":false}")
    }

    @objc private func handleKeyboardWillChangeFrame(_ notification: Notification) {
        guard let endFrame = notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect,
              let webView else { return }
        let converted = view.convert(endFrame, from: nil)
        let overlap = max(0, webView.frame.maxY - converted.minY)
        dispatchKeyboardInset(Int(round(overlap)))
    }

    @objc private func handleKeyboardWillHide() {
        dispatchKeyboardInset(0)
    }

    private func dispatchKeyboardInset(_ height: Int) {
        let clamped = max(0, height)
        guard clamped != lastKeyboardHeight else { return }
        lastKeyboardHeight = clamped
        webView?.evaluateJavaScript(
            "window.CaveqisMobileSheet?.setKeyboardInset?.(\(clamped))",
            completionHandler: nil
        )
    }

    override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        guard traitCollection.hasDifferentColorAppearance(comparedTo: previousTraitCollection) else { return }
        applyBackgroundTheme()
        let isDark = systemIsDark
        webView?.evaluateJavaScript(
            "window.__caveqisSystemDark = \(isDark ? "true" : "false"); window.dispatchEvent(new Event('caveqis-system-theme'));",
            completionHandler: nil
        )
    }

    private static func allowedRepoURL(_ raw: String) -> URL? {
        guard let comps = URLComponents(string: raw),
              comps.scheme?.lowercased() == "https",
              comps.host?.lowercased() == "github.com",
              comps.user == nil,
              comps.password == nil,
              comps.port == nil else {
            return nil
        }
        let segments = comps.path.split(separator: "/", omittingEmptySubsequences: false)
        if segments.contains("..") || comps.path.contains("\\") { return nil }
        guard comps.path == "/fengyundn/caveqis" || comps.path.hasPrefix("/fengyundn/caveqis/") else {
            return nil
        }
        return comps.url
    }

    private func evaluatePlatformCallback(_ fnName: String, id: Int, json: String) {
        DispatchQueue.main.async { [weak self] in
            guard let self,
                  let encoded = try? JSONSerialization.data(withJSONObject: [json]),
                  let arrJson = String(data: encoded, encoding: .utf8) else { return }
            self.webView.evaluateJavaScript(
                "window.CaveqisPlatform?.\(fnName)(\(id), (\(arrJson))[0])",
                completionHandler: nil
            )
        }
    }

    private func applyBackgroundTheme() {
        let isDark = appDarkOverride ?? systemIsDark
        if let forced = appDarkOverride {
            overrideUserInterfaceStyle = forced ? .dark : .light
        }
        view.backgroundColor = isDark
            ? UIColor(red: 18/255, green: 22/255, blue: 34/255, alpha: 1)
            : UIColor(red: 231/255, green: 238/255, blue: 255/255, alpha: 1)
        setNeedsStatusBarAppearanceUpdate()
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        if let origin = serverOrigin, url.absoluteString.hasPrefix(origin) {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }

        switch action {
        case "copyText":
            if let text = body["text"] as? String {
                UIPasteboard.general.string = text
            }
        case "setTheme":
            if let dark = body["dark"] as? Bool {
                appDarkOverride = dark
                applyBackgroundTheme()
            }
        case "hideKeyboard":
            DispatchQueue.main.async { [weak self] in
                self?.webView.endEditing(true)
            }
        case "openExternal":
            if let raw = body["url"] as? String,
               let url = Self.allowedRepoURL(raw) {
                UIApplication.shared.open(url)
            }
        case "checkUpdate":
            let id = body["id"] as? Int ?? 0
            let includePrerelease = body["prerelease"] as? Bool ?? false
            checkForUpdates(id: id, includePrerelease: includePrerelease)
        case "configureMcp":
            let id = body["id"] as? Int ?? 0
            let enabled = body["enabled"] as? Bool ?? false
            configureMcp(id: id, enabled: enabled)
        case "mcpReply":
            let reqId = body["reqId"] as? Int ?? 0
            let status = body["status"] as? Int ?? 200
            let replyBody = body["body"] as? String ?? ""
            mcpServer?.sendReply(reqId: reqId, status: status, body: replyBody)
        case "storageSet":
            if let key = body["key"] as? String,
               let value = body["value"] as? String,
               !key.isEmpty, key.count <= 128, value.utf8.count <= 512 * 1024 {
                var store = UserDefaults.standard.dictionary(forKey: "caveqis.web.storage") as? [String: String] ?? [:]
                if store[key] != nil || store.count < 256 {
                    store[key] = value
                    UserDefaults.standard.set(store, forKey: "caveqis.web.storage")
                }
            }
        case "storageRemove":
            if let key = body["key"] as? String, !key.isEmpty {
                var store = UserDefaults.standard.dictionary(forKey: "caveqis.web.storage") as? [String: String] ?? [:]
                if store.removeValue(forKey: key) != nil {
                    UserDefaults.standard.set(store, forKey: "caveqis.web.storage")
                }
            }
        case "saveFile":
            if let name = body["name"] as? String,
               let encoded = body["data"] as? String,
               encoded.count <= 22 * 1024 * 1024,
               let data = Data(base64Encoded: encoded),
               data.count <= 16 * 1024 * 1024 {
                exportFile(name: name, data: data)
            } else {
                webView.evaluateJavaScript("window.CaveqisPlatform?.fileStatus('save-error')", completionHandler: nil)
            }
        default:
            break
        }
    }

    private func exportFile(name: String, data: Data) {
        let base = URL(fileURLWithPath: name).lastPathComponent
        let safeName = base.replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "\\", with: "_")
        guard !safeName.isEmpty, safeName != ".", safeName != "..", safeName.count <= 180 else {
            webView.evaluateJavaScript("window.CaveqisPlatform?.fileStatus('save-error')", completionHandler: nil)
            return
        }
        let tempURL = FileManager.default.temporaryDirectory.appendingPathComponent(safeName)
        do {
            try data.write(to: tempURL, options: .atomic)
            let activity = UIActivityViewController(activityItems: [tempURL], applicationActivities: nil)
            if let popover = activity.popoverPresentationController {
                popover.sourceView = view
                popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            }
            present(activity, animated: true)
            webView.evaluateJavaScript("window.CaveqisPlatform?.fileStatus('saved')", completionHandler: nil)
        } catch {
            webView.evaluateJavaScript("window.CaveqisPlatform?.fileStatus('save-error')", completionHandler: nil)
        }
    }

    private final class StrictApiRedirectDelegate: NSObject, URLSessionTaskDelegate {
        func urlSession(
            _ session: URLSession,
            task: URLSessionTask,
            willPerformHTTPRedirection response: HTTPURLResponse,
            newRequest request: URLRequest,
            completionHandler: @escaping (URLRequest?) -> Void
        ) {
            if let url = request.url,
               url.scheme?.lowercased() == "https",
               url.host?.lowercased() == "api.github.com" {
                completionHandler(request)
            } else {
                completionHandler(nil)
            }
        }
    }

    private final class NoRedirectDelegate: NSObject, URLSessionTaskDelegate {
        func urlSession(
            _ session: URLSession,
            task: URLSessionTask,
            willPerformHTTPRedirection response: HTTPURLResponse,
            newRequest request: URLRequest,
            completionHandler: @escaping (URLRequest?) -> Void
        ) {
            completionHandler(nil)
        }
    }

    private static func defaultIosDownloadUrl(tag: String) -> String {
        let ver = tag.hasPrefix("v") || tag.hasPrefix("V") ? String(tag.dropFirst()) : tag
        let encodedTag = tag.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? tag
        let candidate = "https://github.com/fengyundn/caveqis/releases/download/\(encodedTag)/CAVEQIS-\(ver)-ios.ipa"
        return allowedRepoURL(candidate)?.absoluteString ?? ""
    }

    private static func matchIosDownloadUrl(release: [String: Any], tag: String) -> String {
        if let assets = release["assets"] as? [[String: Any]] {
            for asset in assets {
                let name = (asset["name"] as? String ?? "").lowercased()
                let url = asset["browser_download_url"] as? String ?? ""
                if name.hasSuffix(".ipa"), let safe = allowedRepoURL(url) {
                    return safe.absoluteString
                }
            }
        }
        return defaultIosDownloadUrl(tag: tag)
    }

    private static func compareSemver(_ a: String, _ b: String) -> Int {
        func parse(_ raw: String) -> ([Int], [String]) {
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            let stripped = (trimmed.hasPrefix("v") || trimmed.hasPrefix("V")) ? String(trimmed.dropFirst()) : trimmed
            let withoutBuild = stripped.split(separator: "+", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? stripped
            let parts = withoutBuild.split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
            var core = String(parts[0]).split(separator: ".").map { part -> Int in
                let digits = part.filter(\.isNumber)
                return Int(digits) ?? 0
            }
            while core.count < 3 { core.append(0) }
            let pre = parts.count > 1 ? String(parts[1]).split(separator: ".").map(String.init) : []
            return (core, pre)
        }
        let (coreA, preA) = parse(a)
        let (coreB, preB) = parse(b)
        for i in 0..<max(coreA.count, coreB.count) {
            let va = i < coreA.count ? coreA[i] : 0
            let vb = i < coreB.count ? coreB[i] : 0
            if va != vb { return va > vb ? 1 : -1 }
        }
        if preA.isEmpty && preB.isEmpty { return 0 }
        if preA.isEmpty { return 1 }
        if preB.isEmpty { return -1 }
        for i in 0..<max(preA.count, preB.count) {
            if i >= preA.count { return -1 }
            if i >= preB.count { return 1 }
            let la = preA[i], rb = preB[i]
            if la == rb { continue }
            let na = Int(la), nb = Int(rb)
            if let na, let nb { return na > nb ? 1 : -1 }
            if (na != nil) != (nb != nil) { return na != nil ? -1 : 1 }
            return la > rb ? 1 : -1
        }
        return 0
    }

    private func checkForUpdates(id: Int, includePrerelease: Bool) {
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "2.8.0"
        let endpoint = includePrerelease
            ? "https://api.github.com/repos/fengyundn/caveqis/releases?per_page=10"
            : "https://api.github.com/repos/fengyundn/caveqis/releases/latest"
        guard let url = URL(string: endpoint) else {
            dispatchUpdate(id: id, json: "{\"ok\":false}")
            return
        }
        var request = URLRequest(url: url, timeoutInterval: 6)
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        request.setValue("CAVEQIS/\(version)", forHTTPHeaderField: "User-Agent")
        let delegate = StrictApiRedirectDelegate()
        let session = URLSession(configuration: .ephemeral, delegate: delegate, delegateQueue: nil)

        session.dataTask(with: request) { [weak self] data, response, _ in
            defer { session.finishTasksAndInvalidate() }
            guard let self else { return }
            if let http = response as? HTTPURLResponse,
               http.statusCode == 200,
               http.url?.scheme?.lowercased() == "https",
               http.url?.host?.lowercased() == "api.github.com",
               let data,
               data.count <= 524288,
               let rawObj = try? JSONSerialization.jsonObject(with: data) {
                var selected: [String: Any]?
                if includePrerelease, let list = rawObj as? [[String: Any]] {
                    var bestTag = ""
                    for item in list {
                        if (item["draft"] as? Bool) == true { continue }
                        let candidateTag = (item["tag_name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                        if candidateTag.isEmpty { continue }
                        if selected == nil || Self.compareSemver(candidateTag, bestTag) > 0 {
                            selected = item
                            bestTag = candidateTag
                        }
                    }
                } else if let obj = rawObj as? [String: Any] {
                    selected = obj
                }
                if let obj = selected,
                   let tag = (obj["tag_name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
                   !tag.isEmpty {
                    let rawHtmlUrl = obj["html_url"] as? String ?? ""
                    let htmlUrl = Self.allowedRepoURL(rawHtmlUrl)?.absoluteString ?? "https://github.com/fengyundn/caveqis/releases"
                    let latest = tag.hasPrefix("v") || tag.hasPrefix("V") ? String(tag.dropFirst()) : tag
                    let rawBody = (obj["body"] as? String) ?? ""
                    let body = rawBody.count > 32768 ? String(rawBody.prefix(32768)) : rawBody
                    let result: [String: Any] = [
                        "ok": true,
                        "currentVersion": version,
                        "latestVersion": latest,
                        "releaseTag": tag,
                        "releaseName": (obj["name"] as? String) ?? tag,
                        "releaseUrl": htmlUrl,
                        "downloadUrl": Self.matchIosDownloadUrl(release: obj, tag: tag),
                        "platform": "ios",
                        "prerelease": (obj["prerelease"] as? Bool) ?? false,
                        "body": body,
                        "publishedAt": (obj["published_at"] as? String) ?? "",
                    ]
                    if let encoded = try? JSONSerialization.data(withJSONObject: result),
                       let json = String(data: encoded, encoding: .utf8) {
                        self.dispatchUpdate(id: id, json: json)
                        return
                    }
                }
            }
            self.checkForUpdatesFallback(id: id, version: version)
        }.resume()
    }

    private func checkForUpdatesFallback(id: Int, version: String) {
        guard let url = URL(string: "https://github.com/fengyundn/caveqis/releases/latest") else {
            dispatchUpdate(id: id, json: "{\"ok\":false}")
            return
        }
        var request = URLRequest(url: url, timeoutInterval: 7)
        request.setValue("CAVEQIS/\(version)", forHTTPHeaderField: "User-Agent")
        let delegate = NoRedirectDelegate()
        let session = URLSession(configuration: .ephemeral, delegate: delegate, delegateQueue: nil)
        session.dataTask(with: request) { [weak self] _, response, _ in
            defer { session.finishTasksAndInvalidate() }
            guard let self,
                  let http = response as? HTTPURLResponse,
                  (300...399).contains(http.statusCode),
                  let location = http.value(forHTTPHeaderField: "Location"),
                  let safeUrl = Self.allowedRepoURL(location),
                  let range = safeUrl.path.range(of: "/releases/tag/") else {
                self?.dispatchUpdate(id: id, json: "{\"ok\":false}")
                return
            }
            let rawTag = String(safeUrl.path[range.upperBound...]).split(separator: "/").first.map(String.init) ?? ""
            let tag = rawTag.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !tag.isEmpty else {
                self.dispatchUpdate(id: id, json: "{\"ok\":false}")
                return
            }
            let latest = tag.hasPrefix("v") || tag.hasPrefix("V") ? String(tag.dropFirst()) : tag
            let result: [String: Any] = [
                "ok": true,
                "currentVersion": version,
                "latestVersion": latest,
                "releaseTag": tag,
                "releaseName": tag,
                "releaseUrl": safeUrl.absoluteString,
                "downloadUrl": Self.defaultIosDownloadUrl(tag: tag),
                "platform": "ios",
                "prerelease": tag.contains("-"),
                "body": "",
                "publishedAt": "",
            ]
            if let encoded = try? JSONSerialization.data(withJSONObject: result),
               let json = String(data: encoded, encoding: .utf8) {
                self.dispatchUpdate(id: id, json: json)
            } else {
                self.dispatchUpdate(id: id, json: "{\"ok\":false}")
            }
        }.resume()
    }

    private func dispatchUpdate(id: Int, json: String) {
        evaluatePlatformCallback("receiveUpdate", id: id, json: json)
    }

    private func configureMcp(id: Int, enabled: Bool) {
        if !enabled {
            mcpServer?.stop()
            mcpServer = nil
            dispatchMcpStatus(id: id, json: "{\"enabled\":false}")
            return
        }
        let mcp = mcpServer ?? LocalMcpServer()
        mcp.onRequest = { [weak self] reqId, bodyText in
            guard let self else { return }
            if let encoded = try? JSONSerialization.data(withJSONObject: [bodyText]),
               let arrJson = String(data: encoded, encoding: .utf8) {
                self.webView.evaluateJavaScript(
                    "window.CaveqisPlatform?.handleMcpRequest(\(reqId), (\(arrJson))[0])",
                    completionHandler: nil
                )
            }
        }
        self.mcpServer = mcp
        mcp.start { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(let (url, token)):
                let payload: [String: Any] = [
                    "enabled": true,
                    "url": url,
                    "headers": ["Authorization": "Bearer \(token)"],
                ]
                if let data = try? JSONSerialization.data(withJSONObject: payload),
                   let json = String(data: data, encoding: .utf8) {
                    self.dispatchMcpStatus(id: id, json: json)
                } else {
                    self.dispatchMcpStatus(id: id, json: "{\"enabled\":false,\"error\":true}")
                }
            case .failure:
                self.mcpServer = nil
                self.dispatchMcpStatus(id: id, json: "{\"enabled\":false,\"error\":true}")
            }
        }
    }

    private func dispatchMcpStatus(id: Int, json: String) {
        evaluatePlatformCallback("receiveMcp", id: id, json: json)
    }
}
