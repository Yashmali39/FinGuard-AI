// Re-export singleton Prisma client from lib to avoid duplicate connection pools
import prisma from "../lib/prisma.js";

export default prisma;