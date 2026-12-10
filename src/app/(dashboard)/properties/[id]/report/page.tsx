import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { getCurrentMembership } from "@/lib/membership";
import { agencyLogoUrl } from "@/lib/agency-logo";
import { agencyDateKey } from "@/lib/time/agency-day";
import { getAgencySettings } from "@/domain/agencies/settings";
import { PropertyService } from "@/domain/properties/service";
import {
  REPORT_INTERESTS,
  SellerReportService,
  defaultReportFrom,
  parseReportParams,
} from "@/domain/properties/seller-report";
import { propertyCode, propertyHeadline } from "@/components/domain/properties/property-labels";
import { buttonVariants } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import { PrintButton } from "./print-button";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function loadProperty(id: string) {
  if (!UUID.test(id)) return null;
  const membership = await getCurrentMembership();
  if (!membership) return null;
  const supabase = await createSupabaseServer();
  const locale = (await getLocale()) as Locale;
  return new PropertyService(supabase).getDetail(id, membership.agencyId, locale);
}

export async function generateMetadata({ params }: Props) {
  const t = await getTranslations("SellerReport");
  const property = await loadProperty((await params).id);
  return { title: t("metaTitle", { code: property ? propertyCode(property) : "" }) };
}

export default async function SellerReportPage({ params, searchParams }: Props) {
  const { id } = await params;
  const property = await loadProperty(id);
  if (!property) notFound();
  const query = await searchParams;

  const supabase = await createSupabaseServer();
  const { timezone } = await getAgencySettings(property.agency_id);
  const today = agencyDateKey(timezone);
  const service = new SellerReportService(supabase);
  const listedAt = await service.listingStart(property.id, property.agency_id);
  const reportParams = parseReportParams(query, { from: defaultReportFrom(listedAt, today, timezone), today });
  const report = await service.build(property.id, property.agency_id, {
    ...reportParams,
    timezone,
    today,
    assignedTo: property.assigned_to,
    listedAt,
  });

  const t = await getTranslations("SellerReport");
  const enums = await getTranslations("Enums");
  const format = await getFormatter();
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeZone: timezone });
  const dayKey = (key: string) => format.dateTime(new Date(`${key}T12:00:00Z`), { dateStyle: "medium", timeZone: "UTC" });
  const money = (value: number) => format.number(value, { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  const headline = propertyHeadline(enums, property);
  const place = [property.area?.name, property.settlement.name].filter(Boolean).join(", ");
  const logoUrl = agencyLogoUrl(report.agency.logoPath);

  return (
    <div className="space-y-4">
      <div data-print-hide className="mx-auto flex max-w-[210mm] flex-wrap items-end justify-between gap-3">
        <Link
          href={`/properties/${property.id}`}
          className="flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          {t("backToProperty")}
        </Link>
        <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground">{t("formFrom")}</span>
            <input type="date" name="from" defaultValue={report.range.from} required className="h-8 rounded-md border border-border-strong bg-surface px-2" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground">{t("formTo")}</span>
            <input type="date" name="to" defaultValue={report.range.to} required className="h-8 rounded-md border border-border-strong bg-surface px-2" />
          </label>
          <label className="flex h-8 items-center gap-2">
            <input type="checkbox" name="feedback" value="1" defaultChecked={report.feedbackShown} />
            {t("showFeedback")}
          </label>
          <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>
            {t("apply")}
          </button>
          <PrintButton />
        </form>
      </div>

      <article
        data-print-area
        className="mx-auto max-w-[210mm] space-y-6 rounded-lg border border-border bg-surface p-8 print:max-w-none print:border-0 print:p-0"
      >
        <div className="flex items-start justify-between gap-6 border-b border-border pb-4">
          <div className="flex items-center gap-3">
            {logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- a public Storage URL; next/image would need the host in config
              <img src={logoUrl} alt="" className="size-12 shrink-0 rounded-md border border-border bg-surface object-contain" />
            )}
            <div>
              <p className="text-section text-ink">{report.agency.name}</p>
              <p className="text-small text-muted-foreground">{t("generatedOn", { date: dayKey(today) })}</p>
            </div>
          </div>
          <div className="text-right text-small">
            <p className="text-label uppercase text-muted-foreground">{t("responsibleBroker")}</p>
            {report.broker ? (
              <>
                <p className="font-semibold text-ink">{report.broker.name}</p>
                <p className="text-muted-foreground">{report.broker.email}</p>
              </>
            ) : (
              <p className="text-muted-foreground">{t("noBroker")}</p>
            )}
          </div>
        </div>

        <div className="space-y-1">
          <p className="text-label uppercase text-muted-foreground">{t("title")}</p>
          <h1 className="text-title text-ink">
            {propertyCode(property)} · {headline}
            {place ? `, ${place}` : ""}
          </h1>
          {property.address && <p className="text-body text-muted-foreground">{property.address}</p>}
          <p className="text-body text-ink">{t("period", { from: dayKey(report.range.from), to: dayKey(report.range.to) })}</p>
        </div>

        <section aria-labelledby="sr-summary" className="grid gap-4 sm:grid-cols-3 print:grid-cols-3">
          <h2 id="sr-summary" className="sr-only">{t("summary")}</h2>
          <Stat label={t("daysOnMarket")} value={report.daysOnMarket === null ? t("notListed") : t("daysOnMarketValue", { count: report.daysOnMarket })} hint={report.listedAt ? t("since", { date: date(report.listedAt) }) : undefined} />
          <Stat label={t("viewingsDone")} value={format.number(report.viewings.done)} />
          <Stat label={t("matchingBuyers")} value={format.number(report.matchingBuyers)} />
        </section>

        <section aria-labelledby="sr-viewings" className="space-y-2">
          <h2 id="sr-viewings" className="text-section text-ink">{t("viewings")}</h2>
          {report.viewings.done === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noViewings")}</p>
          ) : (
            <>
              <p className="text-label uppercase text-muted-foreground">{t("interestHeading")}</p>
              <dl className="grid grid-cols-4 gap-3 text-sm">
                {REPORT_INTERESTS.map((interest) => (
                  <div key={interest} className="rounded-md border border-border p-3">
                    <dt className="text-muted-foreground">{enums(`viewingInterest.${interest}`)}</dt>
                    <dd className="text-num-lg tabular-nums font-semibold">{format.number(report.viewings.byInterest[interest])}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </section>

        <section aria-labelledby="sr-prices" className="space-y-2">
          <h2 id="sr-prices" className="text-section text-ink">{t("priceChanges")}</h2>
          {report.priceChanges.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noPriceChanges")}</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {report.priceChanges.map((change) => (
                  <tr key={change.at} className="border-b border-border">
                    <td className="py-1.5 pr-4 tabular-nums">{date(change.at)}</td>
                    <td className="py-1.5 pr-4 text-muted-foreground">{change.offerType ? enums(`offerType.${change.offerType}`) : ""}</td>
                    <td className="py-1.5 text-right tabular-nums font-medium">
                      {t("priceChange", { from: money(change.from), to: money(change.to) })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section aria-labelledby="sr-offers" className="space-y-2">
          <h2 id="sr-offers" className="text-section text-ink">{t("offers")}</h2>
          {report.offers.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noOffers")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-label uppercase text-muted-foreground">
                  <th className="py-1.5 font-medium">{t("offerDate")}</th>
                  <th className="py-1.5 text-right font-medium">{t("offerAmount")}</th>
                  <th className="py-1.5 text-right font-medium">{t("offerStatus")}</th>
                </tr>
              </thead>
              <tbody>
                {report.offers.map((offer) => (
                  <tr key={`${offer.at}-${offer.amount}`} className="border-b border-border">
                    <td className="py-1.5 tabular-nums">{date(offer.at)}</td>
                    <td className="py-1.5 text-right tabular-nums font-medium">{money(offer.amount)}</td>
                    <td className="py-1.5 text-right">{enums(`offerStatus.${offer.status}`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {report.viewings.feedback && (
          <section aria-labelledby="sr-feedback" className="space-y-2">
            <h2 id="sr-feedback" className="text-section text-ink">{t("feedback")}</h2>
            {report.viewings.feedback.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noFeedback")}</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {report.viewings.feedback.map((item) => (
                  <li key={item.at} className="break-inside-avoid rounded-md border border-border p-3">
                    <p className="text-small text-muted-foreground">
                      {date(item.at)} · {enums(`viewingInterest.${item.interest}`)}
                    </p>
                    <p className="whitespace-pre-line">{item.text}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <p className="border-t border-border pt-3 text-small text-muted-foreground">{t("privacy")}</p>
      </article>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-md border border-border p-3">
      <p className="text-label uppercase text-muted-foreground">{label}</p>
      <p className="text-num-lg tabular-nums font-semibold text-ink">{value}</p>
      {hint && <p className="text-small text-muted-foreground">{hint}</p>}
    </div>
  );
}
