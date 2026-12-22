import "dotenv/config";

const APPROVED_TEST_DATABASES = new Set(["fin_guard_ai_phase3_test"]);
const BLOCKED_DATABASES = new Set([
  "fin_guard_ai_dev",
  "fin_guard_ai_phase1_test",
  "fin_guard_ai_phase2_test",
  "postgres",
  "template0",
  "template1",
]);
const ALLOWED_TEST_HOSTS = new Set(["127.0.0.1", "localhost"]);
const EXPECTED_TEST_PORT = "5432";

/**
 * Verifies that TEST_DATABASE_URL is explicitly configured and points ONLY
 * to the approved isolated Phase 3 test database on local PostgreSQL before
 * tests run or clean up fixtures. Never uses or modifies dev or Phase 1/2 DBs.
 */
export const assertSafeTestEnvironment = () => {
  const testDbUrl = process.env.PHASE3_TEST_DATABASE_URL || process.env.TEST_DATABASE_URL;
  if (!testDbUrl) {
    throw new Error(
      "PHASE3_TEST_DATABASE_URL or TEST_DATABASE_URL is required for database-backed integration tests. Refusing to use development DATABASE_URL."
    );
  }

  let parsed;
  try {
    parsed = new URL(testDbUrl);
  } catch {
    throw new Error("Configured test database URL is not a valid connection URL.");
  }

  const host = (parsed.hostname || "").toLowerCase();
  const port = parsed.port || "5432";
  const targetDb = parsed.pathname.replace(/^\/+/, "").trim();

  if (!ALLOWED_TEST_HOSTS.has(host) || port !== EXPECTED_TEST_PORT) {
    throw new Error(
      `Unsafe test database endpoint "${host}:${port}". Expected local PostgreSQL at 127.0.0.1:5432.`
    );
  }

  if (!targetDb || BLOCKED_DATABASES.has(targetDb) || !APPROVED_TEST_DATABASES.has(targetDb)) {
    throw new Error(
      `Unsafe test database target "${targetDb}". Only (${Array.from(
        APPROVED_TEST_DATABASES
      ).join(", ")}) is permitted.`
    );
  }

  if (process.env.DATABASE_URL && process.env.DATABASE_URL !== testDbUrl) {
    try {
      const devParsed = new URL(process.env.DATABASE_URL);
      const devDb = devParsed.pathname.replace(/^\/+/, "").trim();
      if (devDb === targetDb) {
        throw new Error(
          "DATABASE_URL and TEST_DATABASE_URL must not both reference a development database."
        );
      }
    } catch {
      // Ignore parse errors on unused dev URL while overriding below
    }
  }

  // Ensure PrismaClient and all child calls use only the verified isolated Phase 3 URL
  process.env.DATABASE_URL = testDbUrl;
  process.env.TEST_DATABASE_URL = testDbUrl;
  return targetDb;
};

/**
 * Executes a live query against PostgreSQL to confirm current_database(), current_user,
 * and PostgreSQL version match the approved isolated Phase 3 database before any mutation.
 */
export const assertConnectedToApprovedTestDb = async (prismaClient) => {
  const expectedDb = assertSafeTestEnvironment();
  const rows = await prismaClient.$queryRaw`
    SELECT current_database() AS db, current_user AS usr, version() AS pg_version
  `;
  const connectedDb = rows?.[0]?.db;
  const connectedUser = rows?.[0]?.usr;
  const pgVersion = String(rows?.[0]?.pg_version || "");

  if (!connectedDb || BLOCKED_DATABASES.has(connectedDb) || connectedDb !== expectedDb) {
    throw new Error(
      `Connected PostgreSQL database "${connectedDb}" does not match approved test database "${expectedDb}". Aborting.`
    );
  }

  if (!connectedUser) {
    throw new Error("Unable to verify live PostgreSQL connection identity.");
  }

  if (!pgVersion.includes("PostgreSQL 17")) {
    throw new Error(`Unexpected PostgreSQL server version: "${pgVersion}". Expected PostgreSQL 17.`);
  }

  return connectedDb;
};
