import Foundation
import Sparkle

/// Check that dyld can load the real framework under the ad hoc runtime
/// policy. No updater instance is started, so this never contacts GitHub.
@main
struct UpdaterTests {
    @MainActor
    static func main() throws {
        let framework = Bundle(for: SPUStandardUpdaterController.self)
        precondition(framework.bundleIdentifier == "org.sparkle-project.Sparkle")
        let plist = try Data(contentsOf: URL(fileURLWithPath: "mac/Info.plist"))
        let values = try PropertyListSerialization.propertyList(from: plist, format: nil) as! [String: Any]
        let publicKey = values["SUPublicEDKey"] as! String
        let installer = try String(contentsOfFile: "scripts/install.sh", encoding: .utf8)
        precondition(Data(base64Encoded: publicKey)?.count == 32)
        precondition(installer.contains("public_key='\(publicKey)'"), "Mismatched installer key")
        precondition(values["SUFeedURL"] as? String ==
            "https://github.com/dibyajyotiron/trips/releases/latest/download/appcast.xml")
        for key in ["SUVerifyUpdateBeforeExtraction", "SURequireSignedFeed", "SURequireFeedBundleIdentifier"] {
            precondition(values[key] as? Bool == true, "\(key) must be enabled")
        }
        precondition(values["SUSignedFeedFailureExpirationInterval"] as? Int == 0)
        precondition(values["SUEnableAutomaticChecks"] == nil, "Ask for consent before scheduling checks")
        for key in ["SUAllowsAutomaticUpdates", "SUAutomaticallyUpdate", "SUAllowsPackageUpdates",
                    "SUEnableJavaScript", "SUEnableSystemProfiling", "SUSendProfileInfo",
                    "SUAllowsKeyRotationBeforeExtraction"] {
            precondition(values[key] as? Bool == false, "\(key) must be disabled")
        }
        let version = "3.1.2"
        let archive = "https://github.com/dibyajyotiron/trips/releases/download/v\(version)/Trips-\(version).zip"
        func accepts(_ stage: SPUUserUpdateStage = .notDownloaded, clicked: Bool = true,
                     signature: SPUAppcastSigningValidationStatus = .succeeded, major: Bool = false,
                     info: Bool = false, address: String? = nil) -> Bool {
            DownloadPolicy.accepts(userInitiated: clicked, stage: stage, signature: signature, major: major,
                                   informational: info, version: version, url: URL(string: address ?? archive))
        }
        precondition(accepts())
        precondition(!accepts(.installing) && !accepts(.downloaded), "A download click cannot consent to relaunch")
        precondition(!accepts(clicked: false) && !accepts(major: true) && !accepts(info: true))
        precondition(!accepts(signature: .failed) && !accepts(signature: .skipped))
        precondition(!accepts(address: archive.replacingOccurrences(of: "github.com", with: "github.com.example.com")))
        precondition(!accepts(address: archive.replacingOccurrences(of: "3.1.2", with: "3.1.1")))
        precondition(!accepts(address: archive + "?download=other"))
        print("Verified Sparkle loading, pinned signatures, download scope and restart consent.")
    }
}
