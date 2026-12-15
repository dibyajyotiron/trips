import Foundation
import CryptoKit

@main
struct PrivacyTests {
    static func main() async throws {
        let fm = FileManager.default
        let dir = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try fm.createDirectory(at: dir, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        defer { try? fm.removeItem(at: dir) }
        let master = SymmetricKey(size: .bits256)
        let vault = try TripsVault(directory: dir, master: master)
        let file = dir.appendingPathComponent("vault.enc")
        let name = "trips.v3.prefs.local", key = "trips.v3.saved." + UUID().uuidString
        let sample = #"{"note":"DO-NOT-STORE-PLAINTEXT"}"#
        let empty = try await vault.load()
        precondition(empty.isEmpty && vault.registrationKey.count == 32)
        try await vault.migrate([name: sample, key: "[]"])
        let first = try Data(contentsOf: file)
        precondition(first.range(of: Data("DO-NOT-STORE-PLAINTEXT".utf8)) == nil)
        try await vault.set(name, value: sample)
        let next = try Data(contentsOf: file)
        precondition(first != next)
        let reopened = try TripsVault(directory: dir, master: master)
        let restored = try await reopened.load()
        precondition(restored == [name: sample, key: "[]"])
        precondition(reopened.registrationKey == vault.registrationKey)
        precondition((try? TripsVault(directory: dir, master: SymmetricKey(data: vault.registrationKey))) == nil)
        for bad in ["trips.v3.prefs.fake", "trips.v3.intent", "trips.v3.draft.local", "trips.v3.saved.local"] {
            do { try await vault.set(bad, value: sample); fatalError("Accepted an invalid record") } catch {}
        }
        do { try await vault.migrate([name:"{}"]); fatalError("Conflicting import") } catch {}
        var corrupted = next
        corrupted[corrupted.count - 1] ^= 1
        try corrupted.write(to: file)
        do { try await vault.set(name, value: "{}"); fatalError("Overwrote corrupt data") } catch {}
        let unchanged = try Data(contentsOf: file)
        precondition(unchanged == corrupted)
        try fm.removeItem(at: file)
        try fm.createSymbolicLink(at: file, withDestinationURL: dir.appendingPathComponent("other"))
        do { try await vault.set(name, value: "{}"); fatalError("Followed a symbolic link") } catch {}
        print("Passed vault round trip, key separation, random nonce, migration, integrity and file protection checks.")
    }
}
