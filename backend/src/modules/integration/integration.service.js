import crypto from "node:crypto";
import prisma from "../../lib/prisma.js";
import env from "../../config/env.js";
import ApiError from "../../utils/ApiError.js";
import { generateApiCredentialSecret } from "../../utils/crypto.js";
import { recordAuditLog } from "../audit/audit.service.js";

const SAFE_CREDENTIAL_SELECT = {
  id: true,
  serviceIdentity: true,
  name: true,
  description: true,
  keyPrefix: true,
  scopes: true,
  status: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
  rotatedFromId: true,
  createdById: true,
  createdBy: {
    select: { id: true, name: true, email: true, userId: true },
  },
  createdAt: true,
  updatedAt: true,
};

const toServiceSlug = (name) => {
  const base = String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const suffix = crypto.randomBytes(3).toString("hex");
  return base.length >= 2 ? `${base}-${suffix}` : `svc-${suffix}`;
};

const buildDeploymentMetadata = () => {
  const base = env.PUBLIC_API_BASE_URL || null;
  return {
    environment: "SANDBOX",
    productionModeAvailable: false,
    notificationDeliveryEnabled: false,
    notificationDeliveryStatus: "DEFERRED_INACTIVE",
    publicApiBaseUrl: base,
    endpoints: base
      ? {
          screening: `${base}/screening/evaluate`,
          paymentOutcome: `${base}/transactions/outcome`,
          fraudFeedback: `${base}/transactions/feedback`,
        }
      : {
          screening: "/api/v1/screening/evaluate",
          paymentOutcome: "/api/v1/transactions/outcome",
          fraudFeedback: "/api/v1/transactions/feedback",
        },
  };
};

export const getBankConfig = async () => {
  const config = await prisma.bankConfig.findUnique({
    where: { singletonKey: "DEFAULT" },
    include: {
      updatedBy: {
        select: { id: true, name: true, email: true, userId: true },
      },
    },
  });

  return {
    config,
    deployment: buildDeploymentMetadata(),
  };
};

export const upsertBankConfig = async (payload, adminUser, correlationId = null) => {
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.bankConfig.findUnique({
      where: { singletonKey: "DEFAULT" },
    });

    const data = {
      bankName: payload.bankName,
      bankCode: payload.bankCode,
      technicalContactName: payload.technicalContactName,
      technicalContactEmail: payload.technicalContactEmail,
      officialWebsite: payload.officialWebsite ?? null,
      notificationEndpoint: payload.notificationEndpoint ?? null,
      notificationDeliveryEnabled: false,
      environment: "SANDBOX",
      isEnabled:
        payload.isEnabled !== undefined
          ? payload.isEnabled
          : existing?.isEnabled ?? false,
      updatedById: adminUser.id,
    };

    const saved = await tx.bankConfig.upsert({
      where: { singletonKey: "DEFAULT" },
      create: {
        singletonKey: "DEFAULT",
        ...data,
      },
      update: data,
      include: {
        updatedBy: {
          select: { id: true, name: true, email: true, userId: true },
        },
      },
    });

    await recordAuditLog(
      {
        eventType: existing ? "BANK_CONFIG_UPDATED" : "BANK_CONFIG_CREATED",
        actorType: "USER",
        actorId: adminUser.id,
        actorLabel: `${adminUser.name} (${adminUser.userId})`,
        resourceType: "BankConfig",
        resourceId: saved.id,
        summary: `${existing ? "Updated" : "Created"} single-bank configuration for ${saved.bankName} (${saved.bankCode})`,
        metadata: {
          bankName: saved.bankName,
          bankCode: saved.bankCode,
          environment: saved.environment,
          isEnabled: saved.isEnabled,
          hasNotificationEndpoint: Boolean(saved.notificationEndpoint),
        },
        correlationId,
      },
      tx
    );

    return saved;
  });

  return {
    config: result,
    deployment: buildDeploymentMetadata(),
  };
};

export const updateIntegrationStatus = async (isEnabled, adminUser, correlationId = null) => {
  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.bankConfig.findUnique({
      where: { singletonKey: "DEFAULT" },
    });

    if (!existing) {
      throw new ApiError(
        400,
        "Bank configuration must be saved before changing integration status.",
        { errorCode: "BANK_CONFIG_MISSING" }
      );
    }

    const saved = await tx.bankConfig.update({
      where: { singletonKey: "DEFAULT" },
      data: {
        isEnabled,
        updatedById: adminUser.id,
      },
      include: {
        updatedBy: {
          select: { id: true, name: true, email: true, userId: true },
        },
      },
    });

    await recordAuditLog(
      {
        eventType: isEnabled ? "INTEGRATION_ACTIVATED" : "INTEGRATION_DEACTIVATED",
        actorType: "USER",
        actorId: adminUser.id,
        actorLabel: `${adminUser.name} (${adminUser.userId})`,
        resourceType: "BankConfig",
        resourceId: saved.id,
        summary: `${isEnabled ? "Activated" : "Deactivated"} external screening integration for ${saved.bankName}`,
        metadata: {
          previousIsEnabled: existing.isEnabled,
          newIsEnabled: saved.isEnabled,
          environment: saved.environment,
        },
        correlationId,
      },
      tx
    );

    return saved;
  });

  return {
    config: updated,
    deployment: buildDeploymentMetadata(),
  };
};

export const listCredentials = async (query = {}) => {
  const { status } = query;
  const where = {};
  if (status && ["ACTIVE", "ROTATED", "REVOKED"].includes(status)) {
    where.status = status;
  }

  return prisma.apiCredential.findMany({
    where,
    select: SAFE_CREDENTIAL_SELECT,
    orderBy: { createdAt: "desc" },
  });
};

const MAX_AUTO_SERVICE_IDENTITY_ATTEMPTS = 10;

const acquireServiceIdentityLock = async (tx, serviceIdentity) => {
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(
      hashtextextended(${`api_credential_service_identity:${serviceIdentity}`}, 0)
    )
  `;
};

export const createCredential = async (
  payload,
  adminUser,
  correlationId = null,
  options = {}
) => {
  const { keyPrefix, rawKey, keyHash } = generateApiCredentialSecret();
  const expiresAt = payload.expiresInDays
    ? new Date(Date.now() + payload.expiresInDays * 24 * 60 * 60 * 1000)
    : null;
  const uniqueScopes = Array.from(new Set(payload.scopes));
  const generateSlugFn =
    typeof options.generateServiceSlug === "function"
      ? options.generateServiceSlug
      : toServiceSlug;
  const explicitServiceIdentity = payload.serviceIdentity || null;

  let credential;
  try {
    credential = await prisma.$transaction(async (tx) => {
      let resolvedServiceIdentity = explicitServiceIdentity;

      if (resolvedServiceIdentity) {
        await acquireServiceIdentityLock(tx, resolvedServiceIdentity);
        const existingService = await tx.apiCredential.findFirst({
          where: { serviceIdentity: resolvedServiceIdentity },
          select: { id: true },
        });
        if (existingService) {
          throw new ApiError(
            409,
            "serviceIdentity is already assigned to an existing service credential. Use credential rotation to replace keys or choose a distinct serviceIdentity.",
            { errorCode: "SERVICE_IDENTITY_IN_USE" }
          );
        }
      } else {
        let allocated = null;
        for (let attempt = 0; attempt < MAX_AUTO_SERVICE_IDENTITY_ATTEMPTS; attempt += 1) {
          const candidate = generateSlugFn(payload.name, attempt);
          await acquireServiceIdentityLock(tx, candidate);
          const existingService = await tx.apiCredential.findFirst({
            where: { serviceIdentity: candidate },
            select: { id: true },
          });
          if (!existingService) {
            allocated = candidate;
            break;
          }
        }

        if (!allocated) {
          throw new ApiError(
            409,
            "Unable to allocate a unique serviceIdentity concurrently. Please retry or supply a distinct serviceIdentity.",
            { errorCode: "SERVICE_IDENTITY_GENERATION_CONFLICT", retryable: true }
          );
        }

        resolvedServiceIdentity = allocated;
      }

      const created = await tx.apiCredential.create({
        data: {
          serviceIdentity: resolvedServiceIdentity,
          name: payload.name,
          description: payload.description ?? null,
          keyPrefix,
          keyHash,
          scopes: uniqueScopes,
          status: "ACTIVE",
          expiresAt,
          createdById: adminUser.id,
        },
        select: SAFE_CREDENTIAL_SELECT,
      });

      await recordAuditLog(
        {
          eventType: "API_CREDENTIAL_CREATED",
          actorType: "USER",
          actorId: adminUser.id,
          actorLabel: `${adminUser.name} (${adminUser.userId})`,
          resourceType: "ApiCredential",
          resourceId: created.id,
          summary: `Created API credential "${created.name}" (${created.keyPrefix}...)`,
          metadata: {
            serviceIdentity: created.serviceIdentity,
            keyPrefix: created.keyPrefix,
            scopes: created.scopes,
            expiresAt: created.expiresAt,
          },
          correlationId,
        },
        tx
      );

      return created;
    });
  } catch (err) {
    if (err?.code === "P2002") {
      throw new ApiError(
        409,
        "serviceIdentity is already assigned to an existing service credential. Use credential rotation to replace keys or choose a distinct serviceIdentity.",
        { errorCode: "SERVICE_IDENTITY_IN_USE" }
      );
    }
    throw err;
  }

  return {
    credential,
    rawKey,
  };
};

export const rotateCredential = async (
  credentialId,
  payload,
  adminUser,
  correlationId = null
) => {
  const { keyPrefix, rawKey, keyHash } = generateApiCredentialSecret();

  return prisma.$transaction(async (tx) => {
    // Row-lock the credential so concurrent rotation/revocation cannot both succeed
    const locked = await tx.$queryRaw`
      SELECT id, status FROM "ApiCredential" WHERE id = ${credentialId} FOR UPDATE
    `;

    if (!locked || locked.length === 0) {
      throw new ApiError(404, "API credential not found", {
        errorCode: "CREDENTIAL_NOT_FOUND",
      });
    }

    const existing = await tx.apiCredential.findUnique({
      where: { id: credentialId },
    });

    if (existing.status !== "ACTIVE") {
      throw new ApiError(409, "Only ACTIVE credentials can be rotated.", {
        errorCode: "CREDENTIAL_NOT_ACTIVE",
      });
    }

    const now = new Date();
    const updateOld = await tx.apiCredential.updateMany({
      where: { id: existing.id, status: "ACTIVE" },
      data: {
        status: "ROTATED",
        revokedAt: now,
      },
    });

    if (updateOld.count !== 1) {
      throw new ApiError(409, "Credential was already rotated or revoked concurrently.", {
        errorCode: "CREDENTIAL_ROTATION_CONFLICT",
      });
    }

    const expiresAt = payload.expiresInDays
      ? new Date(Date.now() + payload.expiresInDays * 24 * 60 * 60 * 1000)
      : existing.expiresAt;

    const replacement = await tx.apiCredential.create({
      data: {
        serviceIdentity: existing.serviceIdentity,
        name: existing.name,
        description:
          payload.description !== undefined ? payload.description : existing.description,
        keyPrefix,
        keyHash,
        scopes: existing.scopes,
        status: "ACTIVE",
        expiresAt,
        rotatedFromId: existing.id,
        createdById: adminUser.id,
      },
      select: SAFE_CREDENTIAL_SELECT,
    });

    await recordAuditLog(
      {
        eventType: "API_CREDENTIAL_ROTATED",
        actorType: "USER",
        actorId: adminUser.id,
        actorLabel: `${adminUser.name} (${adminUser.userId})`,
        resourceType: "ApiCredential",
        resourceId: replacement.id,
        summary: `Rotated API credential "${existing.name}" from ${existing.keyPrefix} to ${replacement.keyPrefix}`,
        metadata: {
          previousCredentialId: existing.id,
          previousKeyPrefix: existing.keyPrefix,
          newCredentialId: replacement.id,
          newKeyPrefix: replacement.keyPrefix,
          serviceIdentity: replacement.serviceIdentity,
          scopes: replacement.scopes,
        },
        correlationId,
      },
      tx
    );

    return {
      credential: replacement,
      rotatedFromId: existing.id,
      rawKey,
    };
  });
};

export const revokeCredential = async (credentialId, adminUser, correlationId = null) => {
  return prisma.$transaction(async (tx) => {
    // Row-lock the credential so concurrent revocation/rotation cannot both transition it
    const locked = await tx.$queryRaw`
      SELECT id, status FROM "ApiCredential" WHERE id = ${credentialId} FOR UPDATE
    `;

    if (!locked || locked.length === 0) {
      throw new ApiError(404, "API credential not found", {
        errorCode: "CREDENTIAL_NOT_FOUND",
      });
    }

    if (locked[0].status !== "ACTIVE") {
      throw new ApiError(409, `Credential is already ${locked[0].status}.`, {
        errorCode: "CREDENTIAL_ALREADY_INACTIVE",
      });
    }

    const now = new Date();
    const conditionalUpdate = await tx.apiCredential.updateMany({
      where: { id: credentialId, status: "ACTIVE" },
      data: {
        status: "REVOKED",
        revokedAt: now,
      },
    });

    if (conditionalUpdate.count !== 1) {
      throw new ApiError(409, "Credential was already rotated or revoked concurrently.", {
        errorCode: "CREDENTIAL_STATUS_CONFLICT",
      });
    }

    const updated = await tx.apiCredential.findUnique({
      where: { id: credentialId },
      select: SAFE_CREDENTIAL_SELECT,
    });

    await recordAuditLog(
      {
        eventType: "API_CREDENTIAL_REVOKED",
        actorType: "USER",
        actorId: adminUser.id,
        actorLabel: `${adminUser.name} (${adminUser.userId})`,
        resourceType: "ApiCredential",
        resourceId: updated.id,
        summary: `Revoked API credential "${updated.name}" (${updated.keyPrefix}...)`,
        metadata: {
          serviceIdentity: updated.serviceIdentity,
          keyPrefix: updated.keyPrefix,
          revokedAt: updated.revokedAt,
        },
        correlationId,
      },
      tx
    );

    return updated;
  });
};
