import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import bg from "../../../messages/bg.json";
import en from "../../../messages/en.json";
import type { ShellUser } from "./shell-types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({ createSupabaseBrowser: () => ({ auth: { signOut: async () => {} } }) }));

const { UserMenu } = await import("./user-menu");

// 10:45-11:30 in Sofia (UTC+2 in December): 08:45-09:30 UTC.
const VIEWING = { scheduled_at: "2099-12-01T08:45:00.000Z", duration_minutes: 45, status: "scheduled" as const };

const user = (renderedAt: string, viewings = [VIEWING]): ShellUser => ({
  fullName: "Charlie Broker",
  email: "broker@alpha.bg",
  role: "broker",
  viewings,
  renderedAt,
  timeZone: "Europe/Sofia",
  theme: "light",
});

function render(node: React.ReactNode, locale: "bg" | "en" = "bg") {
  return renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === "bg" ? bg : en} timeZone="Europe/Sofia">
      {node}
    </NextIntlClientProvider>,
  );
}

// The first render reads the layout's `renderedAt`, not the clock, so these do not depend on now.
// Switching on and off later is `nextChangeAt` (src/domain/viewings/current.test.ts).
const DURING = "2099-12-01T09:00:00.000Z";
const BEFORE = "2099-12-01T07:00:00.000Z";

describe("UserMenu: \"На оглед\" (property-deals Task 15)", () => {
  it("shows the agency-time end instead of the role while at a viewing, in both languages", () => {
    const html = render(<UserMenu user={user(DURING)} />);
    expect(html).toContain("На оглед до 11:30");
    expect(html).not.toContain(bg.SettingsTeam.roles.broker);
    expect(render(<UserMenu user={user(DURING)} />, "en")).toContain("At a viewing until 11:30");
  });

  it("shows the role otherwise: with no viewing, and before a later one starts", () => {
    for (const html of [render(<UserMenu user={user(DURING, [])} />), render(<UserMenu user={user(BEFORE)} />)]) {
      expect(html).toContain(bg.SettingsTeam.roles.broker);
      expect(html).not.toContain("on-viewing");
    }
  });

  it("collapsed, keeps the dot and the text for screen readers", () => {
    const html = render(<UserMenu user={user(DURING)} collapsed />);
    expect(html).toContain('data-testid="on-viewing-dot"');
    expect(html).toContain('class="sr-only">На оглед до 11:30');
  });
});
