import Foundation
import Security
import AppKit

typealias PartnerSettings = [String: String]

struct Partner: Identifiable, Sendable {
    struct Field: Identifiable, Sendable {
        let id: String
        let label: String
        let secret: Bool
        init(_ id: String, _ label: String, secret: Bool = false) {
            self.id = id
            self.label = label
            self.secret = secret
        }
    }
    let id: String
    let fields: [Field]
    static let all: [Partner] = [
        Partner(id: "Google via SerpApi", fields: [.init("SERPAPI_KEY", "SerpApi key", secret: true)]),
        Partner(id: "Skyscanner", fields: [
            .init("SKYSCANNER_API_KEY", "Partner key", secret: true),
            .init("SKYSCANNER_HOTEL_IDS", "Hotel city IDs (optional)")
        ]),
        Partner(id: "Agoda", fields: [
            .init("AGODA_API_KEY", "Partner key", secret: true), .init("AGODA_SITE_ID", "Site ID"),
            .init("AGODA_API_URL", "Affiliate Lite URL"), .init("AGODA_CITY_IDS", "City IDs")
        ])
    ]

    struct Validation: LocalizedError {
        var errorDescription: String?
        init(_ text: String) { errorDescription = text }
    }

    static func validated(_ values: PartnerSettings, enabled: Set<String>) throws -> PartnerSettings {
        var result: PartnerSettings = [:]
        for partner in all where enabled.contains(partner.id) {
            for field in partner.fields {
                let value = (values[field.id] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                if value.isEmpty && field.id == "SKYSCANNER_HOTEL_IDS" { continue }
                guard !value.isEmpty, !value.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains) else {
                    throw Validation("Enter \(field.label.lowercased()) for \(partner.id).")
                }
                switch field.id {
                case "AGODA_API_URL":
                    guard value.range(of: #"^https://affiliateapi[0-9]*\.agoda\.com/affiliateservice/lt_v1/?$"#, options: .regularExpression) != nil else {
                        throw Validation("Use the HTTPS Affiliate Lite address supplied by Agoda.")
                    }
                case "AGODA_SITE_ID":
                    guard value.range(of: #"^[0-9]+$"#, options: .regularExpression) != nil else {
                        throw Validation("Agoda site IDs contain digits only.")
                    }
                case "SKYSCANNER_HOTEL_IDS", "AGODA_CITY_IDS":
                    guard let map = try? JSONSerialization.jsonObject(with: Data(value.utf8)) as? [String: Any],
                          !map.isEmpty, map.allSatisfy({ key, id in
                              guard key.range(of: #"^[A-Z]{3}$"#, options: .regularExpression) != nil else { return false }
                              if let num = id as? NSNumber, CFGetTypeID(num) == CFBooleanGetTypeID() { return false }
                              let raw = String(describing: id)
                              return raw.first != "0" && raw.range(of: #"^[0-9]{1,16}$"#, options: .regularExpression) != nil &&
                                  (Int(raw) ?? 0) <= 9_007_199_254_740_991
                          }) else {
                        throw Validation("Use three-letter uppercase airport codes and positive city IDs for \(partner.id).")
                    }
                default: break
                }
                result[field.id] = value
            }
        }
        guard try JSONEncoder().encode(result).count < 3900 else {
            throw Validation("These settings are too large for one entry. Use fewer city IDs.")
        }
        return result
    }
}

// Use only the specific generic password created for this installation. The
// preference is a random item identifier. Credentials never enter UserDefaults.
actor PartnerStore {
    private let preference = "TripsPartnerKeychainItem"
    private func query(_ account: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "local.trips.explorer.travel-partners",
         kSecAttrAccount as String: account]
    }

    func load() throws -> PartnerSettings {
        guard let account = UserDefaults.standard.string(forKey: preference) else { return [:] }
        var request = query(account)
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &result)
        if status == errSecItemNotFound {
            UserDefaults.standard.removeObject(forKey: preference)
            return [:]
        }
        guard status == errSecSuccess, let data = result as? Data, data.count < 3900,
              let settings = try? JSONDecoder().decode(PartnerSettings.self, from: data)
        else { throw Partner.Validation("Trips couldn’t read the saved travel settings. Check access to your login keychain.") }
        return settings
    }

    func save(_ settings: PartnerSettings) throws {
        let prior = UserDefaults.standard.string(forKey: preference)
        let account = prior ?? UUID().uuidString
        var attributes = query(account)
        if settings.isEmpty {
            guard prior != nil else { return }
            let status = SecItemDelete(attributes as CFDictionary)
            guard status == errSecSuccess || status == errSecItemNotFound else {
                throw Partner.Validation("Trips couldn’t remove this item from Keychain.")
            }
            UserDefaults.standard.removeObject(forKey: preference)
            return
        }
        let data = try JSONEncoder().encode(settings)
        let status: OSStatus
        if prior != nil {
            status = SecItemUpdate(attributes as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        } else {
            attributes[kSecAttrLabel as String] = "Trips Travel Partners"
            attributes[kSecValueData as String] = data
            status = SecItemAdd(attributes as CFDictionary, nil)
        }
        guard status == errSecSuccess else {
            throw Partner.Validation("Trips couldn’t save these settings. Check access to your login keychain.")
        }
        UserDefaults.standard.set(account, forKey: preference)
    }
}

@MainActor
final class PartnerPanel: NSPanel {
    private let store: PartnerStore
    private let finish: (Bool) -> Void
    private var toggles = [String: NSButton]()
    private var values = [String: NSTextField]()
    private let warning = NSTextField(wrappingLabelWithString: "")
    private lazy var saveButton = NSButton(title: "Save & Restart", target: self, action: #selector(save))
    private lazy var cancelButton = NSButton(title: "Cancel", target: self, action: #selector(cancel))

    init(settings: PartnerSettings, store: PartnerStore, finish: @escaping (Bool) -> Void) {
        self.store = store
        self.finish = finish
        super.init(contentRect: NSRect(x: 0, y: 0, width: 564, height: 600), styleMask: [.titled], backing: .buffered, defer: false)
        title = "Travel Partners"
        isReleasedWhenClosed = false
        let stack = NSStackView()
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 10
        stack.translatesAutoresizingMaskIntoConstraints = false
        let root = contentView!
        root.addSubview(stack)
        stack.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 24).isActive = true
        stack.topAnchor.constraint(equalTo: root.topAnchor, constant: 20).isActive = true
        stack.widthAnchor.constraint(equalToConstant: 516).isActive = true
        func note(_ text: String) {
            let label = NSTextField(wrappingLabelWithString: text)
            label.textColor = .secondaryLabelColor
            label.widthAnchor.constraint(equalToConstant: 516).isActive = true
            stack.addArrangedSubview(label)
        }
        note("Optional accounts for live prices. Partners receive the trip details you search for and may charge for use. Your ChatGPT sign-in is separate.")
        for partner in Partner.all {
            let toggle = NSButton(checkboxWithTitle: partner.id, target: self, action: #selector(updateFields))
            toggle.font = .systemFont(ofSize: 14, weight: .semibold)
            toggle.state = partner.fields.contains(where: { settings[$0.id] != nil }) ? .on : .off
            toggles[partner.id] = toggle
            stack.addArrangedSubview(toggle)
            var rows = [[NSView]]()
            for field in partner.fields {
                let label = NSTextField(labelWithString: field.label)
                label.textColor = .secondaryLabelColor
                let input = field.secret ? NSSecureTextField() : NSTextField()
                input.usesSingleLineMode = true
                input.lineBreakMode = .byTruncatingTail
                input.stringValue = settings[field.id] ?? ""
                input.setAccessibilityLabel(partner.id + " " + field.label)
                if field.id.hasSuffix("_IDS") { input.placeholderString = "Your partner IDs, for example {\"BKK\":1234}" }
                if field.id == "AGODA_API_URL" { input.placeholderString = "https://affiliateapi…agoda.com/…" }
                values[field.id] = input
                rows.append([label, input])
            }
            let grid = NSGridView(views: rows)
            grid.rowSpacing = 5
            grid.rowAlignment = .firstBaseline
            grid.columnSpacing = 6
            grid.column(at: 0).width = 155
            grid.column(at: 0).xPlacement = .trailing
            grid.column(at: 1).width = 355
            grid.column(at: 1).xPlacement = .fill
            stack.addArrangedSubview(grid)
        }
        note("Trips saves enabled partners in macOS Keychain and removes disabled ones. Restarting ends your current Trips sign-in.")
        warning.textColor = .systemOrange
        warning.font = .systemFont(ofSize: 12)
        warning.widthAnchor.constraint(equalToConstant: 516).isActive = true
        warning.heightAnchor.constraint(equalToConstant: 32).isActive = true
        stack.addArrangedSubview(warning)
        saveButton.keyEquivalent = "\r"
        cancelButton.keyEquivalent = "\u{1b}"
        let buttons = NSStackView(views: [NSView(), cancelButton, saveButton])
        buttons.widthAnchor.constraint(equalToConstant: 516).isActive = true
        stack.addArrangedSubview(buttons)
        updateFields()
        setContentSize(NSSize(width: 564, height: stack.fittingSize.height + 40))
    }

    @objc private func updateFields() {
        for partner in Partner.all {
            for field in partner.fields { values[field.id]?.isEnabled = toggles[partner.id]?.state == .on }
        }
    }

    @objc private func cancel() { finish(false) }

    @objc private func save() {
        let enabled = Set(toggles.compactMap { entry in entry.value.state == .on ? entry.key : nil })
        let fields = values.mapValues { $0.stringValue }
        saveButton.isEnabled = false
        cancelButton.isEnabled = false
        Task {
            do {
                let data = try Partner.validated(fields, enabled: enabled)
                try await store.save(data)
                finish(true)
            } catch {
                warning.stringValue = error.localizedDescription
                saveButton.isEnabled = true
                cancelButton.isEnabled = true
            }
        }
    }
}
