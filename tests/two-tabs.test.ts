import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Books } from "@/lib/books";
import { getDb } from "@/lib/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
  }),
}));

import { addTransactionAction, deleteTransactionAction } from "@/app/actions";
import { GET as exportReport } from "@/app/reports/export/route";

let a: Books;
let b: Books;
let n = 0;

beforeAll(() => {
  vi.stubEnv("DATABASE_URL", process.env.TEST_DATABASE_URL ?? "");
  vi.stubEnv("PGLITE_DIR", "memory");
});

beforeEach(async () => {
  const db = await getDb();
  const make = async () => (await Books.forBusiness(db, await Books.createBusiness(db, { name: `Tab ${Date.now()}-${n++}` })))!;
  [a, b] = [await make(), await make()];
  // This page was drawn for A, then another tab switched the browser to B.
  jar.set("business", String(b.businessId));
});

afterAll(async () => (await getDb()).close());

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const entry = { date: "2026-03-05", description: "Hosting", amount: "20", direction: "out" };

describe("two tabs on two businesses", () => {
  it("writes to the business the page was showing, and the browser follows", async () => {
    await addTransactionAction({}, form({ ...entry, businessId: String(a.businessId) }));
    expect((await a.listTransactions()).total).toBe(1);
    expect((await b.listTransactions()).total).toBe(0);
    expect(jar.get("business")).toBe(String(a.businessId));
  });

  it("writes nothing when the form does not say which business", async () => {
    for (const businessId of ["", "0", "999999", "x"]) {
      await expect(addTransactionAction({}, form({ ...entry, businessId }))).rejects.toThrow("out of date");
    }
    await expect(addTransactionAction({}, form(entry))).rejects.toThrow("out of date");
    expect((await a.listTransactions()).total + (await b.listTransactions()).total).toBe(0);
  });

  it("does not delete another business's transaction", async () => {
    const { id } = (await a.addTransaction({ date: "2026-03-05", description: "Hosting", amountCents: -2000 }))!;
    await deleteTransactionAction(form({ id: String(id), businessId: String(b.businessId) }));
    expect((await a.listTransactions()).total).toBe(1);
  });

  it("downloads the report of the business on the page", async () => {
    await a.addTransaction({ date: "2026-03-05", description: "Client", amountCents: 12_300, categoryId: "gross_receipts" });
    const res = await exportReport(new Request(`http://localhost/reports/export?business=${a.businessId}&year=2026`));
    expect(await res.text()).toContain("123.00");
    expect((await exportReport(new Request("http://localhost/reports/export?year=2026"))).status).toBe(400);
  });
});

describe("every form says which business it is for", () => {
  const files = readdirSync("src/app", { recursive: true, encoding: "utf8" }).map((f) => path.join("src/app", f));

  it("has a BusinessField in each form that changes something", () => {
    let forms = 0;
    for (const file of files.filter((f) => f.endsWith(".tsx"))) {
      for (const [, after] of readFileSync(file, "utf8").matchAll(/<form\b[^\n]*action=\{[^\n]*>\n([^\n]*)/g)) {
        forms++;
        expect(after.trim(), file).toBe("<BusinessField />");
      }
    }
    expect(forms).toBeGreaterThan(30);
  });

  it("never picks the business from the cookie in an action or a route", () => {
    for (const file of files.filter((f) => /(actions|route)\.ts$/.test(f) && !f.includes("receipts/files"))) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/\bget(Books|Activity|Ai)\(\)/);
    }
  });
});
