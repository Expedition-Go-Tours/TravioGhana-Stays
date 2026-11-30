/**
 * Bookings list rules: the status tabs, the filters kept in the URL, sorting,
 * and which status changes each booking allows. Pure functions, so the page
 * and its tests share one definition.
 */
import type { BookingListItem, BookingStatus } from "@/types/stays";
import { STAYS_COMMISSION_RATE } from "../../config/constants";
import { shiftISODays } from "../../utils/dates";
import { bookingReference } from "../../utils/reservationReference";
import { nightsBetween } from "../../utils/stayDates";

/* ── Tabs ────────────────────────────────────────────────────────────────── */

export const BOOKING_TABS = [
  { value: "all", label: "All", statuses: null },
  { value: "new", label: "New", statuses: ["New"] },
  { value: "confirmed", label: "Confirmed", statuses: ["Confirmed"] },
  { value: "checked-in", label: "Checked in", statuses: ["Checked in"] },
  { value: "completed", label: "Checked-out", statuses: ["Completed"] },
  // No-shows sit with cancellations: both are stays that did not happen.
  { value: "cancelled", label: "Cancelled", statuses: ["Cancelled", "No-show"] },
] as const satisfies readonly { value: string; label: string; statuses: readonly BookingStatus[] | null }[];

export type BookingTab = (typeof BOOKING_TABS)[number]["value"];
export const BOOKING_TAB_VALUES = BOOKING_TABS.map((tab) => tab.value) as BookingTab[];

export function inTab(booking: BookingListItem, tab: BookingTab): boolean {
  const statuses = BOOKING_TABS.find((entry) => entry.value === tab)?.statuses;
  return !statuses || (statuses as readonly string[]).includes(booking.status);
}

export function tabCounts(bookings: BookingListItem[]): Record<BookingTab, number> {
  const counts = Object.fromEntries(BOOKING_TAB_VALUES.map((tab) => [tab, 0])) as Record<BookingTab, number>;
  for (const booking of bookings) {
    for (const tab of BOOKING_TAB_VALUES) if (inTab(booking, tab)) counts[tab] += 1;
  }
  return counts;
}

/* ── Filters ─────────────────────────────────────────────────────────────── */

export const BOOKING_SORTS = [
  { value: "checkin-desc", label: "Check-in, latest first" },
  { value: "checkin-asc", label: "Check-in, earliest first" },
  { value: "amount-desc", label: "Amount, highest first" },
  { value: "guest-asc", label: "Guest name, A–Z" },
] as const;

export type BookingSort = (typeof BOOKING_SORTS)[number]["value"];
export const DEFAULT_SORT: BookingSort = "checkin-desc";

export type BookingFilters = {
  query: string;
  propertyId: string;
  /** Check-in on or after (yyyy-MM-dd). */
  from: string;
  /** Check-in on or before (yyyy-MM-dd). */
  to: string;
  sort: BookingSort;
};

export const EMPTY_FILTERS: BookingFilters = { query: "", propertyId: "", from: "", to: "", sort: DEFAULT_SORT };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isSort = (value: string | null): value is BookingSort => BOOKING_SORTS.some((sort) => sort.value === value);

/** Filters from the URL. Malformed values are ignored rather than trusted. */
export function filtersFromParams(params: URLSearchParams): BookingFilters {
  const date = (key: string) => {
    const value = params.get(key) ?? "";
    return ISO_DATE.test(value) ? value : "";
  };
  const sort = params.get("sort");
  return {
    query: (params.get("q") ?? "").slice(0, 100),
    propertyId: params.get("property") ?? "",
    from: date("from"),
    to: date("to"),
    sort: isSort(sort) ? sort : DEFAULT_SORT,
  };
}

/** Writes filters into `params`, dropping empty and default values so URLs stay short. */
export function writeFilters(params: URLSearchParams, filters: BookingFilters): URLSearchParams {
  const next = new URLSearchParams(params);
  const set = (key: string, value: string, empty = "") => (value && value !== empty ? next.set(key, value) : next.delete(key));
  // Keep the text the user typed, including the trailing space between words:
  // the search box is controlled by this URL value, so trimming it here would
  // delete the space as it is typed.
  set("q", filters.query.trim() ? filters.query.trimStart() : "");
  set("property", filters.propertyId);
  set("from", filters.from);
  set("to", filters.to);
  set("sort", filters.sort, DEFAULT_SORT);
  return next;
}

/** How many of the sheet's filters are set (search and sort are not counted). */
export function activeFilterCount(filters: BookingFilters): number {
  return [filters.propertyId, filters.from, filters.to].filter(Boolean).length;
}

/** Case-, accent- and punctuation-insensitive search text. */
function normalizeSearchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function searchTokens(query: string): string[] {
  const normalized = normalizeSearchText(query);
  return normalized ? normalized.split(/\s+/) : [];
}

export function applyFilters(bookings: BookingListItem[], filters: BookingFilters): BookingListItem[] {
  const tokens = searchTokens(filters.query);
  const rows = bookings.filter((booking) => {
    if (filters.propertyId && booking.propertyId !== filters.propertyId) return false;
    // Dates are yyyy-MM-dd, so string comparison is date comparison.
    if (filters.from && booking.from < filters.from) return false;
    if (filters.to && booking.from > filters.to) return false;
    if (!tokens.length) return true;

    const haystack = normalizeSearchText(
      [
        booking.guest,
        booking.id,
        bookingReference(booking),
        booking.propertyName,
        booking.location,
        booking.room,
        booking.guestEmail,
        booking.guestPhone,
      ]
        .filter(Boolean)
        .join(" "),
    );
    const compactHaystack = haystack.replace(/\s+/g, "");
    return tokens.every((token) => {
      if (haystack.includes(token)) return true;
      const compactToken = token.replace(/\s+/g, "");
      // Let TRS-104857-003 be found as trs104857003, without making short
      // generic fragments match everything.
      return compactToken.length >= 3 && compactHaystack.includes(compactToken);
    });
  });
  return sortBookings(rows, filters.sort);
}

export function sortBookings(bookings: BookingListItem[], sort: BookingSort): BookingListItem[] {
  const rows = [...bookings];
  switch (sort) {
    case "checkin-asc":
      return rows.sort((a, b) => a.from.localeCompare(b.from) || a.id.localeCompare(b.id));
    case "amount-desc":
      return rows.sort((a, b) => Number(b.amount) - Number(a.amount) || a.id.localeCompare(b.id));
    case "guest-asc":
      return rows.sort((a, b) => a.guest.localeCompare(b.guest, "en", { sensitivity: "base" }));
    default:
      return rows.sort((a, b) => b.from.localeCompare(a.from) || a.id.localeCompare(b.id));
  }
}

/** Booking value of the rows that will actually be paid: cancellations and no-shows excluded. */
export function bookedValue(bookings: BookingListItem[]): number {
  return bookings
    .filter((booking) => booking.status !== "Cancelled" && booking.status !== "No-show")
    .reduce((sum, booking) => sum + (Number(booking.amount) || 0), 0);
}

/* ── Reservation details ─────────────────────────────────────────────────── */

const roundMoney = (value: number) => Math.round(value * 100) / 100;

export type BookingFinancials = {
  /** Gross stay price the guest pays. */
  price: number;
  commissionRate: number;
  commission: number;
  /** What the supplier receives after commission. */
  totalPayment: number;
  /** Price divided by the number of nights, when the stay is readable. */
  nightly: number | null;
};

/**
 * Booking.com's reservation breakdown: price, commission and the total payment
 * to the property. Explicit API values win; otherwise the workspace's 15%
 * rate and the net payout are derived from the price.
 */
export function bookingFinancials(
  booking: Pick<BookingListItem, "amount" | "from" | "to" | "commissionRate" | "commission" | "totalPayment">,
): BookingFinancials {
  const price = Math.max(0, Number(booking.amount) || 0);
  const rawRate = Number(booking.commissionRate ?? STAYS_COMMISSION_RATE);
  const commissionRate = Number.isFinite(rawRate) && rawRate >= 0 ? rawRate : STAYS_COMMISSION_RATE;
  const commission =
    booking.commission != null
      ? Math.max(0, Number(booking.commission) || 0)
      : roundMoney((price * commissionRate) / 100);
  const totalPayment =
    booking.totalPayment != null
      ? Number(booking.totalPayment) || 0
      : roundMoney(price - commission);
  const nights = nightsBetween(booking.from, booking.to);

  return {
    price,
    commissionRate,
    commission,
    totalPayment,
    nightly: nights && nights > 0 ? roundMoney(price / nights) : null,
  };
}

/**
 * The date the reservation was made. Older mock bookings have no `createdAt`;
 * use the same 21-day lead the dashboard's analytics use so every row has a
 * sensible booked date.
 */
export function bookingBookedAt(booking: Pick<BookingListItem, "createdAt" | "from">): string | null {
  const created = String(booking.createdAt ?? "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(created)) return created;

  const checkIn = String(booking.from ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn)) return null;
  return shiftISODays(checkIn, -21);
}

/* ── Status changes ──────────────────────────────────────────────────────── */

export type BookingAction = {
  to: BookingStatus;
  label: string;
  /** Toast after it succeeds. */
  done: string;
  /** Destructive: asks for confirmation first. */
  destructive?: boolean;
};

const CANCEL: BookingAction = { to: "Cancelled", label: "Cancel reservation", done: "Reservation cancelled", destructive: true };

export const BOOKING_ACTIONS: Record<BookingStatus, BookingAction[]> = {
  New: [{ to: "Confirmed", label: "Confirm reservation", done: "Reservation confirmed" }, CANCEL],
  Confirmed: [{ to: "Checked in", label: "Check in guest", done: "Guest checked in" }, CANCEL],
  "Checked in": [{ to: "Completed", label: "Mark as completed", done: "Stay marked as completed" }],
  Completed: [],
  Cancelled: [],
  "No-show": [],
};

export function actionsFor(status: string): BookingAction[] {
  return BOOKING_ACTIONS[status as BookingStatus] ?? [];
}
