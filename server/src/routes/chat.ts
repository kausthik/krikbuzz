import { Router } from "express";
import { z } from "zod";
import type { ChatMessage } from "../../../shared/types.js";
import { isAbusive } from "../ai/moderation.js";
import { pool } from "../db/pool.js";
import { getRecentChat } from "../db/queries.js";
import { HttpError, loadMatch, rateLimit, requireUser } from "../http.js";
import { broadcast } from "../ws/hub.js";

const chatSchema = z.object({ text: z.string().trim().min(1).max(280) });

export const chatRoutes = Router();

chatRoutes.get("/:id/chat", loadMatch, async (_req, res) => {
  res.json(await getRecentChat(res.locals.match.id));
});

chatRoutes.post("/:id/chat", requireUser, loadMatch, async (req, res) => {
  const { user, match } = res.locals;
  const { text } = chatSchema.parse(req.body);
  await rateLimit(`chat:${user.id}`, 5, 10_000);
  if (await isAbusive(text)) throw new HttpError(422, "Message blocked. Please keep the chat friendly.");

  const { rows } = await pool.query<Pick<ChatMessage, "id" | "createdAt">>(
    `insert into chat_messages (match_id, user_id, text) values ($1, $2, $3)
     returning id, created_at as "createdAt"`,
    [match.id, user.id, text],
  );
  const message: ChatMessage = { ...rows[0]!, userId: user.id, name: user.name, text };
  broadcast(match.id, { type: "chat", ...message });
  res.status(201).json(message);
});
