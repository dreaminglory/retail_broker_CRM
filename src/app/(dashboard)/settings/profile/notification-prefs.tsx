"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { isKindOn, type NotificationPrefs as Prefs } from "@/domain/notifications/in-app/prefs";
import { NOTIFICATION_KINDS, type NotificationKind } from "@/domain/notifications/in-app/types";
import { updateNotificationPrefAction } from "./actions";

/** A switch per bell kind (spec app-polish rule 16); a missing key is on. */
export function NotificationPrefs({ current }: { current: Prefs }) {
  const t = useTranslations("SettingsProfile.notifications");
  const [prefs, setPrefs] = useState(current);
  const [pending, startTransition] = useTransition();

  function onChange(kind: NotificationKind, enabled: boolean) {
    setPrefs((previous) => ({ ...previous, [kind]: enabled }));
    startTransition(async () => {
      try {
        const result = await updateNotificationPrefAction(kind, enabled);
        if (result.success) {
          toast.success(enabled ? t("on") : t("off"));
          return;
        }
      } catch {
        // The request itself failed; fall through to undo the switch.
      }
      setPrefs((previous) => ({ ...previous, [kind]: !enabled }));
      toast.error(t("error"));
    });
  }

  return (
    <ul className="divide-y divide-border">
      {NOTIFICATION_KINDS.map((kind) => (
        <li key={kind} className="flex items-center justify-between gap-4 py-3">
          <Label id={`notify_${kind}_label`} htmlFor={`notify_${kind}`}>
            {t(`kinds.${kind}`)}
          </Label>
          <Switch
            id={`notify_${kind}`}
            aria-labelledby={`notify_${kind}_label`}
            checked={isKindOn(prefs, kind)}
            onCheckedChange={(next) => onChange(kind, next)}
            disabled={pending}
          />
        </li>
      ))}
    </ul>
  );
}
