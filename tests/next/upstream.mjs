import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

let state = {};
createServer(async (req, res) => {
  try {
    if (req.url === "/control") {
      if (req.method === "POST") {
        let body = "";
        for await (const chunk of req) body += chunk;
        state = JSON.parse(body);
      }
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(state));
      return;
    }
    if (state.path && req.url === state.path) {
      const fault = state;
      fault.calls = (fault.calls ?? 0) + 1;
      if (fault.delayMs) await delay(fault.delayMs);
      if (fault.calls <= (fault.failures ?? Infinity)) {
        res.writeHead(fault.status ?? 503, { "Content-Type": "application/json" });
        res.end(fault.body ?? "Unavailable");
        return;
      }
    }
    const response = await fetch(`http://localhost:5181${req.url}`);
    const text = await response.text();
    const body = response.ok ? JSON.parse(text) : null;
    if (state.empty && req.url === "/api/home") Object.assign(body, { featuredFixture: null, competitions: [] });
    if (state.auth && req.url === "/api/configuration") body.authentication.enabled = true;
    res.writeHead(response.status, { "Content-Type": "application/json" });
    res.end(response.ok ? JSON.stringify(body) : text);
  } catch (error) {
    console.error(error);
    res.writeHead(502).end();
  }
}).listen(5185, "localhost");
