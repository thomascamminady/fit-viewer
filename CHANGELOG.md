# Change Log

All notable changes to the "fit-viewer" extension are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/).

## [0.7.0] - 2026-12-09

A rewrite for reliability, with a new interface.

### Added

- Summary header with sport, local start time, device, duration, distance, pace or speed, heart rate, power, cadence, elevation, energy and temperature.
- Map: start, finish and lap markers; the map follows the editor's size.
- Chart: one row per field on a shared elapsed-time axis, field picker, range selection showing the average in every row, and synchronized hover.
- Data: tables for every message type with units, filtering, sorting, paging, **Copy CSV** and **Export CSV…**.
- Settings: `fitViewer.map.tileUrl`, `fitViewer.map.attribution` and `fitViewer.includeUnknownData`.
- Warnings for truncated files and bad checksums, with everything readable still shown; an error page with **Reopen with another editor…** for files that aren't FIT data.
- The view reloads when the file changes on disk.
- The same file can be open in several editors, for example side by side.
- Support for restricted mode and virtual workspaces.
- The **FIT File Viewer** output channel logs decoding and errors.

### Changed

- Works offline: Leaflet, Vega and the other libraries are bundled with the extension instead of loaded from CDNs at runtime. Only the map tiles need the network.
- The extension activates when a `.fit` file is opened instead of at every VS Code startup.
- Colors follow the VS Code color theme.
- Updated the Garmin FIT SDK to 21.223 and Vega-Lite to 6; removed jQuery, DataTables, Chart.js and Arquero.
- The extension is bundled with esbuild into a smaller package.
- A strict Content Security Policy for the viewer; charts run without `eval`.

## [0.6.0] and earlier

- Map, data and chart views for `.fit` files.
