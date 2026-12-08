import type { CurrentViewingRow } from "@/domain/viewings/current";
import type { MemberRole } from "@/lib/roles";
import type { Theme } from "@/lib/theme";

/** Who is signed in, loaded once by the dashboard layout for the sidebar and header. */
export type ShellUser = {
  fullName: string;
  email: string;
  role: MemberRole;
  /**
   * "На оглед до …" (property-deals Task 15): their scheduled viewings running at `renderedAt` or
   * starting within the lookahead. The chip turns itself on and off from these.
   */
  viewings: CurrentViewingRow[];
  /** When the layout read `viewings`: the chip's first render uses it, so server and client agree. */
  renderedAt: string;
  /** The agency's timezone, for the chip's time. */
  timeZone: string;
  /** This browser's theme cookie (AD-079), for the toggle in the user block. */
  theme: Theme;
};
