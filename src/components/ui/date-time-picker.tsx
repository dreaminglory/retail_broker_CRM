"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { CalendarDays, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { addDaysToKey } from "@/lib/time/agency-day";
import {
  inRange,
  localDateKey,
  monthGrid,
  monthStart,
  nextMonday,
  parsePickerValue,
  parseTypedTime,
  timeSlots,
  toPickerValue,
} from "@/lib/time/calendar-grid";

/** A date key shown as a day: noon UTC is the same date in any European timezone. */
const dayOf = (key: string) => new Date(`${key}T12:00:00Z`);

const DEFAULT_TIME = "10:00";
const SLOTS = timeSlots(7, 21, 30);

type Preset = "today" | "tomorrow" | "nextMonday" | "inAWeek";
const PRESETS: Preset[] = ["today", "tomorrow", "nextMonday", "inAWeek"];

function presetDate(preset: Preset, today: string): string {
  switch (preset) {
    case "today":
      return today;
    case "tomorrow":
      return addDaysToKey(today, 1);
    case "nextMonday":
      return nextMonday(today);
    case "inAWeek":
      return addDaysToKey(today, 7);
  }
}

export type DateTimePickerProps = {
  id?: string;
  /** Posts the value under this name, for forms read with FormData. */
  name?: string;
  /** `YYYY-MM-DDTHH:mm` (or `YYYY-MM-DD` with `mode="date"`); "" when empty. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** "datetime" (default) picks a day and a time; "date" picks a day only. */
  mode?: "datetime" | "date";
  /** Earliest and latest selectable day, `YYYY-MM-DD`. */
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  "aria-invalid"?: boolean;
};

/**
 * The app's date (and time) field: a button that opens a month calendar with quick picks
 * (today, tomorrow, next Monday, in a week) and half-hour time slots. Same wall-clock value
 * as the native `datetime-local` input it replaces.
 */
export function DateTimePicker({
  id,
  name,
  value: controlled,
  defaultValue = "",
  onChange,
  mode = "datetime",
  min,
  max,
  required,
  disabled,
  placeholder,
  className,
  "aria-invalid": ariaInvalid,
}: DateTimePickerProps) {
  const t = useTranslations("DatePicker");
  const format = useFormatter();
  const [uncontrolled, setUncontrolled] = useState(defaultValue);
  const value = controlled ?? uncontrolled;
  const parsed = parsePickerValue(value);
  const withTime = mode === "datetime";

  const [open, setOpen] = useState(false);
  const [today, setToday] = useState(() => localDateKey());
  const [view, setView] = useState(() => monthStart(parsed?.date ?? today));
  const [focusKey, setFocusKey] = useState(parsed?.date ?? today);

  function commit(next: string) {
    if (controlled === undefined) setUncontrolled(next);
    onChange?.(next);
  }

  function openChange(next: boolean) {
    if (next) {
      const now = localDateKey();
      const start = parsed?.date ?? (inRange(now, min, max) ? now : (min ?? now));
      setToday(now);
      setView(monthStart(start));
      setFocusKey(start);
    }
    setOpen(next);
  }

  function pickDate(date: string, close = !withTime) {
    if (!inRange(date, min, max)) return;
    commit(toPickerValue(date, withTime ? (parsed?.time ?? DEFAULT_TIME) : null));
    setFocusKey(date);
    setView(monthStart(date));
    if (close) setOpen(false);
  }

  function pickTime(time: string, close = true) {
    const date = parsed?.date ?? (inRange(today, min, max) ? today : (min ?? today));
    commit(toPickerValue(date, time));
    if (close) setOpen(false);
  }

  const short = (key: string) => format.dateTime(dayOf(key), { weekday: "short", day: "numeric", month: "short" });
  // The request's "now" (same on server and client), so the year is only shown when it differs.
  const thisYear = useNow().getFullYear();
  const label = parsed
    ? `${format.dateTime(dayOf(parsed.date), {
        weekday: "short",
        day: "numeric",
        month: "long",
        year: Number(parsed.date.slice(0, 4)) === thisYear ? undefined : "numeric",
      })}${parsed.time ? ` · ${parsed.time}` : ""}`
    : null;

  return (
    <Popover open={open} onOpenChange={openChange}>
      <div className={cn("relative w-full", className)}>
        <PopoverTrigger
          id={id}
          disabled={disabled}
          aria-invalid={ariaInvalid}
          className={cn(
            "flex h-8 w-full min-w-0 items-center gap-2 rounded-md border border-input bg-surface pr-8 pl-2.5 text-left text-base tabular-nums transition-colors outline-none hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 data-popup-open:border-primary md:text-sm",
          )}
        >
          <CalendarDays className="size-4 shrink-0 text-primary" aria-hidden />
          <span className={cn("truncate", !label && "text-muted-foreground")}>
            {label ?? placeholder ?? (withTime ? t("placeholder") : t("placeholderDate"))}
          </span>
        </PopoverTrigger>
        {label && !required && !disabled && (
          <button
            type="button"
            onClick={() => commit("")}
            aria-label={t("clear")}
            className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus focus-visible:outline-none"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        )}
        {name &&
          (required ? (
            // A text input, not a hidden one, so the browser's required check still runs.
            <input
              name={name}
              value={value}
              required
              tabIndex={-1}
              aria-hidden
              onChange={() => {}}
              className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0"
            />
          ) : (
            <input type="hidden" name={name} value={value} />
          ))}
      </div>

      <PopoverContent className="w-[min(calc(100vw-24px),22rem)] p-0 sm:w-auto" initialFocus={false}>
        <div className="flex flex-wrap gap-1.5 border-b border-border p-3">
          {PRESETS.map((preset) => {
            const date = presetDate(preset, today);
            const active = parsed?.date === date;
            return (
              <button
                key={preset}
                type="button"
                disabled={!inRange(date, min, max)}
                onClick={() => pickDate(date)}
                title={short(date)}
                className={cn(
                  "h-8 rounded-full border px-3 text-sm transition-colors disabled:pointer-events-none disabled:opacity-40 sm:h-7",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background hover:border-primary/50 hover:bg-accent",
                )}
              >
                {t(`presets.${preset}`)}
              </button>
            );
          })}
        </div>

        <div className={cn("flex flex-col", withTime && "sm:flex-row")}>
          <MonthCalendar
            view={view}
            onViewChange={setView}
            selected={parsed?.date ?? null}
            today={today}
            focusKey={focusKey}
            onFocusKey={setFocusKey}
            onPick={(date) => pickDate(date)}
            min={min}
            max={max}
            open={open}
          />

          {withTime && <TimeColumn value={parsed?.time ?? null} onPick={pickTime} />}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border bg-sidebar px-3 py-2">
          <span className="truncate text-sm tabular-nums text-muted-foreground">
            {label ?? (withTime ? t("placeholder") : t("placeholderDate"))}
          </span>
          <Button type="button" size="sm" onClick={() => setOpen(false)}>
            {t("done")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

type MonthCalendarProps = {
  view: string;
  onViewChange: (view: string) => void;
  selected: string | null;
  today: string;
  focusKey: string;
  onFocusKey: (key: string) => void;
  onPick: (key: string) => void;
  min?: string;
  max?: string;
  open: boolean;
};

function MonthCalendar({ view, onViewChange, selected, today, focusKey, onFocusKey, onPick, min, max, open }: MonthCalendarProps) {
  const t = useTranslations("DatePicker");
  const format = useFormatter();
  const grid = useMemo(() => monthGrid(view), [view]);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const keyboard = useRef(false);

  // Keyboard moves focus with the roving day; mouse use leaves focus where it is.
  useEffect(() => {
    if (!open || !keyboard.current) return;
    buttons.current.get(focusKey)?.focus();
  }, [focusKey, open, view]);

  const monthLabel = format.dateTime(dayOf(view), { month: "long", year: "numeric" });
  const canPrev = !min || monthStart(view, -1) >= monthStart(min);
  const canNext = !max || monthStart(view, 1) <= monthStart(max);

  function move(key: string) {
    keyboard.current = true;
    onFocusKey(key);
    if (monthStart(key) !== view) onViewChange(monthStart(key));
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (event.key in steps) {
      event.preventDefault();
      move(addDaysToKey(focusKey, steps[event.key]));
    } else if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      const shifted = monthStart(focusKey, event.key === "PageUp" ? -1 : 1);
      const day = Math.min(Number(focusKey.slice(8)), Number(addDaysToKey(monthStart(shifted, 1), -1).slice(8)));
      move(`${shifted.slice(0, 8)}${String(day).padStart(2, "0")}`);
    }
  }

  return (
    <div className="p-3 sm:w-[17.5rem]">
      <div className="mb-2 flex items-center justify-between">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={!canPrev}
          onClick={() => onViewChange(monthStart(view, -1))}
          aria-label={t("previousMonth")}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Button>
        <p className="text-sm font-semibold capitalize" aria-live="polite">
          {monthLabel}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={!canNext}
          onClick={() => onViewChange(monthStart(view, 1))}
          aria-label={t("nextMonth")}
        >
          <ChevronRight className="size-4" aria-hidden />
        </Button>
      </div>

      <div className="grid grid-cols-7 text-center text-xs font-medium text-muted-foreground" aria-hidden>
        {grid.slice(0, 7).map((key) => (
          <span key={key} className="py-1 capitalize">
            {format.dateTime(dayOf(key), { weekday: "short" }).replace(".", "")}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-y-0.5" role="group" aria-label={monthLabel} onKeyDown={onKeyDown}>
        {grid.map((key) => {
          const outside = key.slice(0, 7) !== view.slice(0, 7);
          const isSelected = key === selected;
          const isToday = key === today;
          const enabled = inRange(key, min, max);
          return (
            <button
              key={key}
              ref={(node) => {
                if (node) buttons.current.set(key, node);
                else buttons.current.delete(key);
              }}
              type="button"
              tabIndex={key === focusKey ? 0 : -1}
              disabled={!enabled}
              onClick={() => {
                keyboard.current = false;
                onPick(key);
              }}
              aria-label={format.dateTime(dayOf(key), { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
              aria-pressed={isSelected}
              aria-current={isToday ? "date" : undefined}
              className={cn(
                "relative mx-auto flex size-9 items-center justify-center rounded-md text-sm tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus sm:size-8",
                isSelected
                  ? "bg-primary font-semibold text-primary-foreground"
                  : "hover:bg-accent",
                !isSelected && isToday && "font-semibold text-primary ring-1 ring-primary/40 ring-inset",
                !isSelected && outside && "text-muted-foreground/60",
                !enabled && "cursor-not-allowed opacity-30 hover:bg-transparent",
              )}
            >
              {Number(key.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TimeColumn({ value, onPick }: { value: string | null; onPick: (time: string, close?: boolean) => void }) {
  const t = useTranslations("DatePicker");
  const list = useRef<HTMLDivElement>(null);
  const slots = value && !SLOTS.includes(value) ? [...SLOTS, value].sort() : SLOTS;
  const target = value ?? DEFAULT_TIME;

  // Brings the chosen time (or 10:00) into view when the column mounts.
  useEffect(() => {
    const node = list.current?.querySelector<HTMLElement>(`[data-time="${target}"]`);
    if (node && list.current) list.current.scrollTop = node.offsetTop - list.current.clientHeight / 2 + node.clientHeight / 2;
  }, [target]);

  return (
    <div className="flex flex-col border-t border-border sm:w-32 sm:border-t-0 sm:border-l">
      <div className="flex items-center gap-1.5 px-3 pt-3 pb-2 text-xs font-medium text-muted-foreground">
        <Clock className="size-3.5" aria-hidden />
        {t("time")}
      </div>
      <div className="px-3 pb-2">
        {/* Keyed on the value so the field shows each new pick; typing commits on Enter or blur. */}
        <input
          key={value ?? ""}
          type="text"
          inputMode="numeric"
          aria-label={t("exactTime")}
          placeholder="HH:mm"
          defaultValue={value ?? ""}
          onBlur={(event) => {
            const time = parseTypedTime(event.target.value);
            if (time && time !== value) onPick(time, false);
            else event.target.value = value ?? "";
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            const time = parseTypedTime(event.currentTarget.value);
            if (time) onPick(time);
          }}
          className="h-8 w-full rounded-md border border-input bg-surface px-2 text-center text-sm tabular-nums outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-focus"
        />
      </div>
      <div
        ref={list}
        role="listbox"
        aria-label={t("time")}
        className="relative grid max-h-36 grid-cols-4 gap-1 overflow-y-auto px-3 pb-3 sm:max-h-[12.25rem] sm:grid-cols-1"
      >
        {slots.map((slot) => {
          const active = slot === value;
          return (
            <button
              key={slot}
              type="button"
              role="option"
              aria-selected={active}
              data-time={slot}
              onClick={() => onPick(slot)}
              className={cn(
                "h-8 shrink-0 rounded-md border text-sm tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus",
                active
                  ? "border-primary bg-primary font-semibold text-primary-foreground"
                  : "border-transparent hover:border-border hover:bg-accent",
              )}
            >
              {slot}
            </button>
          );
        })}
      </div>
    </div>
  );
}
