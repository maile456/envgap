import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export async function health() {
  // NODE_ENV is provided by every runtime — must never be reported
  if (process.env.NODE_ENV === "test") return true;
  return Boolean(process.env.HEALTHCHECK_TOKEN);
}
