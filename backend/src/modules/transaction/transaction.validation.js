import { z } from "zod";

const amountSchema = z
  .union([z.number(), z.string().trim()])
  .transform((val, ctx) => {
    const str = typeof val === "number" ? String(val) : val;
    if (!/^\d+(\.\d{1,2})?$/.test(str) || Number(str) <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Amount must be a positive decimal",
      });
      return z.NEVER;
    }
    const [whole, frac = ""] = str.split(".");
    return `${whole.replace(/^0+(?=\d)/, "")}.${frac.padEnd(2, "0")}`;
  });

const optionalNullableString = (maxLen = 120) =>
  z
    .union([z.string().trim().max(maxLen), z.null(), z.undefined()])
    .transform((val) => (val === "" || val === undefined ? null : val))
    .optional();

/**
 * Historical transaction ingestion schema (manual or CSV).
 * Deliberately excludes screeningDecision, paymentOutcome, status, and isSandbox
 * so historical imports cannot forge screened decisions or settlement outcomes.
 */
export const createTransactionSchema = z
  .object({
    transactionId: z
      .string()
      .trim()
      .min(1, "Transaction ID is required")
      .max(100)
      .refine(
        (val) => !val.toUpperCase().startsWith("SBX-"),
        'Prefix "SBX-" is reserved for sandbox playground records'
      ),

    referenceNumber: z
      .string()
      .trim()
      .min(1, "Reference number is required")
      .max(100),

    senderAccountNumber: z
      .string()
      .trim()
      .min(1, "Sender account number is required")
      .max(120),

    receiverAccountNumber: z
      .string()
      .trim()
      .min(1, "Receiver account number is required")
      .max(120),

    amount: amountSchema,

    currency: z
      .string()
      .trim()
      .toUpperCase()
      .min(3)
      .max(3)
      .default("INR"),

    transactionType: z.enum(["UPI", "IMPS", "NEFT", "RTGS", "CARD"], {
      errorMap: () => ({
        message: "Invalid transaction type",
      }),
    }),

    deviceId: optionalNullableString(120),
    deviceType: optionalNullableString(60),
    ipAddress: optionalNullableString(64),
    city: optionalNullableString(100),
    state: optionalNullableString(100),
    country: optionalNullableString(100),
    occurredAt: z
      .string()
      .trim()
      .refine((val) => !Number.isNaN(new Date(val).getTime()), "Invalid occurredAt timestamp")
      .optional(),
  })
  .strict();

export const paymentOutcomeSchema = z
  .object({
    eventId: z
      .string()
      .trim()
      .min(3, "eventId is required")
      .max(100)
      .regex(/^[A-Za-z0-9._:-]+$/, "Invalid eventId format"),
    externalTransactionId: z
      .string()
      .trim()
      .min(3, "externalTransactionId is required")
      .max(100),
    assessmentId: z.string().trim().min(3).max(100).optional(),
    paymentOutcome: z.enum(["PENDING", "SETTLED", "CANCELLED", "DECLINED"], {
      errorMap: () => ({
        message: "paymentOutcome must be PENDING, SETTLED, CANCELLED, or DECLINED",
      }),
    }),
    occurredAt: z
      .string()
      .trim()
      .refine((val) => {
        const parsed = new Date(val);
        return !Number.isNaN(parsed.getTime()) && parsed.getTime() <= Date.now() + 5 * 60 * 1000;
      }, "occurredAt must be a valid ISO-8601 timestamp not in the future"),
  })
  .strict();

export const fraudFeedbackSchema = z
  .object({
    eventId: z
      .string()
      .trim()
      .min(3, "eventId is required")
      .max(100)
      .regex(/^[A-Za-z0-9._:-]+$/, "Invalid eventId format"),
    externalTransactionId: z
      .string()
      .trim()
      .min(3, "externalTransactionId is required")
      .max(100),
    label: z.enum(["CONFIRMED_FRAUD", "CONFIRMED_LEGITIMATE", "INCONCLUSIVE"], {
      errorMap: () => ({
        message: "label must be CONFIRMED_FRAUD, CONFIRMED_LEGITIMATE, or INCONCLUSIVE",
      }),
    }),
    reason: z
      .string()
      .trim()
      .min(3, "Feedback reason is required")
      .max(500),
    occurredAt: z
      .string()
      .trim()
      .refine((val) => {
        const parsed = new Date(val);
        return !Number.isNaN(parsed.getTime()) && parsed.getTime() <= Date.now() + 5 * 60 * 1000;
      }, "occurredAt must be a valid ISO-8601 timestamp not in the future"),
  })
  .strict();

export const transactionQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(10),
  sortBy: z
    .enum(["createdAt", "amount", "transactionType", "status", "transactionId"])
    .default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
  search: z.string().trim().optional(),
  status: z
    .enum(["PENDING", "SCREENED", "UNDER_REVIEW", "COMPLETED", "REJECTED"])
    .optional(),
  screeningDecision: z.enum(["APPROVE", "STEP_UP", "DECLINE"]).optional(),
  paymentOutcome: z
    .enum(["UNKNOWN", "PENDING", "SETTLED", "CANCELLED", "DECLINED"])
    .optional(),
  riskCategory: z.enum(["SAFE", "SUSPICIOUS", "FRAUD"]).optional(),
  transactionType: z
    .enum(["UPI", "IMPS", "NEFT", "RTGS", "CARD"])
    .optional(),
  ingestionSource: z
    .enum(["REALTIME_SCREENING", "HISTORICAL_IMPORT", "SANDBOX_PLAYGROUND", "LEGACY_PHASE1"])
    .optional(),
  includeSandbox: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  currency: z.string().trim().optional(),
  minAmount: z.coerce.number().positive().optional(),
  maxAmount: z.coerce.number().positive().optional(),
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
});
