import jwt from "jsonwebtoken";
import prisma from "../lib/prisma.js";
import env from "../config/env.js";
import ApiError from "../utils/ApiError.js";

const verifyToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    let token = null;

    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.split(" ")[1];
    } else if (req.cookies && req.cookies.token) {
      token = req.cookies.token;
    }

    if (!token) {
      throw new ApiError(401, "Access token is required");
    }

    let decoded;
    try {
      decoded = jwt.verify(token, env.JWT_SECRET);
    } catch (err) {
      if (err.name === "TokenExpiredError") {
        throw new ApiError(401, "Token has expired. Please log in again.");
      }
      throw new ApiError(401, "Invalid access token");
    }

    const employee = await prisma.user.findUnique({
      where: {
        id: decoded.id,
      },
      select: {
        id: true,
        userId: true,
        name: true,
        email: true,
        role: true,
        department: true,
        isActive: true,
        lastLogin: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!employee) {
      throw new ApiError(401, "User belonging to this token no longer exists");
    }

    if (!employee.isActive) {
      throw new ApiError(
        403,
        "Your account has been deactivated. Please contact administrator."
      );
    }

    req.user = employee;

    next();
  } catch (error) {
    next(error);
  }
};

export default verifyToken;