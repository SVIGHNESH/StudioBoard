import "./env";

export const port = Number(process.env.PORT || 3001);
export const host = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
export const publicOrigin = new URL(process.env.VITE_SERVER_URL || `http://localhost:${port}`).origin;
const clientOrigins = (process.env.CLIENT_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173")
  .split(",").map(value => new URL(value.trim()).origin);

export const frontendOrigin = clientOrigins[0]!;

export const allowedOrigin = (origin: string | undefined) =>
  origin === undefined || origin === publicOrigin || clientOrigins.includes(origin);

const localHosts = new Set([new URL(publicOrigin).host, `localhost:${port}`, `127.0.0.1:${port}`]);
export const allowedHost = (authority: string | undefined) => !!authority && localHosts.has(authority);

export const imagePath = /^\/uploads\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(?:jpg|png)$/;
