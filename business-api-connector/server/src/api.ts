// Thin client for the company's internal REST API.
// Every failure becomes an ApiError with a message a non-developer can act on.

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "ApiError";
  }
}

export interface Customer {
  id: string;
  name: string;
  contact: string;
  email: string;
  plan: string;
  since: string;
}

export interface Invoice {
  id: string;
  customer_id: string;
  amount: number;
  currency: string;
  issued_date: string;
  due_date: string;
  status: "open" | "paid" | "failed";
  payment_error?: string;
  last_payment_attempt?: string;
  overdue: boolean;
  days_overdue?: number;
}

export interface Note {
  id: string;
  customer_id: string;
  text: string;
  author: string;
  created_at: string;
}

export interface CustomerDetail extends Customer {
  invoices: Invoice[];
  notes: Note[];
}

export interface ApiClientOptions {
  baseUrl?: string;
  token?: string;
  timeoutMs?: number;
}

export class ApiClient {
  readonly baseUrl: string;
  private readonly token: string;
  private readonly timeoutMs: number;

  constructor({ baseUrl = "", token = "", timeoutMs = 8000 }: ApiClientOptions) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.token = token;
    this.timeoutMs = timeoutMs;
  }

  searchCustomers(query = ""): Promise<Customer[]> {
    return this.request("GET", `/customers?q=${encodeURIComponent(query)}`);
  }

  getCustomer(id: string): Promise<CustomerDetail> {
    return this.request("GET", `/customers/${encodeURIComponent(id)}`);
  }

  listInvoices(params: { status?: string; minAmount?: number } = {}): Promise<Invoice[]> {
    const qs = new URLSearchParams();
    if (params.status) qs.set("status", params.status);
    if (params.minAmount) qs.set("min_amount", String(params.minAmount));
    return this.request("GET", `/invoices?${qs}`);
  }

  addNote(customerId: string, text: string, author: string): Promise<Note> {
    return this.request("POST", `/customers/${encodeURIComponent(customerId)}/notes`, { text, author });
  }

  async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    if (!this.baseUrl) throw new ApiError("API_BASE_URL is not set. Add it to the env section of this MCP server in your Claude config.");
    if (!this.token) throw new ApiError("API_TOKEN is not set. Add it to the env section of this MCP server in your Claude config.");

    let res: Response;
    try {
      res = await fetch(this.baseUrl + path, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: "application/json",
          ...(body !== undefined && { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const e = err as Error & { cause?: { code?: string } };
      if (e.name === "TimeoutError" || e.name === "AbortError") {
        throw new ApiError(`The API at ${this.baseUrl} did not answer within ${this.timeoutMs / 1000}s. Try again, or raise API_TIMEOUT_MS.`);
      }
      const code = e.cause?.code ? ` (${e.cause.code})` : "";
      throw new ApiError(`Could not reach the API at ${this.baseUrl}${code}. Is it running, and is API_BASE_URL correct?`);
    }

    let payload: { data?: T; message?: string } | undefined;
    try {
      payload = await res.json();
    } catch {
      payload = undefined;
    }

    if (res.status === 401 || res.status === 403) {
      throw new ApiError(`The API rejected the token (HTTP ${res.status}). Check API_TOKEN in your Claude config.`, res.status);
    }
    if (res.status === 404) {
      throw new ApiError(`Not found: ${payload?.message ?? path}`, 404);
    }
    if (!res.ok) {
      throw new ApiError(`The API returned HTTP ${res.status}${payload?.message ? `: ${payload.message}` : "."}`, res.status);
    }
    if (!payload || !("data" in payload)) {
      throw new ApiError("The API answered, but not with the expected JSON. Is API_BASE_URL pointing at the right service?", res.status);
    }
    return payload.data as T;
  }
}
