// The API client must turn every failure into a clear, actionable message.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { ApiClient, ApiError } from "../dist/api.js";

// A throwaway local server whose behaviour depends on the path.
const server = createServer((req, res) => {
  const reply = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  };
  if (req.headers.authorization !== "Bearer good") return reply(401, { message: "bad token" });
  if (req.url === "/ok") return reply(200, { data: [{ id: "cus_1" }] });
  if (req.url === "/missing") return reply(404, { message: "No customer with id x." });
  if (req.url === "/boom") return reply(500, { message: "database is down" });
  if (req.url === "/html") return reply(200, "<html>login page</html>");
  if (req.url === "/slow") return; // never answers
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close() && server.closeAllConnections());

const client = (opts = {}) => new ApiClient({ baseUrl: base, token: "good", timeoutMs: 300, ...opts });
const rejectsWith = (p, re) => assert.rejects(p, (e) => e instanceof ApiError && re.test(e.message));

test("returns data on success", async () => {
  assert.deepEqual(await client().request("GET", "/ok"), [{ id: "cus_1" }]);
});

test("wrong token -> tells you to check API_TOKEN", () =>
  rejectsWith(client({ token: "wrong" }).request("GET", "/ok"), /rejected the token \(HTTP 401\).*API_TOKEN/));

test("missing token or URL -> says which setting is missing", async () => {
  await rejectsWith(client({ token: "" }).request("GET", "/ok"), /API_TOKEN is not set/);
  await rejectsWith(client({ baseUrl: "" }).request("GET", "/ok"), /API_BASE_URL is not set/);
});

test("API down -> 'could not reach'", async () => {
  const closed = createServer();
  await new Promise((r) => closed.listen(0, "127.0.0.1", r));
  const port = closed.address().port;
  await new Promise((r) => closed.close(r));
  await rejectsWith(client({ baseUrl: `http://127.0.0.1:${port}` }).request("GET", "/ok"), /Could not reach the API.*ECONNREFUSED/);
});

test("slow API -> times out with a clear message", () => rejectsWith(client().request("GET", "/slow"), /did not answer within 0.3s/));

test("404 and 500 pass the API's message through", async () => {
  await rejectsWith(client().request("GET", "/missing"), /^Not found: No customer with id x\.$/);
  await rejectsWith(client().request("GET", "/boom"), /HTTP 500: database is down/);
});

test("non-JSON answer -> hints at a wrong API_BASE_URL", () => rejectsWith(client().request("GET", "/html"), /not with the expected JSON/));
