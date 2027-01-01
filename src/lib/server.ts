import { cookies } from "next/headers";
import { Activity } from "./activity";
import { Books } from "./books";
import { getDb } from "./db";
import { InputError } from "./errors";

/** Remembers which business this browser is looking at. Set by /b/[id]. */
export const BUSINESS_COOKIE = "business";

const businessNumber = (value: unknown): number | null => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= 2_147_483_647 ? id : null;
};

/**
 * For showing a page: the business this browser last chose, or the first one.
 * There is no sign-in yet: everyone who can open the app can open every
 * business in it. To change anything, use getBooksFor.
 */
export async function getBooks(): Promise<Books> {
  const chosen = businessNumber((await cookies()).get(BUSINESS_COOKIE)?.value);
  const db = await getDb();
  return (chosen && (await Books.forBusiness(db, chosen))) || Books.forDefaultBusiness(db);
}

/**
 * The business a page was drawn for, from the id it sent back. The cookie is
 * shared by every tab, so it may already point at another business.
 */
export async function getBooksFor(businessId: unknown): Promise<Books> {
  const id = businessNumber(businessId);
  const books = id && (await Books.forBusiness(await getDb(), id));
  if (!books) throw new InputError("This page is out of date. Reload it and try again.");
  return books;
}

/**
 * The business a submitted form belongs to. The browser follows it, so the
 * page drawn after the change shows the business that was changed.
 */
export async function getFormBooks(form: FormData): Promise<Books> {
  const books = await getBooksFor(form.get("businessId"));
  const jar = await cookies();
  if (jar.get(BUSINESS_COOKIE)?.value !== String(books.businessId)) {
    jar.set(BUSINESS_COOKIE, String(books.businessId), { path: "/", maxAge: 31_536_000, httpOnly: true, sameSite: "lax" });
  }
  return books;
}
