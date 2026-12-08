"use client";

import { useState, useTransition, useEffect, type ReactNode } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useNewParamDialog } from "@/lib/new-flow/use-new-param-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ListPager } from "@/components/ui/list-pager";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PageInfo } from "@/lib/pagination";
import { ContactListTable, type ResponsibleMember } from "@/components/domain/contacts/contact-list-table";
import { ContactForm } from "@/components/domain/contacts/contact-form";
import { ContactsSummary } from "@/components/domain/contacts/contacts-summary";
import { RoleTabs } from "@/components/domain/contacts/role-tabs";
import { isFilteredContactList } from "@/domain/contacts/list-filters";
import { createContactAction, searchContactsQuickAction } from "./actions";
import type { Contact, ContactListCounts, ContactListFilters, ContactListRow } from "@/domain/contacts/types";
import { Search, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

const STATUSES = ["active", "archived", "all"] as const;
const TEMPERATURES = ["hot", "warm", "cold"] as const;

/** A pill select, highlighted when it filters (as on Opportunities). */
function pill(active: boolean) {
  return cn("h-9 min-w-28 rounded-full", active && "border-primary bg-accent text-primary");
}

interface ContactsPageClientProps {
  contacts: ContactListRow[];
  pageInfo: PageInfo;
  filters: ContactListFilters;
  initialSearch: string;
  /** The tab counts and the summary, over the agency's active contacts. */
  counts: ContactListCounts;
  /** Active members, for the Отговорник filter. */
  brokers: { id: string; name: string }[];
  /** Names of the rows' responsible brokers. */
  members: Record<string, ResponsibleMember>;
  agencyId: string;
  userRole?: string;
  /** The contact in `?id=`, if it was found. */
  selectedId: string | null;
  /** The server-rendered panel for the selected contact. */
  panel: ReactNode;
}

export function ContactsPageClient({
  contacts,
  pageInfo,
  filters,
  initialSearch,
  counts,
  brokers,
  members,
  userRole,
  selectedId,
  panel,
}: ContactsPageClientProps) {
  const t = useTranslations("ContactsPage");
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const [createOpen, setCreateOpen] = useNewParamDialog();
  const [search, setSearch] = useState(initialSearch);
  const [quickResults, setQuickResults] = useState<Contact[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  useEffect(() => {
    if (search.length < 2) {
      setTimeout(() => setQuickResults([]), 0);
      return;
    }
    const handler = setTimeout(async () => {
      try {
        const results = await searchContactsQuickAction(search);
        setQuickResults(results);
      } catch (err) {
        console.error(err);
      }
    }, 300);
    return () => clearTimeout(handler);
  }, [search]);
  function updateParams(patch: Record<string, string>) {
    const params = new URLSearchParams(
      typeof window !== "undefined" ? window.location.search : ""
    );
    Object.entries(patch).forEach(([k, v]) => {
      if (v && v !== "all") params.set(k, v);
      else params.delete(k);
    });
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`);
    });
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setShowSuggestions(false);
    updateParams({ search, page: "" });
  }

  const brokerValue = filters.responsible ?? "all";
  const brokerLabel = (value: string) =>
    value === "none"
      ? t("filters.noResponsible")
      : (brokers.find((b) => b.id === value)?.name ?? t("filters.unknownBroker"));

  return (
    <>
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-title text-ink">{t("title")}</h1>
          <ContactsSummary counts={counts} />
        </div>
        <div className="flex items-center gap-2">
          {(userRole === "owner" || userRole === "manager") && (
            <Button variant="outline" size="sm" onClick={() => router.push("/settings/import/new?type=contact")}>
              {t("importBtn")}
            </Button>
          )}
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger
              render={
              <Button emphasis="action">
                <Plus className="size-4" aria-hidden />
                {t("newContactBtn")}
              </Button>
            }
          />
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>{t("newContactTitle")}</DialogTitle>
            </DialogHeader>
            <ContactForm
              createAction={createContactAction}
              onSuccess={(id) => {
                setCreateOpen(false);
                if (id) router.push(`/contacts/${id}`);
                else router.refresh();
              }}
            />
          </DialogContent>
        </Dialog>
        </div>
      </div>

      {/* Master-detail (contacts.png): list, and the selected contact beside it from 1024 px. */}
      <div className={cn("grid items-start gap-6", panel && "lg:grid-cols-[minmax(0,1fr)_26rem]")}>
        <div className={cn("min-w-0", panel && "max-lg:hidden")}>
          <div className={cn("rounded-lg border border-border bg-surface", isPending && "pointer-events-none opacity-60")}>
            <RoleTabs active={filters.role} counts={counts} />

            {/* Filters (spec app-polish rule 3): search, then the pill selects. */}
            <div className="flex flex-wrap gap-2 border-b border-border px-4 py-3 sm:px-5">
            <form onSubmit={handleSearchSubmit} className="relative flex min-w-full flex-1 gap-2 sm:min-w-64">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  className="pl-8"
                  placeholder={t("searchPlaceholder")}
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setShowSuggestions(true);
                  }}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                  autoComplete="off"
                />
                {showSuggestions && search.length > 1 && quickResults.length > 0 && (
                  <div className="absolute top-full mt-1 w-full rounded-md border bg-popover text-popover-foreground shadow-float outline-none z-50 max-h-[300px] overflow-y-auto">
                    <div className="p-1">
                      {quickResults.map((contact) => (
                        <div
                          key={contact.id}
                          className="px-2 py-1.5 text-sm rounded-sm hover:bg-accent hover:text-accent-foreground cursor-pointer"
                          onClick={() => {
                            setSearch(contact.display_name);
                            setShowSuggestions(false);
                            updateParams({ search: contact.display_name, page: "" });
                          }}
                        >
                          {contact.display_name}
                          {contact.company_name && (
                            <span className="text-muted-foreground ml-2 text-xs">
                              {contact.company_name}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <Button type="submit" variant="secondary">{t("searchBtn")}</Button>
            </form>

              <Select value={filters.status} onValueChange={(v) => updateParams({ status: v === "active" ? "" : ((v as string) ?? ""), page: "" })}>
                <SelectTrigger className={pill(filters.status !== "active")} aria-label={t("filters.status")}>
                  <SelectValue>{(val: string) => t(`filters.${(STATUSES.find((s) => s === val) ?? "active")}`)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(`filters.${value}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={brokerValue} onValueChange={(v) => updateParams({ broker: (v as string) ?? "", page: "" })}>
                <SelectTrigger className={pill(brokerValue !== "all")} aria-label={t("filters.responsible")}>
                  <SelectValue>{(val: string) => (val && val !== "all" ? brokerLabel(val) : t("filters.responsible"))}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("filters.allResponsible")}</SelectItem>
                  <SelectItem value="none">{t("filters.noResponsible")}</SelectItem>
                  {brokers.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={filters.temperature ?? "all"} onValueChange={(v) => updateParams({ temperature: (v as string) ?? "", page: "" })}>
                <SelectTrigger className={pill(!!filters.temperature)} aria-label={t("filters.temperature")}>
                  <SelectValue>
                    {(val: string) => {
                      const temperature = TEMPERATURES.find((x) => x === val);
                      return temperature ? t(`filters.temperatures.${temperature}`) : t("filters.temperature");
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("filters.allTemperatures")}</SelectItem>
                  {TEMPERATURES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(`filters.temperatures.${value}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="overflow-hidden rounded-b-lg">
              <ContactListTable contacts={contacts} members={members} filtered={isFilteredContactList(filters)} selectedId={selectedId} />
            </div>
          </div>
          <ListPager page={pageInfo.page} pageSize={pageInfo.pageSize} total={pageInfo.total} />
        </div>

        {panel && <div className="min-w-0 lg:sticky lg:top-4">{panel}</div>}
      </div>
    </>
  );
}
