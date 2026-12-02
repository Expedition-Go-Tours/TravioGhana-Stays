import { useState, type ReactNode } from "react";
import { Button, ConfirmDialog, Money } from "@/components/ui";
import { Chat, EnvelopeSimple, Phone } from "@/features/stays/icons";
import type { BookingListItem, CurrencyCode } from "@/types/stays";
import { bookingReference } from "../../utils/reservationReference";
import { formatStayDate, nightsBetween, nightsLabel } from "../../utils/stayDates";
import { actionsFor, bookingBookedAt, bookingFinancials, type BookingAction } from "./bookingList";

type Props = {
  id?: string;
  booking: BookingListItem;
  currency?: CurrencyCode;
  /** Runs a status change; resolves when it has been saved (rejects on failure). */
  onAction: (booking: BookingListItem, action: BookingAction) => Promise<unknown>;
  /** The status the booking is being moved to, while a change is saving. */
  pendingStatus: string | null;
  /** The guest has a linked customer account and the member can message it. */
  canMessageCustomer?: boolean;
  /** A conversation is being opened. */
  messagePending?: boolean;
  onMessageCustomer?: () => void;
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h3 className="mb-2 text-overline font-semibold uppercase text-muted">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1">
      <dt className="shrink-0 text-sm text-muted">{label}</dt>
      <dd className="min-w-0 text-right text-sm font-medium text-ink">{children}</dd>
    </div>
  );
}

/**
 * The full reservation record, rendered inline below its card. Clicking inside
 * must not toggle the card, so the root stops propagation.
 */
export function ReservationDetails({
  id,
  booking,
  currency,
  onAction,
  pendingStatus,
  canMessageCustomer = false,
  messagePending = false,
  onMessageCustomer,
}: Props) {
  const [confirming, setConfirming] = useState<BookingAction | null>(null);
  const actions = actionsFor(booking.status);
  const forward = actions.filter((action) => !action.destructive);
  const destructive = actions.filter((action) => action.destructive);
  const busy = pendingStatus !== null;

  const nights = nightsLabel(nightsBetween(booking.from, booking.to));
  const guests = Number(booking.guests) || 1;
  const rooms = Math.max(1, Number(booking.rooms) || 1);
  const money = bookingFinancials(booking);
  const bookedAt = bookingBookedAt(booking);
  const stopped = booking.status === "Cancelled" || booking.status === "No-show";

  const run = (action: BookingAction) => {
    if (action.destructive) {
      setConfirming(action);
      return;
    }
    void onAction(booking, action).catch(() => undefined);
  };

  const confirm = () => {
    if (!confirming) return;
    onAction(booking, confirming)
      .then(() => setConfirming(null))
      .catch(() => undefined);
  };

  return (
    <div onClick={(event) => event.stopPropagation()}>
      <div
        id={id}
        role="region"
        aria-label={`Reservation details for ${booking.guest}`}
        className="mt-4 border-t border-hairline pt-4"
      >
        <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
          <Section title="Reservation">
            <dl>
              <Row label="Reservation number">
                <span className="font-mono">{bookingReference(booking)}</span>
              </Row>
              <Row label="Booked on">{bookedAt ? formatStayDate(bookedAt) : "—"}</Row>
              <Row label="Guest">{booking.guest}</Row>
            </dl>
          </Section>

          <Section title="Payment">
            <dl>
              <Row label="Price">
                <Money amount={money.price} currency={booking.currency ?? currency} className="text-base font-bold" />
                {money.nightly != null && nights && (
                  <span className="block text-caption font-normal text-muted">
                    <Money amount={money.nightly} currency={booking.currency ?? currency} /> per night × {nights}
                  </span>
                )}
              </Row>
              <Row label={`Commission (${money.commissionRate}%)`}>
                <Money amount={money.commission} currency={booking.currency ?? currency} />
              </Row>
              <Row label="Total payment">
                <Money
                  amount={money.totalPayment}
                  currency={booking.currency ?? currency}
                  className="text-base font-bold"
                />
                <span className="block text-caption font-normal text-muted">What you receive</span>
              </Row>
              {booking.refundAmount != null && (
                <Row label="Refunded">
                  <Money amount={booking.refundAmount} currency={booking.currency ?? currency} />
                </Row>
              )}
            </dl>
            <p className="mt-2 text-caption text-muted">
              {stopped
                ? "This stay will not be paid out."
                : `Total payment is what you receive after TravioGhana's ${money.commissionRate}% commission.`}
            </p>
          </Section>

          <Section title="Property">
            <dl>
              <Row label="Property">{booking.propertyName || "—"}</Row>
              <Row label="Location">{booking.location || "—"}</Row>
              <Row label="Rooms">
                {rooms} × {booking.room || "Room"}
              </Row>
            </dl>
          </Section>

          <Section title="Stay">
            <dl>
              <Row label="Check-in">{formatStayDate(booking.from)}</Row>
              <Row label="Check-out">{formatStayDate(booking.to)}</Row>
              {nights && <Row label="Length">{nights}</Row>}
              <Row label="Guests">{guests === 1 ? "1 guest" : `${guests} guests`}</Row>
            </dl>
          </Section>

          {(booking.guestEmail || booking.guestPhone || canMessageCustomer) && (
            <Section title="Guest communication">
              <div className="flex flex-col gap-1">
                {canMessageCustomer && onMessageCustomer && (
                  <Button
                    variant="link"
                    className="min-h-11 justify-start px-1"
                    loading={messagePending}
                    onClick={onMessageCustomer}
                  >
                    {messagePending ? (
                      "Opening conversation…"
                    ) : (
                      <>
                        <Chat size={18} aria-hidden="true" />
                        Message the customer
                      </>
                    )}
                  </Button>
                )}
                {booking.guestEmail && (
                  <a
                    href={`mailto:${booking.guestEmail}`}
                    className="flex min-h-11 items-center gap-3 rounded-control px-1 text-sm text-brand-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <EnvelopeSimple size={18} aria-hidden="true" />
                    <span className="truncate">{booking.guestEmail}</span>
                  </a>
                )}
                {booking.guestPhone && (
                  <a
                    href={`tel:${booking.guestPhone.replace(/[^\d+]/g, "")}`}
                    className="flex min-h-11 items-center gap-3 rounded-control px-1 text-sm text-brand-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Phone size={18} aria-hidden="true" />
                    <span>{booking.guestPhone}</span>
                  </a>
                )}
              </div>
            </Section>
          )}

          {(booking.note || (stopped && booking.reason)) && (
            <Section title="Notes">
              {booking.note && <p className="text-sm leading-relaxed text-body">{booking.note}</p>}
              {stopped && booking.reason && (
                <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-body">
                  <span className="text-caption font-semibold uppercase text-danger">Reason</span>
                  {booking.reason}
                </p>
              )}
            </Section>
          )}
        </div>

        {actions.length > 0 && (
          <div className="mt-5 flex flex-wrap-reverse items-center justify-between gap-2 border-t border-hairline pt-4">
            <div className="flex gap-2">
              {destructive.map((action) => (
                <Button key={action.to} variant="dangerSoft" disabled={busy} onClick={() => run(action)}>
                  {action.label}
                </Button>
              ))}
            </div>
            <div className="flex gap-2 max-sm:flex-1 [&>*]:max-sm:flex-1">
              {forward.map((action) => (
                <Button
                  key={action.to}
                  variant="primary"
                  disabled={busy}
                  loading={pendingStatus === action.to}
                  onClick={() => run(action)}
                >
                  {action.label}
                </Button>
              ))}
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        title="Cancel this reservation?"
        description={`${booking.guest}'s stay on ${formatStayDate(booking.from)} will be cancelled. This can't be undone.`}
        confirmLabel="Cancel reservation"
        cancelLabel="Keep reservation"
        loading={pendingStatus === confirming?.to}
        onConfirm={confirm}
      />
    </div>
  );
}
