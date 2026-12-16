<p align="center">
  <img src="docs/images/destinations.jpg" alt="Trips compares Bangkok, Athens, Hanoi, Mahé, Tokyo and Paris on a globe, with routes from Dubai and estimated prices for two travellers." width="100%">
</p>

<h1 align="center">Trips for Mac</h1>

<p align="center">
  <strong>Pick a week. Spin the globe. See what the whole trip could cost.</strong><br>
  Compare destinations, check entry requirements and build a day-by-day itinerary with ChatGPT.
</p>

<p align="center">
  <a href="https://github.com/dibyajyotiron/trips/releases/latest"><img src="https://img.shields.io/github/v/release/dibyajyotiron/trips?style=flat-square&amp;color=25675c&amp;label=Release" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/macOS-14%2B-1e2630?style=flat-square" alt="macOS 14 and later">
  <img src="https://img.shields.io/badge/Mac-Apple%20silicon-1e2630?style=flat-square" alt="Apple silicon">
  <img src="https://img.shields.io/badge/Updates-Ed25519%20signed-25675c?style=flat-square" alt="Updates signed with Ed25519">
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#plan-a-trip">Plan a trip</a> ·
  <a href="#find-cheaper-flights">Flights</a> ·
  <a href="#understand-the-price">Prices</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#build-from-source">Build</a>
</p>

The screenshots show the real planner with fictional traveller details, airlines, sellers, itineraries and sample prices. No live booking or personal account was used.

## Install

**[Download Trips 2.6.1 for Mac](https://github.com/dibyajyotiron/trips/releases/download/v2.6.1/Trips-2.6.1.dmg)** · [All releases](https://github.com/dibyajyotiron/trips/releases) · Apple silicon · macOS Sonoma 14 or later

1. Quit any older copy of Trips. Open the release’s **.dmg** and drag **Trips** to Applications. Open it from there.
2. Go straight to **Flights** without signing in. For trip planning, choose **Sign in with ChatGPT**, review the request in your browser, then return to Trips. Research requires an eligible account with plan access enabled. No OpenAI API key is needed.
3. Click the **download arrow** at the bottom left to check for an update and download it when available. Trips checks signatures and asks before installation and restart. In versions 2.3.0 to 2.3.2, use **Trips → Check for Updates…** to get this version. Save your work before restarting.

**Upgrading from 2.2 or earlier?** Install 2.3.0 or newer once. Older builds have no updater. Keep the same macOS account and allow Trips to access its Keychain item so it can migrate your saved data.

This independent build is ad hoc signed and has no Apple notarization. macOS may block first launch. The update signing key authenticates Trips releases separately from Apple’s Developer ID. If your Mac requires notarization, build from the reviewed source or wait for a notarized release. Keep Gatekeeper enabled.

<details>
<summary>Install with signature verification in Terminal</summary>

With Apple Command Line Tools installed, download and review [the installer](scripts/install.sh). It verifies the signed release checksums, app identity and bundle signature before installing to <code>~/Applications</code>. It runs without administrator privileges and refuses to replace an existing copy.

```sh
curl -fsSLo install-trips.sh https://raw.githubusercontent.com/dibyajyotiron/trips/main/scripts/install.sh
less install-trips.sh
/bin/sh install-trips.sh
```

Review the [security notes](SECURITY.md) for the update public key and trust assumptions.

</details>

## Plan a trip

Imagine you have a week off in February. Two of you want street food, old neighbourhoods and a day by the water. You can leave three days early or late. Which destination fits a combined $3,600 budget?

![Trips search form with a flexible week from Dubai, a group budget and preferences](docs/images/plan.jpg)

1. Set **Flying from**, travellers and the **group budget**. Pick exact dates or a flexible travel window and length of stay.
2. Under **Visa & preferences**, choose your passport and residence countries separately. Add interests, pace and weather. Enter country names only. Leave passport numbers out.
3. Choose **Review AI brief** to see the request, then **Find destinations**. Trips considers your departure airport, travel dates, budget and interests. Trips asks for six well-supported choices. **New countries** adds alternatives to your shortlist without removing the places you already liked.
4. Already curious about a place? Select a country on the globe. **Auto-research map picks** can run searches as you browse. Turn it off to choose when to use your plan.
5. Bookmark interesting options. Use **Compare** to check trips side by side with the same origin, party, currency, booking market and entry profile.

### Keep exploring while Trips works

Open **Saved** while a plan is running. Return to **Explore** to pick up where you left off. Open **Search history** with the clock icon to switch between plans or choose **New search**. Closing the panel keeps your searches running. **Cancel** stops only the search beside it. History lasts for the current session. Bookmark any trips you want to keep before reloading, signing out or restarting Trips for an update.

### Planning a month away?

For stays of 14 nights or more, **Route style** lets you move roughly once a week, travel more slowly or choose one base. Unless you choose one base, **Multi-stop first** brings routes with several overnight stops to the top when available. Choose **Best match** to return to the original ranking. Trips can plan several stays with check-in dates, transfers and a different airport for the flight home. When Trips can locate each stop, the globe shows a button with the number of stays. For the Vietnam example below, choose **View 3 stays** and step through the route. The lines show the sequence of places. Use the transport links for actual connections.

## Find cheaper flights

Open **Flights** to compare economy fares without creating a trip. From a trip’s Costs tab, **Explore flexible dates** opens the same search with its airports and dates filled in.

![A sample seven-by-seven date grid for two adults. The lowest fictional return price is highlighted in mint.](docs/images/flight-matrix.jpg)

1. Choose **One way**, **Round trip** or **Multi-city**. Pick your airports by city or code. The booking market follows the first departure airport unless you choose another country. You can set the currency independently.
2. On a one-way or round-trip search, tick **Add nearby airports** under **From**, **To** or both. For example, if you can land at either London Heathrow or Gatwick, select Heathrow and tick the box under **To**. Expand the airport list under the provider prices to see which routes Wego has checked. Each row opens that exact airport pair in Google Flights. Allow for the cost of getting into town.
3. Pick **Exact**, **Around**, **Between** or **After**. Choosing **Around** and **± 3 days** in both directions gives up to 49 date pairs. Past dates drop out.
4. Select **Compare fares** for one itinerary or **Scan** for flexible dates. Click a date in the grid to see its flights. Trips can check Google Flights for that date as the Wego scan continues. Choose **Check sellers** after a scan for a deeper look.
5. Tick **Direct flights only** before searching to request nonstops from Google Flights. Changing it after a search filters prices already loaded. Use the filters to limit stops, connection airports, layover length, departure and arrival times, airlines, baggage or the group price. Choose **Cheapest**, **Fastest**, **Fewest stops** or **Departure** to order the results.
6. Open **Flight details** or expand the price comparison to see each leg and the sellers for that schedule. Check the airports, local times, aircraft and bag allowances where available. **≈** marks a group estimate calculated from the per-adult price.

Public Wego and Google Flights searches work without signing in. Skyscanner opens the regional search unless you have approved partner access for in-app pricing. Availability varies by route. See [what each site returns](explorer/PROVIDERS.md) for nearby airport coverage, partner fees and multi-city searches.

**Research with ChatGPT** is optional. It checks the exact airports in batches of up to 49 date combinations. General advertised prices stay separate from the lowest fare.

Scans keep running while you visit **Explore** or **Saved**. Return to **Flights** to see recent scans or stop one. Closing the app, reloading or signing out ends the session.

## Understand the price

![Bangkok flight comparison with fictional airlines, local departure times and group prices](docs/images/costs.jpg)

Compare the airlines and sellers returned by connected suppliers. Filter the list, sort by total, journey time or stops, and choose **Use total** to apply a fare to your budget. **Clear total** restores the suggested price. Google Flights, Skyscanner and Wego also have direct search links.

The trip planner and each scan cell show up to 50 flight offers per connected source. A detailed search in Flights can show up to 1,000 distinct offers per connected source. Public Wego results load in pages of up to 50, and public Google Flights results cover the initial page only. Results depend on provider access and inventory. Outbound-only options, unfinished searches and incomplete fares appear separately and stay out of the group total.

Choose **Lowest trip total** on the shortlist to compare trips with every cost category filled in. Estimates count and incomplete budgets appear last.

A low airfare can hide a costly stay. **Costs** separates return flights, accommodation, airport transfers, local transport, visa fees and food. A multi-stop itinerary adds travel between cities and checks hotel dates for each stay. A partial total leaves out missing categories. Treat estimates as planning figures and recheck dates, taxes, baggage and cancellation rules with the seller.

![A fictional seven-night Bangkok budget for two people, with a $2,538 estimated total](docs/images/budget.jpg)

Use **Price connections** for Wego. Approved partner integrations for Google results via SerpApi, Skyscanner and Agoda are optional. See [price sources and coverage](explorer/PROVIDERS.md). Availability depends on the route, provider and your access. Trips does not book or charge for travel.

## Follow a route through Vietnam

![Vietnam itinerary with overnight stops in Hanoi, Huế and Hội An](docs/images/itinerary.jpg)

Open **Itinerary** for the daily plan. **Travel guide** covers places to visit and weather. On Mac, explore a city in 3D or look for a walk around a landmark. Apple Maps coverage varies by location.

Check **Entry** for your passport, residence and length of stay. Follow the government link and verify the rules for your exact dates before booking. Missing evidence stays unresolved.

## Privacy

- Trips encrypts saved profiles, bookmarks, recent recommendations and sign-in registrations on this Mac. macOS Keychain holds the encryption key and optional partner credentials.
- Drafts and sign-in tokens stay in memory. Quitting ends your Trips session. You can sign in again to access your account’s saved trips.
- Research sends your travel brief to OpenAI. **Personal context** is optional text you review yourself. Signing in does not import your ChatGPT conversations or memories.
- Flight sites and connected suppliers receive the route, dates, group size, market and currency when you run a fare search. Nearby searches can also request a Google Flights city guide and prices for other airport pairs. Image and map services receive requests when their content is displayed. ChatGPT and supplier limits apply. Trips adds no demo quota.

See [local data, upgrades and security reporting](SECURITY.md) for what encryption covers and what remains outside the app.

## Build from source

The Mac app embeds the planner, a loopback-only Node service and Sparkle. Use an Apple silicon Mac with macOS 14+, Apple Command Line Tools and Node.js 22.13 or newer.

```sh
git clone https://github.com/dibyajyotiron/trips.git
cd trips
npm --prefix explorer/ui ci --ignore-scripts
npm test
bash scripts/build-release.sh
node mac/tests/packaged-service.mjs ../work/mac/Trips.app
```

The build verifies pinned Node and Sparkle downloads, runs native tests and writes the Mac app and disk image to a fresh build directory under <code>../work/mac</code>. To build again, set <code>TRIPS_BUILD_DIR</code> to a new folder. [Mac build and release details](mac/README.md).

For a temporary browser session, run `npm start` and open [the local planner](http://127.0.0.1:5173/). Browser mode keeps new data in memory and lacks native Apple Maps and update features. To try the fictional Bangkok and Vietnam examples without an account, run `npm run screenshots` and open the address it prints.

Trips is an independent project inspired by [OpenAI’s Trips demo](https://developers.openai.com/downloads/api-demos/trips.zip). See [credits, image sources and third-party notices](THIRD_PARTY.md).
