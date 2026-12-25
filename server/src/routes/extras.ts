import { Router } from "express";
import { getSummary } from "../ai/summary.js";
import { HttpError, loadMatch, rateLimit, requireUser } from "../http.js";
import { pushKey, saveSubscription, subscriptionSchema } from "../push.js";

export const extraRoutes = Router();

extraRoutes.get("/:id/summary", loadMatch, async (_req, res) => {
  res.json({ summary: await getSummary(res.locals.match) });
});

/** `key` is null when the server has no push keys; the app then hides the button. */
extraRoutes.get("/:id/push", loadMatch, (_req, res) => {
  res.json({ key: pushKey });
});

extraRoutes.post("/:id/push", requireUser, loadMatch, async (req, res) => {
  const { user, match } = res.locals;
  if (!pushKey) throw new HttpError(404, "Wicket alerts are not set up on this server");
  const subscription = subscriptionSchema.parse(req.body);
  await rateLimit(`push:${user.id}`, 10, 60_000);
  res.status(201).json(await saveSubscription(match.id, user.id, subscription));
});
