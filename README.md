<p align="center">
  <img src="docs/images/destinations.jpg" alt="Trips compares Bangkok, Athens and Mahé on a globe, with routes from Dubai and estimated prices for two travellers." width="100%">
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
  <a href="#understand-the-price">Prices</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#build-from-source">Build</a>
</p>

The screenshots show the real planner with a fictional traveller, sample itineraries and illustrative prices in USD. No live booking or personal account was used.

## Install

**[Get the latest Mac release](https://github.com/dibyajyotiron/trips/releases/latest)** · Apple silicon · macOS Sonoma 14 or later

1. Quit any older copy of Trips. Open the release’s **.dmg** and drag **Trips** to Applications. Open it from there.
2. Choose **Sign in with ChatGPT**. Review the request in your browser, then return to Trips. Research requires an eligible account with plan access enabled. No OpenAI API key is needed.
3. Choose **Trips → Check for Updates…** any time. Enable **Automatically Check for Updates** for background checks. Trips verifies the signed feed and download, then asks before installing.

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
3. Choose **Review AI brief** to see the request, then **Find destinations**. Trips considers your departure airport, travel dates, budget and interests. Try **New countries** to explore beyond recent suggestions.
4. Already curious about a place? Select a country on the globe. **Auto-research map picks** can run searches as you browse. Turn it off to choose when to use your plan.
5. Bookmark interesting options. Use **Compare** to check trips side by side with the same origin, party, currency, booking market and entry profile.

## Understand the price

![Bangkok example showing a fictional estimated total of 2,538 US dollars and a category breakdown](docs/images/costs.jpg)

A low airfare can hide a costly stay. **Costs** separates return flights, accommodation, airport transfers, local transport, visa fees and food. A partial total leaves out missing categories. Treat estimates as planning figures and recheck dates, taxes, baggage and cancellation rules with the seller.

Use **Price connections** for Wego. Approved partner integrations for Google results via SerpApi, Skyscanner and Agoda are optional. See [price sources and coverage](explorer/PROVIDERS.md). Availability depends on the route, provider and your access. Trips does not book or charge for travel.

## Walk through the week

![The sample Bangkok itinerary from river ferries to temples, neighbourhood walks and a day trip](docs/images/itinerary.jpg)

Open **Itinerary** for the daily plan. **Travel guide** covers places to visit and weather. On Mac, explore a city in 3D or look for a walk around a landmark. Apple Maps coverage varies by location.

Check **Entry** for your passport, residence and length of stay. Follow the government link and verify the rules for your exact dates before booking. Missing evidence stays unresolved.

## Privacy

- Trips encrypts saved profiles, bookmarks, recent recommendations and sign-in registrations on this Mac. macOS Keychain holds the encryption key and optional partner credentials.
- Drafts and sign-in tokens stay in memory. Quitting ends your Trips session. You can sign in again to access your account’s saved trips.
- Research sends your travel brief to OpenAI. **Personal context** is optional text you review yourself. Signing in does not import your ChatGPT conversations or memories.
- Connected suppliers receive trip search details. Image and map services receive requests when their content is displayed. ChatGPT and supplier limits apply. Trips adds no demo quota.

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

For a temporary browser session, run `npm start` and open [the local planner](http://127.0.0.1:5173/). Browser mode keeps new data in memory and lacks native Apple Maps and update features. To try the fictional Bangkok example without an account, run `npm run screenshots` and open the address it prints.

Trips is an independent project inspired by [OpenAI’s Trips demo](https://developers.openai.com/downloads/api-demos/trips.zip). See [credits, image sources and third-party notices](THIRD_PARTY.md).
