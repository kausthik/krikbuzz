import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import type { User } from "../../../shared/types.js";
import { hasBlockedWord } from "../ai/moderation.js";
import { pool } from "../db/pool.js";
import { HttpError, rateLimit, signToken } from "../http.js";

const email = z.string().trim().toLowerCase().pipe(z.email().max(200));
const loginSchema = z.object({ email, password: z.string().max(200) });
// Unknown keys, such as `role`, are dropped by Zod: every signup is a fan
const signupSchema = z.object({
  email,
  // bcrypt ignores everything after 72 bytes
  password: z.string().min(6).refine((p) => Buffer.byteLength(p) <= 72, "Too long"),
  name: z.string().trim().min(1).max(40).refine((name) => !hasBlockedWord(name), "Please choose another name"),
});

// Compared against when the email is unknown, so both cases take the same time
const DUMMY_HASH = bcrypt.hashSync("no such user", 10);

export const authRoutes = Router();

authRoutes.post("/signup", async (req, res) => {
  const { email, password, name } = signupSchema.parse(req.body);
  const hash = await bcrypt.hash(password, 10);
  const { rows: [user] } = await pool.query<User>(
    `insert into users (email, password_hash, name) values ($1, $2, $3)
     on conflict (email) do nothing returning id, email, name, role`,
    [email, hash, name],
  );
  if (!user) throw new HttpError(409, "That email is already registered");
  res.status(201).json({ token: signToken(user), user });
});

authRoutes.post("/login", async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  await rateLimit(`login:${email}`, 20, 60_000);
  const { rows: [row] } = await pool.query<User & { password_hash: string }>(
    "select id, email, name, role, password_hash from users where email = $1",
    [email],
  );
  const ok = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) throw new HttpError(401, "Wrong email or password");
  const { password_hash: _, ...user } = row;
  res.json({ token: signToken(user), user });
});
