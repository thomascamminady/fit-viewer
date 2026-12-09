import { describe, expect, it } from 'vitest';
import { decodeFit, FitDecodeError, profileUnits } from '../../src/core/fit';
import { buildActivityFit } from '../fixtures/synthetic';
import { realActivity } from './helpers';

describe('decodeFit', () => {
  it('decodes a real activity without warnings', () => {
    const { messages, warnings } = decodeFit(realActivity());
    expect(warnings).toEqual([]);
    expect(messages.recordMesgs).toHaveLength(1107);
    expect(messages.sessionMesgs).toHaveLength(1);
    expect(messages.lapMesgs).toHaveLength(6);
    expect(messages.sessionMesgs![0]!.sport).toBe('running');
  });

  it('round-trips a synthetic activity', () => {
    const { messages, warnings } = decodeFit(buildActivityFit({ records: 50, laps: 2 }));
    expect(warnings).toEqual([]);
    expect(messages.recordMesgs).toHaveLength(50);
    expect(messages.lapMesgs).toHaveLength(2);
    expect(messages.recordMesgs![0]!.timestamp).toBeInstanceOf(Date);
  });

  it('omits empty message lists', () => {
    const { messages } = decodeFit(buildActivityFit());
    for (const list of Object.values(messages)) {
      expect(list.length).toBeGreaterThan(0);
    }
  });

  it('rejects an empty file', () => {
    expect(() => decodeFit(new Uint8Array())).toThrow(new FitDecodeError('The file is empty.'));
  });

  it('rejects data that is not FIT', () => {
    const bytes = new TextEncoder().encode('definitely not a FIT file, just some text');
    expect(() => decodeFit(bytes)).toThrow(FitDecodeError);
    expect(() => decodeFit(bytes)).toThrow(/not a FIT file/);
  });

  it('salvages a truncated file and warns about it', () => {
    const bytes = realActivity().subarray(0, 30000);
    const { messages, warnings } = decodeFit(bytes);
    expect(messages.recordMesgs!.length).toBeGreaterThan(100);
    expect(messages.recordMesgs!.length).toBeLessThan(1107);
    expect(warnings.some((w) => w.includes('CRC'))).toBe(true);
    expect(warnings.some((w) => w.includes('stopped early'))).toBe(true);
  });

  it('decodes everything but warns when only the CRC is wrong', () => {
    const bytes = realActivity();
    bytes[bytes.length - 1]! ^= 0xff;
    const { messages, warnings } = decodeFit(bytes);
    expect(messages.recordMesgs).toHaveLength(1107);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/CRC/);
  });

  it('can include data that is not in the FIT profile', () => {
    const without = decodeFit(realActivity());
    const withUnknown = decodeFit(realActivity(), { includeUnknownData: true });
    expect(Object.keys(withUnknown.messages).length).toBeGreaterThan(Object.keys(without.messages).length);
  });
});

describe('profileUnits', () => {
  it.each([
    ['recordMesgs', 'heartRate', 'bpm'],
    ['recordMesgs', 'enhancedSpeed', 'm/s'],
    ['recordMesgs', 'power', 'W'],
    ['recordMesgs', 'temperature', '°C'],
    ['recordMesgs', 'positionLat', 'semicircles'],
    ['sessionMesgs', 'totalDistance', 'm'],
    ['recordMesgs', 'activityType', ''],
    ['noSuchMesgs', 'heartRate', ''],
  ])('%s.%s → %j', (message, field, units) => {
    expect(profileUnits(message, field)).toBe(units);
  });
});
