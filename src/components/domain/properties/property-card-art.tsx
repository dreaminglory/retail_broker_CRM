import { cn } from "@/lib/utils";
import type { CardArt } from "./property-card-model";

/** The panel tint behind each kind of art (properties-grid.png). */
const PANEL: Record<CardArt, string> = {
  building: "bg-info-soft",
  house: "bg-highlight",
  land: "bg-success-soft",
  garage: "bg-sea-light",
};

/** Window rows of the tall block: two dashes a row. */
const WINDOW_ROWS = [26, 40, 54, 68];

/** Spot art for a grid card, drawn with theme tokens only so it follows light and dark. */
export function PropertyCardArt({ art, className }: { art: CardArt; className?: string }) {
  return (
    <div className={cn("relative h-32 overflow-hidden", PANEL[art], className)}>
      <svg viewBox="0 0 300 128" preserveAspectRatio="xMidYMax meet" aria-hidden className="absolute inset-0 size-full">
        <rect x="40" y="114" width="220" height="14" className={art === "land" ? "fill-sea-light" : "fill-success-soft"} />
        <circle cx="94" cy="34" r="13" className="fill-action" />
        {art === "building" && (
          <g>
            <rect x="126" y="16" width="62" height="100" className="fill-action" />
            <rect x="122" y="12" width="62" height="100" className="fill-surface stroke-ink" strokeWidth="2.5" />
            {WINDOW_ROWS.map((y) => (
              <g key={y}>
                <rect x="134" y={y} width="12" height="3" className="fill-ink" />
                <rect x="152" y={y} width="12" height="3" className="fill-ink" />
                <rect x="168" y={y} width="8" height="3" className="fill-ink" />
              </g>
            ))}
            <rect x="145" y="92" width="16" height="20" className="fill-sea stroke-ink" strokeWidth="2" />
            <rect x="196" y="56" width="38" height="56" className="fill-surface stroke-ink" strokeWidth="2.5" />
            {[68, 82, 96].map((y) => (
              <g key={y}>
                <rect x="204" y={y} width="8" height="3" className="fill-ink" />
                <rect x="218" y={y} width="8" height="3" className="fill-ink" />
              </g>
            ))}
          </g>
        )}
        {art === "house" && (
          <g>
            <circle cx="72" cy="98" r="13" className="fill-success-soft stroke-ink" strokeWidth="2.5" />
            <rect x="71" y="110" width="2.5" height="8" className="fill-ink" />
            <path d="M128 114 V72 L166 44 L204 72 V114 Z" className="fill-action" transform="translate(4 4)" />
            <path d="M128 114 V72 L166 44 L204 72 V114 Z" className="fill-ink" />
            <rect x="140" y="80" width="12" height="10" className="fill-surface" />
            <rect x="180" y="80" width="12" height="10" className="fill-surface" />
            <rect x="158" y="90" width="16" height="24" className="fill-sea" />
          </g>
        )}
        {art === "land" && (
          <g>
            <path d="M92 114 L130 80 L214 80 L232 114 Z" className="fill-success-soft stroke-ink" strokeWidth="2.5" />
            <path d="M120 98 H222 M150 80 L140 114 M182 80 L184 114" className="stroke-ink" strokeWidth="1.5" strokeDasharray="4 4" fill="none" />
            <rect x="196" y="52" width="2.5" height="30" className="fill-ink" />
            <path d="M198.5 52 L222 59 L198.5 66 Z" className="fill-action stroke-ink" strokeWidth="2" />
          </g>
        )}
        {art === "garage" && (
          <g>
            <path d="M124 114 V62 L168 46 L212 62 V114 Z" className="fill-action" transform="translate(4 4)" />
            <path d="M124 114 V62 L168 46 L212 62 V114 Z" className="fill-surface stroke-ink" strokeWidth="2.5" />
            <rect x="140" y="76" width="56" height="38" className="fill-ink" />
            {[84, 94, 104].map((y) => (
              <rect key={y} x="140" y={y} width="56" height="2" className="fill-surface" />
            ))}
          </g>
        )}
      </svg>
    </div>
  );
}
