import asyncHandler from "../../utils/asyncHandler.js";
import * as userService from "./user.service.js";

export const createUser = asyncHandler(async (req, res) => {
  const user = await userService.createUser(req.body);

  res.status(201).json({
    success: true,
    message: "Employee created successfully.",
    data: user,
  });
});

export const getAllUsers = asyncHandler(async (req, res) => {
  const result = await userService.getAllUsers(req.query);

  res.status(200).json({
    success: true,
    message: "Users fetched successfully.",
    data: result.users,
    pagination: result.pagination,
  });
});

export const getUserById = asyncHandler(async (req, res) => {
  const user = await userService.getUserById(req.params.id);

  res.status(200).json({
    success: true,
    message: "User fetched successfully.",
    data: user,
  });
});

export const updateUserStatus = asyncHandler(async (req, res) => {
  const { isActive } = req.body;
  const user = await userService.updateUserStatus(req.params.id, Boolean(isActive));

  res.status(200).json({
    success: true,
    message: "User status updated successfully.",
    data: user,
  });
});