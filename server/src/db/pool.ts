import pg from "pg";
import { required } from "../env.js";

export const pool = new pg.Pool({ connectionString: required("DATABASE_URL"), max: 10 });
// Without a listener, a dropped idle connection would crash the process
pool.on("error", (err) => console.error("Idle database connection failed:", err.message));

export async function transaction<T>(work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  let broken: Error | undefined;
  try {
    await db.query("begin");
    const result = await work(db);
    await db.query("commit");
    return result;
  } catch (err) {
    await db.query("rollback").catch((e: Error) => (broken = e));
    throw err;
  } finally {
    db.release(broken);
  }
}
