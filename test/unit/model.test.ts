import { describe, expect, it } from 'vitest';
import { decodeFit, profileUnits } from '../../src/core/fit';
import {
  buildActivityModel,
  buildLapMarkers,
  semicirclesToDegrees,
  toLatLon,
  utcOffsetSeconds,
} from '../../src/core/model';
import type { ActivityModel } from '../../src/core/protocol';
import { buildActivityFit, degreesToSemicircles, syntheticPosition } from '../fixtures/synthetic';
import { realActivity } from './helpers';

function model(bytes: Uint8Array, options: Parameters<typeof buildActivityModel>[1] = {}): ActivityModel {
  const { messages, warnings } = decodeFit(bytes);
  return buildActivityModel(messages, { warnings, unitsFor: profileUnits, ...options });
}

describe('buildActivityModel on a real activity', () => {
  const m = model(realActivity());

  it('is plain JSON, so postMessage can carry it unchanged', () => {
    expect(JSON.parse(JSON.stringify(m))).toEqual(m);
  });

  it('summarises the session', () => {
    expect(m.title).toBe('Running');
    expect(m.subtitle).toBe('2024-11-02 09:08 (UTC+01:00) · garmin fenix7ProSolar');
    const summary = Object.fromEntries(m.summary.map((item) => [item.label, item]));
    expect(summary.Duration?.value).toBe('18:26');
    expect(summary.Distance?.value).toBe('5.01 km');
    expect(summary.Pace?.value).toBe('3:41 /km');
    expect(summary['Heart rate']).toEqual({ label: 'Heart rate', value: '174 bpm', detail: 'max 205' });
    expect(summary.Power).toEqual({ label: 'Power', value: '460 W', detail: 'NP 466 W' });
    expect(summary.Cadence?.value).toBe('170 spm');
    expect(summary.Elevation).toEqual({ label: 'Elevation', value: '35 m ↑', detail: '33 m ↓' });
  });

  it('extracts the GPS track in degrees', () => {
    expect(m.track.length).toBeGreaterThan(1000);
    for (const [lat, lon] of m.track) {
      expect(lat).toBeGreaterThan(50.6);
      expect(lat).toBeLessThan(50.8);
      expect(lon).toBeGreaterThan(7.1);
      expect(lon).toBeLessThan(7.2);
    }
  });

  it('places a marker at every lap start', () => {
    expect(m.laps.map((lap) => lap.lap)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('plots heart rate, speed and power but not positions', () => {
    const fields = m.series!.fields;
    const names = fields.map((f) => f.name);
    expect(names.slice(0, 3)).toEqual(['heartRate', 'enhancedSpeed', 'power']);
    expect(names).not.toContain('positionLat');
    expect(names).not.toContain('timestamp');
    const heartRate = fields.find((f) => f.name === 'heartRate')!;
    expect(heartRate).toMatchObject({ units: 'bpm', constant: false, defaultVisible: true });
    expect(m.series!.elapsed[0]).toBe(0);
    expect(m.series!.elapsed.every((t, i, all) => i === 0 || t >= all[i - 1]!)).toBe(true);
  });

  it('hides monotonic fields by default', () => {
    const byName = Object.fromEntries(m.series!.fields.map((f) => [f.name, f]));
    expect(byName.distance).toMatchObject({ constant: false, defaultVisible: false });
  });

  it('lists record, session and lap tables first, with timestamp as first column', () => {
    expect(m.tables.slice(0, 3).map((t) => t.name)).toEqual(['recordMesgs', 'sessionMesgs', 'lapMesgs']);
    const records = m.tables[0]!;
    expect(records.columns[0]).toBe('timestamp');
    expect(records.rows).toHaveLength(1107);
    expect(records.rows[0]![0]).toBe('2024-11-02T08:08:07.000Z');
    expect(records.units[records.columns.indexOf('heartRate')]).toBe('bpm');
    // Dates are shown as ISO strings, so the profile unit (seconds) is dropped.
    expect(records.units[0]).toBe('');
    for (const row of records.rows) {
      expect(row).toHaveLength(records.columns.length);
    }
  });

  it('serialises array fields as JSON', () => {
    const hrv = m.tables.find((t) => t.name === 'hrvMesgs')!;
    expect(String(hrv.rows[0]![hrv.columns.indexOf('time')])).toMatch(/^\[.*\]$/);
  });
});

describe('buildActivityModel edge cases', () => {
  it('handles an indoor activity without GPS', () => {
    const m = model(buildActivityFit({ gps: false, sport: 'cycling', subSport: 'indoorCycling' }));
    expect(m.track).toEqual([]);
    expect(m.laps).toEqual([]);
    expect(m.series).not.toBeNull();
    expect(m.title).toBe('Cycling · Indoor cycling');
    const labels = m.summary.map((item) => item.label);
    expect(labels).toContain('Speed');
    expect(labels).not.toContain('Pace');
    expect(m.summary.find((item) => item.label === 'Cadence')?.value).toBe('85 rpm');
  });

  it('hides constant fields and prefers enhanced variants by default', () => {
    // The synthetic file has a constant temperature (18 °C) and both speed fields.
    const m = model(buildActivityFit());
    const byName = Object.fromEntries(m.series!.fields.map((f) => [f.name, f]));
    expect(byName.temperature).toMatchObject({ constant: true, defaultVisible: false, units: '°C' });
    expect(byName.enhancedSpeed?.defaultVisible).toBe(true);
    expect(byName.speed?.defaultVisible).toBe(false);
  });

  it('derives lap start positions from records when laps lack them', () => {
    const records = 120;
    const m = model(buildActivityFit({ records, laps: 3, lapPositions: false }));
    expect(m.laps.map((lap) => lap.lap)).toEqual([1, 2, 3]);
    const [lat, lon] = syntheticPosition(40, records);
    expect(m.laps[1]!.position[0]).toBeCloseTo(lat, 6);
    expect(m.laps[1]!.position[1]).toBeCloseTo(lon, 6);
  });

  it('summarises multisport files across sessions', () => {
    const m = model(buildActivityFit({ sessions: ['swimming', 'cycling', 'running'], records: 90 }));
    expect(m.title).toBe('Multisport');
    expect(m.summary[0]).toEqual({ label: 'Sessions', value: '3', detail: 'Swimming · Cycling · Running' });
  });

  it('shows the activity in its local time zone', () => {
    const m = model(buildActivityFit({ utcOffset: -5 * 3600 }));
    expect(m.subtitle.startsWith('2024-05-01 03:00 (UTC-05:00)')).toBe(true);
  });

  it('falls back to UTC when the file has no local time', () => {
    const m = model(buildActivityFit());
    expect(m.subtitle.startsWith('2024-05-01 08:00 UTC')).toBe(true);
  });

  it('downsamples long recordings for the chart but keeps every row in the table', () => {
    const m = model(buildActivityFit({ records: 10_000 }), { maxChartPoints: 500, maxTrackPoints: 1000 });
    expect(m.series!.sourceLength).toBe(10_000);
    expect(m.series!.elapsed).toHaveLength(500);
    for (const field of m.series!.fields) {
      expect(field.values).toHaveLength(500);
    }
    expect(m.track).toHaveLength(1000);
    expect(m.tables[0]!.rows).toHaveLength(10_000);
  });

  it('describes files that are not activities', () => {
    const m = buildActivityModel({
      fileIdMesgs: [{ type: 'settings', timeCreated: new Date('2024-01-01T12:00:00Z') }],
      userProfileMesgs: [{ weight: 70 }],
    });
    expect(m.title).toBe('Settings file');
    expect(m.summary).toEqual([{ label: 'Messages', value: '2', detail: '2 types' }]);
    expect(m.series).toBeNull();
    expect(m.track).toEqual([]);
  });

  it('passes decoder warnings through', () => {
    expect(buildActivityModel({ recordMesgs: [] }, { warnings: ['careful'] }).warnings).toEqual(['careful']);
  });
});

describe('positions', () => {
  it('converts semicircles to degrees', () => {
    expect(semicirclesToDegrees(2 ** 31)).toBe(180);
    expect(semicirclesToDegrees(degreesToSemicircles(50.7))).toBeCloseTo(50.7, 6);
  });

  it('rejects missing, invalid and null-island positions', () => {
    expect(toLatLon(undefined, 1)).toBeNull();
    expect(toLatLon(Number.NaN, 1)).toBeNull();
    expect(toLatLon(0, 0)).toBeNull();
    expect(toLatLon(2 ** 31 - 1, 0)).toBeNull(); // ~180° latitude
    expect(toLatLon(degreesToSemicircles(-33.9), degreesToSemicircles(151.2))).toEqual([
      expect.closeTo(-33.9, 6),
      expect.closeTo(151.2, 6),
    ]);
  });

  it('needs at least two laps to draw lap markers', () => {
    expect(buildLapMarkers([{ startPositionLat: 1, startPositionLong: 1 }], [])).toEqual([]);
  });
});

describe('utcOffsetSeconds', () => {
  const timestamp = new Date('2024-11-02T08:08:07Z');
  const fitSeconds = timestamp.getTime() / 1000 - 631065600;

  it('derives the offset from the activity message', () => {
    expect(utcOffsetSeconds({ activityMesgs: [{ timestamp, localTimestamp: fitSeconds + 3600 }] })).toBe(3600);
    expect(utcOffsetSeconds({ activityMesgs: [{ timestamp, localTimestamp: fitSeconds + 5.5 * 3600 }] })).toBe(19800);
  });

  it('ignores implausible offsets and missing data', () => {
    expect(utcOffsetSeconds({ activityMesgs: [{ timestamp, localTimestamp: fitSeconds + 20 * 3600 }] })).toBeNull();
    expect(utcOffsetSeconds({ activityMesgs: [{ timestamp }] })).toBeNull();
    expect(utcOffsetSeconds({})).toBeNull();
  });
});
