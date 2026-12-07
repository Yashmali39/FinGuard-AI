import bcrypt from "bcrypt";
import prisma from "../../lib/prisma.js";
import ApiError from "../../utils/ApiError.js";

export const createUser = async (userData) => {
    const existingUser = await prisma.user.findUnique({
        where: {
            email: userData.email,
        },
    });

    if (existingUser) {
        throw new ApiError(409, "Email already exists.");
    }

    // Find all EMP-formatted IDs and safely determine the true maximum numerical suffix
    const users = await prisma.user.findMany({
        select: { userId: true },
        where: { userId: { startsWith: "EMP" } },
    });

    let maxNumber = 0;
    for (const u of users) {
        const match = u.userId.match(/^EMP(\d+)$/);
        if (match) {
            const num = parseInt(match[1], 10);
            if (!isNaN(num) && num > maxNumber) {
                maxNumber = num;
            }
        }
    }

    const nextUserId = "EMP" + String(maxNumber + 1).padStart(4, "0");

    const hashedPassword = await bcrypt.hash(
        userData.password,
        10
    );

    const user = await prisma.user.create({
        data: {
            userId: nextUserId,
            name: userData.name,
            email: userData.email,
            password: hashedPassword,
            role: userData.role,
            department: userData.department,
        },
        select: {
            id: true,
            userId: true,
            name: true,
            email: true,
            role: true,
            department: true,
            isActive: true,
            createdAt: true,
            updatedAt: true,
        },
    });

    return user;
};

export const getAllUsers = async (query = {}) => {
    const { role, department, search, page = 1, limit = 20 } = query;
    const skip = (Number(page) - 1) * Number(limit);

    const where = {};
    if (role) where.role = role;
    if (department) where.department = department;
    if (search) {
        where.OR = [
            { name: { contains: search, mode: "insensitive" } },
            { email: { contains: search, mode: "insensitive" } },
            { userId: { contains: search, mode: "insensitive" } },
        ];
    }

    const [users, total] = await Promise.all([
        prisma.user.findMany({
            where,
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
            },
            orderBy: { createdAt: "desc" },
            skip,
            take: Number(limit),
        }),
        prisma.user.count({ where }),
    ]);

    return {
        users,
        pagination: {
            page: Number(page),
            limit: Number(limit),
            total,
            totalPages: Math.ceil(total / Number(limit)),
        },
    };
};

export const getUserById = async (id) => {
    const user = await prisma.user.findUnique({
        where: { id },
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
        },
    });

    if (!user) {
        throw new ApiError(404, "User not found");
    }

    return user;
};

export const updateUserStatus = async (id, isActive) => {
    const user = await prisma.user.update({
        where: { id },
        data: { isActive },
        select: {
            id: true,
            userId: true,
            name: true,
            email: true,
            role: true,
            department: true,
            isActive: true,
            updatedAt: true,
        },
    });

    return user;
};