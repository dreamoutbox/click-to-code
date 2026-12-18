import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";

const PORT = Number(process.env.PORT ?? 3003);
const ROOT_DIR = import.meta.dirname;

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const server = createServer((req, res) => {
  const urlPath = (req.url ?? "/").split("?")[0];
  const relPath = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const targetPath = resolve(ROOT_DIR, relPath);

  if (!targetPath.startsWith(ROOT_DIR) || !existsSync(targetPath) || !statSync(targetPath).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const contentType = CONTENT_TYPES[extname(targetPath)] ?? "application/octet-stream";
  res.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-cache" });
  createReadStream(targetPath).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Vanilla HTML example running at http://localhost:${PORT}`);
});
