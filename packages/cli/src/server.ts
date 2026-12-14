import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import {
  type AnalyzeOptions,
  type BlastRadiusGraph,
  toMermaid,
  toRiskSummary,
} from "@diff-radius/core";
import { type CliConfig, version } from "./args.js";
import { Events } from "./events.js";
import { HttpError, repositoryFile, staticFile } from "./files.js";
import { graphStore } from "./watch.js";

const host = "127.0.0.1";
function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}
async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  graph: BlastRadiusGraph | undefined,
  options: AnalyzeOptions,
  events: Events,
  web: string,
) {
  const authority = req.socket.localPort === 80 ? host : `${host}:${req.socket.localPort}`;
  if (
    req.headers.host !== authority ||
    (req.headers.origin !== undefined && req.headers.origin !== `http://${authority}`) ||
    req.headers["sec-fetch-site"] === "cross-site"
  )
    throw new HttpError(403, "Local requests only.");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    throw new HttpError(405, "Only GET is supported.");
  }
  const target = req.url ?? "";
  if (!target.startsWith("/") || target.startsWith("//") || target.includes("#"))
    throw new HttpError(400, "Invalid request target.");
  // Decode before routing without URL's automatic dot-segment normalization.
  const [raw = "", ...query] = target.split("?");
  const pathname = decodeURIComponent(raw);
  const search = query.join("?");
  decodeURIComponent(search);
  const params = new URLSearchParams(search);
  if (pathname === "/api/health") return json(res, 200, { ok: true, version });
  if (pathname === "/api/events") return events.connect(res);
  if (pathname === "/api/graph" || pathname === "/api/file" || pathname === "/api/export") {
    if (!graph) throw new HttpError(503, "Analysis unavailable. Retrying.");
    if (pathname === "/api/export")
      return json(res, 200, {
        generatedAt: graph.generatedAt,
        mermaid: toMermaid(graph),
        summary: toRiskSummary(graph),
      });
    return json(
      res,
      200,
      pathname === "/api/graph" ? graph : await repositoryFile(params, graph, options),
    );
  }
  if (pathname === "/api" || pathname.startsWith("/api/"))
    throw new HttpError(404, "Unknown endpoint.");
  const asset = await staticFile(web, pathname);
  res.writeHead(200, { "Content-Type": asset.type });
  res.end(asset.body);
}
async function listen(server: Server, preferred: number) {
  for (let port = preferred; port <= 65535; port++) {
    try {
      server.listen(port, host);
      await once(server, "listening");
      const address = server.address();
      if (address && typeof address !== "string") return `http://${host}:${address.port}`;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EADDRINUSE")) break;
    }
  }
  throw new Error("Cannot bind a localhost port. Try another --port.");
}
export async function startServer(
  config: CliConfig,
  cwd = process.cwd(),
  web = path.join(import.meta.dirname, "web"),
) {
  const { mode, baseRef, maxDepth } = config;
  const options: AnalyzeOptions = { mode, baseRef, maxDepth, cwd };
  const events = new Events();
  const store = await graphStore(options, config.watch, () => events.updated()).catch(() => {
    throw new Error(
      "Analysis failed. Run inside a readable Git repository with a valid HEAD and base ref." +
        (config.watch ? " Check watch permissions or retry without --watch." : ""),
    );
  });
  const pending = new Set<Promise<void>>();
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    const request = handle(req, res, store.get(), options, events, web).catch((error) => {
      if (res.destroyed || res.headersSent) return;
      if (error instanceof HttpError) json(res, error.status, { error: error.message });
      else if (error instanceof URIError) json(res, 400, { error: "Malformed URL encoding." });
      else json(res, 500, { error: "Request failed." });
    });
    pending.add(request);
    void request.then(() => pending.delete(request));
  });
  const url = await listen(server, config.port).catch(async (error: unknown) => {
    await store.close();
    throw error;
  });
  let closing: Promise<void> | undefined;
  async function shutdown() {
    const stopped = new Promise<void>((resolve) => server.close(() => resolve()));
    events.close();
    server.closeAllConnections();
    await Promise.all([stopped, store.close(), ...pending]);
  }
  return {
    url,
    clientCount: () => events.size,
    close: () => {
      closing ??= shutdown();
      return closing;
    },
  };
}
