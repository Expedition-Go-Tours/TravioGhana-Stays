import type { ComponentType } from "react";
import { Link } from "react-router-dom";
import { DoorOpen, ListChecks, SignOut, Star, XCircle } from "@/features/stays/icons";
import { Card } from "@/components/ui";
import { TONE_CLASSES, type Tone } from "@/lib/statusTones";
import { cn } from "@/lib/utils";
import type { DashboardHappeningToday } from "@/types/stays";

type Metric = {
  key: keyof DashboardHappeningToday;
  label: string;
  to: string;
  Icon: ComponentType<{ size?: number; className?: string }>;
  tone: Tone;
};

const METRICS: Metric[] = [
  { key: "reservations", label: "Total reservations", to: "/stays/bookings", Icon: ListChecks, tone: "brand" },
  { key: "arrivals", label: "Arrivals", to: "/stays/bookings", Icon: DoorOpen, tone: "success" },
  { key: "departures", label: "Departures", to: "/stays/bookings", Icon: SignOut, tone: "info" },
  { key: "reviews", label: "Reviews", to: "/stays/reviews", Icon: Star, tone: "accent" },
  { key: "cancellations", label: "Cancellations", to: "/stays/cancellation", Icon: XCircle, tone: "danger" },
];

/**
 * The "Happening today" block: a section heading above its own white stats
 * card, matching the reference layout.
 */
export default function HappeningToday({
  data,
  canOpen,
}: {
  data: DashboardHappeningToday;
  canOpen: (path: string) => boolean;
}) {
  return (
    <section aria-labelledby="happening-today" className="space-y-5">
      <h2 id="happening-today" className="text-h2 font-bold text-ink">
        Happening today
      </h2>

      <Card padding="none" className="overflow-hidden">
        <div className="grid grid-cols-2 gap-px bg-hairline md:grid-cols-5">
          {METRICS.map(({ key, label, to, Icon, tone }, index) => {
            const value = Number(data[key] ?? 0);
            const cellClass = cn(
              "group flex min-h-32 flex-col justify-between gap-4 bg-surface p-4 text-left sm:min-h-36 sm:p-5 md:min-h-44",
              index === METRICS.length - 1 && "col-span-2 md:col-span-1",
            );
            const content = (
              <>
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                    TONE_CLASSES[tone].chip,
                  )}
                >
                  <Icon size={20} />
                </span>
                <div className="min-w-0">
                  <span className="figures block text-5xl font-bold leading-none tracking-tight text-brand-ink xl:text-6xl">
                    {value.toLocaleString("en-US")}
                  </span>
                  <span className="mt-2 block text-sm font-semibold text-body sm:text-base group-hover:text-brand-ink group-hover:underline">
                    {label}
                  </span>
                </div>
              </>
            );

            return canOpen(to) ? (
              <Link
                key={key}
                to={to}
                className={cn(
                  cellClass,
                  "transition-colors hover:bg-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                )}
              >
                {content}
              </Link>
            ) : (
              <div key={key} className={cellClass}>
                {content}
              </div>
            );
          })}
        </div>
      </Card>
    </section>
  );
}
