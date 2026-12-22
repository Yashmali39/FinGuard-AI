import { z } from "zod";

export const updateActivePolicySchema = z
  .object({
    name: z.string().trim().min(3, "Policy name must be at least 3 characters").max(120).optional(),
    suspicionThreshold: z
      .number({ required_error: "suspicionThreshold is required" })
      .int("suspicionThreshold must be an integer")
      .min(1, "suspicionThreshold must be between 1 and 100")
      .max(100, "suspicionThreshold must be between 1 and 100"),
    scoreBasedDeclineEnabled: z.boolean({
      required_error: "scoreBasedDeclineEnabled must be boolean",
    }),
    declineThreshold: z
      .number()
      .int("declineThreshold must be an integer")
      .min(2, "declineThreshold must be between 2 and 100")
      .max(100, "declineThreshold must be between 2 and 100")
      .nullable()
      .optional(),
    changeReason: z
      .string({ required_error: "changeReason is required" })
      .trim()
      .min(3, "changeReason must be at least 3 characters")
      .max(500, "changeReason exceeds 500 characters"),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.scoreBasedDeclineEnabled) {
      if (data.declineThreshold === null || data.declineThreshold === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["declineThreshold"],
          message: "declineThreshold is required when scoreBasedDeclineEnabled is true",
        });
        return;
      }
      if (data.declineThreshold <= data.suspicionThreshold) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["declineThreshold"],
          message: "declineThreshold must be strictly greater than suspicionThreshold",
        });
      }
    } else if (data.declineThreshold !== null && data.declineThreshold !== undefined) {
      if (data.declineThreshold <= data.suspicionThreshold) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["declineThreshold"],
          message: "Inactive declineThreshold, when provided, must exceed suspicionThreshold",
        });
      }
    }
  });

export const restorePolicySchema = z
  .object({
    changeReason: z
      .string({ required_error: "changeReason is required" })
      .trim()
      .min(3, "changeReason must be at least 3 characters")
      .max(500, "changeReason exceeds 500 characters"),
  })
  .strict();
