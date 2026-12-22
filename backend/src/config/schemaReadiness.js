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
  "RiskPolicy",
  "RiskPolicyState",
  "_prisma_migrations",
];

const REQUIRED_COLUMNS = [
  { table: "Transaction", column: "isSandbox" },
  { table: "Transaction", column: "ingestionSource" },
  { table: "Transaction", column: "occurredAt" },
  { table: "Transaction", column: "requestHash" },
  { table: "RiskAssessment", column: "evaluationSource" },
  { table: "RiskAssessment", column: "riskClassification" },
  { table: "RiskAssessment", column: "modelName" },
  { table: "RiskAssessment", column: "featureSchemaVersion" },
  { table: "RiskAssessment", column: "policyId" },
  { table: "RiskAssessment", column: "policyVersion" },
  { table: "RiskAssessment", column: "explanationStatus" },
  { table: "RiskAssessment", column: "mlExplanations" },
  { table: "IdempotencyRecord", column: "senderToken" },
  { table: "IdempotencyRecord", column: "amount" },
  { table: "IdempotencyRecord", column: "occurredAt" },
];

/**
 * Read-only readiness check distinguishing PostgreSQL connectivity and Phase 3
 * schema + active risk policy compatibility. Never executes migrations automatically.
 */
export const checkDatabaseReadiness = async () => {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    return {
      connected: false,
      schemaReady: false,
      activePolicyReady: false,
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
        activePolicyReady: false,
        code: "SCHEMA_MIGRATION_REQUIRED",
        missingTablesCount: missingTables.length,
        missingColumnsCount: missingColumns.length + (confidenceNullable ? 0 : 1),
        message:
          "PostgreSQL is reachable, but the database schema is missing required Phase 3 migrations. Run 'npx prisma migrate deploy' against the target database.",
      };
    }

    const activePolicyState = await prisma.riskPolicyState.findUnique({
      where: { singletonKey: "DEFAULT" },
      include: { activePolicy: { select: { id: true, version: true, isActive: true } } },
    });

    if (!activePolicyState?.activePolicy || !activePolicyState.activePolicy.isActive) {
      return {
        connected: true,
        schemaReady: true,
        activePolicyReady: false,
        code: "RISK_POLICY_UNINITIALIZED",
        message:
          "Database schema is present, but no valid active RiskPolicy is configured in RiskPolicyState.",
      };
    }

    return {
      connected: true,
      schemaReady: true,
      activePolicyReady: true,
      activePolicyVersion: activePolicyState.activePolicy.version,
      code: "READY",
      message: "Database connectivity, Phase 3 schema, and active RiskPolicy verified.",
    };
  } catch {
    return {
      connected: false,
      schemaReady: false,
      activePolicyReady: false,
      code: "DATABASE_READINESS_CHECK_FAILED",
      message: "Failed to verify PostgreSQL schema readiness.",
    };
  }
};
