import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { LapMarker, LatLon, MapConfig } from '../core/protocol';
import { cssVar, el } from './dom';
import type { View } from './view';

const TRACK_CASING = '#ffffff';
const START_COLOR = '#16a34a';
const FINISH_COLOR = '#dc2626';

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

export class MapView implements View {
  private map: L.Map | undefined;
  private resizeObserver: ResizeObserver | undefined;

  constructor(
    private readonly container: HTMLElement,
    private readonly track: readonly LatLon[],
    private readonly laps: readonly LapMarker[],
    private readonly config: MapConfig,
  ) {}

  get available(): boolean {
    return this.track.length > 0;
  }

  readonly unavailableReason = 'This file has no GPS positions.';

  show(): Promise<void> {
    if (this.map) {
      this.map.invalidateSize();
    } else {
      this.create();
    }
    return Promise.resolve();
  }

  private create(): void {
    const element = el('div', { class: 'map', role: 'application', 'aria-label': 'Route map' });
    this.container.replaceChildren(element);

    const map = L.map(element, { preferCanvas: true, zoomSnap: 0.25, worldCopyJump: true });
    this.map = map;
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');

    if (this.config.tileUrl) {
      L.tileLayer(this.config.tileUrl, {
        maxZoom: 19,
        // User-provided text: escape it, Leaflet inserts attributions as HTML.
        attribution: escapeHtml(this.config.attribution),
      }).addTo(map);
    } else {
      element.classList.add('no-tiles');
    }

    const points = this.track as LatLon[];
    L.polyline(points, { color: TRACK_CASING, weight: 7, opacity: 0.8, interactive: false }).addTo(map);
    const route = L.polyline(points, {
      color: cssVar('--vscode-charts-blue', '#2563eb'),
      weight: 3.5,
      interactive: false,
    }).addTo(map);

    for (const lap of this.laps.slice(1)) {
      L.circleMarker(lap.position, { radius: 5, color: '#1f2937', weight: 2, fillColor: '#ffffff', fillOpacity: 1 })
        .bindTooltip(`Lap ${lap.lap}`)
        .addTo(map);
    }
    const marker = (position: LatLon, color: string, label: string) =>
      L.circleMarker(position, { radius: 7, color: '#ffffff', weight: 2, fillColor: color, fillOpacity: 1 })
        .bindTooltip(label)
        .addTo(map);
    marker(points[points.length - 1]!, FINISH_COLOR, 'Finish');
    marker(points[0]!, START_COLOR, 'Start');

    map.fitBounds(route.getBounds(), { padding: [24, 24], maxZoom: 17 });

    this.resizeObserver = new ResizeObserver(() => map.invalidateSize());
    this.resizeObserver.observe(element);
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.map?.remove();
    this.map = undefined;
  }
}
