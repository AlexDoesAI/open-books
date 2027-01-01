import { api, booksFrom, idFrom, readBody } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Renames an account. Its transactions stay with it. */
export const PATCH = api(async (request, params) => {
  const books = await booksFrom(params);
  const id = idFrom(params.accountId);
  await books.renameAccount(id, (await readBody(request)).text("name"));
  return { account: (await books.listAccounts()).find((a) => a.id === id) };
});

/** Only works on an account nothing was recorded in. */
export const DELETE = api(async (_request, params) => {
  await (await booksFrom(params)).deleteAccount(idFrom(params.accountId));
  return { ok: true };
});
