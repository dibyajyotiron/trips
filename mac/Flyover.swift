import AppKit
import MapKit
import QuartzCore

/// The web view can request one local presentation, using destination data only.
/// In particular, no URL, file, script, identity or route is accepted here.
struct CityViewpoint {
    let name: String
    let country: String
    let center: CLLocationCoordinate2D
    let walk: Bool
    let sights: [String]

    init?(_ message: Any) {
        guard let fields = message as? [String: Any],
              Set(fields.keys).isSubset(of: ["name", "country", "lat", "lng", "mode", "sights"]),
              fields["mode"] == nil || fields["mode"] as? String == "walk",
              let name = Self.label(fields["name"]), let country = Self.label(fields["country"]),
              let lat = Self.number(fields["lat"]), let lng = Self.number(fields["lng"]),
              (-85...85).contains(lat), (-180...180).contains(lng) else { return nil }
        walk = fields["mode"] != nil
        if let raw = fields["sights"] {
            guard walk, let titles = raw as? [String], titles.count <= 2 else { return nil }
            // Ignore malformed suggestions without preventing the city map from opening.
            sights = titles.compactMap { title in
                guard let text = Self.label(title), !text.contains("@"),
                      text.range(of: #"(?i)(www\.|https?:|\d{6,})"#, options: .regularExpression) == nil else { return nil }
                return text
            }
        } else { sights = [] }
        self.name = name
        self.country = country
        self.center = CLLocationCoordinate2D(latitude: lat, longitude: lng)
    }

    private static func number(_ value: Any?) -> Double? {
        guard let n = value as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(),
              n.doubleValue.isFinite else { return nil }
        return n.doubleValue
    }

    private static func label(_ value: Any?) -> String? {
        guard let raw = value as? String, raw.utf8.count <= 400,
              raw.rangeOfCharacter(from: .controlCharacters.union(.newlines)) == nil,
              raw.rangeOfCharacter(from: CharacterSet(charactersIn: "<>")) == nil,
              !raw.contains("://"), raw.rangeOfCharacter(from: .letters) != nil else { return nil }
        let text = raw.trimmingCharacters(in: .whitespaces)
        return text.count <= 96 ? text : nil
    }

    var subtitle: String {
        let lat = center.latitude, lng = center.longitude
        let coordinates = String(format: "%.2f°%@  %.2f°%@", abs(lat), lat < 0 ? "S" : "N",
                                 abs(lng), lng < 0 ? "W" : "E")
        return country + "   ·   " + coordinates
    }
}

/// Time-based camera path, independent of panel refresh rate. The first seconds
/// descend into the city. Subsequent orbits start from the user's own viewpoint.
struct CityOrbit {
    let start: MKMapCamera
    let descend: Bool

    func frame(at time: TimeInterval) -> MKMapCamera {
        let t = min(1, max(0, time / 7))
        let eased = t * t * (3 - 2 * t)
        let heading = (start.heading + time * 2.4).truncatingRemainder(dividingBy: 360)
        let distance = start.centerCoordinateDistance * (descend ? 1 - 0.46 * eased : 1)
        let pitch = start.pitch + (descend ? 12 * eased : 0)
        return MKMapCamera(lookingAtCenter: start.centerCoordinate, fromDistance: distance,
                           pitch: pitch, heading: heading)
    }
}

/// Distances are along Apple's pedestrian polyline. No straight-line route is
/// drawn between unrelated landmarks, even when directions are unavailable.
struct WalkPath {
    struct Cue {
        let distance: Double
        let text: String
    }

    private let points: [MKMapPoint]
    private let offsets: [Double]
    let length: Double
    let cues: [Cue]

    init?(line: MKPolyline, steps: [(distance: Double, text: String)], destination: String) {
        guard line.pointCount > 1 else { return nil }
        var points = [MKMapPoint](), offsets = [Double]()
        var length = 0.0
        for var point in UnsafeBufferPointer(start: line.points(), count: line.pointCount) {
            guard point.x.isFinite && point.y.isFinite else { return nil }
            if let last = points.last {
                // Take the short way across the anti-meridian.
                let world = MKMapSize.world.width
                if abs(point.x - last.x) > world * 0.5 { point.x += point.x < last.x ? world : -world }
                let delta = last.distance(to: point)
                guard delta.isFinite else { return nil }
                if delta < 0.01 { continue }
                length += delta
            }
            points.append(point)
            offsets.append(length)
        }
        guard length > 1, length < 40_000 else { return nil }
        self.length = length
        self.points = points
        self.offsets = offsets
        let total = steps.reduce(0.0) { $0 + max(0, $1.distance) }
        var progress = 0.0, cues = [Cue]()
        for (distance, text) in steps where distance > 0 && total.isFinite {
            let instruction = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if !instruction.isEmpty {
                cues.append(Cue(distance: length * (progress / total), text: instruction))
            }
            progress += distance
        }
        if cues.first?.distance != 0 { cues.insert(Cue(distance: 0, text: "Start the walk"), at: 0) }
        cues.append(Cue(distance: length, text: "Arrive at " + destination))
        self.cues = cues
    }

    func cueIndex(at meters: Double) -> Int {
        cues.lastIndex(where: { $0.distance <= meters }) ?? 0
    }

    private func point(at meters: Double) -> MKMapPoint {
        if meters <= 0 { return points[0] }
        if meters >= length { return points[points.count - 1] }
        var lo = 0, hi = points.count - 1
        while lo + 1 < hi {
            let mid = (lo + hi) / 2
            if offsets[mid] <= meters { lo = mid } else { hi = mid }
        }
        let a = points[lo], b = points[hi]
        let t = (meters - offsets[lo]) / (offsets[hi] - offsets[lo])
        return MKMapPoint(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t)
    }

    // Look across each bend instead of abruptly snapping to the next segment.
    func camera(at meters: Double, previous: Double? = nil, delta: TimeInterval = 0) -> MKMapCamera {
        let meters = min(length, max(0, meters))
        let a = point(at: meters - 12), b = point(at: meters + 24)
        var heading = atan2(b.x - a.x, a.y - b.y) * 180 / .pi
        if let previous {
            let turn = (heading - previous + 540).truncatingRemainder(dividingBy: 360) - 180
            let limit = max(0, delta) * 50
            heading = previous + max(-limit, min(limit, turn * (1 - exp(-delta * 4))))
        }
        var center = point(at: meters)
        center.x = (center.x + MKMapSize.world.width).truncatingRemainder(dividingBy: MKMapSize.world.width)
        return MKMapCamera(lookingAtCenter: center.coordinate, fromDistance: 155,
                           pitch: 66, heading: (heading + 360).truncatingRemainder(dividingBy: 360))
    }

    static func streetView(at center: CLLocationCoordinate2D) -> URL? {
        guard CLLocationCoordinate2DIsValid(center) else { return nil }
        let pair = String(format: "%.6f,%.6f", locale: Locale(identifier: "en_US_POSIX"),
                          center.latitude, center.longitude)
        return URL(string: "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=" +
                   pair.replacingOccurrences(of: ",", with: "%2C"))
    }
}

struct WalkStop {
    let name: String
    let center: CLLocationCoordinate2D
    let item: MKMapItem

    init(name: String, center: CLLocationCoordinate2D) {
        self.name = name
        self.center = center
        if #available(macOS 26, *) {
            item = MKMapItem(location: CLLocation(latitude: center.latitude, longitude: center.longitude), address: nil)
        } else {
            item = MKMapItem(placemark: MKPlacemark(coordinate: center))
        }
        item.name = name
    }

    init?(_ item: MKMapItem) {
        guard let name = item.name?.trimmingCharacters(in: .whitespacesAndNewlines),
              !name.isEmpty, !item.isCurrentLocation else { return nil }
        self.item = item
        self.name = name
        if #available(macOS 26, *) { center = item.location.coordinate }
        else { center = item.placemark.coordinate }
    }

    func distance(to next: WalkStop) -> Double { MKMapPoint(center).distance(to: MKMapPoint(next.center)) }

    static var categories: [MKPointOfInterestCategory] {
        var types: [MKPointOfInterestCategory] = [.museum, .beach, .park, .marina, .theater, .aquarium, .nationalPark, .zoo]
        if #available(macOS 15, *) { types += [.landmark, .castle, .fortress, .nationalMonument] }
        return types
    }

    private static func tokens(_ text: String) -> Set<String> {
        let folded = text.folding(options: [.diacriticInsensitive, .caseInsensitive, .widthInsensitive],
                                  locale: Locale(identifier: "en_US_POSIX"))
        let words = folded.components(separatedBy: .alphanumerics.inverted)
        return Set(words).subtracting(["", "le", "les", "la", "the", "du", "de", "des", "of", "and", "d", "l"])
    }

    private static let excluded = Set("plaque plaques commemorative salon spa beauty hair nail nails barber shop store boutique hotel hotels hostel resort residence guesthouse motel apartments suites villa inn restaurant cafe bistro bar parking garage bank pharmacy school agency office tours taxi".split(separator: " ").map(String.init))
    private static let scenic = Set("museum musee palazzo palace palais gallery gardens garden jardin parc park beach plage reserve cascade waterfall trail nature valley vallee reserve botanic botanical fort fortress lighthouse temple cathedral basilica church mosque tower castle chateau bridge pont marina promenade bay cove aquarium zoo monument market theatre theater square plaza piazza".split(separator: " ").map(String.init))

    private func match(_ title: String?) -> Int {
        // Apple can return a nearby shop even for a category-filtered or
        // precisely named search. Validate both category and name ourselves.
        if let category = item.pointOfInterestCategory, !Self.categories.contains(category) { return 0 }
        let words = Self.tokens(name)
        guard !words.isEmpty, words.isDisjoint(with: Self.excluded) else { return 0 }
        let landmark = item.pointOfInterestCategory != nil || !words.isDisjoint(with: Self.scenic)
        guard let title else { return landmark ? 1 : 0 }
        let wanted = Self.tokens(title)
        if words == wanted { return 3 }
        let distinctive = wanted.subtracting(Self.scenic)
        guard landmark, !distinctive.isEmpty, distinctive.isSubset(of: words),
              words.subtracting(wanted).subtracting(Self.scenic).count <= 1 else { return 0 }
        return wanted.isSubset(of: words) ? 2 : 1
    }

    static func queries(for city: CityViewpoint) -> [String] {
        if !city.sights.isEmpty { return city.sights }
        if tokens(city.name).contains("paris"), (48.80...48.91).contains(city.center.latitude),
           (2.25...2.43).contains(city.center.longitude) { return ["Musée du Louvre", "Jardin des Tuileries"] }
        return []
    }

    /// Keep the itinerary order for confirmed matches. Select a walkable
    /// nearby alternative when a named sight is missing or on another island.
    static func nearby(_ items: [MKMapItem], around hub: WalkStop,
                       leads: [(String, [MKMapItem])]) -> (places: [WalkStop], missing: [String]) {
        var stops = [WalkStop](), missing = [String]()
        func eligible(_ stop: WalkStop, within radius: Double) -> Bool {
            CLLocationCoordinate2DIsValid(stop.center) && hub.distance(to: stop) <= radius &&
            !stops.contains(where: { $0.name == stop.name || $0.distance(to: stop) < 55 })
        }
        for (title, matches) in leads.prefix(2) {
            let candidates = matches.compactMap(WalkStop.init).filter { eligible($0, within: 6_000) && $0.match(title) > 0 }
            if let best = candidates.max(by: { $0.match(title) < $1.match(title) }) { stops.append(best) }
            else { missing.append(title) }
        }
        let namedCount = stops.count
        for stop in items.compactMap(WalkStop.init) where eligible(stop, within: 3_500) && stop.match(nil) > 0 {
            stops.append(stop)
            if stops.count == 24 { break }
        }
        if namedCount < 2, stops.count > 1 {
            var best = Double.infinity, pair = (0, 1)
            for i in 0..<(namedCount == 1 ? 1 : stops.count - 1) {
                for j in (i + 1)..<stops.count {
                    let distance = stops[i].distance(to: stops[j])
                    let score = abs(distance - 900) + ((400...2_000).contains(distance) ? 0 : 3_000) + Double(i + j) * 12
                    if score < best { best = score; pair = (i, j) }
                }
            }
            stops.swapAt(0, pair.0)
            stops.swapAt(1, pair.1)
        }
        stops = Array(stops.prefix(14))
        if !stops.contains(where: { $0.name == hub.name || hub.distance(to: $0) < 55 }) { stops.append(hub) }
        return (stops, missing)
    }
}

/// Keep the reticle from blocking the map's own drag and click actions.
private final class WalkReticle: NSImageView {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
}

/// Controls live outside the map, including in the narrower window layout.
@MainActor
final class FlyoverWindow: NSWindow, NSWindowDelegate, MKMapViewDelegate {
    private let city: CityViewpoint
    private let map = MKMapView(frame: .zero)
    private let caption = NSTextField(labelWithString: "")
    private let play = NSButton()
    private lazy var style = NSSegmentedControl(labels: ["Satellite", "Map"], trackingMode: .selectOne,
                                                target: self, action: #selector(switchMap))
    private var wantsMotion = !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    private var loaded = false
    private var orbit: CityOrbit?
    private var ticker: CADisplayLink?
    private var elapsed: TimeInterval = 0
    private var lastFrame: TimeInterval?
    private var loadTimeout: Task<Void, Never>?
    private lazy var mode = NSSegmentedControl(labels: ["Orbit", "Walk"], trackingMode: .selectOne,
                                               target: self, action: #selector(switchMode))
    private let walkPanel = NSView()
    private let from = NSPopUpButton(frame: .zero, pullsDown: false)
    private let to = NSPopUpButton(frame: .zero, pullsDown: false)
    private let progress = NSSlider()
    private let instruction = NSTextField(wrappingLabelWithString: "")
    private let distance = NSTextField(labelWithString: "")
    private let previous = NSButton()
    private let next = NSButton()
    private let look = NSButton()
    private let street = NSButton()
    private let focus = WalkReticle()
    private let gold = NSColor(srgbRed: 0.98, green: 0.82, blue: 0.57, alpha: 1)
    private var walkHeight: NSLayoutConstraint?
    private var missingSights = [String]()
    private var places = [WalkStop]()
    private var active = [WalkStop]()
    private var path: WalkPath?
    private var displayedStep = -1
    private var searches = [Int: MKLocalSearch]()
    private var results = [Int: [MKMapItem]]()
    private var directions: MKDirections?
    private var scene: MKLookAroundSceneRequest?
    private var sceneView: MKLookAroundViewController?
    private var searchTimeout: Task<Void, Never>?
    private var sceneTimeout: Task<Void, Never>?
    private var walking: Bool { mode.selectedSegment == 1 }
    private var reduceMotion: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }
    private var waiting: Bool { !searches.isEmpty || directions != nil }
    var finished: (() -> Void)?

    init(city: CityViewpoint, screen: NSScreen?) {
        self.city = city
        let size = screen?.visibleFrame.size ?? NSSize(width: 1100, height: 760)
        super.init(contentRect: NSRect(x: 0, y: 0, width: min(1140, size.width * 0.84),
                                      height: min(780, size.height * 0.82)),
                   styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                   backing: .buffered, defer: false)
        delegate = self
        isReleasedWhenClosed = false
        appearance = NSAppearance(named: .darkAqua)
        minSize = NSSize(width: 780, height: 520)
        title = city.name + " — Trips"
        titleVisibility = .hidden
        titlebarAppearsTransparent = true
        backgroundColor = NSColor(srgbRed: 0.047, green: 0.058, blue: 0.082, alpha: 1)
        collectionBehavior.insert(.fullScreenAuxiliary)
        center()
        buildView()
        map.showsUserLocation = false
        map.showsUserTrackingButton = false
        map.showsPitchControl = true
        map.showsCompass = true
        map.showsZoomControls = true
        map.delegate = self
        NSWorkspace.shared.notificationCenter.addObserver(
            self, selector: #selector(motionSettingChanged),
            name: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: nil)
        switchMap()
        switchMode()
    }

    private func buildView() {
        guard let root = contentView else { return }
        let title = NSTextField(labelWithString: city.name)
        title.font = .systemFont(ofSize: 21, weight: .semibold)
        let subtitle = NSTextField(labelWithString: city.subtitle)
        subtitle.font = .systemFont(ofSize: 12, weight: .medium)
        subtitle.textColor = NSColor(srgbRed: 0.95, green: 0.81, blue: 0.60, alpha: 1)
        for label in [title, subtitle, caption] {
            label.lineBreakMode = .byTruncatingTail
            label.maximumNumberOfLines = 1
            label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
            label.toolTip = label.stringValue
        }
        mode.selectedSegment = city.walk ? 1 : 0
        mode.setAccessibilityLabel("City experience")
        mode.segmentStyle = .rounded
        style.selectedSegment = 0
        style.setAccessibilityLabel("Map style")
        style.segmentStyle = .rounded
        play.target = self
        play.action = #selector(toggle)
        play.bezelStyle = .rounded
        play.imagePosition = .imageLeading
        let reset = NSButton(image: NSImage(systemSymbolName: "scope", accessibilityDescription: "Recenter")!,
                             target: self, action: #selector(self.reset))
        reset.bezelStyle = .rounded
        reset.toolTip = "Return to " + city.name
        let controls = NSStackView(views: [mode, style, play, reset])
        controls.spacing = 10
        controls.alignment = .centerY
        caption.textColor = .secondaryLabelColor
        caption.font = .systemFont(ofSize: 12)
        let done = NSButton(title: "Done", target: self, action: #selector(performClose(_:)))
        done.bezelStyle = .rounded
        done.keyEquivalent = "\u{1b}"
        configureWalkPanel()
        focus.image = NSImage(systemSymbolName: "scope", accessibilityDescription: nil)
        focus.contentTintColor = .white
        focus.wantsLayer = true
        focus.layer?.shadowOpacity = 1
        focus.layer?.shadowRadius = 2
        focus.layer?.shadowOffset = .zero
        focus.isHidden = true
        walkHeight = walkPanel.heightAnchor.constraint(equalToConstant: 0)
        walkHeight?.isActive = true
        for view in [title, subtitle, controls, map, walkPanel, focus, caption, done] {
            view.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(view)
        }
        NSLayoutConstraint.activate([
            title.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 88),
            title.topAnchor.constraint(equalTo: root.topAnchor, constant: 13),
            title.trailingAnchor.constraint(lessThanOrEqualTo: controls.leadingAnchor, constant: -14),
            subtitle.leadingAnchor.constraint(equalTo: title.leadingAnchor),
            subtitle.topAnchor.constraint(equalTo: title.bottomAnchor, constant: 2),
            subtitle.trailingAnchor.constraint(lessThanOrEqualTo: controls.leadingAnchor, constant: -14),
            controls.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -20),
            controls.centerYAnchor.constraint(equalTo: root.topAnchor, constant: 36),
            play.widthAnchor.constraint(equalToConstant: 108),
            map.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            map.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            map.topAnchor.constraint(equalTo: root.topAnchor, constant: 72),
            map.bottomAnchor.constraint(equalTo: walkPanel.topAnchor),
            walkPanel.bottomAnchor.constraint(equalTo: root.bottomAnchor, constant: -40),
            walkPanel.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            walkPanel.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            focus.centerXAnchor.constraint(equalTo: map.centerXAnchor),
            focus.centerYAnchor.constraint(equalTo: map.centerYAnchor),
            focus.widthAnchor.constraint(equalToConstant: 22),
            focus.heightAnchor.constraint(equalToConstant: 22),
            caption.centerYAnchor.constraint(equalTo: root.bottomAnchor, constant: -20),
            caption.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 18),
            caption.trailingAnchor.constraint(lessThanOrEqualTo: done.leadingAnchor, constant: -14),
            done.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -18),
            done.centerYAnchor.constraint(equalTo: caption.centerYAnchor)
        ])
        root.layoutSubtreeIfNeeded()
    }

    @objc private func switchMap() {
        closeScene()
        loaded = false
        syncMotion()
        updateHint("Loading Apple Maps…")
        let pose = map.camera
        if style.selectedSegment == 0 {
            map.preferredConfiguration = MKImageryMapConfiguration(elevationStyle: .realistic)
        } else {
            map.preferredConfiguration = MKStandardMapConfiguration(elevationStyle: .realistic)
        }
        if orbit != nil || (walking && !active.isEmpty) { map.setCamera(pose, animated: false) }
        loadTimeout?.cancel()
        loadTimeout = Task { [weak self] in
            try? await Task.sleep(for: .seconds(12))
            guard !Task.isCancelled, let self, !loaded else { return }
            updateHint("Still loading. Switch map style or check your connection.")
        }
    }

    private func updateHint(_ hint: String) {
        caption.stringValue = hint
        caption.toolTip = hint
    }

    @objc private func switchMode() {
        cancelRoutes()
        closeScene()
        clearRoute()
        stopTicker()
        walkPanel.isHidden = !walking
        walkHeight?.constant = walking ? 128 : 0
        contentView?.layoutSubtreeIfNeeded()
        wantsMotion = !reduceMotion
        if walking {
            orbit = nil
            map.setCamera(MKMapCamera(lookingAtCenter: city.center, fromDistance: 1_600,
                                      pitch: 55, heading: 325), animated: !reduceMotion && isVisible)
            findPlaces()
        } else {
            reset()
            if loaded { updateHint(mapHint) }
        }
    }

    @objc private func reset() {
        closeScene()
        if walking {
            pause()
            if path != nil { seek(0) }
            else { visit(0) }
            return
        }
        let wide = wantsMotion && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        let pose = MKMapCamera(lookingAtCenter: city.center, fromDistance: wide ? 6_000 : 3_240,
                               pitch: wide ? 43 : 55, heading: 326)
        orbit = CityOrbit(start: pose, descend: wide)
        elapsed = 0
        lastFrame = nil
        map.setCamera(pose, animated: false)
        syncMotion()
    }

    @objc private func toggle() {
        if walking {
            guard !waiting else { return }
            if path == nil {
                if active.count == 2 { requestRoute() } else { findPlaces() }
                return
            }
            if progress.doubleValue >= progress.maxValue { seek(0) }
        } else if !wantsMotion {
            orbit = CityOrbit(start: map.camera, descend: false)
            elapsed = 0
        }
        wantsMotion.toggle()
        syncMotion()
    }

    @objc private func motionSettingChanged() {
        if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { pause() }
    }

    private func pause() {
        guard wantsMotion else { return }
        wantsMotion = false
        syncMotion()
    }

    private func syncMotion() {
        let canPlay = !walking || path != nil
        let playing = canPlay && wantsMotion
        play.isEnabled = !waiting && sceneView == nil && scene == nil
        play.title = playing ? "Pause" : canPlay ? (walking ? "Preview" : "Orbit") : (waiting ? "Loading" : "Retry")
        let symbol = playing ? "pause.fill" : canPlay ? "play.fill" : "arrow.clockwise"
        play.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
        play.toolTip = !canPlay ? "Retry with Apple Maps" :
            walking ? "Preview the walking route at accelerated speed" : "Pause or resume the orbit"
        focus.isHidden = !walking || sceneView != nil || waiting
        street.isEnabled = !waiting && sceneView == nil
        guard playing, loaded, isKeyWindow, occlusionState.contains(.visible), !isMiniaturized else {
            stopTicker()
            return
        }
        guard ticker == nil else { return }
        let link = map.displayLink(target: self, selector: #selector(frame(_:)))
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 24, maximum: 60, preferred: 30)
        ticker = link
        link.add(to: .main, forMode: .common)
    }

    private func stopTicker() {
        ticker?.invalidate()
        ticker = nil
        lastFrame = nil
    }

    @objc private func frame(_ link: CADisplayLink) {
        guard link === ticker else { return }
        let delta = max(0, min(link.timestamp - (lastFrame ?? link.timestamp), 0.1))
        lastFrame = link.timestamp
        if walking, let path {
            let speed = max(4, min(21, path.length / 65))
            let position = min(path.length, progress.doubleValue + speed * delta)
            seek(position, delta: delta)
            if position >= path.length { pause() }
        } else if let orbit {
            elapsed += delta
            map.setCamera(orbit.frame(at: elapsed), animated: false)
        }
    }

    override func sendEvent(_ event: NSEvent) {
        // Allow MapKit gestures to take over immediately without observing input
        // elsewhere in the application or interfering with toolbar clicks.
        switch event.type {
        case .leftMouseDown, .rightMouseDown, .otherMouseDown, .scrollWheel, .magnify, .rotate, .beginGesture:
            if map.frame.contains(event.locationInWindow) { pause() }
        case .keyDown:
            if event.keyCode == 53 {
                if sceneView != nil || scene != nil { closeScene() } else { performClose(nil) }
                return
            }
            if [123, 124, 125, 126, 24, 27].contains(event.keyCode) { pause() }
        default: break
        }
        super.sendEvent(event)
    }

    func mapViewDidFinishRenderingMap(_ mapView: MKMapView, fullyRendered: Bool) {
        guard fullyRendered, !loaded else { return }
        loaded = true
        loadTimeout?.cancel()
        if sceneView == nil { updateHint(mapHint) }
        syncMotion()
    }

    func mapViewDidFailLoadingMap(_ mapView: MKMapView, withError error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled else { return }
        loaded = false
        loadTimeout?.cancel()
        updateHint("Map unavailable. Switch map style or check your connection.")
        syncMotion()
    }

    func windowDidBecomeKey(_ notification: Notification) { syncMotion() }
    func windowDidResignKey(_ notification: Notification) { stopTicker() }
    func windowDidChangeOcclusionState(_ notification: Notification) { syncMotion() }
    func windowDidMiniaturize(_ notification: Notification) { stopTicker() }
    func windowDidDeminiaturize(_ notification: Notification) { syncMotion() }

    func windowWillClose(_ notification: Notification) {
        loaded = false
        stopTicker()
        cancelRoutes()
        closeScene()
        loadTimeout?.cancel()
        NSWorkspace.shared.notificationCenter.removeObserver(self)
        map.delegate = nil
        delegate = nil
        finished?()
        finished = nil
    }
}

private extension FlyoverWindow {
    var mapHint: String {
        if !walking { return "Drag to explore  ·  Scroll to zoom  ·  3D detail varies by location" }
        if !missingSights.isEmpty {
            let names = missingSights.joined(separator: ", ")
            return "No nearby match for " + names + ". Choose other stops or use the map center."
        }
        if path == nil { return "Choose nearby places or drag to a location and select Use map center." }
        return "Accelerated preview  ·  Drag to pause or choose Look Around at any point."
    }

    func configureWalkPanel() {
        walkPanel.wantsLayer = true
        walkPanel.layer?.backgroundColor = NSColor(srgbRed: 0.08, green: 0.095, blue: 0.12, alpha: 1).cgColor
        let arrow = NSImageView()
        arrow.image = NSImage(systemSymbolName: "arrow.right", accessibilityDescription: "to")
        arrow.contentTintColor = gold
        for picker in [from, to] {
            picker.target = self
            picker.action = #selector(pick(_:))
            picker.setAccessibilityLabel(picker === from ? "Walk from" : "Walk to")
            picker.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
            picker.cell?.lineBreakMode = .byTruncatingTail
        }
        distance.font = .monospacedDigitSystemFont(ofSize: 13, weight: .semibold)
        distance.textColor = gold
        distance.alignment = .right
        distance.lineBreakMode = .byTruncatingTail
        for button in [previous, next] {
            let back = button === previous
            button.bezelStyle = .rounded
            button.image = NSImage(systemSymbolName: back ? "backward.end.fill" : "forward.end.fill",
                                   accessibilityDescription: back ? "Previous step" : "Next step")
            button.target = self
            button.action = #selector(jump(_:))
        }
        instruction.font = .systemFont(ofSize: 16, weight: .medium)
        instruction.textColor = .white
        instruction.maximumNumberOfLines = 2
        instruction.lineBreakMode = .byWordWrapping
        instruction.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        progress.isVertical = false
        progress.isContinuous = true
        progress.target = self
        progress.action = #selector(scrub)
        progress.trackFillColor = gold
        progress.setAccessibilityLabel("Distance along the walk in meters")
        for button in [look, street] {
            let isLook = button === look
            button.title = isLook ? "Look Around" : "Street View ↗"
            button.toolTip = isLook ? "Explore street-level imagery in Apple Maps" :
                "Open the nearest available Google Street View panorama in your browser"
            button.imagePosition = .imageLeading
            button.image = NSImage(systemSymbolName: isLook ? "binoculars" : "globe", accessibilityDescription: nil)
            button.bezelStyle = .rounded
            button.target = self
            button.action = isLook ? #selector(lookAround) : #selector(streetView)
        }
        for view in [from, arrow, to, distance, previous, next, instruction, progress, look, street] {
            view.translatesAutoresizingMaskIntoConstraints = false
            walkPanel.addSubview(view)
        }
        NSLayoutConstraint.activate([
            from.leadingAnchor.constraint(equalTo: walkPanel.leadingAnchor, constant: 18),
            from.centerYAnchor.constraint(equalTo: walkPanel.topAnchor, constant: 26),
            from.widthAnchor.constraint(equalTo: to.widthAnchor),
            arrow.leadingAnchor.constraint(equalTo: from.trailingAnchor, constant: 10),
            arrow.centerYAnchor.constraint(equalTo: from.centerYAnchor),
            arrow.widthAnchor.constraint(equalToConstant: 20),
            to.leadingAnchor.constraint(equalTo: arrow.trailingAnchor, constant: 10),
            to.centerYAnchor.constraint(equalTo: from.centerYAnchor),
            distance.leadingAnchor.constraint(equalTo: to.trailingAnchor, constant: 16),
            distance.trailingAnchor.constraint(equalTo: walkPanel.trailingAnchor, constant: -20),
            distance.widthAnchor.constraint(equalToConstant: 196),
            distance.centerYAnchor.constraint(equalTo: from.centerYAnchor),
            previous.leadingAnchor.constraint(equalTo: from.leadingAnchor),
            previous.centerYAnchor.constraint(equalTo: walkPanel.topAnchor, constant: 72),
            next.leadingAnchor.constraint(equalTo: previous.trailingAnchor, constant: 3),
            next.centerYAnchor.constraint(equalTo: previous.centerYAnchor),
            instruction.leadingAnchor.constraint(equalTo: next.trailingAnchor, constant: 12),
            instruction.centerYAnchor.constraint(equalTo: previous.centerYAnchor),
            instruction.trailingAnchor.constraint(equalTo: look.leadingAnchor, constant: -10),
            instruction.heightAnchor.constraint(lessThanOrEqualToConstant: 46),
            look.centerYAnchor.constraint(equalTo: previous.centerYAnchor),
            look.trailingAnchor.constraint(equalTo: street.leadingAnchor, constant: -6),
            street.centerYAnchor.constraint(equalTo: previous.centerYAnchor),
            street.trailingAnchor.constraint(equalTo: distance.trailingAnchor),
            progress.leadingAnchor.constraint(equalTo: from.leadingAnchor),
            progress.trailingAnchor.constraint(equalTo: distance.trailingAnchor),
            progress.centerYAnchor.constraint(equalTo: walkPanel.topAnchor, constant: 111)
        ])
    }

    func show(_ message: String) {
        instruction.stringValue = message
        instruction.toolTip = message
    }

    func clearRoute() {
        path = nil
        displayedStep = -1
        previous.isEnabled = false
        next.isEnabled = false
        progress.isEnabled = false
        progress.doubleValue = 0
        distance.stringValue = ""
        distance.toolTip = nil
        map.removeOverlays(map.overlays)
        map.removeAnnotations(map.annotations.filter { $0 is MKPointAnnotation })
    }

    func cancelRoutes() {
        let oldSearches = searches, oldDirections = directions
        searches.removeAll()
        directions = nil
        for search in oldSearches.values { search.cancel() }
        oldDirections?.cancel()
        searchTimeout?.cancel()
    }

    func limitWait() {
        searchTimeout?.cancel()
        searchTimeout = Task { [weak self] in
            try? await Task.sleep(for: .seconds(14))
            guard !Task.isCancelled, let self, waiting else { return }
            let resolvingSights = !searches.isEmpty
            cancelRoutes()
            if resolvingSights { choosePlaces() } else { showPlaces() }
        }
    }

    func findPlaces() {
        cancelRoutes()
        clearRoute()
        places = [WalkStop(name: city.name, center: city.center)]
        active = places
        menus()
        from.isEnabled = false
        to.isEnabled = false
        look.isEnabled = false
        show(city.sights.isEmpty ? "Finding nearby sights…" : "Locating your sights on Apple Maps…")
        missingSights = []
        let request = MKLocalPointsOfInterestRequest(center: city.center, radius: 3_500)
        request.pointOfInterestFilter = MKPointOfInterestFilter(including: WalkStop.categories)
        results.removeAll()
        searches[0] = MKLocalSearch(request: request)
        let region = MKCoordinateRegion(center: city.center, latitudinalMeters: 12_000, longitudinalMeters: 12_000)
        for (index, title) in WalkStop.queries(for: city).enumerated() {
            let match = MKLocalSearch.Request(naturalLanguageQuery: title, region: region)
            match.resultTypes = [.pointOfInterest, .address]
            if #available(macOS 15, *) {
                match.resultTypes.insert(.physicalFeature)
                match.regionPriority = .required
            }
            searches[index + 1] = MKLocalSearch(request: match)
        }
        limitWait()
        syncMotion()
        // Independent requests return in any order. Index zero supplies nearby
        // alternatives. The next two preserve the itinerary's order.
        for (index, local) in searches {
            local.start { [weak self, weak local] response, _ in
                guard let self, let local, local === self.searches[index] else { return }
                self.results[index] = response?.mapItems ?? []
                self.searches.removeValue(forKey: index)
                if self.searches.isEmpty { self.choosePlaces() }
            }
        }
    }

    func choosePlaces() {
        searchTimeout?.cancel()
        let leads = WalkStop.queries(for: city).enumerated().map { ($0.element, results[$0.offset + 1] ?? []) }
        let selection = WalkStop.nearby(results[0] ?? [], around: places[0], leads: leads)
        places = selection.places
        missingSights = city.sights.isEmpty ? [] : selection.missing
        if loaded { updateHint(mapHint) }
        results.removeAll()
        active = Array(places.prefix(2))
        requestRoute()
    }

    func menus() {
        for (index, picker) in [from, to].enumerated() {
            picker.removeAllItems()
            picker.autoenablesItems = false
            for stop in places { picker.addItem(withTitle: stop.name) }
            if index < active.count, let chosen = places.firstIndex(where: { $0.item === active[index].item }) {
                picker.selectItem(at: chosen)
                picker.toolTip = active[index].name
            } else {
                picker.toolTip = "Choose a destination"
                picker.menu?.addItem(NSMenuItem(title: "Choose a destination", action: nil, keyEquivalent: ""))
                picker.selectItem(at: places.count)
                picker.selectedItem?.isEnabled = false
            }
            picker.menu?.addItem(.separator())
            picker.menu?.addItem(NSMenuItem(title: "Use map center", action: nil, keyEquivalent: ""))
            picker.isEnabled = true
        }
    }

    @objc func pick(_ sender: NSPopUpButton) {
        let index = sender === from ? 0 : 1, chosen = sender.indexOfSelectedItem
        guard chosen >= 0, !active.isEmpty else { return }
        missingSights = []
        pause()
        closeScene()
        let choice: WalkStop
        if chosen < places.count {
            choice = places[chosen]
        } else {
            let center = map.centerCoordinate
            guard CLLocationCoordinate2DIsValid(center), abs(center.latitude) < 85 else { menus(); return }
            let name = String(format: "Pin  %.5f, %.5f", center.latitude, center.longitude)
            choice = places.first(where: { $0.name == name }) ?? WalkStop(name: name, center: center)
            if !places.contains(where: { $0.item === choice.item }) {
                places.append(choice)
                if places.count > 20, let old = places.firstIndex(where: { p in
                    p.name.hasPrefix("Pin  ") && !active.contains(where: { $0.item === p.item })
                }) { places.remove(at: old) }
            }
        }
        if active.count == 2 && choice.item === active[1 - index].item {
            active.swapAt(0, 1)
        } else if index == active.count {
            active.append(choice)
        } else {
            active[index] = choice
        }
        requestRoute()
    }

    func requestRoute() {
        cancelRoutes()
        clearRoute()
        menus()
        look.isEnabled = false
        for (index, place) in active.enumerated() {
            let marker = MKPointAnnotation()
            marker.coordinate = place.center
            marker.title = place.name
            marker.subtitle = index == 0 ? "Start" : "Finish"
            map.addAnnotation(marker)
        }
        guard active.count == 2 else { showPlaces(); return }
        let separation = active[0].distance(to: active[1])
        guard (30...12_000).contains(separation) else {
            showPlaces()
            show("Pick places between 30 m and 12 km apart.")
            return
        }
        map.showAnnotations(map.annotations.filter { $0 is MKPointAnnotation }, animated: !reduceMotion)
        show("Looking for a walking route…")
        let request = MKDirections.Request()
        request.source = active[0].item
        request.destination = active[1].item
        request.transportType = .walking
        let service = MKDirections(request: request)
        directions = service
        limitWait()
        syncMotion()
        Task { [weak self] in
            guard service === self?.directions else { return }
            let response = try? await service.calculate()
            guard let self, service === self.directions else { return }
            self.directions = nil
            self.searchTimeout?.cancel()
            guard let route = response?.routes.first(where: { $0.transportType == .walking }),
                  let path = WalkPath(line: route.polyline, steps: route.steps.map { ($0.distance, $0.instructions) },
                                      destination: self.active[1].name) else {
                self.showPlaces()
                return
            }
            self.startPreview(path, route: route)
        }
    }

    func showPlaces() {
        menus()
        wantsMotion = false
        look.isEnabled = true
        if active.count == 2 {
            show("Walking route unavailable. Use the arrows to visit each sight.")
            visit(0)
        } else {
            show("Drag the map, then choose Use map center for your next stop.")
        }
        if loaded { updateHint(mapHint) }
        syncMotion()
    }

    func visit(_ index: Int) {
        guard active.indices.contains(index) else { return }
        let point = active[index]
        map.setCamera(MKMapCamera(lookingAtCenter: point.center, fromDistance: 340,
                                  pitch: 58, heading: 326), animated: !reduceMotion)
        previous.isEnabled = index > 0
        next.isEnabled = index + 1 < active.count
        if active.count == 2 { distance.stringValue = "Sight \(index + 1) of 2" }
    }

    func startPreview(_ preview: WalkPath, route: MKRoute) {
        path = preview
        look.isEnabled = true
        map.addOverlay(route.polyline, level: .aboveRoads)
        progress.maxValue = preview.length
        progress.isEnabled = true
        let duration = route.expectedTravelTime
        let durationText = (0...86400).contains(duration) ? "  ·  \(max(1, Int((duration / 60).rounded()))) min" : ""
        distance.stringValue = MKDistanceFormatter().string(fromDistance: route.distance) + durationText
        distance.toolTip = route.advisoryNotices.joined(separator: "\n")
        updateHint(mapHint)
        seek(0)
        syncMotion()
    }
}

extension FlyoverWindow {
    func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
        guard let line = overlay as? MKPolyline else { return MKOverlayRenderer(overlay: overlay) }
        let renderer = MKGradientPolylineRenderer(polyline: line)
        renderer.setColors([gold, .systemMint], locations: [0, 1])
        renderer.lineWidth = 7
        renderer.lineCap = .round
        renderer.lineJoin = .round
        return renderer
    }

    func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
        guard let stop = annotation as? MKPointAnnotation else { return nil }
        let marker = MKMarkerAnnotationView(annotation: stop, reuseIdentifier: nil)
        marker.markerTintColor = stop.subtitle == "Start" ? gold : .systemMint
        marker.glyphTintColor = .black
        marker.glyphText = stop.subtitle == "Start" ? "A" : "B"
        marker.canShowCallout = true
        return marker
    }
}

private extension FlyoverWindow {
    func seek(_ meters: Double, delta: TimeInterval? = nil) {
        guard let path else { return }
        progress.doubleValue = meters
        let step = path.cueIndex(at: meters)
        if step != displayedStep {
            displayedStep = step
            show("\(step + 1) / \(path.cues.count)   ·   " + path.cues[step].text)
            previous.isEnabled = step > 0
            next.isEnabled = step < path.cues.count - 1
        }
        let camera = path.camera(at: meters, previous: delta == nil ? nil : map.camera.heading, delta: delta ?? 0)
        map.setCamera(camera, animated: false)
    }

    @objc func scrub() {
        pause()
        closeScene()
        seek(progress.doubleValue)
    }

    @objc func jump(_ sender: NSButton) {
        pause()
        closeScene()
        let forward = sender === next
        if let path {
            let index = displayedStep + (forward ? 1 : -1)
            if path.cues.indices.contains(index) { seek(path.cues[index].distance) }
        } else { visit(forward ? 1 : 0) }
    }
}

private extension FlyoverWindow {
    func closeScene() {
        let pending = scene
        scene = nil
        pending?.cancel()
        sceneTimeout?.cancel()
        sceneView?.view.removeFromSuperview()
        sceneView = nil
        look.title = "Look Around"
        style.isEnabled = true
        if loaded { updateHint(mapHint) }
        syncMotion()
    }

    func noScene() {
        closeScene()
        updateHint("No Look Around imagery here. Try a nearby street or Google Street View ↗.")
    }

    @objc func lookAround() {
        pause()
        if scene != nil || sceneView != nil { closeScene(); return }
        guard !waiting else { return }
        let request = MKLookAroundSceneRequest(coordinate: map.centerCoordinate)
        scene = request
        look.title = "Cancel"
        updateHint("Checking street imagery…")
        syncMotion()
        sceneTimeout = Task { [weak self] in
            try? await Task.sleep(for: .seconds(12))
            guard !Task.isCancelled, let self, scene != nil else { return }
            noScene()
        }
        request.getSceneWithCompletionHandler { [weak self, weak request] result, _ in
            guard let self, let request, request === self.scene else { return }
            self.sceneTimeout?.cancel()
            self.scene = nil
            guard let result, let root = self.contentView else { self.noScene(); return }
            let controller = MKLookAroundViewController(scene: result)
            controller.isNavigationEnabled = true
            controller.showsRoadLabels = true
            self.sceneView = controller
            self.focus.isHidden = true
            let view = controller.view
            view.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(view)
            NSLayoutConstraint.activate([
                view.leadingAnchor.constraint(equalTo: self.map.leadingAnchor),
                view.trailingAnchor.constraint(equalTo: self.map.trailingAnchor),
                view.topAnchor.constraint(equalTo: self.map.topAnchor),
                view.bottomAnchor.constraint(equalTo: self.map.bottomAnchor)
            ])
            self.style.isEnabled = false
            self.look.title = "Back to map"
            self.updateHint("Apple Look Around  ·  Open the panorama to explore the street.")
            self.syncMotion()
        }
    }

    @objc func streetView() {
        pause()
        closeScene()
        guard let url = WalkPath.streetView(at: map.centerCoordinate), NSWorkspace.shared.open(url) else {
            updateHint("Couldn’t open Google Street View. Check your default browser.")
            return
        }
    }
}
