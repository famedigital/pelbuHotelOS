/**
 * Local API without Postgres — keeps DESK_JWT_SECRET from apps/api/.env
 * so Playwright desk tokens verify. Forces empty DATABASE_URL before load.
 */
process.env.DATABASE_URL = "";
process.env.PORT = process.env.PORT || "4200";
process.env.ALLOW_E2E_DEMO_AUTH = process.env.ALLOW_E2E_DEMO_AUTH || "1";
await import("../src/index.ts");
