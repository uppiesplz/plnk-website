import { Database } from "bun:sqlite";
import { readFileSync } from "fs";

const db = new Database("/data/waitlist.db");
db.run(`CREATE TABLE IF NOT EXISTS waitlist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  ip TEXT,
  created_at TEXT DEFAULT (datetime('now'))
)`);
db.run(`CREATE TABLE IF NOT EXISTS submissions (
  ip TEXT NOT NULL,
  submitted_at INTEGER NOT NULL
)`);

const indexHtml = readFileSync("index.html", "utf-8");

const RATE_LIMIT_SECONDS = 15 * 60;

function isRateLimited(ip: string): boolean {
  const cutoff = Date.now() - RATE_LIMIT_SECONDS * 1000;
  db.run("DELETE FROM submissions WHERE submitted_at < ?", [cutoff]);
  const row = db.query("SELECT 1 FROM submissions WHERE ip = ? AND submitted_at > ?").get(ip, cutoff);
  return !!row;
}

function recordSubmission(ip: string) {
  db.run("INSERT INTO submissions (ip, submitted_at) VALUES (?, ?)", [ip, Date.now()]);
}

const server = Bun.serve({
  port: 3000,
  async fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === "/" || url.pathname === "/index.html") {
      return new Response(indexHtml, {
        headers: { "Content-Type": "text/html" },
      });
    }

    if (url.pathname === "/api/waitlist" && req.method === "POST") {
      const ip = server.requestIP(req)?.address ?? "unknown";

      try {
        const body = await req.json();

        // Honeypot check — silent reject
        if (body.website) {
          return Response.json({ ok: true });
        }

        const email = body.email?.trim().toLowerCase();
        if (!email || !email.includes("@")) {
          return Response.json({ ok: true });
        }

        // Rate limit — silent reject
        if (isRateLimited(ip)) {
          return Response.json({ ok: true });
        }

        recordSubmission(ip);

        try {
          db.run("INSERT INTO waitlist (email, ip) VALUES (?, ?)", [email, ip]);
        } catch {
          // Duplicate email, silently ignore
        }
      } catch {
        // Bad request body, silently ignore
      }

      return Response.json({ ok: true });
    }

    return new Response("Not Found", { status: 404 });
  },
});

console.log(`Listening on port 3000`);
