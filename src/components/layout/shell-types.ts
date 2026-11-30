import type { MemberRole } from "@/lib/roles";

/** Who is signed in, loaded once by the dashboard layout for the sidebar and header. */
export type ShellUser = {
  fullName: string;
  email: string;
  role: MemberRole;
  /** "На оглед до …" (property-deals Task 15): the end of the viewing they are at, or null. */
  onViewingUntil: string | null;
  /** The agency's timezone, for that time. */
  timeZone: string;
};
