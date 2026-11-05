import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

const root = resolve("artifacts/published-test/wwwroot");
const types = { ".js": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".css": "text/css", ".html": "text/html", ".png": "image/png", ".svg": "image/svg+xml" };
createServer(async (request, response) => {
  const pathname = new URL(request.url, "http://localhost").pathname;
  const file = resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`);
  if (!file.startsWith(root + sep)) {
    response.writeHead(400).end();
    return;
  }
  try {
    const bytes = await readFile(file);
    const extension = file.slice(file.lastIndexOf("."));
    response.writeHead(200, {
      "Content-Type": types[extension] ?? "application/octet-stream",
      "Blazor-Environment": "Production",
      "Cache-Control": "no-store"
    }).end(bytes);
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error(error);
      response.writeHead(500).end();
      return;
    }
    response.writeHead(404).end();
  }
}).listen(5184, "127.0.0.1");
