import { createServer } from "node:http";
import { join } from "node:path";
import express from "express";
import { handleError, HttpError } from "./http.js";
import { askRoutes } from "./routes/ask.js";
import { authRoutes } from "./routes/auth.js";
import { chatRoutes } from "./routes/chat.js";
import { extraRoutes } from "./routes/extras.js";
import { matchRoutes } from "./routes/matches.js";
import { predictionRoutes } from "./routes/predictions.js";
import { attachHub } from "./ws/hub.js";

// The same relative path works from src/ and dist/
const CLIENT = join(import.meta.dirname, "../../client/dist");

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "10kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.use("/api/auth", authRoutes);
  app.use("/api/matches", matchRoutes, predictionRoutes, chatRoutes, askRoutes, extraRoutes);
  app.use("/api", () => {
    throw new HttpError(404, "Not found");
  });

  app.use(express.static(CLIENT));
  app.get("/{*path}", (_req, res) => {
    res.sendFile(join(CLIENT, "index.html"));
  });
  app.use(handleError);

  const server = createServer(app);
  return { server, closeHub: attachHub(server) };
}
