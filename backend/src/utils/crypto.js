import crypto from "node:crypto";
import { getApiKeyPepper } from "../config/env.js";
import ApiError from "./ApiError.js";

const API_KEY_PATTERN = /^(fg_test_[0-9a-f]{8})_([0-9a-f]{64})$/;

/**
 * Generates a high-entropy service API credential and returns both the
 * one-time plaintext secret and its keyed HMAC-SHA256 digest.
 */
export const generateApiCredentialSecret = () => {
  const keyId = crypto.randomBytes(4).toString("hex");
  const secret = crypto.randomBytes(32).toString("hex");
  const keyPrefix = `fg_test_${keyId}`;
  const rawKey = `${keyPrefix}_${secret}`;
  const keyHash = hashApiKey(rawKey);

  return {
    keyPrefix,
    rawKey,
    keyHash,
  };
};

/**
 * Parses and validates the expected API credential format without hitting the database.
 */
export const parseApiKeyFormat = (rawKey) => {
  if (typeof rawKey !== "string") return null;
  const trimmed = rawKey.trim();
  const match = trimmed.match(API_KEY_PATTERN);
  if (!match) return null;
  return {
    rawKey: trimmed,
    keyPrefix: match[1],
  };
};

/**
 * Computes an HMAC-SHA256 digest of a raw API credential using the explicitly
 * configured API_KEY_PEPPER secret. Never falls back to unkeyed hashing.
 */
export const hashApiKey = (rawKey) => {
  let pepper;
  try {
    pepper = getApiKeyPepper();
  } catch (err) {
    throw new ApiError(500, err.message);
  }
  return crypto.createHmac("sha256", pepper).update(rawKey, "utf8").digest("hex");
};

/**
 * Verifies a raw API credential against its stored HMAC-SHA256 hex digest
 * using constant-time comparison.
 */
export const verifyApiKeyDigest = (rawKey, storedHash) => {
  if (!rawKey || !storedHash) return false;
  const candidateHex = hashApiKey(rawKey);
  const candidateBuf = Buffer.from(candidateHex, "hex");
  const storedBuf = Buffer.from(storedHash, "hex");
  if (candidateBuf.length === 0 || candidateBuf.length !== storedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidateBuf, storedBuf);
};

export const sha256Hex = (value) => {
  return crypto.createHash("sha256").update(String(value), "utf8").digest("hex");
};
