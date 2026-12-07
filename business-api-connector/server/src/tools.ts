// The tools Claude can call. Each handler returns a short first line (a summary
// a human can read) followed by the details as JSON.

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ApiError, type ApiClient, type Invoice } from "./api.js";

export type Api = Pick<ApiClient, "searchCustomers" | "getCustomer" | "listInvoices" | "addNote">;

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const text = (t: string, isError = false): CallToolResult => ({ content: [{ type: "text", text: t }], ...(isError && { isError }) });
const json = (v: unknown) => JSON.stringify(v, null, 2);

const PAYMENT_ERRORS: Record<string, string> = {
  card_declined: "the card on file was declined",
  insufficient_funds: "the payment was declined for insufficient funds",
  card_expired: "the card on file has expired",
};

// --- read tools -----------------------------------------------------------

export async function searchCustomers(api: Api, { query = "" }: { query?: string }) {
  const rows = await api.searchCustomers(query);
  const head = rows.length ? `${rows.length} customer(s)${query ? ` matching "${query}"` : ""}.` : `No customers match "${query}".`;
  return text(`${head}\n${json(rows)}`);
}

export async function getCustomer(api: Api, { customer_id }: { customer_id: string }) {
  const c = await api.getCustomer(customer_id);
  const overdue = c.invoices.filter((i) => i.overdue);
  const owed = overdue.reduce((s, i) => s + i.amount, 0);
  const head = `${c.name} (${c.id}): ${c.invoices.length} invoice(s), ${overdue.length} overdue (${money(owed)}), ${c.notes.length} note(s).`;
  return text(`${head}\n${json(c)}`);
}

export async function listOverdueInvoices(api: Api, { min_amount = 0 }: { min_amount?: number }) {
  const [invoices, customers] = await Promise.all([api.listInvoices({ status: "overdue", minAmount: min_amount }), api.searchCustomers("")]);
  const names = new Map(customers.map((c) => [c.id, c.name]));
  const rows = invoices
    .sort((a, b) => b.amount - a.amount)
    .map((i) => ({ ...i, customer_name: names.get(i.customer_id) ?? "(unknown customer)" }));
  const total = rows.reduce((s, i) => s + i.amount, 0);
  const over = min_amount ? ` over ${money(min_amount).replace(/\.00$/, "")}` : "";
  const head = rows.length ? `${rows.length} overdue invoice(s)${over}, ${money(total)} in total, largest first.` : `No overdue invoices${over}.`;
  return text(`${head}\n${json(rows)}`);
}

export async function draftFollowupEmail(
  api: Api,
  { customer_id, tone = "friendly", sender = "The Tidewater Supply billing team" }: { customer_id: string; tone?: "friendly" | "firm"; sender?: string },
) {
  const c = await api.getCustomer(customer_id);
  const due: Invoice[] = c.invoices.filter((i) => i.overdue);
  if (!due.length) return text(`${c.name} has no overdue invoices, so there is nothing to follow up on.`);

  const total = due.reduce((s, i) => s + i.amount, 0);
  const lines = due.map((i) => {
    const why = i.status === "failed" && i.payment_error ? ` (automatic payment failed: ${PAYMENT_ERRORS[i.payment_error] ?? i.payment_error})` : "";
    return `  - ${i.id}: ${money(i.amount)}, due ${i.due_date}, ${i.days_overdue} days overdue${why}`;
  });
  const failed = due.some((i) => i.status === "failed");
  const firstName = c.contact.split(" ")[0];

  const opener =
    tone === "firm"
      ? `Our records show the following invoice(s) are now past due:`
      : `I hope all is well. A quick note from our side: the following invoice(s) are still open on our records:`;
  const ask = failed
    ? `Could you update the payment method on file, or let us know a good time to retry the charge?`
    : `Could you let us know when we can expect payment, or whether anything is holding it up?`;
  const close =
    tone === "firm"
      ? `Please settle the balance of ${money(total)} within 7 days, or reply so we can agree on a plan.`
      : `If this has already been taken care of, please ignore this message. Happy to help if anything is unclear.`;

  const draft = [
    `To: ${c.email}`,
    `Subject: ${failed ? "Payment issue" : "Open invoice"} for ${c.name} (${money(total)})`,
    ``,
    `Hi ${firstName},`,
    ``,
    opener,
    ...lines,
    ``,
    ask,
    close,
    ``,
    `Best regards,`,
    sender,
  ].join("\n");

  return text(`DRAFT ONLY: nothing was sent. Review and edit before sending.\n\n${draft}`);
}

// --- the one write tool ---------------------------------------------------

export async function addCustomerNote(
  api: Api,
  { customer_id, text: note, author = "Claude (via MCP)", confirm = false }: { customer_id: string; text: string; author?: string; confirm?: boolean },
) {
  const clean = note.trim();
  if (!clean) return text("The note is empty, so nothing was written.", true);

  const c = await api.getCustomer(customer_id); // also checks the customer exists

  if (confirm !== true) {
    return text(
      [
        `PREVIEW: nothing has been saved yet.`,
        `Customer: ${c.name} (${c.id})`,
        `Author:   ${author}`,
        `Note:     ${clean}`,
        ``,
        `To save it, call add_customer_note again with the same arguments and confirm: true.`,
      ].join("\n"),
    );
  }

  const saved = await api.addNote(c.id, clean, author);
  return text(`Saved note ${saved.id} to ${c.name} (${c.id}) at ${saved.created_at}.\n${json(saved)}`);
}

// --- registration ---------------------------------------------------------

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

/** Turn ApiErrors into a readable tool error instead of a protocol error. */
const safely =
  <A>(fn: (api: Api, args: A) => Promise<CallToolResult>, api: Api) =>
  async (args: A): Promise<CallToolResult> => {
    try {
      return await fn(api, args);
    } catch (err) {
      if (err instanceof ApiError) return text(err.message, true);
      return text(`Unexpected error: ${(err as Error).message}`, true);
    }
  };

export function registerTools(server: McpServer, api: Api) {
  server.registerTool(
    "search_customers",
    {
      title: "Search customers",
      description:
        "Find customers in the company's internal system by company name, contact person or email (case-insensitive substring). " +
        "Leave query empty to list all customers. Returns id, name, contact, email, plan and customer-since date. " +
        "Use the returned id with get_customer, draft_followup_email or add_customer_note.",
      inputSchema: { query: z.string().optional().describe("Text to search for, e.g. 'bakery' or 'theo'. Empty = all customers.") },
      annotations: READ_ONLY,
    },
    safely(searchCustomers, api),
  );

  server.registerTool(
    "get_customer",
    {
      title: "Get customer details",
      description:
        "Get one customer with all their invoices (amount in USD, due date, status open/paid/failed, payment error, days overdue) and account notes. " +
        "Use this before writing to a customer or when the user asks about a specific account.",
      inputSchema: { customer_id: z.string().describe("Customer id, e.g. 'cus_101'. Find it with search_customers.") },
      annotations: READ_ONLY,
    },
    safely(getCustomer, api),
  );

  server.registerTool(
    "list_overdue_invoices",
    {
      title: "List overdue invoices",
      description:
        "List unpaid invoices whose due date has passed, across all customers, largest amount first. " +
        "Includes customer name, amount (USD), days overdue, and for failed automatic payments the reason (e.g. card_declined). " +
        "Use min_amount to keep only invoices at or above an amount.",
      inputSchema: { min_amount: z.number().nonnegative().optional().describe("Only invoices of at least this many US dollars, e.g. 1000.") },
      annotations: READ_ONLY,
    },
    safely(listOverdueInvoices, api),
  );

  server.registerTool(
    "draft_followup_email",
    {
      title: "Draft a payment follow-up email",
      description:
        "Write a draft payment follow-up email to a customer about their overdue invoices, using the real invoice numbers, amounts and payment errors. " +
        "Returns text only: it does NOT send anything. Show the draft to the user; you may polish the wording.",
      inputSchema: {
        customer_id: z.string().describe("Customer id, e.g. 'cus_102'."),
        tone: z.enum(["friendly", "firm"]).optional().describe("'friendly' (default) for a first reminder, 'firm' for a later one."),
        sender: z.string().optional().describe("Name used to sign the email. Defaults to the billing team."),
      },
      annotations: READ_ONLY,
    },
    safely(draftFollowupEmail, api),
  );

  server.registerTool(
    "add_customer_note",
    {
      title: "Add a note to a customer account",
      description:
        "Add a note to a customer's account in the internal system. This is the only tool that changes data. " +
        "Two steps: first call WITHOUT confirm to get a preview (nothing is saved) and show it to the user. " +
        "Only after the user has asked for or approved the note, call again with the same arguments and confirm: true to save it.",
      inputSchema: {
        customer_id: z.string().describe("Customer id, e.g. 'cus_102'."),
        text: z.string().min(1).max(2000).describe("The note, e.g. 'Sent payment follow-up for INV-1003.'"),
        author: z.string().optional().describe("Who the note is from. Defaults to 'Claude (via MCP)'."),
        confirm: z.boolean().optional().describe("Must be exactly true to save. Omit or false = preview only."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    safely(addCustomerNote, api),
  );
}
