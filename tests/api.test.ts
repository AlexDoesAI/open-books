import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Books } from "@/lib/books";
import { getDb } from "@/lib/db";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { DELETE as deleteBusiness } from "@/app/api/v1/businesses/[id]/route";
import { GET as listBusinesses, POST as createBusiness } from "@/app/api/v1/businesses/route";
import { GET as listAccounts, POST as createAccount } from "@/app/api/v1/businesses/[id]/accounts/route";
import { DELETE as deleteAccount, PATCH as renameAccount } from "@/app/api/v1/businesses/[id]/accounts/[accountId]/route";
import { POST as payItem } from "@/app/api/v1/businesses/[id]/owed/[itemId]/payments/route";
import { GET as listOwed, POST as addOwed } from "@/app/api/v1/businesses/[id]/owed/route";
import { GET as getReport } from "@/app/api/v1/businesses/[id]/report/route";
import { DELETE as deleteTx, PATCH as patchTx } from "@/app/api/v1/businesses/[id]/transactions/[txId]/route";
import { GET as listTx, POST as addTx } from "@/app/api/v1/businesses/[id]/transactions/route";

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

async function call(handler: Handler, params: Record<string, string | number> = {}, opts: { method?: string; body?: unknown; query?: string; headers?: Record<string, string> } = {}) {
  const request = new Request(`http://localhost/api${opts.query ?? ""}`, {
    method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
    headers: { ...(opts.body === undefined ? {} : { "content-type": "application/json" }), ...opts.headers },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const res = await handler(request, { params: Promise.resolve(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)]))) });
  return { status: res.status, body: await res.json() };
}

let id: number;
let bank: number;
let credit: number;
let n = 0;

beforeAll(() => {
  vi.stubEnv("DATABASE_URL", process.env.TEST_DATABASE_URL ?? "");
  vi.stubEnv("PGLITE_DIR", "memory");
});

beforeEach(async () => {
  vi.stubEnv("API_NO_AUTH", "1");
  vi.stubEnv("API_TOKEN", "");
  id = (await call(createBusiness, {}, { body: { name: `Test Co ${Date.now()}-${n++}`, entityType: "single_member_llc" } })).body.id;
  bank = (await call(createAccount, { id }, { body: { name: "Bank", type: "checking" } })).body.id;
  credit = (await call(createAccount, { id }, { body: { name: "Room credit", type: "trade_credit" } })).body.id;
});

afterEach(() => vi.stubEnv("API_TOKEN", ""));
afterAll(async () => (await getDb()).close());

const entry = (over: object = {}) => ({ date: "2026-03-05", description: "Hosting", amountCents: -2000, accountId: bank, categoryId: "software", ...over });

describe("API access", () => {
  it("is off until it is turned on", async () => {
    vi.stubEnv("API_NO_AUTH", "");
    expect((await call(listBusinesses)).status).toBe(404);
  });

  it("wants the token when one is set, even with API_NO_AUTH", async () => {
    vi.stubEnv("API_TOKEN", "example-token");
    expect((await call(listBusinesses)).status).toBe(401);
    expect((await call(listBusinesses, {}, { headers: { authorization: "Bearer wrong-token-1" } })).status).toBe(401);
    expect((await call(listBusinesses, {}, { headers: { authorization: "Bearer example-token" } })).status).toBe(200);
  });

  it("refuses writes a web page on another site could send", async () => {
    const res = await call(addTx, { id }, { body: entry(), headers: { "content-type": "text/plain" } });
    expect(res.status).toBe(415);
    expect((await call(listTx, { id })).body.total).toBe(0);
  });
});

describe("transactions API", () => {
  it("adds, lists, changes, and deletes", async () => {
    const added = (await call(addTx, { id }, { body: entry({ notes: "March" }) })).body.transaction;
    expect(added).toMatchObject({ date: "2026-03-05", amountCents: -2000, categoryId: "software", accountName: "Bank", needsReview: false, notes: "March" });

    expect((await call(listTx, { id }, { query: "?from=2026-03-01&to=2026-03-31&search=host" })).body.total).toBe(1);
    expect((await call(listTx, { id }, { query: "?from=2026-04-01" })).body.total).toBe(0);

    const changed = await call(patchTx, { id, txId: added.id }, { method: "PATCH", body: { categoryId: "advertising" } });
    expect(changed.body.transaction).toMatchObject({ categoryId: "advertising", notes: "March" });

    expect((await call(deleteTx, { id, txId: added.id }, { method: "DELETE" })).body.deleted.amountCents).toBe(-2000);
    expect((await call(listTx, { id })).body.total).toBe(0);
  });

  it("refuses bad input with a reason", async () => {
    for (const bad of [{ date: "2026-02-30" }, { date: "yesterday" }, { amountCents: 0 }, { amountCents: 10.5 }, { amountCents: "20" }, { categoryId: "snacks" }, { accountId: 999_999 }, { description: " " }]) {
      const res = await call(addTx, { id }, { body: entry(bad) });
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(res.body.error).toBeTruthy();
    }
    expect((await call(listTx, { id })).body.total).toBe(0);
  });

  it("keeps businesses apart", async () => {
    const other = (await call(createBusiness, {}, { body: { name: `Other ${Date.now()}-${n++}` } })).body.id;
    const added = (await call(addTx, { id }, { body: entry() })).body.transaction;
    expect((await call(listTx, { id: other })).body.total).toBe(0);
    expect((await call(deleteTx, { id: other, txId: added.id }, { method: "DELETE" })).status).toBe(404);
    expect((await call(addTx, { id: other }, { body: entry() })).status).toBe(400); // the other business's account
    expect((await call(listTx, { id: 999_999 })).status).toBe(404);
  });
});

describe("report API", () => {
  it("separates money from trade credit but counts both for tax", async () => {
    await call(addTx, { id }, { body: entry({ description: "Client", amountCents: 80_000, categoryId: "gross_receipts" }) });
    await call(addTx, { id }, { body: entry() });
    await call(addTx, { id }, { body: entry({ description: "Credit earned", amountCents: 50_000, categoryId: "gross_receipts", accountId: credit }) });
    await call(addTx, { id }, { body: entry({ description: "Credit used", amountCents: -30_000, categoryId: "owner_draw", accountId: credit }) });
    await call(addTx, { id }, { body: entry({ description: "To savings", amountCents: -10_000, categoryId: "transfer" }) });

    const { body } = await call(getReport, { id }, { query: "?from=2026-03-01&to=2026-03-31" });
    expect(body).toMatchObject({
      cash: { inCents: 80_000, outCents: 2_000 },
      tradeCredit: { inCents: 50_000, outCents: 30_000 },
      incomeCents: 130_000,
      deductibleCents: 2_000,
      profitCents: 128_000,
      scheduleC: null,
    });
    const accounts = (await call(listAccounts, { id })).body.accounts;
    expect(accounts.find((a: { id: number }) => a.id === credit).balanceCents).toBe(20_000);

    const year = (await call(getReport, { id }, { query: "?from=2026-01-01&to=2026-12-31" })).body;
    expect(year.scheduleC.netProfitCents).toBe(year.profitCents);
  });
});

describe("owed API", () => {
  it("is not an expense until paid, and can be paid in parts", async () => {
    const item = (await call(addOwed, { id }, { body: { direction: "owe", party: "Printer Co", description: "Flyers", amountCents: 50_000, dueDate: "2026-04-01" } })).body.item;
    const march = { query: "?from=2026-03-01&to=2026-03-31" };
    expect((await call(getReport, { id }, march)).body).toMatchObject({ deductibleCents: 0, openItems: [{ leftCents: 50_000 }] });

    const pay = (body: object) => call(payItem, { id, itemId: item.id }, { body: { date: "2026-03-20", categoryId: "advertising", accountId: bank, ...body } });
    const first = await pay({ amountCents: 20_000 });
    expect(first.body).toMatchObject({ transaction: { amountCents: -20_000, description: "Printer Co: Flyers" }, item: { leftCents: 30_000 } });
    expect((await pay({ amountCents: 30_001 })).status).toBe(400);
    expect((await pay({})).body.item.leftCents).toBe(0);
    expect((await pay({})).status).toBe(400);
    expect((await call(listOwed, { id })).body.items).toEqual([]);
    expect((await call(getReport, { id }, march)).body.deductibleCents).toBe(50_000);

    // Deleting a payment puts the item back on the list.
    await call(deleteTx, { id, txId: first.body.transaction.id }, { method: "DELETE" });
    expect((await call(listOwed, { id })).body.items[0].leftCents).toBe(20_000);
  });

  it("only takes a category on the right side of the profit", async () => {
    const add = async (direction: string) => (await call(addOwed, { id }, { body: { direction, party: "Someone", amountCents: 10_000 } })).body.item.id;
    const pay = (itemId: number, categoryId: string) => call(payItem, { id, itemId }, { body: { date: "2026-03-20", categoryId, accountId: bank, amountCents: 100 } });
    const [owe, owed] = [await add("owe"), await add("owed")];
    for (const bad of ["gross_receipts", "other_income", "owner_draw", "transfer", "uncategorized"]) expect((await pay(owe, bad)).status, bad).toBe(400);
    for (const bad of ["software", "returns_allowances", "owner_contribution", "transfer", "uncategorized"]) expect((await pay(owed, bad)).status, bad).toBe(400);
    for (const good of ["software", "cogs_purchases", "returns_allowances", "income_tax_payment"]) expect((await pay(owe, good)).status, good).toBe(200);
    for (const good of ["gross_receipts", "other_income"]) expect((await pay(owed, good)).status, good).toBe(200);
  });

  it("records money in when someone pays the business", async () => {
    const item = (await call(addOwed, { id }, { body: { direction: "owed", party: "Client", amountCents: 10_000 } })).body.item;
    const paid = await call(payItem, { id, itemId: item.id }, { body: { date: "2026-03-20", categoryId: "gross_receipts", accountId: bank } });
    expect(paid.body).toMatchObject({ transaction: { amountCents: 10_000 }, item: { leftCents: 0 } });
  });
});

describe("accounts API", () => {
  it("renames an account and keeps its transactions", async () => {
    await call(addTx, { id }, { body: entry() });
    const rename = (accountId: number, name: string, business = id) => call(renameAccount, { id: business, accountId }, { method: "PATCH", body: { name } });
    expect((await rename(bank, "Wallet")).body.account).toMatchObject({ id: bank, name: "Wallet", type: "checking" });
    expect((await call(listTx, { id })).body.rows[0].accountName).toBe("Wallet");
    expect((await rename(bank, "room CREDIT")).status).toBe(400);
    const other = (await call(createBusiness, {}, { body: { name: `Else ${Date.now()}-${n++}` } })).body.id;
    expect((await rename(bank, "Taken over", other)).status).toBe(400);
  });
});

describe("businesses API", () => {
  it("is not fooled by records that are not transactions", async () => {
    const db = await getDb();
    for (const accountId of [bank, credit]) await call(deleteAccount, { id, accountId }, { method: "DELETE" });
    const inserts: Record<string, string> = {
      rules: "INSERT INTO rules (business_id, pattern, category_id) VALUES ($1, 'X', 'software')",
      custom_metrics: "INSERT INTO custom_metrics (business_id, key, name) VALUES ($1, 'k', 'K')",
      ai_conversations: "INSERT INTO ai_conversations (business_id, provider, model) VALUES ($1, 'p', 'm')",
      ai_documents: "INSERT INTO ai_documents (business_id, source_type, source_id, title, content, content_hash) VALUES ($1, 'rule', '1', 't', 'c', 'h')",
    };
    for (const [table, sql] of Object.entries(inserts)) {
      await db.query(sql, [id]);
      const res = await call(deleteBusiness, { id }, { method: "DELETE" });
      expect(res.status, table).toBe(400);
      expect(res.body.error).toContain(table.replace(/_/g, " "));
      await db.query(`DELETE FROM ${table} WHERE business_id = $1`, [id]);
    }
    expect((await call(deleteBusiness, { id }, { method: "DELETE" })).status).toBe(200);
  });

  it("refuses a second business with the same name", async () => {
    const name = `Twice ${Date.now()}`;
    expect((await call(createBusiness, {}, { body: { name } })).status).toBe(200);
    expect((await call(createBusiness, {}, { body: { name: name.toUpperCase() } })).status).toBe(400);
  });

  it("only deletes a business with nothing in it", async () => {
    const tx = (await call(addTx, { id }, { body: entry() })).body.transaction;
    expect((await call(deleteBusiness, { id }, { method: "DELETE" })).status).toBe(400);
    expect((await call(deleteAccount, { id, accountId: bank }, { method: "DELETE" })).status).toBe(400);
    await call(deleteTx, { id, txId: tx.id }, { method: "DELETE" });
    expect((await call(deleteBusiness, { id }, { method: "DELETE" })).body.error).toContain("accounts");
    for (const accountId of [bank, credit]) expect((await call(deleteAccount, { id, accountId }, { method: "DELETE" })).status).toBe(200);
    expect((await call(deleteBusiness, { id }, { method: "DELETE" })).status).toBe(200);
    expect(await Books.forBusiness(await getDb(), id)).toBeNull();
  });
});
