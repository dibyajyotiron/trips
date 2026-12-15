import AppKit
import WebKit
import CryptoKit

// WebKit retains script handlers. The callback below captures the app weakly.
@MainActor
private final class FlyoverHandler: NSObject, WKScriptMessageHandler {
    static let name = "tripsFlyover"
    let receive: (WKScriptMessage) -> Void

    init(_ receive: @escaping (WKScriptMessage) -> Void) { self.receive = receive }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == Self.name else { return }
        receive(message)
    }
}

@main
@MainActor
final class Trips: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    static func main() {
        let app = NSApplication.shared
        let delegate = Trips()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }

    private lazy var updates = TripsUpdater()
    private var vault: TripsVault?
    private var token = ""
    private var migrationView: WKWebView?
    private var migratesEarlierVersion = false
    private let companion = Companion()
    private let partners = PartnerStore()
    private var launchTask: Task<Void, Never>?
    private var browser: WKWebView?
    private var flyover: FlyoverWindow?
    private lazy var window = NSWindow(
        contentRect: NSRect(x: 0, y: 0, width: 1440, height: 920),
        styleMask: [.titled, .closable, .miniaturizable, .resizable],
        backing: .buffered, defer: false
    )
    private lazy var title = NSTextField(labelWithString: "Trips")
    private lazy var message = NSTextField(wrappingLabelWithString: "Opening the planner…")
    private lazy var status = NSStackView()
    private lazy var retry = NSButton(title: "Try Again", target: self, action: #selector(reload))
    func applicationDidFinishLaunching(_ notification: Notification) {
        makeMenus()
        makeWindow()
        companion.onReady = { [weak self] server in
            guard let self else { return }
            if self.migratesEarlierVersion {
                guard !server.isTemporary else { self.showError(.legacy); return }
                self.startMigration(server)
            } else {
                self.loadPlanner(server)
            }
        }
        companion.onFailure = { [weak self] failure in self?.showError(failure) }
        start()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        launchTask?.cancel()
        flyover?.close()
        browser?.configuration.userContentController.removeScriptMessageHandler(forName: FlyoverHandler.name)
        browser?.configuration.userContentController.removeScriptMessageHandler(forName: "tripsVault", contentWorld: .page)
        browser?.configuration.userContentController.removeScriptMessageHandler(forName: TripsUpdater.channel, contentWorld: .defaultClient)
        companion.stop()
    }

    private func makeWindow() {
        window.delegate = self
        window.title = "Trips 2.4.0"
        window.isRestorable = false
        window.minSize = NSSize(width: 440, height: 540)
        window.isReleasedWhenClosed = false
        if let visible = NSScreen.main?.visibleFrame {
            window.setContentSize(NSSize(width: min(1520, visible.width * 0.96), height: min(980, visible.height * 0.90)))
        }
        window.center()
        window.setFrameAutosaveName("Trips")
        window.appearance = NSAppearance(named: .darkAqua)
        window.titlebarAppearsTransparent = true
        window.backgroundColor = NSColor(srgbRed: 0.035, green: 0.05, blue: 0.08, alpha: 1)
        guard let root = window.contentView else { return }
        title.font = .systemFont(ofSize: 30, weight: .semibold)
        message.textColor = .secondaryLabelColor
        message.alignment = .center
        message.font = .systemFont(ofSize: 15)
        retry.bezelStyle = .rounded
        retry.keyEquivalent = "\r"
        status.translatesAutoresizingMaskIntoConstraints = false
        status.orientation = .vertical
        status.alignment = .centerX
        status.spacing = 16
        let image = NSImageView(image: NSApp.applicationIconImage)
        image.imageScaling = .scaleProportionallyUpOrDown
        [image, title, message, retry].forEach { status.addArrangedSubview($0) }
        root.addSubview(status)
        NSLayoutConstraint.activate([
            status.centerXAnchor.constraint(equalTo: root.centerXAnchor),
            status.centerYAnchor.constraint(equalTo: root.centerYAnchor),
            message.widthAnchor.constraint(equalToConstant: 380),
            image.widthAnchor.constraint(equalToConstant: 80), image.heightAnchor.constraint(equalToConstant: 80)
        ])
        window.makeKeyAndOrderFront(nil)
        DispatchQueue.main.async { NSApp.activate() }
    }

    func windowWillClose(_ notification: Notification) {
        if notification.object as? NSWindow === window { flyover?.close() }
    }

    private func showFlyover(_ message: WKScriptMessage) {
        guard let web = browser, web === message.webView, !web.isHidden,
              let server = companion.server, isPlanner(message.frameInfo, server: server),
              let url = web.url, server.isLocal(url), ["/", "/explore/", "/explore/index.html"].contains(url.path),
              let city = CityViewpoint(message.body) else { return }
        flyover?.close()
        let aerial = FlyoverWindow(city: city, screen: window.screen)
        aerial.finished = { [weak self, weak aerial] in
            if self?.flyover === aerial { self?.flyover = nil }
        }
        flyover = aerial
        aerial.makeKeyAndOrderFront(nil)
    }

    // Show the launch status before starting WebKit or loading any content.
    private func loadPlanner(_ server: LocalServer) {
        guard let root = window.contentView else { return }
        if browser == nil {
            let configuration = WKWebViewConfiguration()
            let handler = FlyoverHandler { [weak self] in self?.showFlyover($0) }
            configuration.userContentController.add(handler, name: FlyoverHandler.name)
            configuration.websiteDataStore = .nonPersistent()
            configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "tripsVault")
            updates.attach(to: configuration.userContentController, handler: self)
            configuration.applicationNameForUserAgent = "TripsDesktop/2.4.0"
            let web = WKWebView(frame: root.bounds, configuration: configuration)
            web.isHidden = true
            web.underPageBackgroundColor = window.backgroundColor
            web.navigationDelegate = self
            web.uiDelegate = self
            web.allowsBackForwardNavigationGestures = false
            web.frame = root.bounds
            web.autoresizingMask = [.width, .height]
            root.addSubview(web)
            browser = web
        }
        guard let web = browser, !token.isEmpty, let cookie = HTTPCookie(properties: [
            .name: "trips_desktop", .value: token, .domain: "127.0.0.1", .path: "/",
            .discard: "TRUE", .init("HttpOnly"): "TRUE", .init("SameSite"): "Lax"
        ]), cookie.isHTTPOnly, cookie.isSessionOnly else { showError(.privacy); return }
        web.configuration.websiteDataStore.httpCookieStore.setCookie(cookie) { [weak self, weak web] in
            guard self?.companion.server?.port == server.port, self?.token == cookie.value else { return }
            web?.load(URLRequest(url: server.home, cachePolicy: .reloadIgnoringLocalCacheData))
        }
    }

    private func makeMenus() {
        let bar = NSMenu()
        func menu(_ label: String) -> NSMenu {
            let child = NSMenu(title: label)
            bar.addItem(withTitle: label, action: nil, keyEquivalent: "").submenu = child
            return child
        }
        let app = menu("Trips")
        app.addItem(withTitle: "About Trips", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        updates.installMenuItem(in: app)
        app.addItem(withTitle: "Travel Partners…", action: #selector(configurePartners), keyEquivalent: ",").target = self
        app.addItem(.separator())
        app.addItem(withTitle: "Hide Trips", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Quit Trips", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = menu("File")
        file.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let edit = menu("Edit")
        for (label, selector, key) in [
            ("Undo","undo:","z"), ("Redo","redo:","Z"), ("Cut","cut:","x"),
            ("Copy","copy:","c"), ("Paste","paste:","v"), ("Select All","selectAll:","a")
        ] {
            edit.addItem(withTitle: label, action: NSSelectorFromString(selector), keyEquivalent: key)
        }
        let view = menu("View")
        view.addItem(withTitle: "Reload Trips", action: #selector(reload), keyEquivalent: "r").target = self
        let windows = menu("Window")
        windows.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windows.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        NSApp.windowsMenu = windows
        NSApp.mainMenu = bar
    }

    @objc private func start() {
        browser?.isHidden = true
        status.isHidden = false
        retry.isHidden = true
        title.stringValue = "Trips"
        message.stringValue = "Opening the planner…"
        launchTask?.cancel()
        companion.stop()
        migrationView = nil
        vault = nil
        token = ""
        migratesEarlierVersion = LocalServer.preferredPort(UserDefaults.standard.integer(forKey: LocalServer.savedPort)) != 0
            && !UserDefaults.standard.bool(forKey: "TripsVaultMigrationV1")
        launchTask = Task {
            do {
                let opened = try await Task.detached {
                    try TripsVault.open(directory: Companion.privateDirectory())
                }.value
                guard !Task.isCancelled else { return }
                vault = opened
                var settings: PartnerSettings = [:]
                do { settings = try await partners.load() }
                catch { if !Task.isCancelled { alert("Travel partners are unavailable. " + error.localizedDescription) } }
                guard !Task.isCancelled else { return }
                token = SymmetricKey(size: .bits256).withUnsafeBytes { $0.map { String(format: "%02x", $0) }.joined() }
                companion.start(settings: settings, registrationKey: opened.registrationKey, token: token)
            } catch {
                if !Task.isCancelled { showError(error as? ServerError ?? .privacy) }
            }
        }
    }

    @objc private func configurePartners() {
        guard window.attachedSheet == nil else { return }
        Task { [self] in
            do {
                let settings = try await partners.load()
                guard window.attachedSheet == nil else { return }
                let panel = PartnerPanel(settings: settings, store: partners) { [weak self] restart in
                    guard let self, let sheet = self.window.attachedSheet else { return }
                    self.window.endSheet(sheet)
                    if restart { self.start() }
                }
                _ = await window.beginSheet(panel)
            } catch { alert(error.localizedDescription) }
        }
    }

    @objc private func reload() {
        guard !migratesEarlierVersion, let local = companion.server else { start(); return }
        if !status.isHidden {
            retry.isHidden = true
            title.stringValue = "Trips"
            message.stringValue = "Reloading the planner…"
        }
        loadPlanner(local)
    }

    private func showError(_ failure: ServerError) {
        flyover?.close()
        browser?.stopLoading()
        browser?.isHidden = true
        status.isHidden = false
        retry.isHidden = false
        title.stringValue = "Trips couldn’t open"
        message.stringValue = failure.localizedDescription
    }

    private func alert(_ text: String, detail: String = "") {
        let panel = NSAlert()
        panel.messageText = text
        panel.informativeText = detail
        panel.beginSheetModal(for: window)
    }

    private func openBrowser(_ url: URL) {
        if !NSWorkspace.shared.open(url) { alert("Couldn’t open your default web browser. Please try again.") }
    }

    private func isPlanner(_ frame: WKFrameInfo, server: LocalServer) -> Bool {
        let origin = frame.securityOrigin
        return frame.isMainFrame && origin.protocol == "http" && origin.host == "127.0.0.1" && origin.port == server.port
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let service = companion.server, let url = action.request.url else { decisionHandler(.cancel); return }
        let route = service.destination(url, link: action.navigationType == .linkActivated, download: action.shouldPerformDownload)
        switch route {
        case .view: decisionHandler(.allow)
        case .browser:
            decisionHandler(.cancel)
            if isPlanner(action.sourceFrame, server: service) { openBrowser(url) }
        case .reject: decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void) {
        guard let service = companion.server, let url = response.response.url
        else { decisionHandler(.cancel); return }
        switch service.responseDestination(url, mimeType: response.response.mimeType) {
        case .view:
            guard response.response.url?.path != "/" || (response.response as? HTTPURLResponse)?.statusCode == 200 else {
                decisionHandler(.cancel)
                showError(.web)
                return
            }
            decisionHandler(.allow)
        default: decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let service = companion.server, isPlanner(action.sourceFrame, server: service),
              let url = action.request.url else { return nil }
        switch service.destination(url, link: action.navigationType == .linkActivated, download: false) {
        case .view: webView.load(action.request)
        case .browser: openBrowser(url)
        default: break
        }
        return nil
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        guard webView === browser, let page = webView.url, companion.server?.isLocal(page) == true else { return }
        status.isHidden = true
        webView.isHidden = false
        window.makeFirstResponder(webView)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let failure = error as NSError
        if failure.domain == NSURLErrorDomain && failure.code == NSURLErrorCancelled { return }
        if failure.domain == "WebKitErrorDomain" && failure.code == 102 { return } // policy cancellation
        if companion.server != nil { showError(.web) }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        self.webView(webView, didFailProvisionalNavigation: navigation, withError: error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { showError(.web) }

    // The native bridge belongs exclusively to the top-level, bundled planner.
    // The separate migration view never receives a script handler or session cookie.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard let web = browser, message.webView === web,
              let vault, let server = companion.server, isPlanner(message.frameInfo, server: server),
              let page = web.url, server.isLocal(page), ["/", "/explore/", "/explore/index.html"].contains(page.path)
        else { replyHandler(nil, "Unavailable"); return }
        if message.name == TripsUpdater.channel {
            guard !web.isHidden, window.isKeyWindow, let action = message.body as? String,
                  action == "download" || action == "cancel" else { replyHandler(nil, "Unavailable"); return }
            updates.handle(action)
            replyHandler(true, nil)
            return
        }
        guard message.name == "tripsVault", let request = message.body as? [String: String]
        else { replyHandler(nil, "Unavailable"); return }
        Task {
            do {
                if request["action"] == "load" {
                    let records = try await vault.load()
                    replyHandler(records, nil)
                } else if request["action"] == "set", let key = request["key"], let value = request["value"] {
                    try await vault.set(key, value: value)
                    replyHandler(true, nil)
                } else { replyHandler(nil, "Invalid request") }
            } catch { replyHandler(nil, "Encrypted storage unavailable") }
        }
    }

    private func startMigration(_ server: LocalServer) {
        message.stringValue = "Securing saved trips on this Mac…"
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        let view = WKWebView(frame: .zero, configuration: config)
        migrationView = view
        view.navigationDelegate = self
        var request = URLRequest(url: server.home.appendingPathComponent("private-migration"))
        request.cachePolicy = .reloadIgnoringLocalCacheData
        view.load(request)
    }

    func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
        if view === browser, let page = view.url, companion.server?.isLocal(page) == true {
            updates.bind(to: view)
            return
        }
        guard view === migrationView, let server = companion.server, let vault,
              let page = view.url, server.isLocal(page), page.path == "/private-migration"
        else { return }
        Task {
            do {
                let collect = #"""
                if (location.origin !== originURL) throw Error()
                const entries = {}
                for (const key of Object.keys(localStorage)) {
                    if (/^trips\.v3\.(prefs|auto|saved|suggestions)\./.test(key)) entries[key] = localStorage.getItem(key)
                }
                return entries
                """#
                let raw = try await view.callAsyncJavaScript(collect, arguments: ["originURL":server.origin], in: nil, contentWorld: .defaultClient)
                guard let entries = raw as? TripsVault.Records else { throw TripsVault.Failure.invalid }
                try await vault.migrate(entries)
                guard view === migrationView, companion.server?.port == server.port else { return }
                let clean = """
                if (location.origin !== originURL) throw Error()
                for (const [key, value] of Object.entries(records)) if (localStorage.getItem(key) !== value) throw Error()
                for (const key of Object.keys(records)) localStorage.removeItem(key)
                return true
                """
                _ = try await view.callAsyncJavaScript(clean, arguments: ["records":entries, "originURL":server.origin], in: nil, contentWorld: .defaultClient)
                guard view === migrationView, companion.server?.port == server.port else { return }
                migrationView = nil
                migratesEarlierVersion = false
                UserDefaults.standard.set(true, forKey: "TripsVaultMigrationV1")
                loadPlanner(server)
            } catch {
                if view === migrationView { showError(.legacy) }
            }
        }
    }
}
