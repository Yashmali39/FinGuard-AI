import { z } from "zod";

const PROHIBITED_FIELD_NAMES = [
  "paymentOutcome",
  "password",
  "otp",
  "cvv",
  "cvc",
  "cardNumber",
  "pan",
  "pin",
  "balance",
  "accountBalance",
  "apiSecret",
  "settlementStatus",
];

const amountDecimalSchema = z
  .union([z.number(), z.string().trim()])
  .transform((val, ctx) => {
    const str = typeof val === "number" ? String(val) : val;
    if (!/^\d+(\.\d{1,2})?$/.test(str)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Amount must be a positive decimal with up to 2 decimal places",
      });
      return z.NEVER;
    }
    const num = Number(str);
    if (!Number.isFinite(num) || num <= 0 || num > 1_000_000_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Amount must be greater than 0 and within supported bounds",
      });
      return z.NEVER;
    }
    // Normalize exact decimal string to 2 decimal places for canonical hashing & Prisma.Decimal
    const [whole, frac = ""] = str.split(".");
    return `${whole.replace(/^0+(?=\d)/, "")}.${frac.padEnd(2, "0")}`;
  });

const locationSchema = z
  .object({
    city: z.string().trim().min(1).max(100).optional(),
    state: z.string().trim().min(1).max(100).optional(),
    country: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

const contextSchema = z
  .object({
    isNewBeneficiary: z.boolean().optional(),
    isForeignIp: z.boolean().optional(),
    locationMismatch: z.boolean().optional(),
  })
  .strict();

const occurredAtSchema = z
  .string()
  .trim()
  .refine((val) => {
    const parsed = new Date(val);
    if (Number.isNaN(parsed.getTime())) return false;
    // Reject absurd future timestamps beyond 5 minutes of clock skew
    return parsed.getTime() <= Date.now() + 5 * 60 * 1000;
  }, "occurredAt must be a valid ISO-8601 timestamp not in the future");

const baseScreeningShape = {
  amount: amountDecimalSchema,
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .refine(
      (val) => val === "INR",
      "Only INR currency is supported in Phase 2 due to INR-calibrated model features"
    )
    .default("INR"),
  transactionType: z.enum(["UPI", "IMPS", "NEFT", "RTGS", "CARD"], {
    errorMap: () => ({ message: "Unsupported transactionType" }),
  }),
  senderToken: z
    .string()
    .trim()
    .min(2, "senderToken is required")
    .max(120, "senderToken exceeds max length"),
  receiverToken: z
    .string()
    .trim()
    .min(2, "receiverToken is required")
    .max(120, "receiverToken exceeds max length"),
  deviceType: z.enum(["Mobile", "Desktop", "Tablet"], {
    errorMap: () => ({
      message: "deviceType must be one of Mobile, Desktop, or Tablet",
    }),
  }),
  deviceId: z.string().trim().min(1).max(120).optional(),
  ipAddress: z.string().trim().min(3).max(64).optional(),
  location: locationSchema.optional(),
  context: contextSchema.optional(),
};

const addProhibitedFieldChecks = (schema) =>
  schema.superRefine((data, ctx) => {
    for (const key of PROHIBITED_FIELD_NAMES) {
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `Field "${key}" is prohibited on transaction screening requests`,
        });
      }
    }
  });

export const externalScreeningSchema = addProhibitedFieldChecks(
  z
    .object({
      externalTransactionId: z
        .string()
        .trim()
        .min(3, "externalTransactionId must be at least 3 characters")
        .max(100, "externalTransactionId exceeds max length")
        .regex(
          /^[A-Za-z0-9._-]+$/,
          "externalTransactionId may contain only letters, numbers, dots, underscores, and hyphens"
        )
        .refine(
          (val) => !val.toUpperCase().startsWith("SBX-"),
          'Prefix "SBX-" is reserved for internal sandbox playground evaluations'
        ),
      occurredAt: occurredAtSchema,
      ...baseScreeningShape,
    })
    .strict()
);

export const sandboxScreeningSchema = addProhibitedFieldChecks(
  z
    .object({
      externalTransactionId: z
        .string()
        .trim()
        .min(3)
        .max(100)
        .regex(
          /^[A-Za-z0-9._-]+$/,
          "externalTransactionId may contain only letters, numbers, dots, underscores, and hyphens"
        )
        .optional(),
      occurredAt: occurredAtSchema.optional(),
      ...baseScreeningShape,
    })
    .strict()
);

export const validateIdempotencyHeader = (headerValue) => {
  if (typeof headerValue !== "string") return null;
  const trimmed = headerValue.trim();
  if (!/^[A-Za-z0-9._:-]{4,128}$/.test(trimmed)) return null;
  return trimmed;
};
