import type { ErrorRequestHandler, RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import type { Match, User } from "../../shared/types.js";
import { pool } from "./db/pool.js";
import { getMatch } from "./db/queries.js";
import { required } from "./env.js";
import { takeSlot } from "./redis.js";

declare module "express-serve-static-core" {
  interface Locals {
    user: User;
    match: Match;
  }
}

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const sinceSchema = z.coerce.number().int().min(0).max(2 ** 31 - 1).optional();

const JWT_SECRET = required("JWT_SECRET");

export const signToken = (user: User) =>
  jwt.sign({}, JWT_SECRET, { subject: String(user.id), expiresIn: "7d" });

/** Loads the user on every request, so the role always comes from the database, not the token. */
export const requireUser: RequestHandler = async (req, res, next) => {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  let id: string | undefined;
  try {
    if (token) id = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] }).sub as string | undefined;
  } catch {
    // an invalid token is treated the same as no token
  }
  const user = id && (await pool.query<User>("select id, email, name, role from users where id = $1", [id])).rows[0];
  if (!user) throw new HttpError(401, "Please log in");
  res.locals.user = user;
  next();
};

export const requireAdmin: RequestHandler = (_req, res, next) => {
  if (res.locals.user.role !== "admin") throw new HttpError(403, "Admins only");
  next();
};

export const loadMatch: RequestHandler<{ id: string }> = async (req, res, next) => {
  const match = await getMatch(req.params.id);
  if (!match) throw new HttpError(404, "Match not found");
  res.locals.match = match;
  next();
};

const hits = new Map<string, number[]>();

/** Sliding window: throws 429 when `key` was already used `max` times in the last `windowMs`. */
export async function rateLimit(key: string, max: number, windowMs: number) {
  const shared = await takeSlot(key, max, windowMs);
  if (shared === true) return;
  if (shared === false) throw new HttpError(429, "Too many requests. Please slow down.");
  // No Redis: count in this process's memory, which is right as long as there is one server
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((time) => time > now - windowMs);
  if (recent.length >= max) throw new HttpError(429, "Too many requests. Please slow down.");
  recent.push(now);
  if (hits.size > 10_000) hits.clear(); // login keys come from outside, so cap the memory they can use
  hits.set(key, recent);
}

export const handleError: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof z.ZodError) {
    const issue = err.issues[0];
    res.status(400).json({ error: [issue?.path.join("."), issue?.message].filter(Boolean).join(": ") });
    return;
  }
  // body-parser errors (bad JSON, body too large) carry their own 4xx status
  const status = err instanceof HttpError || (err.status >= 400 && err.status < 500) ? err.status : 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? "Something went wrong" : err.message });
};
