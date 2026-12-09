import { z } from "zod";

const ISO_WITH_TZ_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|([+-])(\d{2}):(\d{2}))$/;

const DEFAULT_MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

/**
 * Parses and validates a strict ISO-8601 timestamp requiring an explicit UTC ('Z')
 * or numeric timezone offset ('±HH:MM'), returning a normalized UTC Date.
 */
export const parseStrictIsoTimestamp = (
  value,
  { disallowFuture = true, maxFutureSkewMs = DEFAULT_MAX_FUTURE_SKEW_MS } = {}
) => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = trimmed.match(ISO_WITH_TZ_REGEX);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const tzSign = match[9];
  const tzHour = match[10] !== undefined ? Number(match[10]) : 0;
  const tzMinute = match[11] !== undefined ? Number(match[11]) : 0;

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  if (tzSign && (tzHour > 23 || tzMinute > 59)) return null;

  // Verify exact calendar date without rollover (e.g., reject 2026-02-30)
  const calendarCheck = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;

  if (disallowFuture && parsed.getTime() > Date.now() + maxFutureSkewMs) {
    return null;
  }

  return parsed;
};

export const strictIsoTimestampSchema = ({
  fieldName = "occurredAt",
  disallowFuture = true,
} = {}) =>
  z
    .string({ required_error: `${fieldName} is required` })
    .trim()
    .transform((val, ctx) => {
      const parsed = parseStrictIsoTimestamp(val, { disallowFuture });
      if (!parsed) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${fieldName} must be a valid ISO-8601 timestamp with explicit timezone offset (e.g. Z or +05:30)${
            disallowFuture ? " and not in the future" : ""
          }`,
        });
        return z.NEVER;
      }
      return parsed.toISOString();
    });
