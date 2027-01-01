import { api, ApiError, booksFrom, idFrom } from "@/lib/api";
import { Owed } from "@/lib/owed";

export const dynamic = "force-dynamic";

/** Takes it off the list. Payments already recorded stay in the books. */
export const DELETE = api(async (_request, params) => {
  const owed = Owed.for(await booksFrom(params));
  const item = await owed.get(idFrom(params.itemId));
  if (!item) throw new ApiError(404, "Nothing owed with that id");
  await owed.remove(item.id);
  return { deleted: item };
});
