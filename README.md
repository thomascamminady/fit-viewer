# FIT File Viewer

Open Garmin `.fit` activity files directly in VS Code: see the route on a map, plot every recorded field over time, and browse the raw messages as tables.

![Map](screenshots/map.png)

![Chart](screenshots/chart.png)

![Data](screenshots/data.png)

## Features

- **Opens `.fit` files automatically.** Install the extension and click a `.fit` file; no editor configuration needed.
- **Summary at a glance:** sport, start time in the activity's own time zone, device, and the key numbers: duration, distance, pace or speed, heart rate, power (with normalized power), cadence, elevation gain and loss, energy and temperature.
- **Map:** the route with start, finish and lap markers on an OpenStreetMap background.
- **Chart:** one row per field on a shared time axis. Choose which fields to show, drag across any row to select a time range and see its average in every row, and hover to read all values at the same moment.
- **Data:** every message type (records, laps, sessions, events, device info, …) as a table with units. Filter, sort and page through rows, then copy a table as CSV or export it to a `.csv` file.
- **Damaged files:** truncated files and files with a bad checksum still show everything that could be decoded, with a warning. A file that isn't FIT data gets a clear error and a button to reopen it with another editor.
- **Live:** the view updates when the file changes on disk, follows your color theme, and works in restricted mode and virtual workspaces.

## Install

Search for **FIT File Viewer** in the Extensions view, install it from the [Marketplace](https://marketplace.visualstudio.com/items?itemName=thomascamminady.fit-viewer), or run:

```sh
code --install-extension thomascamminady.fit-viewer
```

If another installed extension also handles `.fit` files, VS Code asks which one to use. To change the choice later, right-click a `.fit` file, select **Open With…**, then **Configure default editor for '\*.fit'…**.

## Settings

| Setting                        | Default                                          | Description                                                                                                       |
| ------------------------------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `fitViewer.map.tileUrl`        | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` | Map background tiles. Set to an empty string to draw the route without a background and without network requests. |
| `fitViewer.map.attribution`    | `© OpenStreetMap contributors`                   | Credit shown on the map; change it together with the tile URL.                                                    |
| `fitViewer.includeUnknownData` | `false`                                          | Also show messages and fields outside the public FIT profile (e.g. manufacturer-specific ones) in the Data tab.   |

## Privacy

FIT files are decoded locally; the extension sends nothing anywhere. The one exception is the map background: to draw it, VS Code requests image tiles from the server in `fitViewer.map.tileUrl`, and those requests reveal the area you are looking at. Set the tile URL to an empty string to turn this off. If you view many files, please respect the [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/) or use a tile provider of your own.

## Develop

Requires Node.js 22 or later.

```sh
npm ci
npm run watch             # rebuild on change; press F5 in VS Code to launch the extension
npm run check             # typecheck, lint, format check and unit tests
npm run test:integration  # runs the extension in real VS Code (stable and the oldest supported version)
npm run package           # builds fit-viewer-<version>.vsix
```

The code is split by where it runs:

- `src/core/`: plain TypeScript without VS Code APIs: FIT decoding, the activity summary, the chart specification, CSV and table queries. Covered by unit tests in `test/unit/`.
- `src/extension/`: the extension host: the custom editor, file loading and watching, CSV export.
- `src/webview/`: the user interface inside the editor tab: header, map, chart and data views.
- `test/integration/`: opens real and synthetic FIT files in VS Code and checks that every view renders without errors.
- `vis/`: a Python sandbox for prototyping charts; see [vis/README.md](vis/README.md).

### Publish

Bump `version` in `package.json`, add a section to `CHANGELOG.md`, then build the package:

```sh
npm run package
```

Upload the `.vsix` on the [publisher page](https://marketplace.visualstudio.com/manage/publishers/thomascamminady) (**…** → **Update**). To publish from the command line instead, sign in with `az login` as a member of the publisher and run `npx vsce publish --no-dependencies --azure-credential`. Personal access tokens (`vsce login`) no longer work: Azure DevOps retired them for Marketplace publishing on 2026-12-01.

All runtime dependencies are bundled into `dist/`, so the package doesn't include `node_modules`. The production build also writes `dist/THIRD_PARTY_NOTICES.txt` with the licenses of the bundled code.

## Disclaimer 1

No work in this repository is affiliated with my employer, [Wahoo Fitness](http://www.wahoofitness.com).

## Disclaimer 2

I have no idea what I am doing here. All code was written by ChatGPT and I haven't written a single line of JavaScript or TypeScript on my own. Suggestions to improve this code are very much appreciated.

## Credit

Uses:

- [Garmin FIT JavaScript SDK](https://github.com/garmin/fit-javascript-sdk), FIT Protocol License Agreement
- [Leaflet](https://leafletjs.com), BSD-2-Clause license
- [Vega](https://vega.github.io/vega/), [Vega-Lite](https://vega.github.io/vega-lite/) and [vega-embed](https://github.com/vega/vega-embed), BSD-3-Clause license
- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
