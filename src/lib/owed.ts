import type { Books } from "./books";
import { getCategory } from "./categories";
import { InputError } from "./errors";

/** "owe": the business has to pay it. "owed": someone has to pay the business. */
export type OwedDirection = "owe" | "owed";

export interface OpenItem {
  id: number;
  direction: OwedDirection;
  party: string;
  description: string;
  amountCents: number;
  paidCents: number;
  /** What is still to be paid. Zero when settled. */
  leftCents: number;
  dueDate: string | null;
}

// A payment on something we owe is money out (negative), so flip it.
const PAID = `COALESCE((SELECT SUM(CASE WHEN o.direction = 'owe' THEN -t.amount_cents ELSE t.amount_cents END) FROM transactions t WHERE t.open_item_id = o.id), 0)::bigint`;
const COLUMNS = `o.id, o.direction, o.party, o.description, o.amount_cents AS "amountCents", o.due_date AS "dueDate",
  ${PAID} AS "paidCents", (o.amount_cents - ${PAID})::bigint AS "leftCents"`;

/**
 * Paying a bill is an expense and being paid is income, so a payment cannot end
 * up on the wrong side of the profit. Two bills are not expenses but are still
 * owed: a refund to a customer and an income tax payment.
 */
function fitsPayment(direction: OwedDirection, categoryId: string): boolean {
  const { id, kind } = getCategory(categoryId);
  if (direction === "owed") return kind === "income" && id !== "returns_allowances";
  return kind === "expense" || kind === "cogs" || kind === "other_deduction" || id === "returns_allowances" || id === "income_tax_payment";
}

/**
 * Bills to pay and money people owe the business. These are reminders, not
 * bookkeeping entries: on the cash basis only the payment counts, and `pay`
 * records it as a normal transaction linked to the item.
 */
export class Owed {
  private constructor(private readonly books: Books) {}

  static for(books: Books): Owed {
    return new Owed(books);
  }

  /** Unsettled items, soonest due first. With `all`, settled ones too. */
  list(opts: { all?: boolean } = {}): Promise<OpenItem[]> {
    return this.books.db.query<OpenItem>(
      `SELECT * FROM (SELECT ${COLUMNS} FROM open_items o WHERE o.business_id = $1) items
       ${opts.all ? "" : `WHERE "leftCents" > 0`} ORDER BY "dueDate" NULLS LAST, id`,
      [this.books.businessId],
    );
  }

  async get(id: number): Promise<OpenItem | null> {
    return (await this.books.db.one<OpenItem>(`SELECT ${COLUMNS} FROM open_items o WHERE o.id = $1 AND o.business_id = $2`, [id, this.books.businessId])) ?? null;
  }

  async add(input: { direction: OwedDirection; party: string; description?: string; amountCents: number; dueDate?: string | null }): Promise<number> {
    if (input.direction !== "owe" && input.direction !== "owed") throw new InputError('Direction is "owe" or "owed"');
    if (!input.party.trim()) throw new InputError("Say who it is owed to or by");
    if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw new InputError("Amount must be more than zero");
    const row = await this.books.db.one<{ id: number }>(
      "INSERT INTO open_items (business_id, direction, party, description, amount_cents, due_date) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
      [this.books.businessId, input.direction, input.party.trim(), input.description?.trim() ?? "", input.amountCents, input.dueDate ?? null],
    );
    return row!.id;
  }

  /** Records a full or partial payment as a transaction. Returns the transaction id. */
  pay(id: number, input: { date: string; categoryId: string; accountId?: number | null; amountCents?: number; notes?: string }): Promise<number> {
    return this.books.inTransaction(async (books) => {
      // Lock the item so two payments at once cannot both take the last dollar.
      await books.db.query("SELECT id FROM open_items WHERE id = $1 AND business_id = $2 FOR UPDATE", [id, books.businessId]);
      const item = await new Owed(books).get(id);
      if (!item) throw new InputError("Nothing owed with that number");
      if (!fitsPayment(item.direction, input.categoryId)) {
        throw new InputError(item.direction === "owe" ? "Pick an expense category for a bill that was paid" : "Pick an income category for money that was owed to the business");
      }
      const cents = input.amountCents ?? item.leftCents;
      if (item.leftCents <= 0) throw new InputError("That is already paid");
      if (!Number.isSafeInteger(cents) || cents <= 0) throw new InputError("Amount must be more than zero");
      if (cents > item.leftCents) throw new InputError("That is more than what is left to pay");
      const added = await books.addTransaction({
        date: input.date,
        description: item.description ? `${item.party}: ${item.description}` : item.party,
        amountCents: item.direction === "owe" ? -cents : cents,
        accountId: input.accountId,
        categoryId: input.categoryId,
        notes: input.notes,
      });
      await books.db.query("UPDATE transactions SET open_item_id = $1 WHERE id = $2", [id, added!.id]);
      return added!.id;
    });
  }

  /** Takes an item off the list. Payments already made stay in the books. */
  async remove(id: number): Promise<boolean> {
    const row = await this.books.db.one("DELETE FROM open_items WHERE id = $1 AND business_id = $2 RETURNING id", [id, this.books.businessId]);
    return !!row;
  }
}
