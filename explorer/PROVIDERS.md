# Flight and hotel prices in Trips

Open **Flights** to check a one-way flight, a round trip or two flights between different cities. Choose airports, dates, 1–9 adults, currency and booking market. Trips searches economy fares and makes no reservations.

**Lowest** means the cheapest complete group fare Trips received for the dates checked. Coverage varies by market, provider access and inventory. No search guarantees every broker, every flight or the lowest price at checkout.

## Three ways to check prices

| Choose | What happens |
| --- | --- |
| **Compare fares** or **Scan … date options** | Trips asks connected flight suppliers for prices. Select a date in the grid and choose **Check sellers** for a fresh, more detailed comparison. Flight searches skip hotel suppliers. |
| **Research with ChatGPT** | Sign in with ChatGPT and allow plan usage. This optional search checks public pages and shows cited web references separately. A search can return useful links without an exact price. |
| **Google Flights**, **Skyscanner** or **Wego** | Open a regional search in your browser. No supplier connection is needed. Check airports, dates, currency and travellers after redirects. |

The grid uses complete supplier fares first. If no complete fare is available for a date, a qualifying public price can appear with a **Web** label. Incomplete schedules, unsettled results and outbound-only previews of longer journeys stay out of the comparison. **No quote** means Trips has no qualifying total for that date.

A fare covers the whole group in the selected currency. Times are local to each airport. Check bags, payment fees, self-transfers and the final price with the seller. **View fare** opens a specific supplier offer on an approved HTTPS domain and can expire. **Search** opens a fresh search.

## Booking market

**Auto** follows the first departure airport. Choose another country in **Booking market** to keep that market when changing airports. Select **Auto** to follow the airport again. Passport, residence and display currency are independent of this setting.

| Departure | Default market | Google Flights region | Skyscanner | Wego |
| --- | --- | --- | --- | --- |
| Kolkata (CCU) | India | IN | skyscanner.co.in | wego.co.in |
| Dubai (DXB) or Abu Dhabi (AUH) | United Arab Emirates | AE | skyscanner.ae | wego.ae |
| London Heathrow (LHR) | United Kingdom | GB | skyscanner.net (UK) | wegotravel.co.uk |
| Kuala Lumpur (KUL) | Malaysia | MY | skyscanner.com.my | wego.com.my |

Trips maps 488 airports to countries and offers 250 country and territory choices. [The market directory](markets.mjs) lists regional domains for 51 Skyscanner and 74 Wego markets. Where a dedicated site is missing, Trips uses skyscanner.net or wego.com with the market setting. Google Flights uses the region parameter on google.com. A provider can redirect or decline an unsupported market or currency.

## Connect a supplier

Trips ships without supplier credentials. Each disconnected supplier makes zero API requests.

- **Wego** — Open **Price connections → Sign in with Wego**. Complete sign-in on Wego’s site and return to the original Trips window within ten minutes. **Disconnect Wego** clears the interactive session.
- **Other partners on Mac** — Open **Trips → Travel Partners…** and enter credentials issued for your integration. The app stores enabled settings in your macOS login Keychain. Saving restarts the local service and ends active sign-in sessions. Disable a partner and save to remove its stored settings.
- **Running from source** — Provide the environment variables below through a secret manager, then restart the process. Keep keys out of shell history, source files, screenshots and issue reports. Avoid logging outbound URLs because SerpApi includes its key in the query string.

| Provider | Server configuration | Coverage |
| --- | --- | --- |
| Google results via SerpApi | `SERPAPI_KEY` | One-way, round trip and two-leg multi-city. A full check looks up sellers for the cheapest eligible selection and verifies the itinerary. Separate-ticket offers are excluded. Hotel results require one room and a reported tax-inclusive stay total. |
| Skyscanner | `SKYSCANNER_API_KEY` and optionally `SKYSCANNER_HOTEL_IDS` | All three trip types. Trips keeps single-booking fares covering the requested legs. The browser opens separate searches for a multi-city route. Hotel pricing requires approved access and city IDs. Tax inclusion varies, so Trips labels hotel prices as subtotals. |
| Wego | Sign in with Wego or set `WEGO_ACCESS_TOKEN` | One-way and round trip. Trips reads up to 50 schedules ordered by price and requests seller details for the cheapest eligible trips. Other schedules appear as previews. Enter multi-city routes on Wego’s site. Hotel prices include reported extra nightly taxes. |
| Agoda | `AGODA_SITE_ID`, `AGODA_API_KEY`, `AGODA_API_URL`, `AGODA_CITY_IDS` | Use the HTTPS Affiliate Lite endpoint assigned by Agoda. Only one-room stays with matching booking links qualify. The nightly rate times the number of nights is a pre-tax subtotal. |

The hotel ID maps are JSON objects keyed by three-letter airport codes. Values are numeric city or place IDs for that provider. Omit ambiguous mappings. Trips skips the affected hotel search if a mapping is missing. `GET /api/providers` lists configured capabilities without exposing secrets. A successful search verifies access.

## Request counts and charges

**Check the date count before starting a scan.** A flexible search can include up to 31 dates per leg. Each valid date combination counts separately. The table shows maximum HTTP requests per option, including polls and seller details. Actual usage can be lower.

| Action | SerpApi | Skyscanner | Wego | Agoda | Flight offers per source |
| --- | ---: | ---: | ---: | ---: | ---: |
| Scan one date option in a grid | 2 | 3 | 5 | 0 | 50 |
| Compare a single option or check sellers | 3 | 5 | 18 | 0 | 150 |
| Planner comparison for one destination, including hotels | 2 | 6 | 12 | 1 | 50 |

- **SerpApi** is a separate service with its own [pricing](https://serpapi.com/pricing) and [terms of service](https://serpapi.com/legal). Use credentials and results only as permitted by your agreement. Successful uncached searches can consume credits even when no usable fare appears. A one-way scan needs at most one search per date. A full one-way comparison uses up to two.
- **Wego** checks seller details on up to one itinerary per scan option, 12 per full comparison and three per planner destination. Multi-city flight searches make zero Wego API calls.
- **ChatGPT** flight research runs separately when requested. Trips groups up to 49 date options for the same route into one request. ChatGPT plan limits apply. This action consumes no supplier API credits.

For example, seven outbound dates and seven valid return dates give 49 combinations. Scanning all 49 can use up to **98 SerpApi searches** if connected. Checking sellers for one pair can add three. Choosing ChatGPT research for the same grid sends **one ChatGPT request**.

The planner checks up to eight destinations, two at a time, and shows up to three stays per supplier. It assumes two adults per room, rounded up, with at most four rooms. It skips a single hotel price for a trip with multiple bases and skips round-trip pricing if the return uses a different airport. Use **Multi-city** in Flights for those routes.

Supplier checks time out after 15 seconds per date option or destination. HTTP 429 pauses further requests to that supplier on the affected connection until the indicated retry time, or one minute by default. Stopping a scan prevents outstanding work from updating the grid. Requests already sent may count toward provider usage.

## Privacy

The flight finder shares the route, dates, trip type, number of adults, market and currency needed for each search. It excludes passport, residence, notes and personal context. Hotel checks may also send room counts, place names or coordinates. Suppliers and your browser may retain searches under their own policies.

On Mac, Trips passes partner settings to the local service through a private pipe. Wego sign-in uses OAuth with PKCE and a local callback tied to the initiating session. The access token stays in server memory until expiry, disconnect or shutdown, for up to eight hours. Trips discards identity and refresh tokens. A server-wide Wego token remains available until removed from configuration.

## Tests and provider references

Run `node --test explorer/providers.test.mjs explorer/provider-links.test.mjs explorer/markets.test.mjs explorer/flight-research.test.mjs explorer/pricing.test.mjs explorer/wego.test.mjs` from the project folder. Tests simulate supplier responses and require no account.

- [SerpApi Google Flights](https://serpapi.com/google-flights-api), [booking options](https://serpapi.com/google-flights-booking-options) and [Google Hotels](https://serpapi.com/google-hotels-api)
- [Skyscanner Live Prices](https://developers.skyscanner.net/docs/flights-live-prices/overview), [markets](https://developers.skyscanner.net/docs/getting-started/localisation), [price units](https://developers.skyscanner.net/docs/getting-started/enums) and [hotel tax policies](https://developers.skyscanner.net/docs/hotels-live-prices/prices-breakdown)
- [Wego regional sites](https://www.wego.com/flights), [OAuth](https://agents.wego.com/authentication/), [flight searches](https://agents.wego.com/api/flights/create-flight-search/), [snapshots](https://agents.wego.com/api/flights/get-flight-search-results/), [fare details](https://agents.wego.com/api/flights/get-flight-trip/), [dated links](https://agents.wego.com/api/flights/get-flight-search-link/), [hotels](https://agents.wego.com/api/hotels/get-hotel-search-results/) and [rate limits](https://agents.wego.com/api/rate-limits/)
- [Agoda Affiliate Lite API 2.0](https://partners.agoda.com/Content/Documents/AffiliateLiteApi/Affiliate_Lite_API_V2.0.pdf)
