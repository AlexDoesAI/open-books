import { api, booksFrom, idFrom, readBody } from "@/lib/api";
import { Owed } from "@/lib/owed";

export const dynamic = "force-dynamic";

/** Records a payment, in full unless amountCents says less, as a transaction. */
export const POST = api(async (request, params) => {
  const books = await booksFrom(params);
  const owed = Owed.for(books);
  const itemId = idFrom(params.itemId);
  const body = await readBody(request);
  const txId = await owed.pay(itemId, {
    date: body.date("date"),
    categoryId: body.category("categoryId"),
    accountId: body.optionalId("accountId"),
    amountCents: body.has("amountCents") ? body.cents("amountCents") : undefined,
    notes: body.optionalText("notes"),
  });
  return { transaction: await books.getTransaction(txId), item: await owed.get(itemId) };
});
