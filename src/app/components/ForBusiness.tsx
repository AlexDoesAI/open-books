"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect } from "react";

const BusinessContext = createContext<number | null>(null);

/**
 * Wraps a page with the business it was drawn for. Two tabs can show two
 * businesses while sharing one cookie, so everything a page sends says which
 * business it means instead of leaving that to the cookie.
 */
export function ForBusiness({ id, children }: { id: number; children: React.ReactNode }) {
  const router = useRouter();
  useEffect(() => {
    // The top bar is kept between pages; redraw it if another tab switched business since.
    const shown = document.querySelector<HTMLElement>("[data-business-id]")?.dataset.businessId;
    if (shown && shown !== String(id)) router.refresh();
  }, [id, router]);
  return <BusinessContext.Provider value={id}>{children}</BusinessContext.Provider>;
}

export function useBusinessId(): number {
  const id = useContext(BusinessContext);
  if (id === null) throw new Error("Wrap this page in <ForBusiness>");
  return id;
}

/** Goes inside every form that changes something. */
export function BusinessField() {
  return <input type="hidden" name="businessId" value={useBusinessId()} />;
}
