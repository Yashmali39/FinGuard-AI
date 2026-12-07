import asyncHandler from "../../utils/asyncHandler.js";
import * as investigationService from "./investigation.service.js";

export const getAllCases = asyncHandler(async (req, res) => {
  const result = await investigationService.getAllCases(req.query);
  res.status(200).json({
    success: true,
    data: result.cases,
    pagination: result.pagination,
  });
});

export const getCaseById = asyncHandler(async (req, res) => {
  const fraudCase = await investigationService.getCaseById(req.params.id);
  res.status(200).json({
    success: true,
    data: fraudCase,
  });
});

export const updateCase = asyncHandler(async (req, res) => {
  const updatedCase = await investigationService.updateCase(req.params.id, req.body);
  res.status(200).json({
    success: true,
    message: "Investigation case updated successfully",
    data: updatedCase,
  });
});

export const addNote = asyncHandler(async (req, res) => {
  const note = await investigationService.addCaseNote(req.params.id, {
    userId: req.user.id,
    content: req.body.content,
  });
  res.status(201).json({
    success: true,
    message: "Investigation note added successfully",
    data: note,
  });
});
