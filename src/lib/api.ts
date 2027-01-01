import { timingSafeEqual } from "node:crypto";
import { revalidatePath } from "next/cache";
import { Books } from "./books";
import { isCategoryId } from "./categories";
import { getDb } from "./db";
import { InputError } from "./errors";

/**
 * Shared plumbing for /api/v1, the JSON API other programs use to keep the
 * books. Off unless API_TOKEN is set (callers send it as a bearer token), or
 * API_NO_AUTH=1 for a server only you can reach.
 *
 * Writes must be sent as application/json. Browsers refuse to send that to
 * another site without permission this API never grants, so a web page you
 * happen to visit cannot write to your books.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function checkAccess(request: Request) {
  const token = process.env.API_TOKEN;
  if (token) {
    const given = Buffer.from((request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
    const want = Buffer.from(token);
    if (given.length !== want.length || !timingSafeEqual(given, want)) throw new ApiError(401, "Unauthorized");
  } else if (process.env.API_NO_AUTH !== "1") {
    throw new ApiError(404, "The API is off. Set API_TOKEN to turn it on.");
  }
}

type Params = Record<string, string>;

/** Wraps a handler with the access check and turns errors into JSON answers. */
export function api(handler: (request: Request, params: Params) => Promise<unknown>) {
  return async (request: Request, context: { params: Promise<Params> }): Promise<Response> => {
    try {
      checkAccess(request);
      const result = await handler(request, await context.params);
      if (request.method !== "GET") revalidatePath("/", "layout");
      return Response.json(result);
    } catch (err) {
      if (err instanceof ApiError) return Response.json({ error: err.message }, { status: err.status });
      if (err instanceof InputError) return Response.json({ error: err.message }, { status: 400 });
      console.error("[open-books] API request failed:", err);
      return Response.json({ error: "Something went wrong on the server." }, { status: 500 });
    }
  };
}

export function idFrom(value: string | undefined): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) throw new ApiError(404, "Not found");
  return id;
}

export async function booksFrom(params: Params): Promise<Books> {
  const books = await Books.forBusiness(await getDb(), idFrom(params.id));
  if (!books) throw new ApiError(404, "No business with that id");
  return books;
}

/** The JSON object in a request, with checked access to its fields. */
export async function readBody(request: Request): Promise<Fields> {
  if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) throw new ApiError(415, "Send application/json");
  const body = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new ApiError(400, "Send a JSON object");
  return new Fields(body as Record<string, unknown>);
}

export class Fields {
  constructor(private readonly body: Record<string, unknown>) {}

  has(key: string): boolean {
    return this.body[key] !== undefined && this.body[key] !== null;
  }

  text(key: string): string {
    const v = this.body[key];
    if (typeof v !== "string" || !v.trim()) throw new ApiError(400, `${key} is required`);
    return v.trim();
  }

  optionalText(key: string): string | undefined {
    if (!this.has(key)) return undefined;
    if (typeof this.body[key] !== "string") throw new ApiError(400, `${key} must be text`);
    return (this.body[key] as string).trim();
  }

  /** Whole cents, never zero. Money in is positive, money out is negative. */
  cents(key: string): number {
    const v = this.body[key];
    if (typeof v !== "number" || !Number.isSafeInteger(v) || v === 0) throw new ApiError(400, `${key} must be a whole number of cents, not zero`);
    return v;
  }

  date(key: string): string {
    return isoDate(this.text(key), key);
  }

  category(key: string): string {
    const id = this.text(key);
    if (!isCategoryId(id)) throw new ApiError(400, `Unknown category "${id}"`);
    return id;
  }

  optionalId(key: string): number | null {
    if (!this.has(key)) return null;
    const v = this.body[key];
    if (typeof v !== "number" || !Number.isInteger(v) || v <= 0) throw new ApiError(400, `${key} must be an id`);
    return v;
  }
}

/** A real calendar day as YYYY-MM-DD; rejects things like 2026-02-30. */
export function isoDate(value: string, name: string): string {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new ApiError(400, `${name} must be a real date like 2026-03-31`);
  return value;
}
