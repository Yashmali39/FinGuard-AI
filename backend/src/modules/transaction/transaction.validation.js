import { z } from "zod";

export const createTransactionSchema = z.object({
  transactionId: z
    .string()
    .trim()
    .min(1, "Transaction ID is required"),

  referenceNumber: z
    .string()
    .trim()
    .min(1, "Reference number is required"),

  senderAccountNumber: z
    .string()
    .trim()
    .min(1, "Sender account number is required"),

  receiverAccountNumber: z
    .string()
    .trim()
    .min(1, "Receiver account number is required"),

  amount: z
    .number({
      required_error: "Amount is required",
      invalid_type_error: "Amount must be a number",
    })
    .positive("Amount must be greater than 0"),

  currency: z
    .string()
    .trim()
    .min(1, "Currency is required")
    .default("INR"),

  transactionType: z.enum(
    ["UPI", "IMPS", "NEFT", "RTGS", "CARD"],
    {
      errorMap: () => ({
        message: "Invalid transaction type",
      }),
    }
  ),

  deviceId: z
    .string()
    .trim()
    .min(1, "Device ID is required"),

  deviceType: z
    .string()
    .trim()
    .min(1, "Device type is required"),

  ipAddress: z
    .string()
    .trim()
    .min(1, "IP address is required"),

  city: z
    .string()
    .trim()
    .optional()
    .default("Mumbai"),

  state: z
    .string()
    .trim()
    .optional()
    .default("Maharashtra"),

  country: z
    .string()
    .trim()
    .optional()
    .default("India"),

  status: z
    .enum(["PENDING", "SCREENED", "UNDER_REVIEW", "COMPLETED", "REJECTED"])
    .optional()
    .default("PENDING"),

  screeningDecision: z
    .enum(["APPROVE", "STEP_UP", "DECLINE"])
    .optional(),

  paymentOutcome: z
    .enum(["UNKNOWN", "PENDING", "SETTLED", "CANCELLED", "DECLINED"])
    .optional()
    .default("UNKNOWN"),
});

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
  screeningDecision: z
    .enum(["APPROVE", "STEP_UP", "DECLINE"])
    .optional(),
  paymentOutcome: z
    .enum(["UNKNOWN", "PENDING", "SETTLED", "CANCELLED", "DECLINED"])
    .optional(),
  riskCategory: z
    .enum(["SAFE", "SUSPICIOUS", "FRAUD"])
    .optional(),
  transactionType: z
    .enum(["UPI", "IMPS", "NEFT", "RTGS", "CARD"])
    .optional(),
  currency: z.string().trim().optional(),
  minAmount: z.coerce.number().positive().optional(),
  maxAmount: z.coerce.number().positive().optional(),
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
});