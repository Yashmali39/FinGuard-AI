import prisma from "../../lib/prisma.js";
import ApiError from "../../utils/ApiError.js";

export const getAllAlerts = async (query = {}) => {
  const { status, severity, page = 1, limit = 20, includeSandbox = "false" } = query;
  const skip = (Number(page) - 1) * Number(limit);

  const where = {};
  if (includeSandbox !== "true") {
    where.transaction = { isSandbox: false };
  }
  if (status) where.status = status;
  if (severity) where.severity = severity;

  const [alerts, total] = await Promise.all([
    prisma.alert.findMany({
      where,
      include: {
        transaction: {
          include: {
            riskAssessment: true,
          },
        },
        assignedTo: {
          select: {
            id: true,
            userId: true,
            name: true,
            email: true,
            role: true,
          },
        },
        fraudCase: {
          select: {
            id: true,
            caseNumber: true,
            status: true,
            priority: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: Number(limit),
    }),
    prisma.alert.count({ where }),
  ]);

  return {
    alerts,
    pagination: {
      page: Number(page),
      limit: Number(limit),
      total,
      totalPages: Math.ceil(total / Number(limit)),
    },
  };
};

export const getAlertById = async (id) => {
  const alert = await prisma.alert.findUnique({
    where: { id },
    include: {
      transaction: {
        include: {
          riskAssessment: true,
        },
      },
      assignedTo: {
        select: {
          id: true,
          userId: true,
          name: true,
          email: true,
          role: true,
        },
      },
      fraudCase: {
        include: {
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
      },
    },
  });

  if (!alert) {
    throw new ApiError(404, "Alert not found");
  }

  return alert;
};

export const updateAlert = async (id, data) => {
  const { status, assignedToId } = data;

  const updateData = {};
  if (status) updateData.status = status;
  if (assignedToId !== undefined) updateData.assignedToId = assignedToId;

  const alert = await prisma.alert.update({
    where: { id },
    data: updateData,
    include: {
      assignedTo: {
        select: { id: true, name: true, email: true },
      },
    },
  });

  return alert;
};
