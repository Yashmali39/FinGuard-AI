import "dotenv/config";

const APPROVED_TEST_DATABASES = new Set(["fin_guard_ai_phase2_test"]);
const BLOCKED_DATABASES = new Set(["fin_guard_ai_dev", "postgres", "template0", "template1"]);

/**
 * Verifies that TEST_DATABASE_URL is explicitly configured and points ONLY
 * to an approved isolated test database before tests run or clean up fixtures.
 */
export const assertSafeTestEnvironment = () => {
  const testDbUrl = process.env.TEST_DATABASE_URL;
  if (!testDbUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for database-backed integration tests. Refusing to use development DATABASE_URL."
    );
  }

  let parsed;
  try {
    parsed = new URL(testDbUrl);
  } catch {
    throw new Error("TEST_DATABASE_URL is not a valid connection URL.");
  }

  const targetDb = parsed.pathname.replace(/^\/+/, "").trim();
  if (!targetDb || BLOCKED_DATABASES.has(targetDb) || !APPROVED_TEST_DATABASES.has(targetDb)) {
    throw new Error(
      `Unsafe test database target "${targetDb}". Only approved isolated test databases (${Array.from(
        APPROVED_TEST_DATABASES
      ).join(", ")}) are permitted.`
    );
  }

  if (process.env.DATABASE_URL && process.env.DATABASE_URL !== testDbUrl) {
    const devParsed = new URL(process.env.DATABASE_URL);
    const devDb = devParsed.pathname.replace(/^\/+/, "").trim();
    if (devDb === targetDb) {
      throw new Error("DATABASE_URL and TEST_DATABASE_URL must not resolve to the development database.");
    }
  }

  // Ensure PrismaClient uses the verified isolated test URL
  process.env.DATABASE_URL = testDbUrl;
  return targetDb;
};

/**
 * Executes a live query against PostgreSQL to confirm current_database()
 * matches the approved isolated test database before any fixture mutation.
 */
export const assertConnectedToApprovedTestDb = async (prismaClient) => {
  const expectedDb = assertSafeTestEnvironment();
  const rows = await prismaClient.$queryRaw`SELECT current_database() AS db`;
  const connectedDb = rows?.[0]?.db;

  if (!connectedDb || BLOCKED_DATABASES.has(connectedDb) || connectedDb !== expectedDb) {
    throw new Error(
      `Connected PostgreSQL database "${connectedDb}" does not match approved test database "${expectedDb}". Aborting.`
    );
  }

  return connectedDb;
};
