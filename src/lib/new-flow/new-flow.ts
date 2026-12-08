/**
 * The global + Ново menu (FR-SHL-01): the `N` shortcut and the `?new=1` hand-off to a list page,
 * whose client opens its own create dialog (one code path per form, plan "Other decisions").
 */

export const NEW_PARAM = "new";

type KeyLike = {
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat: boolean;
  target: EventTarget | { tagName?: string; isContentEditable?: boolean } | null;
};

const FIELD_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/** `N` (the physical key, any layout) with no modifier and no field focused. */
export function shouldOpenNewMenu(event: KeyLike): boolean {
  if (event.code !== "KeyN" || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return false;
  const target = event.target as { tagName?: string; isContentEditable?: boolean } | null;
  if (!target) return true;
  if (target.isContentEditable) return false;
  return !FIELD_TAGS.has((target.tagName ?? "").toUpperCase());
}

export function isNewRequested(params: URLSearchParams): boolean {
  return params.get(NEW_PARAM) === "1";
}

/** The current URL without `?new=1`, so closing the dialog doesn't reopen it on reload. */
export function withoutNewParam(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete(NEW_PARAM);
  const rest = params.toString();
  return rest ? `${pathname}?${rest}` : pathname;
}
