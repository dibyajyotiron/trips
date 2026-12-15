# Flight and hotel prices in Trips

Trips ships **without supplier credentials**. ChatGPT can research public prices and suggest booking links. A separate supplier connection lets Trips check offers for your exact dates and party. An unconnected supplier contributes no live quotes.

## Connect a supplier

- **Wego** — Open **Price connections → Sign in with Wego**. Complete the sign-in on Wego’s site and return to the original Trips window within ten minutes. No manual API key is required. **Disconnect Wego** clears this interactive session.
- **Other partners on Mac** — Open **Trips → Travel Partners…** and enter credentials issued for an approved integration. The app saves enabled settings in your macOS login Keychain and restarts the local service. This ends active sign-in sessions. To remove a partner’s stored settings, disable it and save again.
- **Running from source** — Supply the variables below to the local server through a secret manager. Restart the process after changes. Keep keys out of shell history, source files, screenshots and issue reports. Avoid logging outgoing requests because SerpApi puts its key in the request URL.

The Mac app passes saved settings to its local service through a private pipe at startup. The service uses them in memory. A partner may retain searches under its own privacy policy. Opening a supplier link also shares its search parameters with your browser and the site.

## How the comparison works

1. The server validates the dates, adults, currency and destination before sending anything to a supplier. Discovery prices up to five accepted results, two destinations concurrently. Selecting a country uses the same checks. A manual request prices a single destination.
2. Each connected supplier receives only the fields it needs for that exact trip. Google, Skyscanner and Wego use the selected India or UAE booking market. Flights use economy cabin. The requested display currency is independent of the market. No ChatGPT cookies, passport, residence, notes, preferences or provider secrets are sent to another supplier.
3. The server keeps up to three distinct offers per supplier and category, with a timestamp and a fee note. No currency conversion or substitution of one-way, per-person or single-night offers for a whole trip is performed. A missing price stays missing. This snapshot cannot guarantee the cheapest fare or a bookable rate.
4. A quote with `subtotal: true` is incomplete. Keep it out of final trip totals and comparisons with tax-inclusive prices. Estimates in the research response are separate. Check room details, taxes, baggage and the checkout price directly before booking.

Dates on the links open as search parameters or search text. A provider can reset the destination, dates, occupancy or currency during a redirect. In particular, the public Wego route page can require re-entering dates. The authorized Wego API supplies a dated search URL with flight results. The app does not scrape booking sites, follow provider redirects server-side or make reservations.

## Coverage and optional server configuration

Access and fees vary by provider. The Mac app handles credential storage for the fields in **Travel Partners**. The environment names below are for developers running from source.

| Provider | Environment | Coverage and limitations |
| --- | --- | --- |
| Google via SerpApi | `SERPAPI_KEY` | Round-trip search prices for outbound choices and one-room stays with a reported tax-inclusive total. Select and reconfirm a specific return on Google Flights. SerpApi is an independent service. |
| Skyscanner | `SKYSCANNER_API_KEY` and optionally `SKYSCANNER_HOTEL_IDS` | Live flight pricing for a single booking covering both legs. Stays require the approved API and a map of gateway codes to Skyscanner place entity IDs. Hotel totals are held out as subtotals because tax inclusion varies by market. |
| Wego | **Sign in with Wego** or optionally `WEGO_ACCESS_TOKEN` | Flight prices precede payment fees. Hotel prices use the full stay total plus additional per-night taxes reported by Wego. Coordinates enable a destination-area search. |
| Agoda | `AGODA_SITE_ID`, `AGODA_API_KEY`, `AGODA_API_URL`, `AGODA_CITY_IDS` | Affiliate Lite requires the exact HTTPS endpoint assigned by Agoda on its affiliate API host. Never use the legacy HTTP endpoint. Only one-room stays with matching booking links qualify. The advertised daily rate times the number of nights is a **pre-tax subtotal**. |

Trips uses Wego’s public OAuth client with PKCE, a proof tied to this sign-in, and a loopback callback. Only the initiating session can claim the connection. Its access token stays in local server memory until expiry, disconnect or server shutdown, with a maximum lifetime of eight hours. Trips discards identity and refresh tokens. A separately configured server-wide `WEGO_ACCESS_TOKEN` remains available until removed from server configuration.

The two ID maps are JSON objects. A key is a three-letter destination gateway airport code. Its value is the corresponding supplier-specific numeric city or place ID, as an integer or digit string. Use a city ID only for a gateway that reliably maps to that destination. Missing mappings skip the affected hotel provider.

`GET /api/providers` lists enabled capabilities without secrets. A configured flag indicates settings are present. Only a successful search verifies access.

## Usage and testing

Trips has no local daily or per-minute search quota. ChatGPT and each supplier enforce their own limits. Supplier checks stop after 15 seconds per destination and reject more than nine adults or four rooms. Research assumes two adults per room and rounds up. Missing configuration means zero supplier requests.

For each destination a single comparison can send up to two requests to SerpApi, six to Skyscanner, nine to Wego and one to Agoda. This includes limited polling and Wego’s optional handoff link. Five destinations with every connection could make 90 HTTP requests. These are separate from ChatGPT searches. HTTP 429 pauses further requests to that supplier for the affected connection until the supplied retry time, or one minute by default.

Run `node --test explorer/providers.test.mjs explorer/pricing.test.mjs explorer/wego.test.mjs` from the project folder. These tests use simulated supplier responses and require no real account.

## Provider references

- [SerpApi Google Flights](https://serpapi.com/google-flights-api) and [Google Hotels](https://serpapi.com/google-hotels-api)
- [Skyscanner Live Prices](https://developers.skyscanner.net/docs/flights-live-prices/quick-start), [price units](https://developers.skyscanner.net/docs/getting-started/enums), [Stays](https://developers.skyscanner.net/docs/hotels-live-prices/overview) and [tax display policies](https://developers.skyscanner.net/docs/hotels-live-prices/prices-breakdown)
- [Wego OAuth](https://agents.wego.com/authentication/), [flights](https://agents.wego.com/api/flights/get-flight-search-results/), [hotels](https://agents.wego.com/api/hotels/get-hotel-search-results/) and [rate limits](https://agents.wego.com/api/rate-limits/)
- [Agoda Affiliate Lite API 2.0](https://partners.agoda.com/Content/Documents/AffiliateLiteApi/Affiliate_Lite_API_V2.0.pdf)
