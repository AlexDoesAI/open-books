import { api, ApiError, booksFrom, isoDate, readBody } from "@/lib/api";
import { Receipts } from "@/lib/receipts/receipts";

export const dynamic = "force-dynamic";

export const GET = api(async (request, params) => {
  const books = await booksFrom(params);
  const q = new URL(request.url).searchParams;
  const number = (key: string, fallback: number, max: number) => {
    const n = Number(q.get(key) ?? fallback);
    if (!Number.isInteger(n) || n < 0 || n > max) throw new ApiError(400, `${key} must be a whole number up to ${max}`);
    return n;
  };
  const date = (key: string) => (q.get(key) ? isoDate(q.get(key)!, key) : undefined);
  return books.listTransactions({
    from: date("from"),
    to: date("to"),
    categoryId: q.get("category") || undefined,
    search: q.get("search") || undefined,
    accountId: number("account", 0, 2_147_483_647) || undefined,
    needsReview: q.get("review") === "1",
    limit: number("limit", 100, 1000),
    offset: number("offset", 0, 2_147_483_647),
  });
});

export const POST = api(async (request, params) => {
  const books = await booksFrom(params);
  const body = await readBody(request);
  const added = await books.addTransaction({
    date: body.date("date"),
    description: body.text("description"),
    amountCents: body.cents("amountCents"),
    accountId: body.optionalId("accountId"),
    categoryId: body.has("categoryId") ? body.category("categoryId") : undefined,
    notes: body.optionalText("notes"),
  });
  await Receipts.for(books).matchUnmatched();
  return { transaction: await books.getTransaction(added!.id) };
});
