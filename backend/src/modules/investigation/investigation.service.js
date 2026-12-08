import prisma from "../../lib/prisma.js";
import ApiError from "../../utils/ApiError.js";

export const getAllCases = async (query = {}) => {
  const { status, priority, assignedToId, page = 1, limit = 20, includeSandbox = "false" } = query;
  const skip = (Number(page) - 1) * Number(limit);

  const where = {};
  if (includeSandbox !== "true") {
    where.alert = { transaction: { isSandbox: false } };
  }
  if (status) where.status = status;
  if (priority) where.priority = priority;
  if (assignedToId) where.assignedToId = assignedToId;

  const [cases, total] = await Promise.all([
    prisma.fraudCase.findMany({
      where,
      include: {
        assignedTo: {
          select: {
            id: true,
            userId: true,
            name: true,
            email: true,
            role: true,
          },
        },
        alert: {
          include: {
            transaction: {
              include: {
                riskAssessment: true,
              },
            },
          },
        },
        _count: {
          select: { investigationNotes: true },
        },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: Number(limit),
    }),
    prisma.fraudCase.count({ where }),
  ]);

  return {
    cases,
    pagination: {
      page: Number(page),
      limit: Number(limit),
      total,
      totalPages: Math.ceil(total / Number(limit)),
    },
  };
};

export const getCaseById = async (id) => {
  const fraudCase = await prisma.fraudCase.findUnique({
    where: { id },
    include: {
      assignedTo: {
        select: {
          id: true,
          userId: true,
          name: true,
          email: true,
          role: true,
          department: true,
        },
      },
      alert: {
        include: {
          transaction: {
            include: {
              riskAssessment: true,
            },
          },
        },
      },
      investigationNotes: {
        include: {
          user: {
            select: {
              id: true,
              name: true,
              role: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!fraudCase) {
    throw new ApiError(404, "Investigation case not found");
  }

  return fraudCase;
};

export const updateCase = async (id, data) => {
  const { status, priority, assignedToId, description } = data;

  const updateData = {};
  if (status) {
    updateData.status = status;
    if (status === "CLOSED" || status === "CONFIRMED_FRAUD") {
      updateData.closedAt = new Date();
    }
  }
  if (priority) updateData.priority = priority;
  if (assignedToId) updateData.assignedToId = assignedToId;
  if (description) updateData.description = description;

  const updatedCase = await prisma.fraudCase.update({
    where: { id },
    data: updateData,
    include: {
      assignedTo: {
        select: { id: true, name: true, email: true },
      },
    },
  });

  return updatedCase;
};

export const addCaseNote = async (caseId, { userId, content }) => {
  if (!content || !content.trim()) {
    throw new ApiError(400, "Investigation note content cannot be empty");
  }

  const fraudCase = await prisma.fraudCase.findUnique({ where: { id: caseId } });
  if (!fraudCase) {
    throw new ApiError(404, "Investigation case not found");
  }

  const note = await prisma.investigationNote.create({
    data: {
      fraudCaseId: caseId,
      userId,
      content: content.trim(),
    },
    include: {
      user: {
        select: { id: true, name: true, role: true },
      },
    },
  });

  return note;
};
