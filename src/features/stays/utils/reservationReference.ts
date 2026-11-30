/**
 * Human-readable reservation references.
 *
 * Format: `TRS-482913-012` — the TravioGhana Stays prefix, six random digits,
 * and the reservation's sequence number. The internal `Booking.id` stays
 * separate so existing deep links and stored data keep working.
 */
import type { Booking } from "@/types/stays";

const PREFIX = "TRS";
const RANDOM_DIGITS = 6;
const SEQUENCE_DIGITS = 3;

/** Build a reference from a random block and the reservation sequence. */
export function formatReservationReference(random: number | string, count: number): string {
  const digits = String(random).replace(/\D/g, "");
  const block = digits.slice(-RANDOM_DIGITS).padStart(RANDOM_DIGITS, "0");
  const sequence = String(Math.max(1, Math.trunc(count))).padStart(SEQUENCE_DIGITS, "0");
  return `${PREFIX}-${block}-${sequence}`;
}

/** The sequence number at the end of a reference, or null when it is not one of ours. */
export function reservationSequence(reference: string | null | undefined): number | null {
  const match = /^TRS-\d+-(\d+)$/.exec(String(reference ?? "").trim());
  const count = match ? Number(match[1]) : NaN;
  return Number.isInteger(count) && count > 0 ? count : null;
}

/** A new reference, continuing from the highest existing sequence. */
export function nextReservationReference(bookings: Pick<Booking, "reference">[]): string {
  const highest = bookings.reduce((max, booking) => Math.max(max, reservationSequence(booking.reference) ?? 0), 0);
  const count = Math.max(highest, bookings.length) + 1;
  const random = Math.floor(100000 + Math.random() * 900000);
  return formatReservationReference(random, count);
}

/** What the reservation is called in the UI; legacy rows fall back to their id. */
export function bookingReference(booking: Pick<Booking, "id" | "reference">): string {
  return booking.reference?.trim() || booking.id;
}
