import Foundation

@main
struct LocalServerTests {
    static func main() throws {
        let prefix = LocalServer.prefix
        let line = prefix + "52789/"
        let local = LocalServer(line: line, requested: 0)!
        precondition(local.port == 52789)
        precondition(local.usualPort == 52789 && !local.isTemporary)
        let temporary = LocalServer(line: line, requested: 0, fallbackFrom: 51234)!
        precondition(temporary.port == 52789 && temporary.usualPort == 51234 && temporary.isTemporary)
        precondition(temporary.origin == "http://127.0.0.1:52789")
        precondition(LocalServer(line: line, requested: 0, fallbackFrom: 0) == nil)
        precondition(LocalServer(line: line, requested: 52789, fallbackFrom: 51234) == nil)
        let restored = LocalServer(line: prefix + "51234/", requested: temporary.usualPort)!
        precondition(!restored.isTemporary && restored.port == temporary.usualPort)
        precondition(LocalServer(line: line, requested: 52789) != nil)
        precondition(LocalServer(line: line, requested: 52790) == nil)
        for unexpected in ["0/", "-1/", "22/", "65536/", "052789/", "52789/?code=fake", "52789/\n"] {
            precondition(LocalServer(line: prefix + unexpected, requested: 0) == nil)
        }
        precondition(LocalServer(line: "warn: " + line, requested: 0) == nil)
        precondition(LocalServer.preferredPort(0) == 0)
        precondition(LocalServer.preferredPort(1023) == 0)
        precondition(LocalServer.preferredPort(52789) == 52789)
        precondition(LocalServer.preferredPort(65536) == 0)
        func route(_ raw: String, link: Bool = false, download: Bool = false) -> LocalServer.Destination {
            local.destination(URL(string: raw)!, link: link, download: download)
        }
        precondition(route("http://127.0.0.1:52789/") == .view)
        precondition(route("http://127.0.0.1:52789/auth/status") == .view)
        let login = "https://auth.openai.com/api/accounts/authorize?state=TEST&response_type=code&code_challenge_method=S256&code_challenge=PKCE&redirect_uri=http%3A%2F%2F127.0.0.1%3A52789%2Fauth%2Fcallback"
        precondition(route(login) == .browser)
        let wego = login.replacingOccurrences(of: "auth.openai.com/api/accounts/authorize", with: "auth.wego.com/user-auth/v2/users/oauth/authorize").replacingOccurrences(of: "%2Fauth%2Fcallback", with: "%2Fcallback")
        precondition(route(wego) == .browser)
        precondition(route(wego.replacingOccurrences(of: "52789", with: "5173")) == .reject)
        precondition(route(wego + "&state=other") == .reject)
        precondition(route(wego.replacingOccurrences(of: "auth.wego.com", with: "auth.wego.com.example")) == .reject)
        precondition(route(wego.replacingOccurrences(of: "%2Fcallback", with: "%2Fauth%2Fcallback"), link:true) == .reject)
        precondition(route(login.replacingOccurrences(of: "52789", with: "5173")) == .reject)
        precondition(route(login + "&redirect_uri=another", link: true) == .reject)
        precondition(route("https://www.skyscanner.com", link: true) == .browser)
        precondition(route("blob:http://127.0.0.1:52789/TEST", download: true) == .reject)
        precondition(route("blob:http://127.0.0.1:62789/TEST", download: true) == .reject)
        let blob = URL(string: "blob:http://127.0.0.1:52789/TEST")!
        precondition(local.responseDestination(blob, mimeType: "text/plain") == .reject)
        precondition(local.responseDestination(blob, mimeType: "TEXT/PLAIN; charset=utf-8") == .reject)
        precondition(local.responseDestination(blob, mimeType: "text/html") == .reject)
        precondition(local.responseDestination(blob, mimeType: nil) == .reject)
        precondition(restored.responseDestination(blob, mimeType: "text/plain") == .reject)
        precondition(local.responseDestination(local.home, mimeType: "text/html") == .view)
        precondition(local.responseDestination(URL(string: login)!, mimeType: "text/plain") == .reject)
        for url in [
            "https://auth.openai.com.invalid/api/accounts/authorize",
            "https://auth.openai.com@unrelated.invalid/api/accounts/authorize",
            "https://auth.openai.com:8080/api/accounts/authorize",
            "https://auth.openai.com/something-else", "https://www.skyscanner.com",
            "file:///tmp/trips.html", "http://127.0.0.1:52790/", "http://user@127.0.0.1:52789/",
            "data:text/plain,Trips", "javascript:alert(1)", "blob:http://127.0.0.1:52789/TEST"
        ] {
            precondition(route(url) == .reject)
        }
        let agoda: PartnerSettings = [
            "AGODA_API_KEY": "fixture", "AGODA_SITE_ID": "23",
            "AGODA_API_URL": "https://affiliateapi.agoda.com/affiliateservice/lt_v1",
            "AGODA_CITY_IDS": #"{"DEL":1234,"BKK":"832"}"#
        ]
        let accepted = try Partner.validated(agoda.merging(["UNRELATED": "ignored"]) { a, _ in a }, enabled: ["Agoda"])
        precondition(accepted == agoda)
        let disabled = try Partner.validated(agoda, enabled: [])
        precondition(disabled.isEmpty)
        for (key, value) in [
            ("AGODA_API_URL", "https://unrelated.example/affiliateservice/lt_v1"),
            ("AGODA_API_KEY", " "), ("AGODA_SITE_ID", "abc"),
            ("AGODA_CITY_IDS", #"{"DEL":true}"#), ("AGODA_CITY_IDS", #"{"DEL":0}"#)
        ] {
            var bad = agoda
            bad[key] = value
            precondition((try? Partner.validated(bad, enabled: ["Agoda"])) == nil)
        }
        print("Passed local service address, navigation policy and travel setting checks.")
    }
}
