/**
 * Local preview of the built site at http://localhost:8788 (Task 2A.2). Serves dist/ the way Cloudflare Pages
 * does for this site: /policies/shipping → policies/shipping.html, unknown paths → 404.html, and the headers
 * from dist/_headers. For checking on your computer only; it listens on 127.0.0.1.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { createServer } from "node:http"
import { dirname, extname, join, normalize, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const DIST = resolve(dirname(fileURLToPath(import.meta.url)), "..", "dist")
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
}

function headers(): Record<string, string> {
  const result: Record<string, string> = {}
  for (const line of readFileSync(join(DIST, "_headers"), "utf8").split("\n")) {
    const match = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(line)
    if (match?.[1] && match[2]) result[match[1]] = match[2]
  }
  return result
}

function resolveFile(urlPath: string): { file: string; status: number } {
  const clean = normalize(decodeURIComponent(urlPath.split("?")[0] ?? "/")).replace(
    /^(\.\.[/\\])+/,
    "",
  )
  const candidates = clean === "/" ? ["index.html"] : [clean.slice(1), `${clean.slice(1)}.html`]
  for (const candidate of candidates) {
    const file = join(DIST, candidate)
    if (
      file.startsWith(DIST) &&
      existsSync(file) &&
      statSync(file).isFile() &&
      !candidate.startsWith("_")
    ) {
      return { file, status: 200 }
    }
  }
  return { file: join(DIST, "404.html"), status: 404 }
}

const port = Number(process.env.PORT ?? 8788)
createServer((req, res) => {
  const { file, status } = resolveFile(req.url ?? "/")
  res.writeHead(status, {
    ...headers(),
    "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
  })
  res.end(readFileSync(file))
}).listen(port, "127.0.0.1", () => console.log(`Preview: http://localhost:${port}`))
