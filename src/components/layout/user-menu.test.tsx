import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import bg from "../../../messages/bg.json";
import en from "../../../messages/en.json";
import type { ShellUser } from "./shell-types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({ createSupabaseBrowser: () => ({ auth: { signOut: async () => {} } }) }));

const { UserMenu } = await import("./user-menu");

const user = (onViewingUntil: string | null): ShellUser => ({
  fullName: "Charlie Broker",
  email: "broker@alpha.bg",
  role: "broker",
  onViewingUntil,
  timeZone: "Europe/Sofia",
});

function render(node: React.ReactNode, locale: "bg" | "en" = "bg") {
  return renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === "bg" ? bg : en} timeZone="Europe/Sofia">
      {node}
    </NextIntlClientProvider>,
  );
}

// 09:30 UTC is 11:30 in Sofia in December; the test only renders, it does not depend on now.
const UNTIL = "2099-12-01T09:30:00.000Z";

describe("UserMenu: \"На оглед\" (property-deals Task 15)", () => {
  it("shows the agency-time end instead of the role while at a viewing, in both languages", () => {
    const html = render(<UserMenu user={user(UNTIL)} />);
    expect(html).toContain("На оглед до 11:30");
    expect(html).not.toContain(bg.SettingsTeam.roles.broker);
    expect(render(<UserMenu user={user(UNTIL)} />, "en")).toContain("At a viewing until 11:30");
  });

  it("shows the role otherwise", () => {
    const html = render(<UserMenu user={user(null)} />);
    expect(html).toContain(bg.SettingsTeam.roles.broker);
    expect(html).not.toContain("on-viewing");
  });

  it("collapsed, keeps the dot and the text for screen readers", () => {
    const html = render(<UserMenu user={user(UNTIL)} collapsed />);
    expect(html).toContain('data-testid="on-viewing-dot"');
    expect(html).toContain('class="sr-only">На оглед до 11:30');
  });
});
