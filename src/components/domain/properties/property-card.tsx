"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { PropertyListRow } from "@/domain/properties/types";
import { cn } from "@/lib/utils";
import { BuyerCount, type BuyerCounts } from "./buyer-count";
import { PriceChip } from "./price-chip";
import { PropertyCardArt } from "./property-card-art";
import { cardArt, mainListing, pricePerSquareMeter } from "./property-card-model";
import { propertyHeadline } from "./property-labels";

type PropertyCardProps = {
  row: PropertyListRow;
  /** New-match counts, streamed; null in the tabs that show none. */
  buyers: BuyerCounts | null;
};

const PILL = "inline-flex items-center rounded-sm px-1.5 py-0.5 text-small font-medium";

/** One card of the properties grid (properties-grid.png). */
export function PropertyCard({ row, buyers }: PropertyCardProps) {
  const t = useTranslations("PropertiesPage");
  const enums = useTranslations("Enums");
  const format = useFormatter();

  const listing = mainListing(row.open_listings);
  const change = listing ? row.price_changes?.find((candidate) => candidate.listing_id === listing.id) : undefined;
  const size = row.type === "plot" ? row.plot_m2 : row.area_m2;
  const euros = (value: number) => format.number(value, { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  const perMeter = listing && listing.offer_type === "sale" ? pricePerSquareMeter(Number(listing.price), size ? Number(size) : null) : null;

  const typeLine = [
    propertyHeadline(enums, row),
    row.floor !== null
      ? row.floors_total
        ? t("grid.floorOf", { floor: row.floor, total: row.floors_total })
        : t("grid.floor", { floor: row.floor })
      : null,
    row.construction ? enums(`construction.${row.construction}`) : null,
  ].filter(Boolean).join(" · ");

  const pill =
    row.status === "archived"
      ? { label: t("archived"), className: "border border-border bg-surface text-muted-foreground" }
      : listing
        ? {
            label: enums(`listingStatus.${listing.status}`),
            className: listing.status === "reserved" ? "bg-warning-soft text-warning-ink" : "bg-success-soft text-success",
          }
        : { label: t("noListing"), className: "border border-dashed border-border bg-surface text-muted-foreground" };

  return (
    <li className="group relative flex flex-col overflow-hidden rounded-lg border border-border bg-surface transition-[border-color,box-shadow] focus-within:border-ink focus-within:shadow-card hover:border-ink hover:shadow-card">
      <div className="relative">
        <PropertyCardArt art={cardArt(row.type)} />
        <span className={cn(PILL, "absolute left-3 top-3", pill.className)}>{pill.label}</span>
        {change && Number(change.delta) !== 0 && (
          <span className="absolute right-3 top-2">
            <PriceChip delta={Number(change.delta)} changedAt={change.changed_at} />
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-4">
        <h3 className="truncate text-body-strong text-ink">
          {/* The whole card is the link; the title carries its name. */}
          <Link href={`/properties/${row.id}`} className="after:absolute after:inset-0 focus-visible:outline-none">
            <span className="tabular-nums">{t("grid.title", { code: row.code })}</span>
            {(row.area_name || row.settlement_name) && <> · {row.area_name ?? row.settlement_name}</>}
          </Link>
        </h3>
        <p className="truncate text-small text-muted-foreground">{typeLine}</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
          {listing ? (
            <span className="text-title tabular-nums text-ink">
              {listing.offer_type === "rent" ? t("perMonth", { price: euros(Number(listing.price)) }) : euros(Number(listing.price))}
            </span>
          ) : (
            <span className="text-body text-muted-foreground">{t("noListing")}</span>
          )}
          {(size || perMeter) && (
            <span className="text-small tabular-nums text-muted-foreground">
              {[
                size ? t("squareMeters", { value: format.number(Number(size), { maximumFractionDigits: 2 }) }) : null,
                perMeter ? t("grid.perSquareMeter", { price: euros(perMeter) }) : null,
              ].filter(Boolean).join(" · ")}
            </span>
          )}
        </p>
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-3 text-small">
          <span className="truncate text-muted-foreground">{row.owner_names[0] ?? t("grid.noOwner")}</span>
          {/* Above the card link so the count stays its own link. */}
          <span className="relative shrink-0">
            {buyers ? <BuyerCount counts={buyers} propertyId={row.id} linked /> : <span className="text-muted-foreground">—</span>}
          </span>
        </div>
      </div>
    </li>
  );
}
