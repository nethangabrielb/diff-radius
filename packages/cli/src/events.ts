import type { ServerResponse } from "node:http";

export class Events {
  private clients = new Set<ServerResponse>();
  get size() {
    return this.clients.size;
  }
  connect(res: ServerResponse) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    });
    res.write(": connected\n\n");
    this.clients.add(res);
    res.once("close", () => this.clients.delete(res));
  }
  updated() {
    for (const res of this.clients) {
      if (!res.write("event: graph-updated\ndata: {}\n\n")) res.destroy();
    }
  }
  close() {
    for (const res of this.clients) res.end();
    this.clients.clear();
  }
}
