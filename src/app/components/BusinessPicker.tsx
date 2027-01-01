import { Books } from "@/lib/books";
import { getBooks } from "@/lib/server";

/** Names the business on screen and switches between them. Hidden while there is only one. */
export async function BusinessPicker() {
  const books = await getBooks();
  const businesses = await Books.listBusinesses(books.db);
  if (businesses.length < 2) return null;
  const current = businesses.find((b) => b.id === books.businessId);
  return (
    <details className="business-picker" data-business-id={books.businessId}>
      <summary aria-label={`Business: ${current?.name}. Switch business`}>{current?.name}</summary>
      <ul>
        {businesses.map((b) => (
          <li key={b.id}>
            {/* A plain link: next/link would prefetch it, which would switch businesses on its own. */}
            <a href={`/b/${b.id}`} aria-current={b.id === books.businessId ? "true" : undefined}>{b.name}</a>
          </li>
        ))}
      </ul>
    </details>
  );
}
