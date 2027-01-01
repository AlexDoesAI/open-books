import { api, ApiError, booksFrom, isoDate } from "@/lib/api";
import { Owed } from "@/lib/owed";
import { buildMoneySummary, buildScheduleC } from "@/lib/reports";

export const dynamic = "force-dynamic";

/** ?from=…&to=…: money in and out, profit, and what is owed. A full calendar year also gets its Schedule C. */
export const GET = api(async (request, params) => {
  const books = await booksFrom(params);
  const q = new URL(request.url).searchParams;
  const from = isoDate(q.get("from") ?? "", "from");
  const to = isoDate(q.get("to") ?? "", "to");
  if (from > to) throw new ApiError(400, "from is after to");
  const year = Number(from.slice(0, 4));
  const wholeYear = from === `${year}-01-01` && to === `${year}-12-31`;
  return {
    from,
    to,
    ...buildMoneySummary(await books.accountCategoryTotals(from, to), year),
    scheduleC: wholeYear ? buildScheduleC(await books.categoryTotals(year), year) : null,
    openItems: await Owed.for(books).list(),
    needsReview: await books.reviewCount(),
  };
});
