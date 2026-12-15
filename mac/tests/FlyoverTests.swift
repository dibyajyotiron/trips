import Foundation
import MapKit

// Exercise the presentation boundary and camera math without a window,
// Apple Maps tile fetches, a browser process or location access.
@main
struct FlyoverTests {
    static func main() {
        let input: [String: Any] = ["name": "  São Paulo  ", "country": "Brazil", "lat": -23.55, "lng": -46.63]
        let city = CityViewpoint(input)!
        precondition(!city.walk)
        var walk = input
        walk["mode"] = "walk"
        precondition(CityViewpoint(walk)?.walk == true)
        walk["sights"] = ["São Bento", "Paulista Avenue"]
        precondition(CityViewpoint(walk)?.sights == ["São Bento", "Paulista Avenue"])
        walk["sights"] = ["https://example.com", "test@example.com"]
        precondition(CityViewpoint(walk)?.sights.isEmpty == true)
        walk["sights"] = ["One", "Two", "Three"]
        precondition(CityViewpoint(walk) == nil)
        walk["sights"] = ["One"]
        walk["route"] = "https://example.com"
        precondition(CityViewpoint(walk) == nil)
        precondition(city.name == "São Paulo" && city.country == "Brazil")
        precondition(city.center.latitude == -23.55 && city.center.longitude == -46.63)
        for (field, value): (String, Any) in [
            ("name", ""), ("name", "A\nB"), ("name", "x\u{202e}y"),
            ("country", "https://example.com"), ("name", String(repeating: "a", count: 97)),
            ("lat", true), ("lat", 86), ("lng", -181), ("lng", "0"),
            ("lat", Double.nan), ("lng", Double.infinity),
            ("sights", ["Some sight"]), ("mode", false), ("mode", "street"), ("mode", "Walk"),
            ("url", "https://example.com"), ("file", "/tmp/input")
        ] {
            var invalid = input
            invalid[field] = value
            precondition(CityViewpoint(invalid) == nil)
        }
        precondition(CityViewpoint([:]) == nil)
        precondition(CityViewpoint(["name": "北京", "country": "China", "lat": 40, "lng": 116]) != nil)
        let camera = MKMapCamera(lookingAtCenter: city.center, fromDistance: 6_000, pitch: 43, heading: 326)
        let descent = CityOrbit(start: camera, descend: true)
        let half = descent.frame(at: 3.5)
        let full = descent.frame(at: 7)
        precondition(abs(half.centerCoordinateDistance - 4_620) < 1)
        precondition(abs(full.centerCoordinateDistance - 3_240) < 1)
        precondition(abs(full.pitch - 55) < 0.01)
        precondition(abs(descent.frame(at: 20).heading - 14) < 0.01)
        let fromGesture = CityOrbit(start: half, descend: false).frame(at: 40)
        precondition(abs(fromGesture.centerCoordinateDistance - half.centerCoordinateDistance) < 1)
        precondition(abs(fromGesture.pitch - half.pitch) < 0.01)
        precondition(abs(fromGesture.centerCoordinate.latitude - city.center.latitude) < 0.0001)
        testPath()
        testWalkStops()
        print("Passed city input, orbital camera, landmark selection, walking route and Street View URL checks.")
    }

    private static func testWalkStops() {
        func stop(_ name: String, _ lng: Double) -> WalkStop {
            WalkStop(name: name, center: .init(latitude: 0, longitude: lng))
        }
        let hub = stop("Center", 0)
        let near = stop("Museum", 0.005).item
        let other = stop("Beach", 0.009).item
        let duplicate = stop("Also beach", 0.00901).item
        let distant = stop("Same name elsewhere", 0.6).item
        let food = stop("Market", 0.013).item
        let fallback = WalkStop.nearby([near, other, duplicate, food], around: hub, leads: [("Beach", [distant])]).places
        precondition(fallback.map(\.name) == ["Museum", "Market", "Beach", "Center"])
        let first = WalkStop.nearby([food, near], around: hub, leads: [("Beach", [distant, other]), ("Museum", [near])]).places
        precondition(first.map(\.name) == ["Beach", "Museum", "Market", "Center"])
        let empty = WalkStop.nearby([], around: hub, leads: []).places
        precondition(empty.count == 1 && empty.first?.name == "Center")
        let salon = stop("Salon Vallee de Mai", 0.008).item
        let look = stop("The Lux Look", 0.001).item
        let hotel = stop("Hôtel de la Mer", 0.01).item
        let plaque = stop("Plaque du Louvre", 0.003).item
        let categorized = stop("Vallée de Mai", 0.002).item
        categorized.pointOfInterestCategory = .hotel
        let bad = WalkStop.nearby([salon, look, hotel, plaque, categorized], around: hub,
                                  leads: [("Vallée de Mai", [salon, categorized, look]), ("Beach", [look])])
        precondition(bad.places.count == 1 && bad.missing == ["Vallée de Mai", "Beach"])
        let real = stop("Vallee de Mai Nature Reserve", 0.011).item
        let good = WalkStop.nearby([near], around: hub, leads: [("Vallée de Mai", [salon, real])])
        precondition(good.missing.isEmpty && good.places.first?.item === real)
        let closePark = stop("Lakeside Park", 0.0059).item
        let spread = WalkStop.nearby([near, closePark, food], around: hub, leads: []).places
        precondition(spread[0].distance(to: spread[1]) > 400)
        let paris = CityViewpoint(["name":"Paris", "country":"France", "lat":48.857, "lng":2.352])!
        precondition(WalkStop.queries(for: paris) == ["Musée du Louvre", "Jardin des Tuileries"])
        let louvre = stop("Louvre Museum", 0.002).item
        let garden = stop("Tuileries Garden", 0.01).item
        let pair = WalkStop.nearby([plaque, hotel, closePark], around: hub,
                       leads: [("Musée du Louvre", [plaque, louvre]), ("Jardin des Tuileries", [garden])])
        precondition(pair.places[0].item === louvre && pair.places[1].item === garden)
    }

    private static func testPath() {
        func makeLine(_ values: [(Double, Double)]) -> MKPolyline {
            let points = values.map { CLLocationCoordinate2D(latitude: $0.0, longitude: $0.1) }
            return MKPolyline(coordinates: points, count: points.count)
        }
        let line = makeLine([(0, 0), (0, 0), (0, 0.001), (-0.001, 0.001)])
        let path = WalkPath(line: line,
                            steps: [(0, "Start"), (100, "Head east"), (100, "Turn right"), (0, "End")],
                            destination: "Harbour")!
        precondition((220...224).contains(path.length))
        precondition(path.cues.count == 3)
        precondition(path.cues[0].text == "Head east")
        precondition(path.cueIndex(at: path.length * 0.495) == 0)
        precondition(path.cueIndex(at: path.length * 0.50) == 1)
        precondition(path.cueIndex(at: path.length) == 2)
        precondition(path.cues[2].text == "Arrive at Harbour")
        let start = path.camera(at: -40)
        let halfLength = path.camera(at: path.length / 2)
        let end = path.camera(at: path.length + 55)
        precondition(start.centerCoordinate.latitude == 0 && start.centerCoordinate.longitude == 0)
        precondition(abs(halfLength.centerCoordinate.longitude - 0.001) < 0.00001)
        precondition(abs(halfLength.centerCoordinate.latitude) < 0.00001)
        precondition(abs(end.centerCoordinate.latitude + 0.001) < 0.00001)
        precondition(abs(end.centerCoordinate.longitude - 0.001) < 0.00001)
        precondition(abs(start.heading - 90) < 0.01)
        precondition((90...180).contains(halfLength.heading))
        precondition(abs(end.heading - 180) < 0.01)
        let corner = path.camera(at: path.length, previous: 90, delta: 0.02)
        precondition(corner.heading > 90 && corner.heading <= 91.01)
        let wrap = path.camera(at: 0, previous: 359.5, delta: 0.02)
        precondition(wrap.heading < 1)
        precondition(WalkPath(line: makeLine([(0,0), (0,0)]), steps: [], destination: "") == nil)
        precondition(WalkPath(line: makeLine([(0,0), (50,50)]), steps: [], destination: "") == nil)
        let ocean = WalkPath(line: makeLine([(0, 179.999), (0, -179.999)]),
                             steps: [], destination: "East")!
        precondition((220...224).contains(ocean.length))
        precondition(ocean.cues.count == 2)
        precondition(abs(ocean.camera(at: 0).heading - 90) < 0.1)
        precondition(abs(ocean.camera(at: ocean.length / 2).centerCoordinate.longitude) > 179.99)
        let url = WalkPath.streetView(at: end.centerCoordinate)
        precondition(url?.absoluteString == "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=-0.001000%2C0.001000")
        precondition(WalkPath.streetView(at: .init(latitude: 95, longitude: 58)) == nil)
    }
}
