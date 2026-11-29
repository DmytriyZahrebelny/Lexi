import { Hono } from "hono";
import { cors } from "hono/cors";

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

app.get("/health", (c) => c.json({ ok: true }));
app.route("/auth", authRoutes);
app.route("/cards", cardsRoutes);
app.route("/reviews", reviewsRoutes);
app.route("/stats", statsRoutes);
