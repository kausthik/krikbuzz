import type { AddressInfo } from "node:net";
import bcrypt from "bcryptjs";
import { createApp } from "../src/app.js";
import { pool } from "../src/db/pool.js";
import { migrate } from "../src/db/schema.js";

/** Starts the real app on a free port with an empty database. The timed simulator is not started. */
export async function startApp() {
  const { rows: [db] } = await pool.query("select current_database() as name");
  if (!db.name.includes("test")) throw new Error(`Refusing to clear database "${db.name}": its name must contain "test"`);
  await migrate();
  await pool.query("truncate users, balls, predictions, chat_messages, commentary_cache, innings_summaries, push_subscriptions restart identity");

  const { server, closeHub } = createApp();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const host = `localhost:${(server.address() as AddressInfo).port}`;

  async function call(method: string, path: string, body?: unknown, token?: string) {
    const res = await fetch(`http://${host}/api${path}`, {
      method,
      headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
      ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
    return { status: res.status, body: await res.json() as any };
  }

  let users = 0;
  async function signup(): Promise<string> {
    const n = ++users;
    const { body } = await call("POST", "/auth/signup", { email: `fan${n}@test.local`, password: "secret1", name: `Fan ${n}` });
    return body.token;
  }
  async function admin(): Promise<string> {
    await pool.query("insert into users (email, password_hash, name, role) values ('admin@test.local', $1, 'Admin', 'admin')",
      [await bcrypt.hash("admin-password", 4)]);
    return (await call("POST", "/auth/login", { email: "admin@test.local", password: "admin-password" })).body.token;
  }
  async function stop() {
    closeHub();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
  return { host, call, signup, admin, stop };
}
