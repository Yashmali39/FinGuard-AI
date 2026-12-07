import { PrismaClient, Role, Department } from "@prisma/client";
import bcrypt from "bcrypt";
import env from "../src/config/env.js";

const prisma = new PrismaClient();

async function main() {
  // 1. Seed Admin
  const existingAdmin = await prisma.user.findUnique({
    where: {
      email: env.DEFAULT_ADMIN_EMAIL,
    },
  });

  if (!existingAdmin) {
    const hashedPassword = await bcrypt.hash(
      env.DEFAULT_ADMIN_PASSWORD,
      10
    );

    await prisma.user.create({
      data: {
        userId: "EMP0001",
        name: "System Administrator",
        email: env.DEFAULT_ADMIN_EMAIL,
        password: hashedPassword,
        role: Role.ADMIN,
        department: Department.FRAUD_INVESTIGATION,
        isActive: true,
      },
    });
    console.log("Default Admin Created Successfully!");
  } else {
    console.log("Admin already exists.");
  }

  // 2. Seed Default Analyst
  const existingAnalyst = await prisma.user.findUnique({
    where: { email: "rahul@finguard.ai" },
  });

  if (!existingAnalyst) {
    const analystPassword = await bcrypt.hash("Analyst@123", 10);
    await prisma.user.create({
      data: {
        userId: "EMP0002",
        name: "Rahul Sharma",
        email: "rahul@finguard.ai",
        password: analystPassword,
        role: Role.ANALYST,
        department: Department.FRAUD_INVESTIGATION,
        isActive: true,
      },
    });
    console.log("Default Analyst Created Successfully!");
  }

  // 3. Seed Dummy Bank Accounts
  const initialAccounts = [
    {
      accountNumber: "ACC100101",
      accountHolder: "Aarav Patel",
      balance: 75000.00,
      currency: "INR",
      phone: "+91 98765 43210",
      email: "aarav.patel@dummybank.com",
    },
    {
      accountNumber: "ACC100102",
      accountHolder: "Priya Sharma",
      balance: 150000.00,
      currency: "INR",
      phone: "+91 98123 45678",
      email: "priya.sharma@dummybank.com",
    },
    {
      accountNumber: "ACC100103",
      accountHolder: "Rohan Verma",
      balance: 25000.00,
      currency: "INR",
      phone: "+91 99887 76655",
      email: "rohan.verma@dummybank.com",
    },
    {
      accountNumber: "ACC999999",
      accountHolder: "Suspicious Mule Account",
      balance: 2000.00,
      currency: "INR",
      phone: "+91 91111 22222",
      email: "mule999@burner.com",
    },
  ];

  for (const acc of initialAccounts) {
    const exists = await prisma.bankAccount.findUnique({
      where: { accountNumber: acc.accountNumber },
    });
    if (!exists) {
      await prisma.bankAccount.create({ data: acc });
    }
  }
  console.log("Simulated Bank Accounts Seeded Successfully!");
}

main()
  .catch((error) => {
    console.error("Error while seeding:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });