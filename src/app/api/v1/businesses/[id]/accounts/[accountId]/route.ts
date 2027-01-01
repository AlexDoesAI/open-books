import { api, booksFrom, idFrom } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Only works on an account nothing was recorded in. */
export const DELETE = api(async (_request, params) => {
  await (await booksFrom(params)).deleteAccount(idFrom(params.accountId));
  return { ok: true };
});
