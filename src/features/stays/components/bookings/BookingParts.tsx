import { useState } from "react";
import { Badge, Money, StatusBadge } from "@/components/ui";
import {
  Buildings,
  CalendarBlank,
  CheckCircle,
  ChevronDown,
  Lightning,
  Users,
} from "@/features/stays/icons";
import { cn } from "@/lib/utils";
import type { BookingListItem, CurrencyCode } from "@/types/stays";
import { bookingBookedAt, bookingFinancials } from "./bookingList";
import { bookingReference } from "../../utils/reservationReference";
import { formatStayDateCompact, nightsBetween, nightsLabel } from "../../utils/stayDates";

/** Property cover with a branded fallback, stretched to the summary card height. */
function PropertyThumb({ src, name }: { src?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span
      aria-hidden="true"
      className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand-soft text-brand-ink sm:h-auto sm:min-h-24 sm:w-24 sm:self-stretch"
    >
      {!src || failed ? (
        <Buildings size={30} />
      ) : (
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
          data-property={name}
        />
      )}
    </span>
  );
}

/**
 * The reservation card: property, guest, dates, reference and payment in one
 * horizontal row. The caret expands the full reservation record below it.
 */
export function ReservationCard({
  booking,
  currency,
  expanded = false,
  onToggle,
}: {
  booking: BookingListItem;
  currency?: CurrencyCode;
  /** The reservation details are expanded below the card. */
  expanded?: boolean;
  /** Expands or collapses the inline reservation details. */
  onToggle?: () => void;
}) {
  const money = bookingFinancials(booking);
  const nights = nightsBetween(booking.from, booking.to);
  const rooms = Math.max(1, Number(booking.rooms) || 1);
  const guests = Math.max(1, Number(booking.guests) || 1);
  const bookedAt = bookingBookedAt(booking);
  const paid = ["Confirmed", "Checked in", "Completed"].includes(booking.status);

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
      <div className="flex min-w-0 flex-1 items-stretch gap-3 sm:gap-4">
        <PropertyThumb src={booking.photo} name={booking.propertyName} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-bold text-ink">{booking.propertyName}</h3>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-muted">
              <Users size={14} aria-hidden="true" />
              {booking.guest} · {guests === 1 ? "1 guest" : `${guests} guests`}
            </span>
            <span className="whitespace-nowrap text-body">
              {rooms} × {booking.room || "Room"}
            </span>
            {booking.location && <span className="whitespace-nowrap text-muted">{booking.location}</span>}
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-muted">
              <CalendarBlank size={14} aria-hidden="true" className="shrink-0" />
              {formatStayDateCompact(booking.from)}
              {nights != null && <span>· {nightsLabel(nights)}</span>}
            </span>
            <span className="whitespace-nowrap text-caption text-muted">
              Booked {bookedAt ? formatStayDateCompact(bookedAt) : "—"}
            </span>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-mono text-caption font-medium text-body">{bookingReference(booking)}</span>
            <Badge tone="brand" size="sm">
              TravioGhana
            </Badge>
            {booking.instantConfirmation && (
              <span className="inline-flex items-center gap-1 text-caption text-success">
                <Lightning size={14} weight="fill" aria-hidden="true" />
                Instant confirmation
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-start justify-between gap-3 sm:ml-auto sm:shrink-0">
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <StatusBadge domain="booking" status={booking.status} size="sm" />
          <p className="flex items-center gap-1.5 text-base font-bold text-ink">
            <Money amount={money.price} currency={booking.currency ?? currency} />
            {paid && (
              <CheckCircle
                size={16}
                weight="fill"
                aria-label="Payment confirmed"
                className="shrink-0 text-success"
              />
            )}
          </p>
          <p className="whitespace-nowrap text-caption text-muted">
            Commission <Money amount={money.commission} currency={booking.currency ?? currency} />
          </p>
          <p className="whitespace-nowrap text-caption text-muted">
            You receive <Money amount={money.totalPayment} currency={booking.currency ?? currency} />
          </p>
        </div>

        {onToggle && (
          <button
            type="button"
            aria-label={`Show details for ${booking.guest}`}
            aria-expanded={expanded}
            aria-controls={`reservation-details-${booking.id}`}
            onClick={(event) => {
              event.stopPropagation();
              onToggle();
            }}
            className="-mr-2 -mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted transition-colors hover:bg-surface-soft hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronDown
              size={18}
              aria-hidden="true"
              className={cn("transition-transform duration-200", expanded && "rotate-180")}
            />
          </button>
        )}
      </div>
    </div>
  );
}
