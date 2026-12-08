import { describe, expect, it } from "vitest";
import { NEW_PARAM, isNewRequested, shouldOpenNewMenu, withoutNewParam } from "./new-flow";

function key(init: Partial<{ code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; tag: string; editable: boolean; repeat: boolean }>) {
  return {
    code: init.code ?? "KeyN",
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    altKey: init.altKey ?? false,
    repeat: init.repeat ?? false,
    target: { tagName: init.tag ?? "BODY", isContentEditable: init.editable ?? false },
  };
}

describe("shouldOpenNewMenu", () => {
  it("opens on the N key (any layout, so н too) when nothing has focus", () => {
    expect(shouldOpenNewMenu(key({}))).toBe(true);
  });

  it("ignores typing in a field", () => {
    for (const tag of ["INPUT", "TEXTAREA", "SELECT"]) expect(shouldOpenNewMenu(key({ tag }))).toBe(false);
    expect(shouldOpenNewMenu(key({ tag: "DIV", editable: true }))).toBe(false);
  });

  it("ignores shortcuts with modifiers, repeats and other keys", () => {
    expect(shouldOpenNewMenu(key({ ctrlKey: true }))).toBe(false);
    expect(shouldOpenNewMenu(key({ metaKey: true }))).toBe(false);
    expect(shouldOpenNewMenu(key({ altKey: true }))).toBe(false);
    expect(shouldOpenNewMenu(key({ repeat: true }))).toBe(false);
    expect(shouldOpenNewMenu(key({ code: "KeyM" }))).toBe(false);
  });
});

describe("?new=", () => {
  it("reads the request", () => {
    expect(isNewRequested(new URLSearchParams(`${NEW_PARAM}=1`))).toBe(true);
    expect(isNewRequested(new URLSearchParams("q=x"))).toBe(false);
  });

  it("drops only the new param", () => {
    expect(withoutNewParam("/contacts", "new=1&role=buyer")).toBe("/contacts?role=buyer");
    expect(withoutNewParam("/contacts", "new=1")).toBe("/contacts");
  });
});
