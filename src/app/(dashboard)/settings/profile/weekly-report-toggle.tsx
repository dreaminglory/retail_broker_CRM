'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { updateWeeklyReportEnabledAction } from './actions';

type WeeklyReportToggleProps = {
  currentEnabled: boolean;
};

export function WeeklyReportToggle({ currentEnabled }: WeeklyReportToggleProps) {
  const t = useTranslations('SettingsProfile');
  const [enabled, setEnabled] = useState(currentEnabled);
  const [isPending, startTransition] = useTransition();

  function onChange(next: boolean) {
    setEnabled(next);
    startTransition(async () => {
      try {
        const res = await updateWeeklyReportEnabledAction(next);
        if (res.success) {
          toast.success(next ? t('weeklyReportOn') : t('weeklyReportOff'));
          return;
        }
      } catch {
        // The request itself failed. Uncaught, this would replace the page with the error boundary.
      }
      setEnabled(!next);
      toast.error(t('weeklyReportError'));
    });
  }

  return (
    <div className="mt-6 flex items-start justify-between gap-4 border-t border-border pt-6">
      <div className="space-y-2">
        <Label id="weekly_report_enabled_label" htmlFor="weekly_report_enabled">{t('weeklyReport')}</Label>
        <p id="weekly_report_enabled_help" className="text-xs text-muted-foreground">{t('weeklyReportHelp')}</p>
      </div>
      <Switch
        id="weekly_report_enabled"
        aria-labelledby="weekly_report_enabled_label"
        aria-describedby="weekly_report_enabled_help"
        checked={enabled}
        onCheckedChange={onChange}
        disabled={isPending}
      />
    </div>
  );
}
