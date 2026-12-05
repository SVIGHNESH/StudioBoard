import { randomUUID } from "crypto";
import { mkdirSync, readdirSync, statSync } from "fs";
import { writeFile } from "fs/promises";
import path from "path";
import express from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { imagePath } from "./config";
import sharp from "sharp";

const directory = path.resolve(process.cwd(), "uploads");
mkdirSync(directory, { recursive: true });
const maxFile = 1024 * 1024;
const quota = 256 * maxFile;
let usedBytes = readdirSync(directory, { withFileTypes: true })
  .filter(file => file.isFile())
  .reduce((total, file) => total + statSync(path.join(directory, file.name)).size, 0);

const receive = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxFile, files: 1, fields: 0, parts: 2 },
}).single("file");

export const uploads = express.Router();
uploads.get("/:filename", (req, res) => {
  if (!imagePath.test(`/uploads/${req.params.filename}`)) {
    res.sendStatus(404);
    return;
  }
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  // Files are stored under generated names and never rewritten, so browsers may keep them.
  res.sendFile(req.params.filename, { root: directory, maxAge: "1y", immutable: true });
});

uploads.post("/", rateLimit({ windowMs: 60_000, limit: 20 }), receive, async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "An image file is required" });
    return;
  }
  const data = req.file.buffer;
  const png = data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  const jpeg = data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  if (!png && !jpeg) {
    res.status(415).json({ error: "Use a PNG or JPEG image" });
    return;
  }
  let encoded: Buffer;
  try {
    const image = sharp(data, { limitInputPixels: 2048 * 2048, failOn: "warning" });
    encoded = await (png ? image.png() : image.jpeg()).toBuffer();
  } catch {
    res.status(400).json({ error: "Invalid or oversized image" });
    return;
  }
  if (usedBytes + encoded.length > quota) {
    res.status(507).json({ error: "Upload storage is full" });
    return;
  }
  usedBytes += encoded.length;
  const filename = `${randomUUID()}.${png ? "png" : "jpg"}`;
  try {
    await writeFile(path.join(directory, filename), encoded, { flag: "wx" });
  } catch (error) {
    usedBytes -= encoded.length;
    throw error;
  }
  res.json({ url: `/uploads/${filename}` });
});

uploads.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof multer.MulterError) {
    res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: "Invalid upload or file too large" });
    return;
  }
  if ("status" in error && error.status === 404) {
    res.sendStatus(404);
    return;
  }
  res.status(500).json({ error: "Unable to store or read image" });
});
