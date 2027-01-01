import { api, booksFrom, readBody } from "@/lib/api";
import type { AccountType } from "@/lib/books";

export const dynamic = "force-dynamic";

export const GET = api(async (_request, params) => {
  const books = await booksFrom(params);
  const accounts = [];
  for (const a of await books.listAccounts()) accounts.push({ ...a, balanceCents: await books.accountBalance(a.id) });
  return { accounts };
});

export const POST = api(async (request, params) => {
  const books = await booksFrom(params);
  const body = await readBody(request);
  return { id: await books.createAccount(body.text("name"), body.text("type") as AccountType) };
});
