import { useTranslations } from "next-intl";
import type { ContactRole } from "@/domain/contacts/types";
import { cn } from "@/lib/utils";

const TONE: Record<ContactRole, string> = {
  buyer: "bg-sea-light text-primary",
  owner: "bg-warning-soft text-warning-ink",
  tenant: "bg-success-soft text-success",
};

/** One role a contact holds on an open deal or property (contacts.png row pills). */
export function RolePill({ role }: { role: ContactRole }) {
  const t = useTranslations("ContactListTable.roles");
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded px-1.5 py-px text-small font-medium", TONE[role])}>
      {t(role)}
    </span>
  );
}
