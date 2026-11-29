import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";

import { env } from "./env";
import { authRoutes } from "./routes/auth";
import { cardsRoutes } from "./routes/cards";
import { reviewsRoutes } from "./routes/reviews";
import { statsRoutes } from "./routes/stats";

export const app = new Hono();

app.use(
  "*",
  cors({
    origin: env.WEB_ORIGIN,
    credentials: true,
  }),
);

app.onError((error, c) => {
  // Hono's own errors (e.g. malformed JSON in a request body) already carry the right status.
  if (error instanceof HTTPException) {
    return error.getResponse();
  }
  console.error(`Unhandled error on ${c.req.method} ${c.req.path}`, error);
  return c.json({ error: "Something went wrong. Please try again." }, 500);
});

app.get("/health", (c) => c.json({ ok: true }));
app.route("/auth", authRoutes);
app.route("/cards", cardsRoutes);
app.route("/reviews", reviewsRoutes);
app.route("/stats", statsRoutes);
