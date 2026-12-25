import bcrypt from "bcryptjs";
import { required } from "../env.js";
import { pool } from "./pool.js";
import { migrate } from "./schema.js";

// Creates the admin, or resets the password and role if the account exists
await migrate();
await pool.query(
  `insert into users (email, password_hash, name, role) values ($1, $2, 'Admin', 'admin')
   on conflict (email) do update set password_hash = excluded.password_hash, role = 'admin'`,
  [required("ADMIN_EMAIL").trim().toLowerCase(), await bcrypt.hash(required("ADMIN_PASSWORD"), 10)],
);
console.log("Admin account is ready");
await pool.end();
