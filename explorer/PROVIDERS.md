# Flight and hotel prices in Trips

Open **Flights** to check a one-way flight, a round trip or two flights between different cities. Choose airports, dates, 1–9 adults, currency and booking market. Trips searches economy fares and makes no reservations.

**Lowest** means the cheapest complete group fare Trips received for the dates checked. Coverage varies by market, provider access and inventory. No search guarantees every broker, every flight or the lowest price at checkout.

## Compare the same flight

Choose **Compare fares** for a single itinerary. Trips loads available results from each source independently. Open **2+ prices** to focus on competing offers. The summary above the list follows your airline, stop and seller filters. Each row shows the lowest offer from each site and uses any remaining space for additional sellers. Expand a row to see every offer received for that schedule.

Trips compares airport-local departure and arrival times, the airports and stops on each leg, and flight numbers when available. Without flight numbers it requires a matching airline and stopovers to match across sites. Ambiguous schedules stay separate. Confirm flight numbers, connections and ticket conditions with the seller.

| Source | Without a partner connection |
| --- | --- |
| **Wego** | The [public flight search](https://agents.wego.com/mcp/) supports one-way and round-trip fares, including date scans. For multiple adults, **≈** marks a group estimate calculated from the price per adult. Wego may still be gathering prices. |
| **Google Flights** | A single-date check reads the initial public results page. One-way group fares can be compared directly. Round-trip listings that only describe the outbound flight appear as previews. The public page is skipped during a date scan. Regional redirects, consent pages or changes to the page may leave no results. |
| **Skyscanner** | Open the regional search and choose **+ Add prices** in Trips. Paste a batch or type fares. Review dates and whether each amount is for the group or per person before adding. For automatic results, connect [Skyscanner Live Prices](https://developers.skyscanner.net/docs/getting-started/authentication). |
| **Research with ChatGPT** | This optional search uses your ChatGPT plan and shows cited references separately. General advertised prices never rank as complete fares. A search can return useful links without an exact price. |

Use **+ Add fares** for any site. Imported prices are labelled and stay in the current window. For two-leg multi-city searches, enter a combined itinerary or connect Skyscanner or SerpApi. Trips never adds two independent one-way prices to guess a through fare.

Choose **Scan** to compare flexible dates. Select a date in the grid and choose **Check sellers** for a more detailed check on that date. The site names open regional searches in your browser. Verify the dates, group and currency after redirects.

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

Trips ships without supplier credentials. In Flights, a configured partner replaces the public check for that source. The trip planner only calls connected partners for supplier prices.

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

**Check the date count before starting a scan.** A flexible search can include up to 31 dates per leg. Each valid date combination counts separately. A public Wego scan makes up to three requests per date option. A single detailed public check can use up to five requests, including a separate page for nonstop flights. Trips then checks up to two additional sellers automatically. Select a seller or choose **Check more sellers** to request the first page for each remaining seller, one at a time. You can stop the search and keep the prices already returned. Each seller or extra page costs one public request and can return up to 50 candidates. Public Wego searches expire after ten minutes. Run **Compare fares** again to refresh. Google Flights uses one public page request per supported detailed check.

The table shows maximum requests to **connected partners** per option, including polls and seller details. Actual usage can be lower.

| Action | SerpApi | Skyscanner | Wego | Agoda | Flight offers per source |
| --- | ---: | ---: | ---: | ---: | ---: |
| Scan one date option in a grid | 2 | 3 | 5 | 0 | 50 |
| Compare a single option or check sellers | 3 | 5 | 18 | 0 | 1,000 |
| Planner comparison for one destination, including hotels | 2 | 6 | 12 | 1 | 50 |

- **SerpApi** is a separate service with its own [pricing](https://serpapi.com/pricing) and [terms of service](https://serpapi.com/legal). Use credentials and results only as permitted by your agreement. Successful uncached searches can consume credits even when no usable fare appears. A one-way scan needs at most one search per date. A full one-way comparison uses up to two.
- **Wego** checks seller details on up to one itinerary per scan option, 12 per full comparison and three per planner destination. Multi-city flight searches make zero Wego API calls.
- **ChatGPT** flight research runs separately when requested. Trips groups up to 49 date options for the same route into one request. ChatGPT plan limits apply. This action consumes no supplier API credits.

For example, seven outbound dates and seven valid return dates give 49 combinations. Scanning all 49 can use up to **98 SerpApi searches** if connected. Checking sellers for one pair can add three. Choosing ChatGPT research for the same grid sends **one ChatGPT request**.

The planner checks up to eight destinations, two at a time, and shows up to three stays per supplier. It assumes two adults per room, rounded up, with at most four rooms. It skips a single hotel price for a trip with multiple bases and skips round-trip pricing if the return uses a different airport. Use **Multi-city** in Flights for those routes.

Connected supplier checks time out after 15 seconds per date option or destination. A public Wego check can take up to 65 seconds, including waiting for the search to finish. HTTP 429 pauses further requests to that supplier on the affected connection until the indicated retry time, or one minute by default. Stopping a scan prevents outstanding work from updating the grid. Requests already sent may count toward provider usage.

## Privacy

The flight finder shares the route, dates, trip type, number of adults, market and currency needed for each search. It excludes passport, residence, notes and personal context. Hotel checks may also send room counts, place names or coordinates. Suppliers and your browser may retain searches under their own policies.

On Mac, Trips passes partner settings to the local service through a private pipe. Wego sign-in uses OAuth with PKCE and a local callback tied to the initiating session. The access token stays in server memory until expiry, disconnect or shutdown, for up to eight hours. Trips discards identity and refresh tokens. A server-wide Wego token remains available until removed from configuration.

## Tests and provider references

Run `npm run build:explore` followed by `npm test` from the project folder. Tests simulate supplier responses and require no account.

- [SerpApi Google Flights](https://serpapi.com/google-flights-api), [booking options](https://serpapi.com/google-flights-booking-options) and [Google Hotels](https://serpapi.com/google-hotels-api)
- [Skyscanner Live Prices](https://developers.skyscanner.net/docs/flights-live-prices/overview), [markets](https://developers.skyscanner.net/docs/getting-started/localisation), [price units](https://developers.skyscanner.net/docs/getting-started/enums) and [hotel tax policies](https://developers.skyscanner.net/docs/hotels-live-prices/prices-breakdown)
- [Wego regional sites](https://www.wego.com/flights), [OAuth](https://agents.wego.com/authentication/), [flight searches](https://agents.wego.com/api/flights/create-flight-search/), [snapshots](https://agents.wego.com/api/flights/get-flight-search-results/), [fare details](https://agents.wego.com/api/flights/get-flight-trip/), [dated links](https://agents.wego.com/api/flights/get-flight-search-link/), [hotels](https://agents.wego.com/api/hotels/get-hotel-search-results/) and [rate limits](https://agents.wego.com/api/rate-limits/)
- [Agoda Affiliate Lite API 2.0](https://partners.agoda.com/Content/Documents/AffiliateLiteApi/Affiliate_Lite_API_V2.0.pdf)
