import app from "./app.js";
import env from "./config/env.js";
import { checkDatabaseReadiness } from "./config/schemaReadiness.js";

const PORT = env.PORT;

app.listen(PORT, async () => {
  console.log(`Server running on port ${PORT}`);
  const readiness = await checkDatabaseReadiness();
  if (!readiness.connected) {
    console.error(`[FinGuard Startup Check] ${readiness.code}: ${readiness.message}`);
  } else if (!readiness.schemaReady) {
    console.warn(`[FinGuard Startup Check] ${readiness.code}: ${readiness.message}`);
  } else {
    console.log("[FinGuard Startup Check] PostgreSQL connectivity and Phase 2 schema verified.");
  }
});
