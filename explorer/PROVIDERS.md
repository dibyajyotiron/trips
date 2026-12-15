# Flight and hotel prices in Trips

Trips ships **without supplier credentials**. ChatGPT can research public prices and suggest booking links. A separate supplier connection lets Trips check offers for your exact dates and party. An unconnected supplier contributes no live quotes.

## Connect a supplier

- **Wego** — Open **Price connections → Sign in with Wego**. Complete the sign-in on Wego’s site and return to the original Trips window within ten minutes. No manual API key is required. **Disconnect Wego** clears this interactive session.
- **Other partners on Mac** — Open **Trips → Travel Partners…** and enter credentials issued for an approved integration. The app saves enabled settings in your macOS login Keychain and restarts the local service. This ends active sign-in sessions. To remove a partner’s stored settings, disable it and save again.
- **Running from source** — Supply the variables below to the local server through a secret manager. Restart the process after changes. Keep keys out of shell history, source files, screenshots and issue reports. Avoid logging outgoing requests because SerpApi puts its key in the request URL.

The Mac app passes saved settings to its local service through a private pipe at startup. The service uses them in memory. A partner may retain searches under its own privacy policy. Opening a supplier link also shares its search parameters with your browser and the site.

## How the comparison works

1. The server validates the dates, adults, currency and destination before sending anything to a supplier. Discovery prices up to eight accepted results, two destinations concurrently. Selecting a country uses the same checks. A manual request prices a single destination.
2. Each connected supplier receives only the fields it needs for that exact trip. Google, Skyscanner and Wego use the selected India or UAE booking market. Flights use economy cabin. The requested display currency is independent of the market. No ChatGPT cookies, passport, residence, notes, preferences or provider secrets are sent to another supplier.
3. The server returns up to 50 flight offers and three stays per supplier. The same flight can appear with multiple sellers. Complete fares take priority. Within that group Trips keeps the cheapest offer from each named seller before filling remaining space with other fares. The list is a snapshot of the results returned to Trips. Other options can appear on the provider’s site.
4. An outbound-only choice, an unsettled search or a flight missing schedule details is marked `partial`. A pre-tax hotel offer is marked `subtotal`. Neither is used as a confirmed total. ChatGPT can supply a separate estimate when no complete quote matches. Check room details, taxes, baggage and the checkout price directly before booking.
5. If the return departs from a different airport, Trips skips supplier calls that would price a round trip through the wrong airport. For multiple bases, use the links for each stay. A single hotel for all nights would misstate the cost.

Flight times use the local time at each airport. Fares cover the selected party and currency. Trips never multiplies a group fare by the number of adults.

**Search links** open a new search. Providers can reset the dates, occupancy or currency during a redirect. For Wego, Trips prefers the dated URL issued by the API. Without that link it opens the Wego flight form, where you may need to enter dates again. **Booking links** lead to a particular offer and may expire. Trips only uses a booking link when a supplier supplied it for that fare on an approved HTTPS domain. Trips makes no reservations.

## Coverage and optional server configuration

Access and fees vary by provider. The Mac app handles credential storage for the fields in **Travel Partners**. The environment names below are for developers running from source.

| Provider | Environment | Coverage and limitations |
| --- | --- | --- |
| Google via SerpApi | `SERPAPI_KEY` | The first round-trip search shows outbound options and a search price. Pick a return on Google Flights to confirm the itinerary and total. Hotel searches cover one room with a reported tax-inclusive price. SerpApi is an independent service. |
| Skyscanner | `SKYSCANNER_API_KEY` and optionally `SKYSCANNER_HOTEL_IDS` | Live flight pricing for a single booking covering both legs. Stays require the approved API and a map of gateway codes to Skyscanner place entity IDs. Hotel totals are held out as subtotals because tax inclusion varies by market. |
| Wego | **Sign in with Wego** or optionally `WEGO_ACCESS_TOKEN` | Trips reads one page of up to 50 flight results. It checks up to three itineraries for detailed offers and pairs each seller with its own fare. Other itineraries appear as previews. Check payment fees before booking. Hotel prices use the full stay total plus additional per-night taxes reported by Wego. |
| Agoda | `AGODA_SITE_ID`, `AGODA_API_KEY`, `AGODA_API_URL`, `AGODA_CITY_IDS` | Affiliate Lite requires the exact HTTPS endpoint assigned by Agoda on its affiliate API host. Never use the legacy HTTP endpoint. Only one-room stays with matching booking links qualify. The advertised daily rate times the number of nights is a **pre-tax subtotal**. |

Trips uses Wego’s public OAuth client with PKCE, a proof tied to this sign-in, and a loopback callback. Only the initiating session can claim the connection. Its access token stays in local server memory until expiry, disconnect or server shutdown, with a maximum lifetime of eight hours. Trips discards identity and refresh tokens. A separately configured server-wide `WEGO_ACCESS_TOKEN` remains available until removed from server configuration.

The two ID maps are JSON objects. A key is a three-letter destination gateway airport code. Its value is the corresponding supplier-specific numeric city or place ID, as an integer or digit string. Use a city ID only for a gateway that reliably maps to that destination. Missing mappings skip the affected hotel provider.

`GET /api/providers` lists enabled capabilities without secrets. A configured flag indicates settings are present. Only a successful search verifies access.

## Usage and testing

Trips has no local daily or per-minute search quota. ChatGPT and each supplier enforce their own limits. Supplier checks stop after 15 seconds per destination and reject more than nine adults or four rooms. Research assumes two adults per room and rounds up. Missing configuration means zero supplier requests.

For each destination a single comparison can send up to two requests to SerpApi, six to Skyscanner, twelve to Wego and one to Agoda. This includes limited polling, Wego’s optional search link and three fare detail requests. Eight destinations with every connection could make 168 HTTP requests. These are separate from ChatGPT searches. HTTP 429 pauses further requests to that supplier for the affected connection until the supplied retry time, or one minute by default.

Run `node --test explorer/providers.test.mjs explorer/pricing.test.mjs explorer/wego.test.mjs` from the project folder. These tests use simulated supplier responses and require no real account.

## Provider references

- [SerpApi Google Flights](https://serpapi.com/google-flights-api) and [Google Hotels](https://serpapi.com/google-hotels-api)
- [Skyscanner Live Prices](https://developers.skyscanner.net/docs/flights-live-prices/quick-start), [price units](https://developers.skyscanner.net/docs/getting-started/enums), [Stays](https://developers.skyscanner.net/docs/hotels-live-prices/overview) and [tax display policies](https://developers.skyscanner.net/docs/hotels-live-prices/prices-breakdown)
- [Wego OAuth](https://agents.wego.com/authentication/), [flight snapshots](https://agents.wego.com/api/flights/get-flight-search-results/), [fare details](https://agents.wego.com/api/flights/get-flight-trip/), [dated search links](https://agents.wego.com/api/flights/get-flight-search-link/), [hotels](https://agents.wego.com/api/hotels/get-hotel-search-results/) and [rate limits](https://agents.wego.com/api/rate-limits/)
- [Agoda Affiliate Lite API 2.0](https://partners.agoda.com/Content/Documents/AffiliateLiteApi/Affiliate_Lite_API_V2.0.pdf)
