import asyncHandler from "../../utils/asyncHandler.js";
import * as screeningService from "./screening.service.js";

export const evaluateScreening = asyncHandler(async (req, res) => {
  const result = await screeningService.screenTransaction(req.body);

  res.status(200).json({
    success: true,
    message: "Transaction screened successfully",
    data: result,
  });
});
