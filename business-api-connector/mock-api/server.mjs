// A tiny stand-in for "your company's internal REST API".
// Fictional data, kept in memory (restart = fresh data). Listens on 127.0.0.1 only.
//
//   GET  /health                      (no auth)
//   GET  /customers?q=text            search by name, contact or email
//   GET  /customers/:id               customer + invoices + notes
//   GET  /customers/:id/notes
//   POST /customers/:id/notes         body: { "text": "...", "author": "..." }
//   GET  /invoices?status=overdue|open|failed|paid&min_amount=1000
//
// Every route except /health needs:  Authorization: Bearer <MOCK_API_TOKEN>

import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const PORT = Number(process.env.PORT ?? 4010);
const TOKEN = process.env.MOCK_API_TOKEN ?? "sample-token";
const QUIET = process.env.QUIET === "1";

const seed = JSON.parse(readFileSync(new URL("./seed.json", import.meta.url), "utf8"));

// Seed dates are offsets from today, so "overdue" stays true whenever you run it.
const day = (offset) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const today = day(0);

const customers = seed.customers;
const invoices = seed.invoices.map(({ issued_days, due_days, last_attempt_days, ...inv }) => ({
  ...inv,
  currency: "USD",
  issued_date: day(issued_days),
  due_date: day(due_days),
  ...(last_attempt_days !== undefined && { last_payment_attempt: day(last_attempt_days) }),
}));
const notes = seed.notes.map(({ created_days, ...n }) => ({ ...n, created_at: `${day(created_days)}T10:00:00Z` }));

const isOverdue = (inv) => inv.status !== "paid" && inv.due_date < today;
const daysOverdue = (inv) => Math.round((Date.parse(today) - Date.parse(inv.due_date)) / 86_400_000);
const withOverdue = (inv) => (isOverdue(inv) ? { ...inv, overdue: true, days_overdue: daysOverdue(inv) } : { ...inv, overdue: false });

const send = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body, null, 2) + "\n");
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 10_000) reject(new Error("too large"));
    });
    req.on("end", () => resolve(raw));
    req.on("error", reject);
  });

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const parts = url.pathname.split("/").filter(Boolean);
  if (!QUIET) console.log(`${req.method} ${url.pathname}${url.search}`);

  if (url.pathname === "/health") return send(res, 200, { ok: true });

  if (req.headers.authorization !== `Bearer ${TOKEN}`) {
    return send(res, 401, { error: "unauthorized", message: "Missing or invalid bearer token." });
  }

  // GET /customers?q=
  if (req.method === "GET" && parts[0] === "customers" && parts.length === 1) {
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const hits = customers.filter((c) => !q || [c.name, c.contact, c.email].some((v) => v.toLowerCase().includes(q)));
    return send(res, 200, { data: hits });
  }

  if (parts[0] === "customers" && parts[1]) {
    const customer = customers.find((c) => c.id === parts[1]);
    if (!customer) return send(res, 404, { error: "not_found", message: `No customer with id ${parts[1]}.` });

    // GET /customers/:id
    if (req.method === "GET" && parts.length === 2) {
      return send(res, 200, {
        data: {
          ...customer,
          invoices: invoices.filter((i) => i.customer_id === customer.id).map(withOverdue),
          notes: notes.filter((n) => n.customer_id === customer.id),
        },
      });
    }

    if (parts[2] === "notes" && parts.length === 3) {
      // GET /customers/:id/notes
      if (req.method === "GET") return send(res, 200, { data: notes.filter((n) => n.customer_id === customer.id) });

      // POST /customers/:id/notes
      if (req.method === "POST") {
        let body;
        try {
          body = JSON.parse(await readBody(req));
        } catch {
          return send(res, 400, { error: "bad_request", message: "Body must be JSON." });
        }
        const text = typeof body.text === "string" ? body.text.trim() : "";
        if (!text) return send(res, 400, { error: "bad_request", message: "Field 'text' is required." });
        const note = {
          id: `note_${notes.length + 1}`,
          customer_id: customer.id,
          text: text.slice(0, 2000),
          author: typeof body.author === "string" && body.author.trim() ? body.author.trim() : "API",
          created_at: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
        };
        notes.push(note);
        return send(res, 201, { data: note });
      }
    }
  }

  // GET /invoices?status=&min_amount=
  if (req.method === "GET" && url.pathname === "/invoices") {
    const status = url.searchParams.get("status");
    const min = Number(url.searchParams.get("min_amount") ?? 0) || 0;
    const rows = invoices
      .map(withOverdue)
      .filter((i) => (status === "overdue" ? i.overdue : status ? i.status === status : true))
      .filter((i) => i.amount >= min);
    return send(res, 200, { data: rows });
  }

  send(res, 404, { error: "not_found", message: `No route for ${req.method} ${url.pathname}.` });
});

server.listen(PORT, "127.0.0.1", () => {
  if (!QUIET) {
    console.log(`Mock internal API (fictional data) on http://127.0.0.1:${PORT}`);
    if (!process.env.MOCK_API_TOKEN) console.log(`Using the sample token "${TOKEN}". Set MOCK_API_TOKEN to change it.`);
  }
});
