import { readFileSync } from 'node:fs';
import path from 'node:path';

export const FIXTURES = path.resolve(__dirname, '../fixtures');

/** A real recording: Garmin Fenix 7 Pro, 5 km run, 6 laps, GPS, HR, power, HRV. */
export function realActivity(): Uint8Array {
  return new Uint8Array(readFileSync(path.join(FIXTURES, 'TRACKR_Fenix7Pro_Race.fit')));
}
