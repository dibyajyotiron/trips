import AppKit
import Sparkle

/// Keep one controller alive for the whole app. Sparkle handles its own
/// permission prompt and stores the user's choice in the app's defaults.
@MainActor
final class TripsUpdater: NSObject, NSMenuItemValidation {
    private let controller = SPUStandardUpdaterController(
        startingUpdater: true, updaterDelegate: nil, userDriverDelegate: nil
    )

    func installMenuItem(in menu: NSMenu) {
        menu.addItem(withTitle: "Check for Updates…",
                     action: #selector(SPUStandardUpdaterController.checkForUpdates(_:)),
                     keyEquivalent: "").target = controller
        menu.addItem(withTitle: "Automatically Check for Updates",
                     action: #selector(toggleChecks), keyEquivalent: "").target = self
    }

    @objc private func toggleChecks() {
        controller.updater.automaticallyChecksForUpdates.toggle()
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        if item.action == #selector(toggleChecks) {
            item.state = controller.updater.automaticallyChecksForUpdates ? .on : .off
        }
        return true
    }
}
