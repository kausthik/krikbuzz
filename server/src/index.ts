import { createApp } from "./app.js";
import { pool } from "./db/pool.js";
import { migrate } from "./db/schema.js";
import { closeRedis } from "./redis.js";
import { startSimulator } from "./simulator/loop.js";

await migrate();

const { server, closeHub } = createApp();
const port = Number(process.env.PORT) || 3020;
server.listen(port, () => console.log(`Server listening on port ${port}`));
const stopSimulator = startSimulator("demo");

async function shutdown() {
  setTimeout(() => process.exit(1), 8000).unref(); // do not hang a deploy on a stuck connection
  await stopSimulator(); // first, so the next server can start bowling
  closeHub();
  server.close(async () => {
    closeRedis();
    await pool.end();
    process.exit(0);
  });
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
