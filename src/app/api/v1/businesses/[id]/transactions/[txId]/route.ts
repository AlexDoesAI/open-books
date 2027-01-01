import { api, ApiError, booksFrom, idFrom, readBody } from "@/lib/api";
import type { Books } from "@/lib/books";

export const dynamic = "force-dynamic";

async function find(books: Books, txId: string) {
  const transaction = await books.getTransaction(idFrom(txId));
  if (!transaction) throw new ApiError(404, "No transaction with that id");
  return transaction;
}

export const GET = api(async (_request, params) => ({ transaction: await find(await booksFrom(params), params.txId) }));

/** Changes the category or the notes. To change an amount or date, delete the transaction and add it again. */
export const PATCH = api(async (request, params) => {
  const books = await booksFrom(params);
  const { id } = await find(books, params.txId);
  const body = await readBody(request);
  const categoryId = body.has("categoryId") ? body.category("categoryId") : undefined;
  const notes = body.optionalText("notes");
  if (categoryId === undefined && notes === undefined) throw new ApiError(400, "Send categoryId or notes");
  if (categoryId !== undefined) await books.setCategory(id, categoryId);
  if (notes !== undefined) await books.updateNotes(id, notes);
  return { transaction: await books.getTransaction(id) };
});

/** Answers with what was deleted, so a mistake can be put back. */
export const DELETE = api(async (_request, params) => {
  const books = await booksFrom(params);
  const transaction = await find(books, params.txId);
  await books.deleteTransaction(transaction.id);
  return { deleted: transaction };
});
