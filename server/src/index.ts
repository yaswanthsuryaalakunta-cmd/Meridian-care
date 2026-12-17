import { app } from "./app.js";
import { env } from "./config/env.js";
import { connectDatabase } from "./db/connect.js";

async function startServer() {
  try {
    await connectDatabase();
  } catch {
    console.error(
      "MongoDB connection failed. Check MONGO_URI, DNS settings, and Atlas network access."
    );
    process.exit(1);
  }

  const onListening = () => {
    const bindAddress =
      env.nodeEnv === "development" ? "127.0.0.1" : "all interfaces";
    console.info(
      `Meridian Care API listening on ${bindAddress}:${env.port}.`
    );
  };
  const server = env.nodeEnv === "development"
    ? app.listen(env.port, "127.0.0.1", onListening)
    : app.listen(env.port, onListening);

  const shutdown = () => {
    server.close(() => {
      void import("mongoose").then(({ default: mongoose }) =>
        mongoose.disconnect().finally(() => process.exit(0))
      );
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

void startServer();
