import { Decoder, Profile, Stream } from '@garmin/fitsdk';

/** Decoded FIT messages keyed by the SDK's message key (`recordMesgs`, `sessionMesgs`, …). */
export type RawMessages = Record<string, Record<string, unknown>[]>;

export interface DecodeOptions {
  /** Keep messages and fields that are not in the FIT profile. */
  includeUnknownData?: boolean;
}

export interface DecodeResult {
  messages: RawMessages;
  /** Problems that did not prevent decoding, e.g. a CRC mismatch or a truncated file. */
  warnings: string[];
}

/** The file cannot be shown at all. The message is meant for the user. */
export class FitDecodeError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'FitDecodeError';
  }
}

/**
 * Decode a FIT file.
 *
 * Unlike a plain `Decoder.read`, this salvages as much as possible: a file that fails the
 * CRC check or ends early (e.g. copied from a watch mid-recording) still yields every message
 * decoded up to that point, with a warning. Only input with nothing to show throws.
 */
export function decodeFit(bytes: Uint8Array, options: DecodeOptions = {}): DecodeResult {
  if (bytes.byteLength === 0) {
    throw new FitDecodeError('The file is empty.');
  }

  const stream = Stream.fromByteArray(bytes);
  if (!Decoder.isFIT(stream)) {
    throw new FitDecodeError('This is not a FIT file: its header does not carry the ".FIT" signature.');
  }

  const decoder = new Decoder(stream);
  const warnings: string[] = [];
  if (!decoder.checkIntegrity()) {
    warnings.push(
      'The file failed its CRC integrity check, so it may be truncated or corrupted. Showing everything that could be decoded.',
    );
  }

  let result: ReturnType<Decoder['read']>;
  try {
    result = decoder.read({
      applyScaleAndOffset: true,
      expandSubFields: true,
      expandComponents: true,
      convertTypesToStrings: true,
      convertDateTimesToDates: true,
      includeUnknownData: options.includeUnknownData ?? false,
      mergeHeartRates: true,
    });
  } catch (error) {
    throw new FitDecodeError(`The FIT decoder failed: ${errorMessage(error)}`, { cause: error });
  }

  const messages: RawMessages = {};
  for (const [key, value] of Object.entries(result.messages as Record<string, unknown>)) {
    if (Array.isArray(value) && value.length > 0) {
      messages[key] = value as Record<string, unknown>[];
    }
  }

  const errors = result.errors.map(errorMessage);
  if (Object.keys(messages).length === 0) {
    throw new FitDecodeError(
      errors.length > 0 ? `No messages could be decoded: ${errors[0]}` : 'The file contains no FIT messages.',
    );
  }
  for (const error of errors) {
    // A bad checksum is reported as an error at the very end; the integrity warning covers it.
    if (/CRC error/i.test(error)) {
      continue;
    }
    warnings.push(`Decoding stopped early (${error}). Data after that point is missing.`);
  }

  return { messages, warnings };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let unitsByMessage: Map<string, Map<string, string>> | undefined;

/** Unit of a field according to the FIT profile, e.g. `('recordMesgs', 'heartRate')` → `bpm`. */
export function profileUnits(messageKey: string, field: string): string {
  unitsByMessage ??= buildUnitsLookup();
  return unitsByMessage.get(messageKey)?.get(field) ?? '';
}

interface ProfileField {
  name: string;
  units?: string | string[];
  subFields?: ProfileField[];
}

function buildUnitsLookup(): Map<string, Map<string, string>> {
  const lookup = new Map<string, Map<string, string>>();
  const messages = Profile.messages as unknown as Record<
    string,
    { messagesKey: string; fields: Record<string, ProfileField> }
  >;
  for (const message of Object.values(messages)) {
    const fields = new Map<string, string>();
    for (const field of Object.values(message.fields)) {
      const units = normalizeUnits(field.units);
      if (units) {
        fields.set(field.name, units);
      }
      for (const subField of field.subFields ?? []) {
        const subUnits = normalizeUnits(subField.units);
        if (subUnits && !fields.has(subField.name)) {
          fields.set(subField.name, subUnits);
        }
      }
    }
    lookup.set(message.messagesKey, fields);
  }
  return lookup;
}

function normalizeUnits(units: string | string[] | undefined): string {
  if (Array.isArray(units)) {
    const distinct = [...new Set(units.filter(Boolean))];
    return distinct.length === 1 ? normalizeUnit(distinct[0]!) : '';
  }
  return units ? normalizeUnit(units) : '';
}

const UNIT_ALIASES: Record<string, string> = { C: '°C', watts: 'W', percent: '%', degrees: '°' };

function normalizeUnit(unit: string): string {
  return UNIT_ALIASES[unit] ?? unit;
}
