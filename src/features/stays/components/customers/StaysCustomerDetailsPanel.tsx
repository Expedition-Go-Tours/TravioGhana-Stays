import { useMemo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Buildings,
  CalendarBlank,
  Mail,
  Phone,
  Ticket,
  Users,
  X,
} from "@/features/stays/icons";
import { EmptyState, ErrorState, Money, StatusBadge, UnavailableState } from "@/components/ui";
import Skeleton from "@/components/shared/Skeleton";
import OptimizedImage from "@/components/shared/OptimizedImage";
import { queryStatus } from "@/lib/queryState";
import { listStaysBookings, STAYS_KEYS } from "../../api";
import { bookedValue } from "../bookings/bookingList";
import {
  bookingScopeForCustomer,
  bookingsForCustomer,
  customerFromConversation,
} from "../../utils/customerIdentity";
import { bookingReference } from "../../utils/reservationReference";
import { formatStayDateCompact, nightsBetween, nightsLabel } from "../../utils/stayDates";
import type { Conversation } from "@/types/stays";

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col items-center px-2 py-2.5">
      <span className="figures truncate text-sm font-bold text-ink">{children}</span>
      <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted">{label}</span>
    </div>
  );
}

/**
 * Customer profile and reservation history for the active conversation.
 *
 * Reservations are matched by email/phone first (name only as a legacy
 * fallback), and each row deep-links to the exact reservation so the operator
 * lands on the same inline record they see on the Reservations page.
 */
export default function StaysCustomerDetailsPanel({
  conversation,
  currentUserId,
  onClose,
}: {
  conversation: Conversation | null;
  currentUserId?: string | null;
  onClose: () => void;
}) {
  const customer = customerFromConversation(conversation, currentUserId);
  const scope = useMemo(() => bookingScopeForCustomer(customer), [customer]);
  const bookingsQuery = useQuery({
    queryKey: STAYS_KEYS.bookings(scope),
    queryFn: () => listStaysBookings(scope),
    staleTime: 20_000,
    enabled: Boolean(
      customer && (scope.customerId || scope.guestEmail || scope.guestPhone || scope.guestName),
    ),
  });
  const status = queryStatus(bookingsQuery);

  const bookings = useMemo(() => {
    const rows = bookingsForCustomer(bookingsQuery.data ?? [], customer);
    return [...rows].sort(
      (a, b) => String(b.from).localeCompare(String(a.from)) || a.id.localeCompare(b.id),
    );
  }, [bookingsQuery.data, customer]);

  const paidBookings = bookings.filter(
    (booking) => booking.status !== "Cancelled" && booking.status !== "No-show",
  );
  const value = bookedValue(bookings);
  const average = paidBookings.length ? value / paidBookings.length : 0;
  const email = customer?.email || bookings[0]?.guestEmail;
  const phone = customer?.phone || bookings[0]?.guestPhone;

  return (
    <aside
      id="customer-details-panel"
      aria-labelledby="customer-details-title"
      className="flex h-full w-full shrink-0 flex-col border-l border-hairline bg-surface lg:w-[400px]"
    >
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-hairline px-4">
        <h2 id="customer-details-title" className="text-h3 font-bold text-ink">
          Customer details
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close customer details"
          className="inline-flex size-9 items-center justify-center rounded-control text-muted transition-colors hover:bg-surface-soft hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {!customer ? (
          <EmptyState
            compact
            icon={<Ticket size={22} />}
            title="Customer not available"
            description="We couldn't identify a customer in this conversation."
          />
        ) : (
          <>
            <div className="rounded-card border border-hairline bg-surface p-4">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand-soft text-xl font-bold text-brand-ink"
                >
                  {(customer.name || "?").charAt(0).toUpperCase()}
                  {customer.photoURL && (
                    <OptimizedImage
                      src={customer.photoURL}
                      width={56}
                      className="absolute inset-0 size-full object-cover"
                      onError={(event) => {
                        event.currentTarget.style.display = "none";
                      }}
                    />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-bold text-ink">
                    {customer.name || customer.email || "Customer"}
                  </p>
                  <div className="mt-1 space-y-1">
                    {email && (
                      <p className="flex items-center gap-1.5 truncate text-sm text-muted">
                        <Mail size={13} aria-hidden="true" className="shrink-0" />
                        <span className="truncate">{email}</span>
                      </p>
                    )}
                    {phone && (
                      <p className="flex items-center gap-1.5 text-sm text-muted">
                        <Phone size={13} aria-hidden="true" className="shrink-0" />
                        <span>{phone}</span>
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {status === "loading" ? (
              <div className="mt-4 space-y-2" role="status" aria-label="Loading customer reservations">
                <Skeleton height={64} className="rounded-control" />
                <Skeleton height={96} className="rounded-control" />
                <Skeleton height={96} className="rounded-control" />
              </div>
            ) : status === "error" ? (
              <ErrorState
                compact
                className="mt-2"
                title="Couldn't load reservations"
                description="Check your connection and try again."
                onRetry={() => void bookingsQuery.refetch()}
                retrying={bookingsQuery.isFetching}
              />
            ) : status === "unavailable" ? (
              <UnavailableState compact className="mt-2" feature="Customer reservations" />
            ) : (
              <>
                {bookings.length > 0 && (
                  <div className="mt-3 grid grid-cols-3 divide-x divide-hairline overflow-hidden rounded-control border border-hairline bg-surface-soft">
                    <Stat label="Reservations">{bookings.length}</Stat>
                    <Stat label="Value">
                      <Money amount={value} />
                    </Stat>
                    <Stat label="Average">
                      <Money amount={average} />
                    </Stat>
                  </div>
                )}

                <div className="mt-4">
                  <h3 className="mb-2 text-overline font-semibold uppercase tracking-wider text-muted">
                    Reservations
                  </h3>
                  {bookings.length === 0 ? (
                    <EmptyState
                      compact
                      icon={<Ticket size={22} />}
                      title="No reservations yet"
                      description="This customer hasn't booked a stay with you yet."
                    />
                  ) : (
                    <ul className="space-y-2">
                      {bookings.map((booking) => {
                        const nights = nightsBetween(booking.from, booking.to);
                        const reference = bookingReference(booking);
                        return (
                          <li key={booking.id}>
                            <Link
                              to={`/stays/bookings?bookingId=${booking.id}`}
                              aria-label={`View reservation ${reference} at ${booking.propertyName}`}
                              className="group flex items-start gap-3 rounded-control border border-hairline bg-surface p-3 transition-colors hover:bg-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <span
                                aria-hidden="true"
                                className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-control bg-surface-strong text-muted"
                              >
                                {booking.photo ? (
                                  <OptimizedImage
                                    src={booking.photo}
                                    width={44}
                                    className="size-full object-cover"
                                    onError={(event) => {
                                      event.currentTarget.style.display = "none";
                                    }}
                                  />
                                ) : (
                                  <Buildings size={18} />
                                )}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="flex items-start justify-between gap-2">
                                  <span className="truncate text-sm font-semibold text-ink">
                                    {booking.propertyName || "Property"}
                                  </span>
                                  <ArrowUpRight
                                    size={14}
                                    aria-hidden="true"
                                    className="mt-0.5 shrink-0 text-subtle transition-colors group-hover:text-brand-ink"
                                  />
                                </span>
                                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <StatusBadge domain="booking" status={booking.status} size="sm" />
                                  <span className="font-mono text-caption text-muted">{reference}</span>
                                </span>
                                <span className="mt-1 flex flex-wrap items-center gap-x-2 text-caption text-muted">
                                  <span className="inline-flex items-center gap-1">
                                    <CalendarBlank size={12} aria-hidden="true" />
                                    {formatStayDateCompact(booking.from)}
                                  </span>
                                  {nights != null && <span>· {nightsLabel(nights)}</span>}
                                  <span className="inline-flex items-center gap-1">
                                    <Users size={12} aria-hidden="true" />
                                    {booking.guests}
                                  </span>
                                </span>
                                <span className="mt-1 flex items-center justify-between gap-2">
                                  <span className="truncate text-caption text-muted">{booking.room || "Room"}</span>
                                  <Money amount={booking.amount} className="shrink-0 text-sm font-bold text-ink" />
                                </span>
                              </span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
