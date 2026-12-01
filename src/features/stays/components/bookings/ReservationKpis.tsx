import type { ComponentType, ReactNode } from "react";
import { Card, Money } from "@/components/ui";
import Skeleton from "@/components/shared/Skeleton";
import {
  CheckCircle,
  Clock,
  SealCheck,
  Ticket,
  TrendUp,
  XCircle,
} from "@/features/stays/icons";
import { TONE_CLASSES, type Tone } from "@/lib/statusTones";
import { cn } from "@/lib/utils";
import type { QueryStatus } from "@/lib/queryState";
import type { BookingListItem } from "@/types/stays";
import { bookedValue, tabCounts } from "./bookingList";

type Metric = {
  key: string;
  label: string;
  value: ReactNode;
  Icon: ComponentType<{ size?: number; className?: string }>;
  tone: Tone;
  revenue?: boolean;
};

const GRID =
  "grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,1.6fr)]";

/**
 * The reservation summary strip. It mirrors the dashboard's KPI language —
 * huge display figures, tone-coded icon tiles and a fixed six-metric layout —
 * while keeping the counts global so tabs, search and filters only narrow the
 * list below.
 */
export default function ReservationKpis({
  bookings,
  status,
}: {
  bookings: BookingListItem[];
  status: QueryStatus;
}) {
  if (status === "loading") {
    return (
      <div className={GRID} role="status" aria-label="Loading reservation summary">
        {Array.from({ length: 6 }).map((_, index) => (
          <Card
            key={index}
            padding="none"
            className={cn(
              "flex min-h-32 flex-col justify-between gap-4 p-4 sm:p-5",
              index === 5 && "col-span-2 md:col-span-1",
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <Skeleton height={14} width="55%" />
              <Skeleton width={36} height={36} className="rounded-xl" />
            </div>
            <Skeleton height={40} width="45%" />
          </Card>
        ))}
      </div>
    );
  }

  if (status !== "success") return null;

  const counts = tabCounts(bookings);
  const revenue = bookedValue(bookings);
  const metrics: Metric[] = [
    { key: "total", label: "Total reservations", value: counts.all.toLocaleString("en-US"), Icon: Ticket, tone: "brand" },
    { key: "pending", label: "Pending", value: counts.new.toLocaleString("en-US"), Icon: Clock, tone: "warning" },
    { key: "confirmed", label: "Confirmed", value: counts.confirmed.toLocaleString("en-US"), Icon: CheckCircle, tone: "info" },
    { key: "completed", label: "Completed", value: counts.completed.toLocaleString("en-US"), Icon: SealCheck, tone: "success" },
    { key: "cancellations", label: "Cancellations", value: counts.cancelled.toLocaleString("en-US"), Icon: XCircle, tone: "danger" },
    { key: "revenue", label: "Revenue", value: <Money amount={revenue} />, Icon: TrendUp, tone: "brand", revenue: true },
  ];

  return (
    <section aria-label="Reservation summary" className={GRID}>
      {metrics.map(({ key, label, value, Icon, tone, revenue: isRevenue }) => (
        <Card
          as="article"
          key={key}
          aria-label={label}
          padding="none"
          className={cn(
            "flex min-h-32 flex-col justify-between gap-4 p-4 sm:p-5",
            isRevenue && "col-span-2 md:col-span-1",
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-semibold text-muted">{label}</p>
            <span
              aria-hidden="true"
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                TONE_CLASSES[tone].chip,
              )}
            >
              <Icon size={18} />
            </span>
          </div>
          <p
            className={cn(
              "figures min-w-0 font-bold leading-none tracking-tight text-brand-ink",
              isRevenue ? "text-3xl min-[1400px]:text-4xl" : "text-5xl 2xl:text-6xl",
            )}
          >
            {value}
          </p>
        </Card>
      ))}
    </section>
  );
}
