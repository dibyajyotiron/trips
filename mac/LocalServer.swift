import Foundation

/// Treat only a readiness line from the child we started as an address.
/// Never attach the WebView to a pre-existing server, even on the saved port.
struct LocalServer {
    static let savedPort = "TripsLocalPort"
    static let prefix = "Trips Explorer is running at http://127.0.0.1:"
    let port: Int
    // Keep the original address until older WebKit storage has migrated.
    let usualPort: Int
    var isTemporary: Bool { usualPort != port }
    var origin: String { "http://127.0.0.1:\(port)" }
    var home: URL { URL(string: origin + "/")! }

    static func preferredPort(_ port: Int) -> Int {
        (1024...65535).contains(port) ? port : 0
    }

    init?(line: String, requested: Int, fallbackFrom: Int? = nil) {
        if let fallbackFrom, requested != 0 || Self.preferredPort(fallbackFrom) == 0 { return nil }
        guard line.hasPrefix(Self.prefix), line.hasSuffix("/"),
              let result = Int(line.dropFirst(Self.prefix.count).dropLast()),
              Self.preferredPort(result) != 0, requested == 0 || requested == result,
              line == Self.prefix + String(result) + "/" else { return nil }
        port = result
        usualPort = fallbackFrom ?? result
    }

    func isLocal(_ url: URL) -> Bool {
        url.scheme == "http" && url.host == "127.0.0.1" && url.port == port &&
            url.user == nil && url.password == nil
    }

    enum Destination: Equatable { case view, browser, reject }

    func responseDestination(_ url: URL, mimeType: String?) -> Destination {
        isLocal(url) ? .view : .reject
    }

    func destination(_ url: URL, link: Bool, download: Bool) -> Destination {
        if download { return .reject }
        if isLocal(url) { return .view }
        guard url.scheme == "https", let host = url.host, !host.isEmpty,
              url.user == nil, url.password == nil, url.port == nil || url.port == 443 else {
            return .reject
        }
        // React initiates this navigation only after an explicit sign-in click.
        // The OAuth URL goes straight to macOS. WKWebView never loads an OpenAI sign-in page.
        let openAI = host == "auth.openai.com" && url.path == "/api/accounts/authorize"
        let wego = host == "auth.wego.com" && url.path == "/user-auth/v2/users/oauth/authorize"
        if openAI || wego {
            let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
            func single(_ key: String) -> String? {
                let matches = items.filter { $0.name == key }
                return matches.count == 1 ? matches[0].value : nil
            }
            guard single("redirect_uri") == origin + (wego ? "/callback" : "/auth/callback"),
                  single("response_type") == "code", single("code_challenge_method") == "S256",
                  single("code_challenge")?.isEmpty == false,
                  single("state")?.isEmpty == false else { return .reject }
            return .browser
        }
        if host == "auth.openai.com" || host == "auth.wego.com" { return .reject }
        return link ? .browser : .reject
    }
}

enum ServerError: LocalizedError {
    case privacy, legacy, storage, resources, bind, busy, launch, timeout, stopped, web
    var errorDescription: String? {
        switch self {
        case .privacy:
            return "Trips couldn’t unlock your encrypted data. Allow access to the Trips item in your login keychain and try again. Existing files have been left in place."
        case .legacy:
            return "Trips couldn’t move older saved trips into encrypted storage. Close other copies of Trips and try again. Your earlier entries have not been overwritten."
        case .storage:
            return "Trips needs a private folder in ~/Library/Application Support/Trips. Check that your account owns the folder and has exclusive access."
        case .resources:
            return "The app is missing a required file. Rebuild Trips or restore a complete copy of the app."
        case .bind:
            return "Trips couldn’t start its local service on this Mac. Check that local connections are allowed, then try again."
        case .busy:
            return "The local address is busy. Retry to request another one."
        case .launch:
            return "The local service couldn’t start. Check that the app is complete and the Trips folder in Application Support is writable."
        case .timeout:
            return "The local service took too long to start. Please try again."
        case .stopped:
            return "The local service stopped. Restart it to continue planning."
        case .web:
            return "The planner couldn’t load. Try again to reload this window."
        }
    }
}

@MainActor
final class Companion {
    private var process: Process?
    private var input: Pipe?
    private var configuration = Data()
    private(set) var server: LocalServer?
    var onReady: ((LocalServer) -> Void)?
    var onFailure: ((ServerError) -> Void)?

    func start(settings: [String: String], registrationKey: Data, token: String) {
        stop()
        var settings = settings
        settings["TRIPS_REGISTRATION_KEY"] = registrationKey.base64EncodedString()
        settings["TRIPS_DESKTOP_TOKEN"] = token
        guard var data = try? JSONEncoder().encode(settings), data.count < 4096 else { onFailure?(.launch); return }
        data.append(10)
        configuration = data
        launch(port: LocalServer.preferredPort(UserDefaults.standard.integer(forKey: LocalServer.savedPort)))
    }

    func stop() {
        let running = process
        server = nil
        process = nil
        try? input?.fileHandleForWriting.close()
        input = nil
        if let running, running.isRunning { running.terminate() }
    }

    nonisolated static func privateDirectory() throws -> URL {
        let fm = FileManager.default
        let support = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let folder = support.appendingPathComponent("Trips", isDirectory: true)
        try fm.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let attributes = try fm.attributesOfItem(atPath: folder.path)
        guard attributes[.type] as? FileAttributeType == .typeDirectory,
              (attributes[.ownerAccountID] as? NSNumber)?.uint32Value == getuid(),
              let mode = (attributes[.posixPermissions] as? NSNumber)?.intValue, mode & 0o777 == 0o700
        else { throw ServerError.storage }
        return folder
    }

    private func launch(port: Int, fallbackFrom: Int? = nil) {
        let node = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/node")
        guard let root = Bundle.main.resourceURL?.appendingPathComponent("server"),
              FileManager.default.isExecutableFile(atPath: node.path),
              FileManager.default.fileExists(atPath: root.appendingPathComponent("explorer/server.mjs").path)
        else { onFailure?(.resources); return }
        guard let directory = try? Self.privateDirectory() else { onFailure?(.storage); return }

        let child = Process(), incoming = Pipe(), output = Pipe()
        child.executableURL = node
        child.currentDirectoryURL = root
        child.arguments = ["--experimental-strip-types", "--import", "./desktop-config.mjs", "explorer/server.mjs"]
        // Do not inherit shell variables, credentials, NODE_OPTIONS or developer settings.
        child.environment = [
            "PATH": "/usr/bin:/bin", "HOME": NSHomeDirectory(), "TMPDIR": NSTemporaryDirectory(),
            "NODE_ENV": "production", "PORT": String(port), "TRIPS_DESKTOP": "1",
            "TRIPS_DATA_DIR": directory.path
        ]
        child.standardInput = incoming
        child.standardOutput = output
        child.standardError = output
        do {
            try incoming.fileHandleForWriting.write(contentsOf: configuration)
            try child.run()
        } catch { onFailure?(.launch); return }
        process = child
        input = incoming
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in
            guard let self, process === child, server == nil else { return }
            stop()
            onFailure?(.timeout)
        }

        // Drain both output streams on a worker thread. Retain no service logs.
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            var pending = Data(), ready = false, issue = ServerError.launch
            let reader = output.fileHandleForReading
            while true {
                let data = reader.availableData
                if data.isEmpty { break }
                if ready { continue }
                pending.append(data)
                while let end = pending.firstIndex(of: 10) {
                    let line = String(decoding: pending[..<end], as: UTF8.self)
                    pending.removeSubrange(...end)
                    if let local = LocalServer(line: line, requested: port, fallbackFrom: fallbackFrom) {
                        ready = true
                        issue = .stopped
                        DispatchQueue.main.async { [weak self] in
                            guard let self, self.process === child, child.isRunning else { return }
                            self.configuration.removeAll()
                            self.server = local
                            if !local.isTemporary {
                                UserDefaults.standard.set(local.usualPort, forKey: LocalServer.savedPort)
                            }
                            self.onReady?(local)
                        }
                        break
                    }
                    if line.hasPrefix("Trips port \(port) is busy.") { issue = .busy }
                    if line == "Trips could not open the private desktop settings." { issue = .privacy }
                    if line.hasPrefix("Trips could not listen") { issue = .bind }
                }
                if pending.count > 8192 { pending.removeAll() }
            }
            child.waitUntilExit()
            let result = issue
            DispatchQueue.main.async { [weak self] in
                guard let self, self.process === child else { return }
                self.stop()
                if port != 0 && result == .busy {
                    self.launch(port: 0, fallbackFrom: port)
                } else {
                    self.onFailure?(result)
                }
            }
        }
    }
}
