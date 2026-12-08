import prisma from "../lib/prisma.js";

const REQUIRED_TABLES = [
  "User",
  "Transaction",
  "RiskAssessment",
  "Alert",
  "FraudCase",
  "InvestigationNote",
  "BankConfig",
  "ApiCredential",
  "IdempotencyRecord",
  "PaymentOutcomeEvent",
  "FraudFeedback",
  "AuditLog",
  "IntegrationRequestLog",
  "_prisma_migrations",
];

const REQUIRED_COLUMNS = [
  { table: "Transaction", column: "isSandbox" },
  { table: "Transaction", column: "ingestionSource" },
  { table: "Transaction", column: "occurredAt" },
  { table: "Transaction", column: "requestHash" },
  { table: "RiskAssessment", column: "evaluationSource" },
  { table: "IdempotencyRecord", column: "senderToken" },
  { table: "IdempotencyRecord", column: "amount" },
  { table: "IdempotencyRecord", column: "occurredAt" },
];

/**
 * Read-only readiness check distinguishing PostgreSQL connectivity from
 * Phase 2 schema compatibility. Never executes migrations automatically.
 */
export const checkDatabaseReadiness = async () => {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    return {
      connected: false,
      schemaReady: false,
      code: "DATABASE_UNAVAILABLE",
      message: "Unable to connect to PostgreSQL database.",
    };
  }

  try {
    const tableRows = await prisma.$queryRaw`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `;
    const existingTables = new Set(tableRows.map((r) => r.table_name));
    const missingTables = REQUIRED_TABLES.filter((t) => !existingTables.has(t));

    const columnRows = await prisma.$queryRaw`
      SELECT table_name, column_name, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN ('Transaction', 'RiskAssessment', 'IdempotencyRecord')
    `;

    const columnMap = new Map(
      columnRows.map((r) => [`${r.table_name}.${r.column_name}`, r.is_nullable])
    );

    const missingColumns = REQUIRED_COLUMNS.filter(
      ({ table, column }) => !columnMap.has(`${table}.${column}`)
    ).map(({ table, column }) => `${table}.${column}`);

    const confidenceNullable = columnMap.get("RiskAssessment.confidence") === "YES";

    if (missingTables.length > 0 || missingColumns.length > 0 || !confidenceNullable) {
      return {
        connected: true,
        schemaReady: false,
        code: "SCHEMA_MIGRATION_REQUIRED",
        missingTablesCount: missingTables.length,
        missingColumnsCount: missingColumns.length + (confidenceNullable ? 0 : 1),
        message:
          "PostgreSQL is reachable, but the database schema is missing required Phase 2 migrations. Run 'npx prisma migrate deploy' against the target database.",
      };
    }

    return {
      connected: true,
      schemaReady: true,
      code: "READY",
      message: "Database connectivity and Phase 2 schema verified.",
    };
  } catch {
    return {
      connected: false,
      schemaReady: false,
      code: "DATABASE_READINESS_CHECK_FAILED",
      message: "Failed to verify PostgreSQL schema readiness.",
    };
  }
};
