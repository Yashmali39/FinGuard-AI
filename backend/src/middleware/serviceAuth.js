import prisma from "../lib/prisma.js";
import ApiError from "../utils/ApiError.js";
import { parseApiKeyFormat, verifyApiKeyDigest } from "../utils/crypto.js";

const UNAUTHORIZED_MSG = "Invalid, expired, or revoked service credential";

/**
 * Authenticates external banking backend requests using scoped API credentials.
 * Completely independent from human JWT authentication.
 */
export const verifyServiceCredential = ({ requireIntegrationEnabled = true } = {}) => {
  return async (req, res, next) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        req.integrationMeta.errorCode = "MISSING_SERVICE_CREDENTIAL";
        throw new ApiError(401, "Service API credential is required");
      }

      const rawKey = authHeader.slice(7).trim();
      const parsed = parseApiKeyFormat(rawKey);
      if (!parsed) {
        req.integrationMeta.errorCode = "INVALID_CREDENTIAL_FORMAT";
        throw new ApiError(401, UNAUTHORIZED_MSG);
      }

      const credential = await prisma.apiCredential.findUnique({
        where: { keyPrefix: parsed.keyPrefix },
      });

      if (!credential) {
        req.integrationMeta.errorCode = "CREDENTIAL_NOT_FOUND";
        throw new ApiError(401, UNAUTHORIZED_MSG);
      }

      const digestMatches = verifyApiKeyDigest(parsed.rawKey, credential.keyHash);
      if (!digestMatches) {
        req.integrationMeta.errorCode = "CREDENTIAL_MISMATCH";
        throw new ApiError(401, UNAUTHORIZED_MSG);
      }

      if (credential.status !== "ACTIVE" || credential.revokedAt !== null) {
        req.integrationMeta.errorCode = "CREDENTIAL_INACTIVE";
        throw new ApiError(401, UNAUTHORIZED_MSG);
      }

      if (credential.expiresAt && credential.expiresAt <= new Date()) {
        req.integrationMeta.errorCode = "CREDENTIAL_EXPIRED";
        throw new ApiError(401, UNAUTHORIZED_MSG);
      }

      const bankConfig = await prisma.bankConfig.findUnique({
        where: { singletonKey: "DEFAULT" },
        select: { id: true, isEnabled: true, environment: true },
      });

      if (requireIntegrationEnabled && (!bankConfig || !bankConfig.isEnabled)) {
        req.integrationMeta.errorCode = "INTEGRATION_DISABLED";
        req.serviceCredential = {
          id: credential.id,
          name: credential.name,
          serviceIdentity: credential.serviceIdentity,
          keyPrefix: credential.keyPrefix,
          scopes: credential.scopes,
        };
        throw new ApiError(
          403,
          "Bank integration is not configured or is currently disabled for screening."
        );
      }

      req.serviceCredential = {
        id: credential.id,
        name: credential.name,
        serviceIdentity: credential.serviceIdentity,
        keyPrefix: credential.keyPrefix,
        scopes: credential.scopes,
      };
      req.bankConfig = bankConfig;

      // Update lastUsedAt without blocking the critical request path
      prisma.apiCredential
        .update({
          where: { id: credential.id },
          data: { lastUsedAt: new Date() },
        })
        .catch(() => {});

      next();
    } catch (error) {
      next(error);
    }
  };
};

export const requireScope = (...requiredScopes) => {
  return (req, res, next) => {
    if (!req.serviceCredential) {
      return next(new ApiError(401, "Service authentication required"));
    }

    const granted = new Set(req.serviceCredential.scopes || []);
    const hasAll = requiredScopes.every((scope) => granted.has(scope));

    if (!hasAll) {
      req.integrationMeta.errorCode = "INSUFFICIENT_SCOPE";
      return next(
        new ApiError(403, "API credential lacks required permission scope.")
      );
    }

    next();
  };
};
