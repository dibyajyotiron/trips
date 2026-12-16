# Flight and hotel prices in Trips

Open **Flights** to check a one-way flight, a round trip or two flights between different cities. Choose airports, dates, 1–9 adults, currency and booking market. Trips searches economy fares and makes no reservations.

**Lowest** means the cheapest complete group fare Trips received for the dates checked. Coverage varies by market, provider access and inventory. No search guarantees every broker, every flight or the lowest price at checkout.

## Compare the same flight

Choose **Compare fares** for a single itinerary or **Scan** for flexible dates. Select a date to see its offers while other dates continue loading. Once the scan finishes, **Check sellers** runs a more detailed search for that date.

- **Direct flights only** selects nonstops. The **Stops** filter also offers **1 stop** and **2+ stops**. On a return or multi-city trip the highest stop count on either leg determines the group.
- **Duration & layovers** limits the journey time in each direction and the length of each connection. Connecting flights need known connection times to pass a layover filter. Nonstops remain eligible.
- **Departure & arrival** uses the local time at each airport. You can set the second leg separately. Airport, airline, seller, source, baggage and maximum group price filters narrow the results further. A bag filter requires a reported allowance.
- The date grid, lowest fare and site prices follow the active filters. **2+ prices** selects schedules with more than one offer. Sort the matching flights by **Cheapest**, **Fastest**, **Fewest stops** or **Departure**.

Expand a flight to see the itinerary and each seller’s price. Trips compares airport-local times, routes, stops and flight numbers when available. A schedule match without flight numbers requires matching airlines and stopovers. Ambiguous matches stay separate. Aircraft, flight numbers, connection times, terminals and baggage appear where the provider supplies enough detail. Bag allowances can differ by seller on the same flight. Check fees, self-transfers and the final price before paying.

**View fare** opens a supplier offer on an approved HTTPS domain. Offers can expire. A search link opens a fresh search. Verify dates, airports, currency and party size after a redirect.

## Price sources

| Source | Without a partner connection |
| --- | --- |
| **Wego** | The [public flight search](https://agents.wego.com/mcp/) supports one-way and round-trip fares, including date scans. For multiple adults, **≈** marks a group estimate based on the price per adult. More fares may arrive as the scan progresses. |
| **Google Flights** | A detailed check reads the first public results page. A flexible scan starts with the selected date or date pair. Selecting another date can trigger its own check. Trips does not load the public page for every cell automatically. One-way group fares can be compared directly. A link to a particular flight can show a seller or price that does not appear in the first public results. Outbound-only return prices are previews. Redirects, consent pages and changes to the page can leave no usable prices. |
| **Skyscanner** | **Open search** takes you to the regional site. In-app prices require approved [Skyscanner Live Prices access](https://developers.skyscanner.net/docs/getting-started/authentication). |
| **Research with ChatGPT** | This optional research uses your plan for the exact airports selected. It shows cited references separately. General advertised prices never rank as complete fares. |

The grid ranks complete group offers. If a date has none, a qualifying cited price can appear as **Web** when filters are clear. A dash means no matching total is available for that cell. Some cells may still be queued. For multi-city comparisons, connect Skyscanner or SerpApi for complete two-leg fares. Trips never adds two separate one-way prices to estimate a through ticket.

## Nearby airports

For one-way and return flights, choose **Add nearby airports** separately under **From** and **To**. Multi-city searches always use the selected airports.

- Trips looks up Google Flights’ published airport group for each selected city. If a guide is unavailable or omits the airport, Trips can use a dated copy of that city’s list from 16 December 2026. Without a matching group it keeps the selected airport alone. The results show the candidate airports. Expand the list to check each Wego route and open a Google Flights search for that exact pair. A dash means Trips has no price matching the current filters for that route.
- Public Google Flights can check an airport group together. Public Wego accepts a single airport pair per search, so Trips queues the other pairs separately. Searches use up to five airports per side including the original. Checking both boxes can increase the work to 25 airport pairs per date combination. A timeout on one pair leaves the rest in the queue. A provider rate limit still pauses the search. If you request nonstops, Trips checks alternatives with known direct service first. Some pairs may have no service or no available prices.
- A regional Skyscanner link requests nearby airports on the selected sides. The site controls which it includes. The [Skyscanner Live Prices API](https://developers.skyscanner.net/docs/flights-live-prices/overview) supports nearby departures only. Connected Wego and SerpApi checks use the original airports.
- Flight cards show the actual airports. Compare transfer costs and time before choosing an alternate. A nearby airport can be in another country, with different entry requirements.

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

Trips ships without supplier credentials. For exact airports in Flights, a configured partner replaces the public check for that source. Nearby searches can use both public results and connected partners. The trip planner only calls connected partners for supplier prices.

- **Wego** — Open **Price connections → Sign in with Wego**. Complete sign-in on Wego’s site and return to the original Trips window within ten minutes. **Disconnect Wego** clears the interactive session.
- **Other partners on Mac** — Open **Trips → Travel Partners…** and enter credentials issued for your integration. The app stores enabled settings in your macOS login Keychain. Saving restarts the local service and ends active sign-in sessions. Disable a partner and save to remove its stored settings.
- **Running from source** — Provide the environment variables below through a secret manager, then restart the process. Keep keys out of shell history, source files, screenshots and issue reports. Avoid logging outbound URLs because SerpApi includes its key in the query string.

| Provider | Server configuration | Coverage |
| --- | --- | --- |
| Google results via SerpApi | `SERPAPI_KEY` | One-way, round trip and two-leg multi-city. A full check looks up sellers for the cheapest eligible selection and verifies the itinerary. Separate-ticket offers are excluded. Hotel results require one room and a reported tax-inclusive stay total. |
| Skyscanner | `SKYSCANNER_API_KEY` and optionally `SKYSCANNER_HOTEL_IDS` | All three trip types for up to eight adults. Trips keeps single-booking fares covering the requested legs. The browser opens separate searches for a multi-city route. Hotel pricing requires approved access and city IDs. Tax inclusion varies, so Trips labels hotel prices as subtotals. |
| Wego | Sign in with Wego or set `WEGO_ACCESS_TOKEN` | One-way and round trip. Trips reads up to 50 schedules ordered by price and requests seller details for the cheapest eligible trips. Other schedules appear as previews. Enter multi-city routes on Wego’s site. Hotel prices include reported extra nightly taxes. |
| Agoda | `AGODA_SITE_ID`, `AGODA_API_KEY`, `AGODA_API_URL`, `AGODA_CITY_IDS` | Use the HTTPS Affiliate Lite endpoint assigned by Agoda. Only one-room stays with matching booking links qualify. The nightly rate times the number of nights is a pre-tax subtotal. |

The hotel ID maps are JSON objects keyed by three-letter airport codes. Values are numeric city or place IDs for that provider. Omit ambiguous mappings. Trips skips the affected hotel search if a mapping is missing. `GET /api/providers` lists configured capabilities without exposing secrets. A successful search verifies access.

## Request counts and charges

**Check the date count before starting a scan.** A flexible search can include up to 31 dates per leg. Each valid date combination counts separately. A public Wego scan makes up to three requests per airport pair for each date option. If the initial list is incomplete or fills a page, Trips can use a remaining request to check nonstops. A detailed public Wego check can use up to five requests per airport pair, including a separate page for nonstop flights. When there are no other airport pairs to check, Trips can also check up to two more sellers automatically. Select a seller or choose **Check more sellers** to request the first page for each remaining seller, one at a time. You can stop the search and keep the prices already returned. Each seller or extra page costs one public request and can return up to 50 candidates. Public Wego searches expire after ten minutes. Run **Compare fares** again to refresh. Google Flights uses one public results page per supported detailed check or newly selected date during a scan. Nearby searches can also request city guides.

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

The flight finder shares the route, dates, trip type, number of adults, market and currency needed for each search. Nearby searches may also send a city name to Google Flights for the airport guide and the resulting airport pairs to flight sites. Trips excludes passport, residence, notes and personal context from flight searches. Hotel checks may also send room counts, place names or coordinates. Suppliers and your browser may retain searches under their own policies.

On Mac, Trips passes partner settings to the local service through a private pipe. Wego sign-in uses OAuth with PKCE and a local callback tied to the initiating session. The access token stays in server memory until expiry, disconnect or shutdown, for up to eight hours. Trips discards identity and refresh tokens. A server-wide Wego token remains available until removed from configuration.

## Tests and provider references

Run `npm run build:explore` followed by `npm test` from the project folder. Tests simulate supplier responses and require no account.

- [SerpApi Google Flights](https://serpapi.com/google-flights-api), [booking options](https://serpapi.com/google-flights-booking-options) and [Google Hotels](https://serpapi.com/google-hotels-api)
- [Skyscanner Live Prices](https://developers.skyscanner.net/docs/flights-live-prices/overview), [markets](https://developers.skyscanner.net/docs/getting-started/localisation), [price units](https://developers.skyscanner.net/docs/getting-started/enums) and [hotel tax policies](https://developers.skyscanner.net/docs/hotels-live-prices/prices-breakdown)
- [Wego regional sites](https://www.wego.com/flights), [OAuth](https://agents.wego.com/authentication/), [flight searches](https://agents.wego.com/api/flights/create-flight-search/), [snapshots](https://agents.wego.com/api/flights/get-flight-search-results/), [fare details](https://agents.wego.com/api/flights/get-flight-trip/), [dated links](https://agents.wego.com/api/flights/get-flight-search-link/), [hotels](https://agents.wego.com/api/hotels/get-hotel-search-results/) and [rate limits](https://agents.wego.com/api/rate-limits/)
- [Agoda Affiliate Lite API 2.0](https://partners.agoda.com/Content/Documents/AffiliateLiteApi/Affiliate_Lite_API_V2.0.pdf)
