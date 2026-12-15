import AppKit
import Sparkle
import WebKit

/// Never turn "download" into an authorization to restart. In Sparkle, .install
/// means "download" only at the notDownloaded stage. Other stages, the menu,
/// major upgrades and scheduled checks retain Sparkle's standard prompts.
enum DownloadPolicy {
    static func accepts(userInitiated: Bool, stage: SPUUserUpdateStage,
                        signature: SPUAppcastSigningValidationStatus,
                        major: Bool, informational: Bool, version: String, url: URL?) -> Bool {
        guard userInitiated, stage == .notDownloaded, signature == .succeeded,
              !major, !informational, version.wholeMatch(of: /[0-9]+\.[0-9]+\.[0-9]+/) != nil
        else { return false }
        return url?.absoluteString == "https://github.com/dibyajyotiron/trips/releases/download/v\(version)/Trips-\(version).zip"
    }
}

@MainActor
private final class DownloadDriver: SPUStandardUserDriver, SPUUpdaterDelegate {
    enum Phase: String { case idle, checking, downloading }
    var phase = Phase.idle {
        didSet { if oldValue != phase { changed?() } }
    }
    var changed: (() -> Void)?
    private var cancelAction: (() -> Void)?

    func cancel() {
        let action = cancelAction
        cancelAction = nil
        action?()
    }

    override func showUserInitiatedUpdateCheck(cancellation: @escaping () -> Void) {
        guard phase == .checking else { super.showUserInitiatedUpdateCheck(cancellation: cancellation); return }
        cancelAction = cancellation
    }

    override func showUpdateFound(with item: SUAppcastItem, state: SPUUserUpdateState,
                                  reply: @escaping (SPUUserUpdateChoice) -> Void) {
        cancelAction = nil
        if phase == .checking && DownloadPolicy.accepts(
            userInitiated: state.userInitiated, stage: state.stage, signature: item.signingValidationStatus,
            major: item.isMajorUpgrade, informational: item.isInformationOnlyUpdate,
            version: item.displayVersionString, url: item.fileURL
        ) {
            phase = .downloading
            reply(.install)
        } else {
            phase = .idle
            super.showUpdateFound(with: item, state: state, reply: reply)
        }
    }

    override func showDownloadInitiated(cancellation: @escaping () -> Void) {
        guard phase == .downloading else { super.showDownloadInitiated(cancellation: cancellation); return }
        cancelAction = cancellation
    }

    override func showDownloadDidReceiveExpectedContentLength(_ length: UInt64) {
        if phase != .downloading { super.showDownloadDidReceiveExpectedContentLength(length) }
    }

    override func showDownloadDidReceiveData(ofLength length: UInt64) {
        if phase != .downloading { super.showDownloadDidReceiveData(ofLength: length) }
    }

    override func showDownloadDidStartExtractingUpdate() {
        cancelAction = nil
        phase = .idle
        // Sparkle takes over for verification, extraction and explicit relaunch.
        super.showDownloadDidStartExtractingUpdate()
    }

    // Cancellation can end a cycle without displaying a dismissal window.
    func updater(_ updater: SPUUpdater, didFinishUpdateCycleFor check: SPUUpdateCheck, error: Error?) {
        cancelAction = nil
        phase = .idle
    }
}

@MainActor
final class TripsUpdater: NSObject, NSMenuItemValidation {
    static let channel = "tripsUpdate"
    private let driver = DownloadDriver(hostBundle: .main, delegate: nil)
    private lazy var updater = SPUUpdater(hostBundle: .main, applicationBundle: .main,
                                          userDriver: driver, delegate: driver)
    private var started = false

    // Only this isolated main-frame script can send a download command.
    // Page JavaScript has no handle to the native updater or its feed.
    func attach(to content: WKUserContentController, handler: WKScriptMessageHandlerWithReply) {
        content.addScriptMessageHandler(handler, contentWorld: .defaultClient, name: Self.channel)
        content.addUserScript(WKUserScript(source: """
            document.addEventListener('click', event => {
                if (!event.isTrusted || !event.target.closest?.('button[data-trips-download]')) return
                const action = document.documentElement.dataset.tripsUpdate === 'idle' ? 'download' : 'cancel'
                window.webkit.messageHandlers.tripsUpdate.postMessage(action).catch(() => {})
            }, true)
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .defaultClient))
    }

    func bind(to web: WKWebView) {
        driver.changed = { [weak self, weak web] in
            guard let self, let web else { return }
            web.callAsyncJavaScript("document.documentElement.dataset.tripsUpdate = phase",
                arguments: ["phase": started ? driver.phase.rawValue : "unavailable"],
                in: nil, in: .defaultClient, completionHandler: nil)
        }
        driver.changed?()
    }

    func handle(_ action: String) {
        guard started else { return }
        if action == "cancel" { driver.cancel(); return }
        guard action == "download", driver.phase == .idle else { return }
        guard updater.canCheckForUpdates else {
            let alert = NSAlert()
            alert.messageText = "An update check is already running."
            alert.runModal()
            return
        }
        // An existing session can only be brought into focus.
        if !updater.sessionInProgress { driver.phase = .checking }
        updater.checkForUpdates()
    }

    func installMenuItem(in menu: NSMenu) {
        do { try updater.start(); started = true }
        catch { NSAlert(error: error).runModal() }
        menu.addItem(withTitle: "Check for Updates…",
                     action: #selector(check), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Automatically Check for Updates",
                     action: #selector(toggleChecks), keyEquivalent: "").target = self
    }

    @objc private func check() { updater.checkForUpdates() }
    @objc private func toggleChecks() { updater.automaticallyChecksForUpdates.toggle() }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        if item.action == #selector(toggleChecks) {
            item.state = updater.automaticallyChecksForUpdates ? .on : .off
            return started
        }
        return started && updater.canCheckForUpdates && driver.phase == .idle
    }
}
