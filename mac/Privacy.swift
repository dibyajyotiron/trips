import CryptoKit
import Foundation
import Security

// No passwords in defaults, environment or files. The login keychain controls
// access. Losing access must never cause silent replacement of a working key.
private enum DeviceKey {
    static func load(in folder: URL) throws -> SymmetricKey {
        let identity: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "local.trips.explorer.privacy",
            kSecAttrAccount as String: "vault.v1",
            kSecAttrSynchronizable as String: false
        ]
        var request = identity
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &result)
        if status == errSecSuccess, let value = result as? Data, value.count == 32 {
            return SymmetricKey(data: value)
        }
        let existing = try FileManager.default.contentsOfDirectory(atPath: folder.path)
        guard status == errSecItemNotFound,
              !existing.contains("vault.enc"), !existing.contains("registrations.enc")
        else { throw TripsVault.Failure.unavailable }
        let key = SymmetricKey(size: .bits256)
        var fields = identity
        fields[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
        fields[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        fields[kSecAttrLabel as String] = "Trips • private travel data"
        guard SecItemAdd(fields as CFDictionary, nil) == errSecSuccess else { throw TripsVault.Failure.unavailable }
        return key
    }
}

actor TripsVault {
    enum Failure: Error { case unavailable, invalid }
    typealias Records = [String: String]
    private let file: URL
    private let key: SymmetricKey
    nonisolated let registrationKey: Data
    private static let context = Data("Trips profile v1".utf8)
    private static let limit = 32 * 1024 * 1024

    static func open(directory: URL) throws -> TripsVault {
        try checkFolder(directory)
        return try TripsVault(directory: directory, master: DeviceKey.load(in: directory))
    }

    init(directory: URL, master: SymmetricKey) throws {
        try Self.checkFolder(directory)
        file = directory.appendingPathComponent("vault.enc")
        func derive(_ purpose: String) -> SymmetricKey {
            HKDF<SHA256>.deriveKey(inputKeyMaterial: master, salt: Data("Trips v1".utf8),
                                   info: Data(purpose.utf8), outputByteCount: 32)
        }
        key = derive("profile")
        registrationKey = derive("registrations").withUnsafeBytes { Data($0) }
        _ = try Self.read(file, key: key)
    }

    private static func checkFolder(_ directory: URL) throws {
        var info = stat()
        guard lstat(directory.path, &info) == 0, info.st_uid == getuid(),
              info.st_mode & S_IFMT == S_IFDIR, info.st_mode & 0o777 == 0o700
        else { throw Failure.unavailable }
    }

    static func valid(_ name: String, value: String) -> Bool {
        let parts = name.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
        guard parts.count == 4, parts[0] == "trips", parts[1] == "v3",
              parts[3] == "local" || UUID(uuidString: parts[3]) != nil,
              let json = try? JSONSerialization.jsonObject(with: Data(value.utf8), options: .fragmentsAllowed)
        else { return false }
        switch parts[2] {
        case "auto": return value == "true" || value == "false"
        case "prefs": return json is [String: Any]
        case "saved", "suggestions": return json is [Any]
        default: return false
        }
    }

    private static func read(_ url: URL, key: SymmetricKey) throws -> Records {
        try checkFolder(url.deletingLastPathComponent())
        let fd = Darwin.open(url.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
        if fd == -1, errno == ENOENT { return [:] }
        guard fd >= 0 else { throw Failure.unavailable }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? handle.close() }
        var info = stat()
        guard fstat(fd, &info) == 0, info.st_uid == getuid(), info.st_nlink == 1,
              info.st_mode & S_IFMT == S_IFREG, info.st_mode & 0o777 == 0o600,
              info.st_size > 0, info.st_size <= limit,
              let bytes = try handle.read(upToCount: limit + 1), bytes.count == info.st_size
        else { throw Failure.unavailable }
        let sealed = try AES.GCM.SealedBox(combined: bytes)
        let raw = try AES.GCM.open(sealed, using: key, authenticating: context)
        let records = try JSONDecoder().decode(Records.self, from: raw)
        guard records.allSatisfy({ valid($0.key, value: $0.value) }) else { throw Failure.invalid }
        return records
    }

    func load() throws -> Records { try Self.read(file, key: key) }

    func set(_ name: String, value: String) throws {
        guard Self.valid(name, value: value) else { throw Failure.invalid }
        var records = try load()
        records[name] = value
        try commit(records)
    }

    // A failed migration leaves the original WebKit entries alone. Never replace
    // a newer encrypted value with an older plaintext entry from another build.
    func migrate(_ legacy: Records) throws {
        if legacy.isEmpty { return }
        var records = try load()
        for (name, value) in legacy {
            guard Self.valid(name, value: value), records[name] == nil || records[name] == value
            else { throw Failure.invalid }
            records[name] = value
        }
        try commit(records)
        guard try load() == records else { throw Failure.invalid }
    }

    private func commit(_ records: Records) throws {
        let raw = try JSONEncoder().encode(records)
        guard let bytes = try AES.GCM.seal(raw, using: key, authenticating: Self.context).combined,
              bytes.count <= Self.limit else { throw Failure.invalid }
        let folder = file.deletingLastPathComponent()
        try Self.checkFolder(folder)
        let temporary = folder.appendingPathComponent(".vault-" + UUID().uuidString)
        let fd = Darwin.open(temporary.path, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard fd >= 0 else { throw Failure.unavailable }
        defer { _ = unlink(temporary.path) }
        let output = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        try output.write(contentsOf: bytes)
        try output.synchronize()
        try output.close()
        guard try Self.read(temporary, key: key) == records,
              rename(temporary.path, file.path) == 0 else { throw Failure.unavailable }
    }
}
