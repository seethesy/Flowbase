import { workerDatabaseUrl } from "./test-database";

// Runs in each Vitest worker before a DB test file is imported, so the file's
// own `process.env.DATABASE_URL` reads its worker's database copy (see
// global-setup.ts). vitest.db.config.ts sets DB_TEST_WORKERS.
const url = process.env.DATABASE_URL;
const workers = Number(process.env.DB_TEST_WORKERS ?? 1);
if (url) process.env.DATABASE_URL = workerDatabaseUrl(url, Number(process.env.VITEST_POOL_ID ?? 1), workers);
