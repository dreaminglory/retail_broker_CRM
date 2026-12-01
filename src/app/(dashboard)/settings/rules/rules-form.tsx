"use client";

import { useState, useTransition } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { RULE_DEFINITIONS, RULE_KEYS, SEVERITIES, type ResolvedRules, type RuleKey, type Severity } from "@/domain/exceptions/rules";
import type { RulesLastChange } from "@/domain/exceptions/rules-repository";
import { saveExceptionRulesAction } from "./actions";

export type Draft = { key: RuleKey; enabled: boolean; threshold: string; severity: Severity };

const SEVERITY_TONE: Record<Severity, string> = {
  critical: "border-overdue/40 bg-overdue-soft text-overdue",
  attention: "border-at-risk/50 bg-at-risk-soft text-at-risk-ink",
  info: "border-border bg-accent text-primary",
};

function draftsFrom(rules: ResolvedRules): Draft[] {
  return RULE_KEYS.map((key) => ({
    key,
    enabled: rules[key].enabled,
    threshold: String(rules[key].threshold),
    severity: rules[key].severity,
  }));
}

/** A threshold the rule takes, or null. */
function parsedThreshold(draft: Draft): number | null {
  const { min, max } = RULE_DEFINITIONS[draft.key];
  const value = Number(draft.threshold);
  return draft.threshold.trim() !== "" && Number.isInteger(value) && value >= min && value <= max ? value : null;
}

/**
 * A rule switched on or off. Off, its threshold field is disabled, so an out-of-range value typed
 * before goes back to the saved one: the table needs a valid threshold even for a rule that is
 * off, and the form would otherwise refuse to save with nothing left to correct.
 */
export function switchedDraft(draft: Draft, enabled: boolean, savedThreshold: string): Draft {
  if (enabled || parsedThreshold(draft) !== null) return { ...draft, enabled };
  return { ...draft, enabled, threshold: savedThreshold };
}

/**
 * Правила и изключения (spec rule 19, `settings-rules.png`): one row per rule in the table's
 * order, with its switch, name and description, threshold and severity. "Owner deactivated" is
 * always on. Запази промените saves all rows at once; Откажи puts the form back.
 */
export function RulesForm({ rules, lastChange }: { rules: ResolvedRules; lastChange: RulesLastChange | null }) {
  const t = useTranslations("SettingsRules");
  const format = useFormatter();
  const [initial] = useState(() => draftsFrom(rules));
  const [drafts, setDrafts] = useState(initial);
  const [isPending, startTransition] = useTransition();

  const dirty = JSON.stringify(drafts) !== JSON.stringify(initial);
  const invalid = drafts.some((draft) => parsedThreshold(draft) === null);
  const update = (key: RuleKey, patch: Partial<Draft>) =>
    setDrafts((current) => current.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)));

  function save() {
    if (invalid) {
      toast.error(t("errors.threshold"));
      return;
    }
    const payload = drafts.map((draft) => ({ ...draft, threshold: parsedThreshold(draft)! }));
    startTransition(async () => {
      const result = await saveExceptionRulesAction(payload);
      if (result.success) toast.success(t("saved"));
      else toast.error(result.error);
    });
  }

  return (
    <div>
      <h1 className="text-title text-ink">{t("title")}</h1>
      <p className="mt-1 mb-4 text-body text-muted-foreground">{t("description")}</p>

      <ul className="divide-y divide-border rounded-lg border border-border bg-surface" data-testid="rules-form">
        {drafts.map((draft) => {
          const definition = RULE_DEFINITIONS[draft.key];
          const name = t(`rules.${draft.key}.name`);
          const thresholdOk = parsedThreshold(draft) !== null;
          const atOnce = definition.unit === null || draft.threshold.trim() === "0";
          return (
            <li
              key={draft.key}
              id={draft.key}
              className="flex scroll-mt-24 flex-wrap items-center gap-x-4 gap-y-3 p-4 target:bg-accent/60 sm:px-5"
              data-rule={draft.key}
            >
              <Switch
                checked={draft.enabled}
                disabled={!definition.canDisable || isPending}
                onCheckedChange={(checked) => {
                  const saved = initial.find((rule) => rule.key === draft.key)!.threshold;
                  setDrafts((current) => current.map((d) => (d.key === draft.key ? switchedDraft(d, checked, saved) : d)));
                }}
                aria-label={`${t("enabled")}: ${name}`}
              />
              <div className={cn("min-w-0 flex-1 basis-56", !draft.enabled && "opacity-60")}>
                <p className="text-body-strong text-ink">{name}</p>
                <p className="text-small text-muted-foreground">{t(`rules.${draft.key}.desc`)}</p>
                {!definition.canDisable && <p className="mt-1 text-small text-muted-foreground">{t("alwaysOn")}</p>}
              </div>
              {/* At 390 px the threshold and severity wrap under the name, aligned with it (rule 19). */}
              <div
                className={cn(
                  "flex basis-full flex-wrap items-center gap-x-4 gap-y-2 pl-[52px] sm:basis-auto sm:pl-0",
                  !draft.enabled && "opacity-60"
                )}
              >
                <div className="flex items-center gap-2 text-small text-muted-foreground sm:min-w-40 sm:justify-end">
                  {definition.unit === null ? (
                    <span>{t("atOnce")}</span>
                  ) : (
                    <>
                      {/* An expiry is ahead of today: "within N days", not "after". */}
                      <span>{atOnce ? t("atOnce") : draft.key === "mandate_expiring" ? t("within") : t("after")}</span>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={definition.min}
                        max={definition.max}
                        step={1}
                        value={draft.threshold}
                        disabled={!draft.enabled || isPending}
                        onChange={(event) => update(draft.key, { threshold: event.target.value })}
                        aria-label={`${t("threshold")}: ${name}`}
                        aria-invalid={!thresholdOk || undefined}
                        aria-describedby={thresholdOk ? undefined : `${draft.key}-range`}
                        className="w-20 text-right tabular-nums"
                      />
                      <span className="w-8">{t(`units.${definition.unit}`, { count: Number(draft.threshold) || 0 })}</span>
                    </>
                  )}
                </div>
                <Select
                  value={draft.severity}
                  disabled={!draft.enabled || isPending}
                  onValueChange={(value) => update(draft.key, { severity: value as Severity })}
                >
                  <SelectTrigger aria-label={`${t("severity.label")}: ${name}`} className={cn("w-36 font-semibold", SEVERITY_TONE[draft.severity])}>
                    <SelectValue>{(value: Severity) => t(`severity.${value}`)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {SEVERITIES.map((severity) => (
                      <SelectItem key={severity} value={severity}>
                        {t(`severity.${severity}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {!thresholdOk && draft.enabled && (
                <p id={`${draft.key}-range`} className="basis-full text-small text-danger">
                  {t("range", { min: definition.min, max: definition.max })}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-small text-muted-foreground" data-testid="rules-last-change">
          {lastChange
            ? t("lastChange", {
                name: lastChange.name,
                time: format.dateTime(new Date(lastChange.at), { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }),
              })
            : t("neverChanged")}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" disabled={!dirty || isPending} onClick={() => setDrafts(initial)}>
            {t("cancel")}
          </Button>
          <Button disabled={!dirty || isPending} onClick={save}>
            {t("save")}
          </Button>
        </div>
      </div>
    </div>
  );
}
