import http from "http";
import express from "express";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { randomUUID } from "crypto";
import { Server } from "socket.io";
import { allowedHost, allowedOrigin, frontendOrigin, host, port, publicOrigin } from "./config";
import { registerSocketHandlers } from "./socket/handlers";
import { uploads } from "./uploads";

const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (!allowedHost(req.headers.host) || !allowedOrigin(req.headers.origin)) {
    res.sendStatus(403);
    return;
  }
  next();
});
app.use(cors({ origin: (origin, callback) => callback(null, allowedOrigin(origin)) }));
app.get("/", (_req, res) => {
  if (frontendOrigin === publicOrigin) {
    res.json({ service: "StudioBoard API", health: "/health" });
    return;
  }
  res.redirect(frontendOrigin + "/");
});
app.use("/uploads", uploads);
app.get("/health", (_req, res) => res.json({ ok: true }));
app.post("/boards", rateLimit({ windowMs: 60_000, limit: 60 }), (_req, res) => {
  res.json({ id: randomUUID() });
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: (origin, callback) => callback(null, allowedOrigin(origin)) },
  allowRequest: (req, callback) => callback(null, allowedHost(req.headers.host) && allowedOrigin(req.headers.origin)),
  maxHttpBufferSize: 256 * 1024,
});
registerSocketHandlers(io);
server.listen(port, host, () => console.log(`Server listening on http://${host}:${port}`));
