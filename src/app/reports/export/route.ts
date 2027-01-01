import { pickYear } from "@/lib/format";
import { buildScheduleC, scheduleCCsv } from "@/lib/reports";
import { getBooksFor } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const books = await getBooksFor(query.get("business")).catch(() => null);
  if (!books) return new Response("This link is out of date. Open the tax report again.", { status: 400 });
  const year = pickYear(query.get("year") ?? undefined, await books.years());
  const csv = scheduleCCsv(buildScheduleC(await books.categoryTotals(year), year));
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="schedule-c-${year}.csv"`,
    },
  });
}
