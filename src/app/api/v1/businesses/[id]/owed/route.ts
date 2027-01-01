import { api, booksFrom, readBody } from "@/lib/api";
import { Owed, type OwedDirection } from "@/lib/owed";

export const dynamic = "force-dynamic";

export const GET = api(async (request, params) => ({
  items: await Owed.for(await booksFrom(params)).list({ all: new URL(request.url).searchParams.get("all") === "1" }),
}));

export const POST = api(async (request, params) => {
  const owed = Owed.for(await booksFrom(params));
  const body = await readBody(request);
  const id = await owed.add({
    direction: body.text("direction") as OwedDirection,
    party: body.text("party"),
    description: body.optionalText("description"),
    amountCents: body.cents("amountCents"),
    dueDate: body.has("dueDate") ? body.date("dueDate") : null,
  });
  return { item: await owed.get(id) };
});
