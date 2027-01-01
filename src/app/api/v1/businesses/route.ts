import { api, readBody } from "@/lib/api";
import { Books } from "@/lib/books";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export const GET = api(async () => ({ businesses: await Books.listBusinesses(await getDb()) }));

export const POST = api(async (request) => {
  const body = await readBody(request);
  const id = await Books.createBusiness(await getDb(), { name: body.text("name"), entityType: body.optionalText("entityType") });
  return { id };
});
