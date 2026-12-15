# Security and privacy

## Report a problem

Use [GitHub’s private vulnerability form](https://github.com/dibyajyotiron/trips/security/advisories/new). Include the Trips version, macOS version and steps using fictional data. Remove login URLs, tokens, local paths, account identifiers, booking links and travel documents from any evidence. Avoid posting security reports in public issues.

Use the latest release. Version 2.3.0 introduced encrypted desktop storage and authenticated updates. Earlier versions have no in-app update path.

## What is stored

| Data | On an installed Mac |
| --- | --- |
| Traveller preferences, optional personal context, saved trips and recent destination history | Authenticated AES-256-GCM encryption in `vault.enc` |
| Local account and OAuth client registrations | Encrypted with a separate AES-256-GCM key and stored in `registrations.enc` |
| Encryption master key and optional partner credentials | Separate macOS login Keychain items |
| Login tokens, active searches, unsaved drafts, API sessions and desktop session cookie | In memory for the running session |
| Window position, port number, update preferences and migration status | Ordinary macOS settings without the travel profile |

Encrypted files live in `~/Library/Application Support/Trips`. The directory must belong to your account with mode 0700. Data files use mode 0600. A random device key derives separate profile and registration keys using HKDF-SHA256. Each encrypted write uses a new nonce, verifies the temporary ciphertext and replaces the file atomically. Keychain failure or damaged ciphertext prevents opening the affected storage. There is no plaintext disk fallback.

**Keep access to your Keychain.** Copying the encrypted files to another computer is insufficient for recovery. Access to an unlocked Mac, malicious software running as you, screen captures and a compromised build are outside this protection. Use a separate macOS account for each person who needs isolation. A ChatGPT sign-in is not a separate encryption boundary within a shared macOS account.

## Upgrade and removal

On upgrade, quit the previous app before starting the new one. Trips checks the earlier desktop app’s usual local address. A blank, script-free page in the old WebKit store lets the native app read its previous saved records. Trips removes matching old records only after reading back the authenticated encrypted file. It migrates old desktop `registrations.json` the same way. On failure, keep the original data and retry after checking Keychain access and closing other copies.

Migration cannot securely erase old backups, previous exports, disk snapshots, data at other browser origins or files copied elsewhere. A former demo usage counter database is no longer used. Standalone browser sessions do not persist new planner records. Older browser entries can be reviewed for deletion at the original address. Older standalone server registration files remain separate. Review those files and any backups yourself before removal.

To erase local Trips data, quit Trips and remove its Application Support folder and any earlier Trips website data. In Keychain Access remove the **Trips • private travel data** and **Trips Travel Partners** items only if you are done with those records. Removing the encryption key makes encrypted backups unreadable. To end an active login, use **Sign out** in Trips. External providers manage their own copies and authorizations.

## Network boundaries

- The Mac app starts its own Node process on 127.0.0.1, validates the listening address and uses a fresh session cookie in an ephemeral WebKit store. The registration key and session capability travel over a private pipe. Two browser callback routes and an empty migration page are the only desktop cookie exceptions.
- The planner restricts local requests by host, method and origin. Only the bundled planner’s main frame can call the native vault. The standalone developer server has no native session cookie. Use it only on a trusted machine.
- A research request can include departure point, dates, travellers, passport and residence countries, preferences, recent suggestions, notes and any optional context you enable. Automatic research can issue requests when you choose a map destination. Review the brief first and disable automatic research if preferred.
- Supplier checks, image lookups, map searches, system-browser sign-in and booking links interact with external services. These services may keep request logs. URLs can remain in browser history. Clipboard tools and synced devices may keep copied text. Avoid entering document numbers or secrets.
- A desktop update check contacts GitHub for the release feed. Sparkle system profiling and unattended installation are disabled. Background checks are optional.

## Release integrity

The release signing public key is `AYLsK50EKVcavG8w882lHTjCcQCWju1wP3LPfejcrm8=`. The private key stays outside Git and the application. The bundled updater requires a signed feed matching the app identifier and verifies the archive signature before extraction. The terminal installer checks a signed SHA-256 manifest, the archive hash, bundle identifier, version, pinned key and code signature. Anyone inspecting a first install should verify the public key through a trusted copy of this project. A checksum downloaded alongside an app alone cannot authenticate its origin.

The app and packaged Node runtime use ad hoc signatures. There is no Apple Developer ID signature or notarization. The app uses the hardened runtime with a library-validation exception to load the embedded Sparkle framework. Node enables just-in-time compilation. The Mac app is not App Sandbox isolated. Keep system protections enabled. A future Developer ID distribution should sign nested code with a consistent identity, remove the library-validation exception and submit the result for notarization.
