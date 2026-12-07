import prisma from "../../lib/prisma.js";
import ApiError from "../../utils/ApiError.js";
import { screenTransaction, verifyStepUpOtp } from "../screening/screening.service.js";

/**
 * Dummy Banking System — Service Layer
 * Simulates core banking operations: accounts, balances, funds transfers,
 * and seamless integration with the FinGuard AI fraud screening intermediary.
 */

export const getAccounts = async () => {
  return prisma.bankAccount.findMany({
    orderBy: { accountNumber: "asc" },
  });
};

export const getAccountByNumber = async (accountNumber) => {
  const account = await prisma.bankAccount.findUnique({
    where: { accountNumber },
  });

  if (!account) {
    throw new ApiError(404, `Bank account ${accountNumber} not found.`);
  }

  return account;
};

export const getAccountTransactions = async (accountNumber) => {
  const transactions = await prisma.transaction.findMany({
    where: {
      OR: [
        { senderAccountNumber: accountNumber },
        { receiverAccountNumber: accountNumber },
      ],
    },
    include: {
      riskAssessment: true,
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return transactions;
};

export const initiateTransfer = async (transferData) => {
  const {
    senderAccountNumber,
    receiverAccountNumber,
    amount,
    transactionType = "UPI",
    deviceId = "DEVICE-WEB-01",
    deviceType = "Mobile",
    ipAddress = "127.0.0.1",
    city = "Mumbai",
    state = "Maharashtra",
    country = "India",
  } = transferData;

  const numAmount = Number(amount);

  if (!numAmount || numAmount <= 0) {
    throw new ApiError(400, "Transfer amount must be greater than 0");
  }

  if (senderAccountNumber === receiverAccountNumber) {
    throw new ApiError(400, "Sender and recipient accounts cannot be identical.");
  }

  // 1. Fetch and Validate Sender Account
  const sender = await prisma.bankAccount.findUnique({
    where: { accountNumber: senderAccountNumber },
  });

  if (!sender) {
    throw new ApiError(404, `Sender account ${senderAccountNumber} not found.`);
  }

  if (!sender.isActive) {
    throw new ApiError(403, "Sender account is inactive or frozen.");
  }

  if (Number(sender.balance) < numAmount) {
    throw new ApiError(400, `Insufficient funds. Current balance: ₹${Number(sender.balance).toLocaleString("en-IN")}, Transfer amount: ₹${numAmount.toLocaleString("en-IN")}`);
  }

  // 2. Fetch and Validate Receiver Account
  const receiver = await prisma.bankAccount.findUnique({
    where: { accountNumber: receiverAccountNumber },
  });

  if (!receiver) {
    throw new ApiError(404, `Beneficiary account ${receiverAccountNumber} not found.`);
  }

  if (!receiver.isActive) {
    throw new ApiError(400, "Beneficiary account is invalid or frozen.");
  }

  // 3. Generate Unique Transaction & Reference IDs
  const transactionId = `TXN${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const referenceNumber = `REF${Date.now()}${Math.floor(Math.random() * 1000)}`;

  // 4. Send to FinGuard AI for Real-Time Fraud Screening
  const screening = await screenTransaction({
    deviceId,
    deviceType,
    ipAddress,
    city,
    state,
    country,
    ...transferData,
    transactionId,
    referenceNumber,
    senderAccountNumber,
    receiverAccountNumber,
    amount: numAmount,
    currency: "INR",
    transactionType,
  });

  // 5. Execute Outcome Based on Screening Decision
  if (screening.decision === "APPROVE") {
    // Atomically transfer funds
    const updatedAccounts = await prisma.$transaction(async (tx) => {
      const updatedSender = await tx.bankAccount.update({
        where: { accountNumber: senderAccountNumber },
        data: { balance: { decrement: numAmount } },
      });

      const updatedReceiver = await tx.bankAccount.update({
        where: { accountNumber: receiverAccountNumber },
        data: { balance: { increment: numAmount } },
      });

      return { updatedSender, updatedReceiver };
    });

    return {
      success: true,
      decision: "APPROVE",
      status: "COMPLETED",
      transactionId,
      referenceNumber,
      amount: numAmount,
      senderBalance: Number(updatedAccounts.updatedSender.balance),
      screening,
      message: "Transfer completed successfully. FinGuard AI verified low fraud risk.",
    };
  }

  if (screening.decision === "STEP_UP") {
    // Hold payment pending simulated OTP authentication. No funds debited yet!
    return {
      success: true,
      decision: "STEP_UP",
      status: "OTP_REQUIRED",
      transactionId,
      referenceNumber,
      amount: numAmount,
      senderBalance: Number(sender.balance),
      screening,
      message: "Security Notice: Unusual activity detected. Please enter simulated OTP (123456) to authorize transfer.",
    };
  }

  // Screening decision is DECLINE
  // Funds are NOT transferred!
  return {
    success: false,
    decision: "DECLINE",
    status: "REJECTED",
    transactionId,
    referenceNumber,
    amount: numAmount,
    senderBalance: Number(sender.balance),
    screening,
    message: "Transfer declined by FinGuard AI. High fraud risk indicators detected.",
  };
};

export const confirmStepUpTransfer = async ({ transactionId, otp }) => {
  // 1. Verify OTP with FinGuard Screening Engine
  await verifyStepUpOtp(transactionId, otp);

  // 2. Fetch Transaction and Accounts
  const transaction = await prisma.transaction.findUnique({
    where: { transactionId },
  });

  if (!transaction) {
    throw new ApiError(404, "Transaction record not found.");
  }

  const numAmount = Number(transaction.amount);

  // 3. Atomically check balance and execute transfer
  const result = await prisma.$transaction(async (tx) => {
    const sender = await tx.bankAccount.findUnique({
      where: { accountNumber: transaction.senderAccountNumber },
    });

    if (Number(sender.balance) < numAmount) {
      throw new ApiError(400, "Insufficient balance to finalize transfer.");
    }

    const updatedSender = await tx.bankAccount.update({
      where: { accountNumber: transaction.senderAccountNumber },
      data: { balance: { decrement: numAmount } },
    });

    const updatedReceiver = await tx.bankAccount.update({
      where: { accountNumber: transaction.receiverAccountNumber },
      data: { balance: { increment: numAmount } },
    });

    return { updatedSender, updatedReceiver };
  });

  return {
    success: true,
    decision: "APPROVE",
    status: "COMPLETED",
    transactionId,
    senderBalance: Number(result.updatedSender.balance),
    message: "OTP verified. Transfer executed successfully.",
  };
};
