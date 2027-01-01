import { api, booksFrom } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Only works on a business with nothing recorded in it. */
export const DELETE = api(async (_request, params) => {
  await (await booksFrom(params)).deleteEmptyBusiness();
  return { ok: true };
});
