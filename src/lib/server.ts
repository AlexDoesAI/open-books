import { cookies } from "next/headers";
import { Activity } from "./activity";
import { Books } from "./books";
import { getDb } from "./db";

/** Remembers which business this browser is looking at. Set by /b/[id]. */
export const BUSINESS_COOKIE = "business";

/**
 * The business this browser is looking at, or the first one. There is no
 * sign-in yet: everyone who can open the app can open every business in it.
 */
export async function getBooks(): Promise<Books> {
  const chosen = Number((await cookies()).get(BUSINESS_COOKIE)?.value);
  const db = await getDb();
  const books = Number.isInteger(chosen) && chosen > 0 && chosen <= 2_147_483_647 ? await Books.forBusiness(db, chosen) : null;
  return books ?? Books.forDefaultBusiness(db);
}

export async function getActivity(): Promise<Activity> {
  return Activity.for(await getBooks());
}
