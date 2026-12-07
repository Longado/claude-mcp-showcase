// The only write tool must not write unless confirm is exactly true.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addCustomerNote } from "../dist/tools.js";

function fakeApi() {
  const writes = [];
  return {
    writes,
    getCustomer: async (id) => ({ id, name: "Example Co.", contact: "A B", email: "a@example.com", invoices: [], notes: [] }),
    addNote: async (customerId, text, author) => {
      writes.push({ customerId, text, author });
      return { id: "note_9", customer_id: customerId, text, author, created_at: "2026-01-01T00:00:00Z" };
    },
  };
}

test("without confirm: returns a preview and writes nothing", async () => {
  const api = fakeApi();
  const res = await addCustomerNote(api, { customer_id: "cus_1", text: "Followed up on INV-1" });
  assert.equal(api.writes.length, 0);
  assert.match(res.content[0].text, /^PREVIEW: nothing has been saved yet/);
  assert.match(res.content[0].text, /Followed up on INV-1/);
});

test("confirm must be exactly true (false, 'true', 1 do not write)", async () => {
  const api = fakeApi();
  for (const confirm of [false, "true", 1, "yes"]) {
    await addCustomerNote(api, { customer_id: "cus_1", text: "x", confirm });
  }
  assert.equal(api.writes.length, 0);
});

test("confirm: true writes exactly once", async () => {
  const api = fakeApi();
  const res = await addCustomerNote(api, { customer_id: "cus_1", text: "  Followed up  ", confirm: true });
  assert.deepEqual(api.writes, [{ customerId: "cus_1", text: "Followed up", author: "Claude (via MCP)" }]);
  assert.match(res.content[0].text, /^Saved note note_9 to Example Co\./);
});

test("empty note is rejected even with confirm", async () => {
  const api = fakeApi();
  const res = await addCustomerNote(api, { customer_id: "cus_1", text: "   ", confirm: true });
  assert.equal(res.isError, true);
  assert.equal(api.writes.length, 0);
});
