import { api } from "@/lib/api";
import { CATEGORIES } from "@/lib/categories";

export const dynamic = "force-dynamic";

export const GET = api(async () => ({ categories: CATEGORIES }));
