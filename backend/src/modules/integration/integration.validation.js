import { z } from "zod";

const validateSafeHttpUrl = (value, ctx) => {
  if (value === null || value === undefined || value === "") return;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Must be a valid HTTP or HTTPS URL",
    });
    return;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "URL scheme must be http or https",
    });
  }

  if (parsed.username || parsed.password) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Embedded credentials are not permitted in URLs",
    });
  }
};

const optionalSafeUrlSchema = z
  .union([z.string().trim().max(500), z.null(), z.undefined()])
  .transform((val) => (val === "" || val === undefined ? null : val))
  .superRefine(validateSafeHttpUrl);

export const bankConfigUpsertSchema = z
  .object({
    bankName: z.string().trim().min(2, "Bank name is required").max(120),
    bankCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{2,32}$/, "Bank code must be 2-32 alphanumeric characters"),
    technicalContactName: z
      .string()
      .trim()
      .min(2, "Technical contact name is required")
      .max(120),
    technicalContactEmail: z
      .string()
      .trim()
      .email("Valid technical contact email is required")
      .max(160),
    officialWebsite: optionalSafeUrlSchema.optional(),
    notificationEndpoint: optionalSafeUrlSchema.optional(),
    isEnabled: z.boolean().optional(),
    environment: z
      .literal("SANDBOX", {
        errorMap: () => ({
          message: "Environment is locked to SANDBOX in Phase 2 until model validation is complete.",
        }),
      })
      .optional(),
  })
  .strict();

export const bankConfigStatusSchema = z
  .object({
    isEnabled: z.boolean(),
  })
  .strict();

export const createCredentialSchema = z
  .object({
    name: z.string().trim().min(2, "Service name is required").max(100),
    serviceIdentity: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        /^[a-z0-9][a-z0-9_-]{1,63}$/,
        "Service identity must be 2-64 lowercase alphanumeric, hyphen, or underscore characters"
      )
      .optional(),
    description: z
      .union([z.string().trim().max(300), z.null(), z.undefined()])
      .transform((val) => (val === "" || val === undefined ? null : val))
      .optional(),
    scopes: z
      .array(z.enum(["SCREENING_WRITE", "OUTCOME_WRITE", "FEEDBACK_WRITE"]))
      .min(1, "At least one API scope is required")
      .max(3),
    expiresInDays: z.coerce.number().int().min(1).max(365).optional(),
  })
  .strict();

export const rotateCredentialSchema = z
  .object({
    description: z
      .union([z.string().trim().max(300), z.null(), z.undefined()])
      .transform((val) => (val === "" || val === undefined ? undefined : val))
      .optional(),
    expiresInDays: z.coerce.number().int().min(1).max(365).optional(),
  })
  .strict();
