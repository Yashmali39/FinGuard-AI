import express from "express";
import { createUser, getAllUsers, getUserById, updateUserStatus } from "./user.controller.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { createUserSchema } from "./user.validation.js";
import verifyToken from "../../middleware/verifyToken.js";
import authorize from "../../middleware/authorize.js";

const router = express.Router();

router.post(
    "/",
    verifyToken,
    authorize("ADMIN"),
    validateRequest(createUserSchema),
    createUser
);

router.get(
    "/",
    verifyToken,
    authorize("ADMIN", "MANAGER", "ANALYST"),
    getAllUsers
);

router.get(
    "/:id",
    verifyToken,
    authorize("ADMIN", "MANAGER", "ANALYST"),
    getUserById
);

router.patch(
    "/:id/status",
    verifyToken,
    authorize("ADMIN"),
    updateUserStatus
);

export default router;