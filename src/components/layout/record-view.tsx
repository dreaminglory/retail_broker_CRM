"use client";

import { useEffect } from "react";
import { recordViewAction } from "@/app/(dashboard)/recent-views/actions";
import type { RecentEntityType, RecentItem } from "@/domain/recent-views/types";

/** The event the sidebar listens to: the fresh list after a view is recorded. */
export const RECENT_VIEWS_EVENT = "brokercrm:recent-views";

/**
 * Records that this contact, deal, property or inquiry was opened (FR-SHL-02, AD-077). Runs after
 * paint, never awaited by the page; a failure is silent. The layout doesn't re-render on
 * navigation, so the new list goes to the sidebar as an event.
 */
export function RecordView({ type, id }: { type: RecentEntityType; id: string }) {
  useEffect(() => {
    let live = true;
    recordViewAction(type, id)
      .then((result) => {
        if (live && result.success) {
          window.dispatchEvent(new CustomEvent<RecentItem[]>(RECENT_VIEWS_EVENT, { detail: result.data }));
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [type, id]);
  return null;
}
