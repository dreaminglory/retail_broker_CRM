import { useTranslations } from "next-intl";
import type { Temperature } from "@/domain/opportunities/types";
import { cn } from "@/lib/utils";

const TONE: Record<Temperature, { pill: string; dot: string }> = {
  hot: { pill: "bg-overdue-soft text-overdue", dot: "bg-overdue" },
  warm: { pill: "bg-warning-soft text-warning-ink", dot: "bg-warning" },
  cold: { pill: "bg-muted text-muted-foreground", dot: "bg-muted-foreground" },
};

/** The hottest open deal of a contact (contacts.png): Горещ red, Топъл amber, Студен slate. Read-only. */
export function TemperaturePill({ temperature, className }: { temperature: Temperature; className?: string }) {
  const t = useTranslations("ContactListTable.temperature");
  const tone = TONE[temperature];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-small font-medium", tone.pill, className)}>
      <span aria-hidden className={cn("size-1.5 rounded-full", tone.dot)} />
      {t(temperature)}
    </span>
  );
}
