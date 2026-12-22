// ============================================================================
// BotArena Static Development Server
// A lightweight local HTTP server for serving the BotArena web interface and
// inspecting generated game artifacts, screenshots, and dashboards.
// Usage: node serve.ts [port] (defaults to port 4173)
// ============================================================================

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

// Resolve the root directory for static game assets (/game)
const root = join(fileURLToPath(new URL(".", import.meta.url)), "game");
const port = Number(process.argv[2] ?? 4173);

// Supported MIME types map for static file delivery
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
};

// Create the HTTP server instance
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", "http://localhost");
    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    
    // Sanitize the requested path to prevent directory traversal attacks
    const safePath = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
    const filePath = join(root, safePath);
    
    // Ensure the resolved file path remains strictly inside the game root directory
    if (!filePath.startsWith(root)) {
      throw new Error("Access denied: path outside root directory");
    }

    const body = await readFile(filePath);
    response.writeHead(200, {
      "content-type": types[extname(filePath)] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    response.end(body);
  } catch {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("Not found");
  }
});

// Start listening on the specified port
server.listen(port, "127.0.0.1", () => {
  console.log(`BotArena serving game/ on port ${port}`);
});
