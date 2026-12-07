import express from "express";
import { saveTransaction, getAllTransactions, getTransactionById, uploadTransactions } from "./transaction.controller.js";
import { validateRequest, validateQuery } from "../../middleware/validateRequest.js";
import { createTransactionSchema, transactionQuerySchema } from "./transaction.validation.js";
import authorize from "../../middleware/authorize.js";
import verifyToken from "../../middleware/verifyToken.js";
import csvUpload from "../../middleware/upload.js";

const router = express.Router();

// Protected transaction creation
router.post(
    "/",
    verifyToken,
    authorize("ADMIN", "MANAGER", "ANALYST"),
    validateRequest(createTransactionSchema),
    saveTransaction
);

router.post(
    "/upload",
    verifyToken,
    authorize("ADMIN", "MANAGER"),
    csvUpload.single("file"),
    uploadTransactions
);

router.get(
    "/",
    verifyToken,
    authorize("ADMIN", "MANAGER", "ANALYST"),
    validateQuery(transactionQuerySchema),
    getAllTransactions
);

router.get(
    "/:id",
    verifyToken,
    authorize("ADMIN", "MANAGER", "ANALYST"),
    getTransactionById
);

export default router;