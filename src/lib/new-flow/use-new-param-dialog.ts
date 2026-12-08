"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { isNewRequested, withoutNewParam } from "./new-flow";

/**
 * A list page's create dialog, also opened by `?new=1` from the global + Ново menu. Derived from
 * the URL rather than copied into state, so a second + Ново on the same page opens it again;
 * closing it drops the param so a reload doesn't reopen it.
 */
export function useNewParamDialog(): [boolean, (open: boolean) => void] {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const requested = isNewRequested(searchParams);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next && requested) router.replace(withoutNewParam(pathname, searchParams.toString()), { scroll: false });
  }

  return [open || requested, onOpenChange];
}
