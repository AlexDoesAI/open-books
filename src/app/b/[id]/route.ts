import { Books } from "@/lib/books";
import { getDb } from "@/lib/db";
import { BUSINESS_COOKIE } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Switches this browser to one business's books. A link, so it can be bookmarked. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const books = Number.isInteger(id) && id > 0 && id <= 2_147_483_647 ? await Books.forBusiness(await getDb(), id) : null;
  if (!books) return new Response("No business with that number.", { status: 404 });
  return new Response(null, {
    status: 303,
    headers: { Location: "/", "Set-Cookie": `${BUSINESS_COOKIE}=${id}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`, "Cache-Control": "no-store" },
  });
}
