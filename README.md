# CAMPUS GO — PSG iTech Smart Campus Navigator

A responsive, browser-based campus navigator using Leaflet/OpenStreetMap, the browser Geolocation API, Web Speech APIs, and mapped pedestrian routes from a public Valhalla service. It includes searchable campus-place listings, category filters, favourites, recent places, navigation controls, English/Tamil assistant input, language and theme preferences, and profile/about panels.

## Single-file version

[`campus_go.html`](./campus_go.html) bundles the app markup, styles, JavaScript, and campus location data in one HTML file. Leaflet, map tiles, Google Fonts, and walking-route requests still need an internet connection. Upload this file as `index.html` to a static host such as GitHub Pages if you want it to open at the site's root URL.

## Run locally

1. Open this folder in VS Code and start **Live Server** for `index.html`, or serve the folder with a static HTTP server, for example:

   ```powershell
   py -m http.server 8000
   ```

2. Open the localhost URL in a modern browser. Do not use `file://`: the app fetches its JSON data and GPS requires a secure context (HTTPS or localhost).
3. Allow location access and select **Start tracking** or **My location**. The app uses `navigator.geolocation.watchPosition()` and never simulates a live fix.

An internet connection is needed for Leaflet, map tiles, fonts, and pedestrian routing. Browser support and permission are required for microphone recognition and speech synthesis.

## Campus location data and verification

Campus records are maintained in [`campus-locations.json`](./campus-locations.json). The supplied coordinate (11.064754, 77.093565) is shown only as a campus-level reference; it is not a building, gate, entrance, or routable destination.

The requested locations are listed for search and planning, but a place is not routable or shown as a mapped destination until its identity and exact coordinates have been verified. In particular, E8 is included for administrator verification and configuration. The current entries do not contain verified building coordinates. Some descriptions retain source links from existing project notes (including the official visit page), but the official site could not be fetched in this environment, so confirm source claims directly before publishing.

To configure a verified location, an administrator should edit its record in `campus-locations.json` only after confirming the location with an official campus source. Replace the `coordinates: null` value with a `latitude` and `longitude` taken from the verified source, add that source URL, and set `verification` to `officially_verified`. Do not mark a place verified while coordinates are unknown.

```json
"coordinates": null,
"verification": "requires_official_verification"
```

Marking an entry verified causes it to appear as a map marker and enables route requests. Emergency contacts remain empty unless an official number is confirmed.

Official references: [PSG iTech](https://psgitech.ac.in/), [Contact](https://psgitech.ac.in/contact), and [Visit PSG iTech](https://sdc.psgitech.ac.in/IAC/visit.php).

## Features and limitations

- Search all listed places and filter by category; save favourites and recent selections in browser storage.
- Nearby sorting uses live GPS and verified place coordinates; it explains when no verified nearby data is available.
- Start/stop live GPS tracking, display coordinates and reported accuracy, and recenter on the current GPS fix.
- Start/stop and recalculate walking navigation; route distance, estimated time, arrival, and alternate routes appear only when the routing service returns mapped directions.
- Select destinations from search or verified map markers. Indoor routes are not provided. Unverified locations cannot be routed, and no straight-line route is drawn as a substitute.
- Assistant text input works as an alternative to Web Speech recognition. English and Tamil language selection is available; recognition and speech synthesis availability depends on the browser and its installed voices.
- Theme, language, favourites, and recent places are stored locally in the current browser.

GPS coordinates are sent to the public Valhalla routing service only when requesting a route to a verified destination. OpenStreetMap tiles and the routing service can be unavailable or rate-limited; errors are shown rather than replaced with invented paths. This app is not an emergency or indoor navigation system.
