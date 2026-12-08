import crypto from "node:crypto";

/**
 * Generates a collision-resistant investigation case identifier.
 */
export const generateCaseNumber = () => `CASE-${crypto.randomUUID().toUpperCase()}`;
