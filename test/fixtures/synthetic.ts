/**
 * Builds small, deterministic FIT files with the SDK's encoder, so tests do not depend on
 * personal recordings and can cover edge cases (no GPS, missing lap positions, several sessions).
 */
import { Encoder, Profile } from '@garmin/fitsdk';

export interface SyntheticActivityOptions {
  records?: number;
  /** Write positions (a small loop). */
  gps?: boolean;
  sport?: string;
  subSport?: string;
  laps?: number;
  /** Write `startPositionLat/Long` on laps; devices that don't force the viewer to derive them. */
  lapPositions?: boolean;
  /** Write one session per entry instead of a single session. */
  sessions?: string[];
  start?: Date;
  /** Local time offset written to the activity message, in seconds. */
  utcOffset?: number;
}

export const SYNTHETIC_START = new Date('2024-05-01T08:00:00Z');
const FIT_EPOCH_OFFSET_SECONDS = 631065600;

export function degreesToSemicircles(degrees: number): number {
  return Math.round(degrees * (2 ** 31 / 180));
}

/** Position of record `i` on a small loop near Bonn. */
export function syntheticPosition(i: number, records: number): [number, number] {
  const angle = (2 * Math.PI * i) / records;
  return [50.7 + 0.01 * Math.sin(angle), 7.1 + 0.015 * Math.cos(angle)];
}

export function buildActivityFit(options: SyntheticActivityOptions = {}): Uint8Array {
  const records = options.records ?? 120;
  const gps = options.gps ?? true;
  const laps = Math.max(1, options.laps ?? 2);
  const lapPositions = options.lapPositions ?? true;
  const start = options.start ?? SYNTHETIC_START;
  const sessions = options.sessions ?? [options.sport ?? 'running'];
  const at = (seconds: number) => new Date(start.getTime() + seconds * 1000);
  const speed = 3.2;

  const encoder = new Encoder();
  const write = (name: string, fields: Record<string, unknown>) => {
    encoder.onMesg(Profile.MesgNum[name]!, fields);
  };
  write('FILE_ID', {
    type: 'activity',
    manufacturer: 'development',
    product: 1,
    serialNumber: 1234,
    timeCreated: start,
  });
  write('EVENT', { timestamp: start, event: 'timer', eventType: 'start' });

  for (let i = 0; i < records; i++) {
    const record: Record<string, unknown> = {
      timestamp: at(i),
      distance: i * speed,
      speed: speed + 0.2 * Math.sin(i / 10),
      enhancedSpeed: speed + 0.2 * Math.sin(i / 10),
      enhancedAltitude: 60 + 5 * Math.sin(i / 20),
      heartRate: 120 + (i % 30),
      cadence: 85,
      power: 250 + (i % 7),
      temperature: 18,
    };
    if (gps) {
      const [lat, lon] = syntheticPosition(i, records);
      record.positionLat = degreesToSemicircles(lat);
      record.positionLong = degreesToSemicircles(lon);
    }
    write('RECORD', record);
  }

  const lapLength = Math.floor(records / laps);
  for (let l = 0; l < laps; l++) {
    const first = l * lapLength;
    const last = l === laps - 1 ? records - 1 : (l + 1) * lapLength - 1;
    const lap: Record<string, unknown> = {
      messageIndex: l,
      timestamp: at(last),
      startTime: at(first),
      totalElapsedTime: last - first,
      totalTimerTime: last - first,
      totalDistance: (last - first) * speed,
      event: 'lap',
      eventType: 'stop',
    };
    if (gps && lapPositions) {
      const [lat, lon] = syntheticPosition(first, records);
      lap.startPositionLat = degreesToSemicircles(lat);
      lap.startPositionLong = degreesToSemicircles(lon);
    }
    write('LAP', lap);
  }

  const sessionLength = Math.floor(records / sessions.length);
  sessions.forEach((sport, s) => {
    const first = s * sessionLength;
    const duration = (s === sessions.length - 1 ? records - 1 : (s + 1) * sessionLength - 1) - first;
    write('SESSION', {
      messageIndex: s,
      timestamp: at(first + duration),
      startTime: at(first),
      sport,
      subSport: s === 0 ? (options.subSport ?? 'generic') : 'generic',
      totalElapsedTime: duration + 5,
      totalTimerTime: duration,
      totalDistance: duration * speed,
      enhancedAvgSpeed: speed,
      enhancedMaxSpeed: speed + 0.2,
      avgHeartRate: 134,
      maxHeartRate: 149,
      avgPower: 253,
      normalizedPower: 255,
      avgCadence: 85,
      totalAscent: 10,
      totalDescent: 9,
      totalCalories: 100,
      firstLapIndex: 0,
      numLaps: laps,
      event: 'session',
      eventType: 'stop',
    });
  });

  const end = at(records - 1);
  const activity: Record<string, unknown> = {
    timestamp: end,
    totalTimerTime: records - 1,
    numSessions: sessions.length,
    type: 'manual',
    event: 'activity',
    eventType: 'stop',
  };
  if (options.utcOffset !== undefined) {
    activity.localTimestamp = end.getTime() / 1000 - FIT_EPOCH_OFFSET_SECONDS + options.utcOffset;
  }
  write('ACTIVITY', activity);

  return encoder.close();
}
