import { sha256Hex } from "./crypto.js";

const sortValue = (value) => {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => sortValue(item));
  }
  if (typeof value === "object") {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) {
        sorted[key] = sortValue(value[key]);
      }
    }
    return sorted;
  }
  return value;
};

export const canonicalStringify = (value) => JSON.stringify(sortValue(value));

export const hashCanonicalPayload = (value) => sha256Hex(canonicalStringify(value));
