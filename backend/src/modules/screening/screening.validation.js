import { z } from "zod";

const optionalFlagSchema = z
  .union([z.boolean(), z.number().int().min(0).max(1), z.enum(["0", "1", "true", "false"])])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (typeof val === "boolean") return val ? 1 : 0;
    if (typeof val === "number") return val ? 1 : 0;
    return val === "1" || val === "true" ? 1 : 0;
  });

export const evaluateScreeningSchema = z.object({
  transactionId: z.string().trim().min(1).optional(),
  referenceNumber: z.string().trim().min(1).optional(),
  senderAccountNumber: z
    .string({ required_error: "Sender account identifier is required" })
    .trim()
    .min(1, "Sender account identifier is required"),
  receiverAccountNumber: z
    .string({ required_error: "Receiver account identifier is required" })
    .trim()
    .min(1, "Receiver account identifier is required"),
  amount: z.coerce
    .number({
      required_error: "Amount is required",
      invalid_type_error: "Amount must be a number",
    })
    .positive("Amount must be greater than 0"),
  currency: z.string().trim().min(1).default("INR"),
  transactionType: z
    .enum(["UPI", "IMPS", "NEFT", "RTGS", "CARD"], {
      errorMap: () => ({ message: "Invalid transaction type" }),
    })
    .default("UPI"),
  deviceId: z.string().trim().min(1).default("DEV-DEFAULT"),
  deviceType: z.string().trim().min(1).default("Mobile"),
  ipAddress: z.string().trim().min(1).default("127.0.0.1"),
  city: z.string().trim().min(1).default("Mumbai"),
  state: z.string().trim().min(1).default("Maharashtra"),
  country: z.string().trim().min(1).default("India"),
  hour: z.coerce.number().int().min(0).max(23).optional(),
  isNewBeneficiary: optionalFlagSchema,
  isForeignIp: optionalFlagSchema,
  locationMismatch: optionalFlagSchema,
  paymentOutcome: z
    .enum(["UNKNOWN", "PENDING", "SETTLED", "CANCELLED", "DECLINED"])
    .optional()
    .default("UNKNOWN"),
});
