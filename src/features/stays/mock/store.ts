// @ts-nocheck
// Migration marker: ported from JavaScript; props/data shapes are not annotated yet.
// Remove this directive once the file is typed — `npm run typecheck` then enforces it.
/**
 * Stays preview dataset used while the backend endpoints are being built.
 *
 * Every function mirrors an API call from `features/stays/api.js` — same
 * arguments, same response shape — so switching `staysDataSource` to "api"
 * changes nothing for the pages. Edits are persisted to localStorage so a
 * draft in progress survives a page reload; when the real endpoints ship, the
 * backend owns persistence and this layer is no longer used.
 */
import { STAYS_BUILDER_STEP_COUNT } from "../config/staysSteps";
import { STAYS_COMMISSION_RATE } from "../config/constants";
import { bookingReference, formatReservationReference, nextReservationReference } from "../utils/reservationReference";
import { computeOfferStatus } from "../utils/offerStatus";
import { isoDaysBetween, shiftISODays, weekdayOf } from "../utils/dates";
import { applyCopyAdjustment, copyDatePairs } from "../utils/copyRates";
import { seedStays } from "./seed";

const clone = (value) => JSON.parse(JSON.stringify(value));
const delay = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));
const uid = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Bump when the seed or stored shape changes — version 9/10 payloads migrate once. */
const STORAGE_VERSION = 11;
export const STAYS_MOCK_STORAGE_KEY = "stays-mock-db-v1";

/** Write a dataset under the current storage version, shedding photos if needed. */
function writeStored(data) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STAYS_MOCK_STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, db: data }));
    return;
  } catch {
    // Most likely QuotaExceededError from photo data URLs.
  }
  try {
    const light = clone(data);
    for (const property of light.properties) {
      property.photos = (property.photos || []).filter(
        (src) => typeof src === "string" && !src.startsWith("data:"),
      );
    }
    localStorage.setItem(STAYS_MOCK_STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, db: light }));
  } catch {
    // Storage unavailable or still full: keep the session copy working.
  }
}

/**
 * Read the persisted dataset, falling back to the reference seed for a
 * missing, corrupt or outdated payload. Versions 9 and 10 are migrated once in
 * place so existing reservations, properties and drafts survive.
 */
function loadDb() {
  if (typeof localStorage === "undefined") return clone(seedStays);
  try {
    const raw = localStorage.getItem(STAYS_MOCK_STORAGE_KEY);
    if (!raw) return clone(seedStays);
    const stored = JSON.parse(raw);
    if (!stored?.db) return clone(seedStays);
    const data = stored.db;
    if (!Array.isArray(data.properties) || !Array.isArray(data.bookings)) return clone(seedStays);

    if (stored.version === 9 || stored.version === 10) {
      migrateStoredData(data);
      writeStored(data);
      return data;
    }
    if (stored.version !== STORAGE_VERSION) return clone(seedStays);
    return data;
  } catch {
    return clone(seedStays);
  }
}

/**
 * Persist the dataset after every mutation. Photos are data URLs, so a full
 * draft can exceed the ~5MB localStorage quota — writeStored retries without
 * the image payloads before giving up.
 */
function persist() {
  writeStored(db);
}

let db = loadDb();

/** Demo rows that older stored datasets gain once, without wiping custom data. */
const DEMO_BOOKING_IDS = ["TG-S-20601", "TG-S-20602", "TG-S-20603", "TG-S-20604"];
const DEMO_NOTIFICATION_IDS = ["notif-7", "notif-8", "notif-9", "notif-10"];

/** Assign references to any booking that does not have one yet. */
function ensureReferences(data) {
  let changed = false;
  const seedReferences = new Map(
    seedStays.bookings.filter((booking) => booking.reference).map((booking) => [booking.id, booking.reference]),
  );

  data.bookings.forEach((booking, index) => {
    if (booking.reference) return;
    const seeded = seedReferences.get(booking.id);
    booking.reference =
      seeded ||
      formatReservationReference(Math.floor(100000 + Math.random() * 900000), index + 1);
    changed = true;
  });

  return changed;
}

/** One-time version 9/10 → 11 migration: demos, notifications and TRS references. */
function migrateStoredData(data) {
  let changed = false;
  const knownBookings = new Set(data.bookings.map((booking) => booking.id));

  for (const id of DEMO_BOOKING_IDS) {
    if (knownBookings.has(id)) continue;
    const demo = seedStays.bookings.find((booking) => booking.id === id);
    if (!demo) continue;
    data.bookings.push(clone(demo));
    knownBookings.add(id);
    changed = true;
  }

  data.notifications = Array.isArray(data.notifications) ? data.notifications : [];
  const knownNotifications = new Set(data.notifications.map((notification) => notification.id));
  for (const id of DEMO_NOTIFICATION_IDS) {
    if (knownNotifications.has(id)) continue;
    const demo = seedStays.notifications.find((notification) => notification.id === id);
    if (!demo) continue;
    data.notifications.push(clone(demo));
    knownNotifications.add(id);
    changed = true;
  }

  if (ensureReferences(data)) changed = true;
  return changed;
}

if (ensureReferences(db)) persist();

function property(id) {
  const found = db.properties.find((p) => p.id === id);
  if (!found) {
    const error = new Error("Property not found");
    error.status = 404;
    throw error;
  }
  return found;
}

/** Every offer with its derived status and the first target's property name. */
function withOfferStatus(offers) {
  return offers.map((offer) => ({
    ...offer,
    status: computeOfferStatus(offer),
    propertyName:
      offer.targets?.[0]?.propertyName ||
      db.properties.find((p) => p.id === offer.targets?.[0]?.propertyId)?.name ||
      "Property",
  }));
}

function bookingCountFor(propertyId) {
  return db.bookings.filter((b) => b.propertyId === propertyId).length;
}

const nonCancelled = () => db.bookings.filter((b) => b.status !== "Cancelled");

/* ── Operations homepage helpers ─────────────────────────────────────────── */

function localDateParts(date: Date) {
  return {
    year: date.getFullYear(),
    month: date.getMonth(),
    day: date.getDate(),
  };
}

/** `YYYY-MM-DD` in the workspace's local time (Africa/Accra). */
function localDateISO(date = new Date()) {
  const { year, month, day } = localDateParts(date);
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Calendar days from today to a plain `YYYY-MM-DD` date (negative = past). */
function daysFromToday(value) {
  const [year, month, day] = String(value || "").slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return Number.NaN;
  const today = localDateParts(new Date());
  const start = new Date(today.year, today.month, today.day);
  const target = new Date(year, month - 1, day);
  return Math.round((target.getTime() - start.getTime()) / 86_400_000);
}

/** Today and tomorrow count as the next 48 hours for calendar-date bookings. */
function inNext48Hours(value) {
  const days = daysFromToday(value);
  return days >= 0 && days <= 1;
}

function dateOnly(value) {
  return String(value || "").slice(0, 10);
}

function isToday(value) {
  return Boolean(value) && dateOnly(value) === localDateISO();
}

/* ── Performance homepage helpers ────────────────────────────────────────── */

const PERFORMANCE_PERIODS = [
  { key: "month-to-date", label: "Month-to-date" },
  { key: "last-7-days", label: "Last 7 days" },
  { key: "last-30-days", label: "Last 30 days" },
  { key: "last-90-days", label: "Last 90 days" },
  { key: "year-to-date", label: "Year-to-date" },
];

const PERFORMANCE_COMPARISONS = [
  { key: "none", label: "No comparison" },
  { key: "previous-period", label: "Previous period" },
  { key: "previous-year", label: "Previous year" },
];

function normalizePeriod(value) {
  return PERFORMANCE_PERIODS.some((period) => period.key === value) ? value : "month-to-date";
}

function normalizeComparison(value) {
  return PERFORMANCE_COMPARISONS.some((comparison) => comparison.key === value) ? value : "none";
}

function periodLabel(value) {
  return PERFORMANCE_PERIODS.find((period) => period.key === value)?.label || "Month-to-date";
}

function comparisonLabel(value) {
  return PERFORMANCE_COMPARISONS.find((comparison) => comparison.key === value)?.label || "No comparison";
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function dateFromISO(value) {
  const [year, month, day] = String(value || "").slice(0, 10).split("-").map(Number);
  return year && month && day ? new Date(year, month - 1, day) : new Date();
}

function isoFromDate(date) {
  return localDateISO(date);
}

function shiftYear(value, delta) {
  const date = dateFromISO(value);
  const originalMonth = date.getMonth();
  date.setFullYear(date.getFullYear() + delta);
  if (date.getMonth() !== originalMonth) date.setDate(0);
  return isoFromDate(date);
}

function daysInMonth(year, month) {
  return new Date(year, month + 1, 0).getDate();
}

/** Inclusive date-only bounds for the selected dashboard period. */
function performanceBounds(period) {
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();
  let start;

  if (period === "month-to-date") start = new Date(year, month, 1);
  else if (period === "last-7-days") start = addDays(today, -6);
  else if (period === "last-30-days") start = addDays(today, -29);
  else if (period === "last-90-days") start = addDays(today, -89);
  else start = new Date(year, 0, 1);

  return { from: isoFromDate(start), to: isoFromDate(today) };
}

function previousBounds(period) {
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();
  const day = today.getDate();

  if (period === "month-to-date") {
    const previousMonth = month === 0 ? 11 : month - 1;
    const previousYear = month === 0 ? year - 1 : year;
    const endDay = Math.min(day, daysInMonth(previousYear, previousMonth));
    return {
      from: isoFromDate(new Date(previousYear, previousMonth, 1)),
      to: isoFromDate(new Date(previousYear, previousMonth, endDay)),
    };
  }

  if (period === "year-to-date") {
    const previousYear = year - 1;
    const endDay = Math.min(day, daysInMonth(previousYear, month));
    return {
      from: isoFromDate(new Date(previousYear, 0, 1)),
      to: isoFromDate(new Date(previousYear, month, endDay)),
    };
  }

  const span = period === "last-7-days" ? 7 : period === "last-30-days" ? 30 : 90;
  return {
    from: isoFromDate(addDays(today, -(span * 2 - 1))),
    to: isoFromDate(addDays(today, -span)),
  };
}

function withinDate(value, from, to) {
  const date = dateOnly(value);
  return Boolean(date) && date >= from && date <= to;
}

function nightsBetween(from, to) {
  const start = dateFromISO(from);
  const end = dateFromISO(to);
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 86_400_000));
}

/** Older demo bookings predate the timestamp field; use a sensible booking date. */
function bookingCreatedAt(booking) {
  if (booking.createdAt) return new Date(booking.createdAt);
  return addDays(dateFromISO(booking.from), -21);
}

function average(values) {
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0;
}

function round(value, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function performanceForRange(from, to) {
  const inRange = db.bookings.filter((booking) => withinDate(booking.from, from, to));
  const bookings = inRange.filter((booking) => booking.status !== "Cancelled" && booking.status !== "No-show");
  const cancelled = inRange.filter((booking) => booking.status === "Cancelled");
  const noShows = inRange.filter((booking) => booking.status === "No-show");
  const stayed = bookings.filter((booking) => {
    const checkout = dateOnly(booking.to);
    return checkout <= localDateISO() && checkout >= from && checkout <= to;
  });

  const bookedNights = bookings.reduce((total, booking) => total + nightsBetween(booking.from, booking.to), 0);
  const bookedRevenue = bookings.reduce((total, booking) => total + booking.amount, 0);
  const stayedNights = stayed.reduce((total, booking) => total + nightsBetween(booking.from, booking.to), 0);
  const stayedRevenue = stayed.reduce((total, booking) => total + booking.amount, 0);
  const bookingWindows = bookings.map((booking) =>
    Math.max(0, Math.round((dateFromISO(booking.from).getTime() - bookingCreatedAt(booking).getTime()) / 86_400_000)),
  );

  return {
    bookings,
    cancelled,
    noShows,
    stayed,
    metrics: {
      bookedAvgDailyRate: bookedNights ? round(bookedRevenue / bookedNights, 2) : 0,
      stayedAvgDailyRate: stayedNights ? round(stayedRevenue / stayedNights, 2) : 0,
      cancellationRate: inRange.length ? round((cancelled.length / inRange.length) * 100, 1) : 0,
      stayedRoomNights: stayedNights,
      stayedEarnings: round(stayedRevenue, 2),
      avgBookingWindow: round(average(bookingWindows), 1),
      avgLengthOfStay: bookings.length ? round(bookedNights / bookings.length, 1) : 0,
      openProperties: db.properties.filter((property) => property.status === "Live").length,
      totalProperties: db.properties.length,
    },
  };
}

function performancePropertyRows(from, to) {
  const range = performanceForRange(from, to);
  return db.properties.map((property) => {
    const bookings = range.bookings.filter((booking) => booking.propertyId === property.id);
    const cancelled = range.cancelled.filter((booking) => booking.propertyId === property.id);
    const noShows = range.noShows.filter((booking) => booking.propertyId === property.id);
    const stayed = range.stayed.filter((booking) => booking.propertyId === property.id);
    const allForProperty = range.bookings
      .concat(range.cancelled, range.noShows)
      .filter((booking) => booking.propertyId === property.id);
    const nights = bookings.reduce((total, booking) => total + nightsBetween(booking.from, booking.to), 0);
    const revenue = bookings.reduce((total, booking) => total + booking.amount, 0);
    const stayedNights = stayed.reduce((total, booking) => total + nightsBetween(booking.from, booking.to), 0);
    const stayedRevenue = stayed.reduce((total, booking) => total + booking.amount, 0);
    const bookingWindows = bookings.map((booking) =>
      Math.max(
        0,
        Math.round(
          (dateFromISO(booking.from).getTime() - bookingCreatedAt(booking).getTime()) / 86_400_000,
        ),
      ),
    );
    const reviews = (db.reviews || []).filter(
      (review) =>
        review.propertyId === property.id &&
        review.createdAt &&
        withinDate(review.createdAt, from, to),
    );
    const reviewScore = reviews.length ? round(average(reviews.map((review) => review.rating)) * 2, 1) : null;

    return {
      id: property.id,
      name: property.name,
      city: property.city || "",
      region: property.region || "",
      country: property.country || "Ghana",
      photo: property.photos?.[0] ?? null,
      bookedAvgDailyRate: nights ? round(revenue / nights, 2) : 0,
      stayedAvgDailyRate: stayedNights ? round(stayedRevenue / stayedNights, 2) : 0,
      cancellationRate: allForProperty.length
        ? round((cancelled.length / allForProperty.length) * 100, 1)
        : 0,
      stayedRoomNights: stayedNights,
      stayedEarnings: round(stayedRevenue, 2),
      bookedRoomNights: nights,
      bookedEarnings: round(revenue, 2),
      cancellations: cancelled.length,
      noShows: noShows.length,
      avgBookingWindow: round(average(bookingWindows), 1),
      avgLengthOfStay: bookings.length ? round(nights / bookings.length, 1) : 0,
      bookable: property.status === "Live",
      reviewScore,
      reviewCount: reviews.length,
      reservations: bookings.length,
      clickThroughRate: null,
      conversionRate: null,
    };
  });
}

/* ── Settings homepage helpers ───────────────────────────────────────────── */

/**
 * A transparent listing-completeness score for the Settings table. It mirrors
 * the fields the property builder asks for; status lowers the score because a
 * paused or unapproved listing cannot be discovered by guests.
 */
function listingScore(property) {
  const photos = Array.isArray(property.photos) ? property.photos.filter(Boolean).length : 0;
  let score = 0;
  score += photos >= 3 ? 30 : photos >= 1 ? 18 : 0;
  score += property.description?.trim() || property.shortDescription?.trim() ? 10 : 0;
  score += (property.facilities?.length || 0) >= 4 ? 8 : (property.facilities?.length || 0) >= 1 ? 4 : 0;
  score += property.rooms?.length ? 10 : 0;
  score += property.ratePlans?.length ? 12 : 0;
  score += property.address?.trim() && property.city?.trim() && property.region?.trim() ? 10 : 0;
  score += property.checkin && property.checkout ? 5 : 0;
  score += property.cancellation ? 5 : 0;
  score += property.hostProfile?.property?.included ? 8 : 0;
  score += property.maxGuests && property.bathrooms ? 5 : 0;
  score += property.services?.breakfast || property.services?.parking ? 5 : 0;
  const statusAdjustment =
    property.status === "Live" ? 0 : property.status === "Paused" ? -10 : property.status === "Under review" ? -20 : -35;
  return Math.max(0, Math.min(100, Math.round(score + statusAdjustment)));
}

function minimumStay(property) {
  const plans = Array.isArray(property.ratePlans) ? property.ratePlans : [];
  return plans.reduce((strictest, plan) => Math.max(strictest, Number(plan.minStay) || 1), 1);
}

function settingsPropertyRows() {
  return db.properties.map((property) => ({
    id: property.id,
    name: property.name,
    city: property.city || "",
    region: property.region || "",
    country: property.country || "Ghana",
    photo: property.photos?.[0] ?? null,
    rewardsEligible: Boolean(property.promotion) && property.status === "Live",
    // The preferred-partner programme is not live locally yet.
    preferredEligible: false,
    minimumStay: minimumStay(property),
    localRates: false,
    mobileRates: false,
    listingScore: listingScore(property),
  }));
}

/** An error shaped like an Axios HTTP error, so pages read it the same way in both modes. */
function httpError(status, message) {
  const error = new Error(message);
  error.response = { status, data: { message } };
  return error;
}

function pendingInviteFor(token) {
  const team = db.team || [];
  const exact = team.find((row) => row.id === token);
  if (exact && exact.status === "REVOKED") throw httpError(410, "Invitation has been revoked");
  if (exact && exact.status !== "PENDING") throw httpError(410, "Invitation has already been used");
  const member = exact || team.find((row) => row.status === "PENDING");
  if (!member) throw httpError(404, "Invitation not found");
  return member;
}

/* ── Finance helpers ─────────────────────────────────────────────────────── */

const FINANCE_CYCLE_OPTIONS = [
  {
    value: "WEEKLY",
    shortLabel: "Weekly",
    runDays: "Every Monday",
    label: "Every week — paid every Monday",
    description: "Payouts are generated every Monday for stays completed by the Sunday before.",
  },
  {
    value: "TWICE_MONTHLY",
    shortLabel: "Twice a month",
    runDays: "The 1st & 15th",
    label: "Twice a month — paid on the 1st & 15th",
    description: "Payouts are generated twice a month, on the 1st and the 15th.",
  },
  {
    value: "MONTHLY",
    shortLabel: "Monthly",
    runDays: "The 1st of each month",
    label: "Monthly — paid on the 1st",
    description: "One payout a month, generated on the 1st for the previous month.",
  },
];

const cycleLabel = (cycle) =>
  FINANCE_CYCLE_OPTIONS.find((option) => option.value === cycle)?.label ||
  FINANCE_CYCLE_OPTIONS[1].label;

function nextPayoutRun() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() < 15 ? 15 : 1);
  if (now.getDate() >= 15) next.setMonth(next.getMonth() + 1);
  return next.toISOString();
}

function dayOffsetISO(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString();
}

/** One earnings row per non-cancelled booking, at a 15% commission. */
function financeEarnings() {
  const commissionRate = STAYS_COMMISSION_RATE;
  return db.bookings
    .filter((booking) => booking.status !== "Cancelled" && booking.status !== "No-show")
    .map((booking) => {
      const gross = booking.amount;
      const commission = Math.round(gross * commissionRate) / 100;
      const payoutStatus =
        booking.status === "Completed" || booking.status === "Checked in"
          ? "PAID"
          : booking.status === "Confirmed"
            ? "ELIGIBLE"
            : "PENDING";
      const property = db.properties.find((row) => row.id === booking.propertyId);
      return {
        id: `earn-${booking.id}`,
        bookingId: booking.id,
        bookingNumber: bookingReference(booking),
        travelDate: booking.from,
        stayDate: booking.from,
        paidAt: payoutStatus === "PAID" ? booking.to : null,
        grossAmount: gross,
        supplierPayout: gross - commission,
        commissionAmount: commission,
        commissionRate,
        currency: "USD",
        payoutStatus,
        status: payoutStatus,
        property: property?.name || "Property",
        room: booking.room,
        customer: booking.guest,
        payoutRequest: null,
        openDispute: null,
      };
    });
}

/** Add an inbox event for a booking action, linked to its reservation panel. */
function addBookingNotification(booking, type, title, message) {
  const notification = {
    id: uid("notif"),
    type,
    title,
    message,
    data: {
      bookingId: booking.id,
      bookingNumber: bookingReference(booking),
      propertyName: db.properties.find((property) => property.id === booking.propertyId)?.name || "Property",
    },
    read: false,
    createdAt: new Date().toISOString(),
  };
  db.notifications = [notification, ...(db.notifications || [])];
  return notification;
}

/** The notification a status change should produce. */
function statusNotification(booking, status) {
  const reference = bookingReference(booking);
  switch (status) {
    case "Confirmed":
      return { type: "BOOKING_CONFIRMED", title: "Booking confirmed", message: `${booking.guest}'s stay (${reference}) is confirmed.` };
    case "Checked in":
      return { type: "BOOKING_STATUS_UPDATED", title: "Guest checked in", message: `${booking.guest} checked in for reservation ${reference}.` };
    case "Completed":
      return { type: "BOOKING_STATUS_UPDATED", title: "Stay completed", message: `Reservation ${reference} for ${booking.guest} is complete.` };
    case "Cancelled":
      return { type: "BOOKING_CANCELLED", title: "Reservation cancelled", message: `Reservation ${reference} for ${booking.guest} was cancelled.` };
    case "No-show":
      return { type: "BOOKING_STATUS_UPDATED", title: "Guest marked as no-show", message: `${booking.guest} did not arrive for reservation ${reference}.` };
    default:
      return { type: "BOOKING_STATUS_UPDATED", title: "Reservation updated", message: `Reservation ${reference} is now ${status}.` };
  }
}

export const staysMock = {
  /** Test hook — restore the reference dataset (and the stored copy). */
  reset() {
    db = clone(seedStays);
    persist();
  },

  /** Test hook — simulate a page reload by re-reading persisted state. */
  reload() {
    db = loadDb();
    if (ensureReferences(db)) persist();
  },

  // ── Dashboard ─────────────────────────────────────────────────────────
  async getDashboard({ period = "month-to-date", compare = "none" } = {}) {
    await delay();
    const normalizedPeriod = normalizePeriod(period);
    const normalizedComparison = normalizeComparison(compare);
    const bounds = performanceBounds(normalizedPeriod);
    const range = performanceForRange(bounds.from, bounds.to);
    const previousRange =
      normalizedComparison === "none"
        ? null
        : normalizedComparison === "previous-year"
          ? { from: shiftYear(bounds.from, -1), to: shiftYear(bounds.to, -1) }
          : previousBounds(normalizedPeriod);
    const performance = {
      period: {
        key: normalizedPeriod,
        label: periodLabel(normalizedPeriod),
        from: bounds.from,
        to: bounds.to,
      },
      comparison: {
        key: normalizedComparison,
        label: comparisonLabel(normalizedComparison),
      },
      summary: range.metrics,
      previous: previousRange ? performanceForRange(previousRange.from, previousRange.to).metrics : undefined,
      properties: performancePropertyRows(bounds.from, bounds.to),
    };
    const settings = { properties: settingsPropertyRows() };
    const gross = nonCancelled().reduce((sum, b) => sum + b.amount, 0);
    const cancelled = db.bookings.filter((b) => b.status === "Cancelled").length;
    const active = db.bookings.filter((b) => b.status !== "Cancelled" && b.status !== "No-show");
    const topProperties = db.properties
      .map((p) => ({
        id: p.id,
        name: p.name,
        bookings: bookingCountFor(p.id),
        roomTypes: p.rooms.length,
        photo: p.photos?.[0] ?? null,
        revenue: db.bookings
          .filter((b) => b.propertyId === p.id && b.status !== "Cancelled")
          .reduce((sum, b) => sum + b.amount, 0),
      }))
      .sort((a, b) => b.bookings - a.bookings)
      .slice(0, 5);

    const happeningToday = {
      reservations: active.filter((b) => isToday(b.createdAt)).length,
      arrivals: active.filter((b) => dateOnly(b.from) === localDateISO()).length,
      departures: active.filter((b) => dateOnly(b.to) === localDateISO()).length,
      reviews: db.reviews.filter((review) => !review.reply).length,
      cancellations: db.bookings.filter((b) => b.status === "Cancelled" && isToday(b.cancelledAt)).length,
    };

    const properties = db.properties.map((p) => {
      const propertyBookings = active.filter((b) => b.propertyId === p.id);
      return {
        id: p.id,
        name: p.name,
        city: p.city || "",
        region: p.region || "",
        country: p.country || "Ghana",
        photo: p.photos?.[0] ?? null,
        status: p.status,
        bookable: p.status === "Live",
        arrivalsNext48h: propertyBookings.filter((b) => inNext48Hours(b.from)).length,
        departuresNext48h: propertyBookings.filter((b) => inNext48Hours(b.to)).length,
        guestMessages: (db.conversations || [])
          .filter((conversation) => conversation.propertyId === p.id)
          .reduce((total, conversation) => total + (conversation.unreadCount || 0), 0),
        supportMessages: 0,
      };
    });

    return {
      stats: {
        upcomingArrivals: nonCancelled().length,
        newReservations: db.bookings.filter((b) => b.status === "New").length,
        liveProperties: db.properties.filter((p) => p.status === "Live").length,
        grossBookingValue: gross,
      },
      currency: "USD",
      mixedCurrencies: false,
      currencies: [{ currency: "USD", grossBookingValue: gross, bookings: nonCancelled().length }],
      cancellation: {
        rate: db.bookings.length ? Math.round((cancelled / db.bookings.length) * 1000) / 10 : 0,
        cancelled,
        total: db.bookings.length,
      },
      actionRequired: {
        messagesAwaitingReply: (db.conversations || []).reduce(
          (total, conversation) => total + (conversation.unreadCount || 0),
          0,
        ),
        bookingsToReview: db.bookings.filter((b) => b.status === "New").length,
        draftProperties: db.properties.filter((p) => p.status === "Draft").length,
      },
      recentBookings: clone(
        db.bookings.slice(0, 5).map((b) => ({
          ...b,
          propertyName: db.properties.find((p) => p.id === b.propertyId)?.name || "Property",
        })),
      ),
      topProperties,
      happeningToday,
      properties,
      performance,
      settings,
    };
  },

  // ── Properties ────────────────────────────────────────────────────────
  async listProperties({ status = "All", query = "" } = {}) {
    await delay();
    const q = query.trim().toLowerCase();
    return clone(
      db.properties
        .filter((p) => {
          if (status !== "All" && p.status !== status) return false;
          if (!q) return true;
          return `${p.name} ${p.city} ${p.type}`.toLowerCase().includes(q);
        })
        .map((p) => ({ ...p, bookings: bookingCountFor(p.id) })),
    );
  },

  async getProperty(id) {
    await delay();
    return clone(property(id));
  },

  async createProperty(payload = {}) {
    await delay();
    const created = {
      id: uid("p"),
      name: "Untitled property",
      type: "Hotel",
      bookingType: "Individual rooms",
      operating: "Open now",
      region: "Greater Accra",
      country: "Ghana",
      city: "",
      address: "",
      apartment: "",
      postcode: "",
      lat: null,
      lng: null,
      mapAddress: "",
      gps: "",
      landmark: "",
      shortDescription: "",
      description: "",
      status: "Draft",
      step: 0,
      facilities: [],
      photos: [],
      rooms: [],
      ratePlans: [],
      start: "",
      advance: "12 months",
      checkin: "14:00",
      checkinEnd: "18:00",
      checkoutStart: "08:00",
      checkout: "11:00",
      cancellation: "Flexible",
      // Become-a-host answers (see scripts/booking-host-crawl/STEP-MAP.md).
      listingScope: "One property",
      sameAddress: null,
      propertyCount: null,
      otherListings: [],
      noOtherListings: false,
      channelManager: { connected: false, name: "" },
      services: { breakfast: "No", parking: "No" },
      languages: [],
      hostProfile: {
        property: { included: false, about: "" },
        host: { included: false, name: "", about: "" },
        neighbourhood: { included: false, about: "" },
        none: false,
      },
      // Property details (step 10)
      sleeping: {
        bedrooms: [{ id: "bed-1", name: "Bedroom 1", doubleBeds: 1, singleBeds: 0 }],
        livingRoomBeds: 0,
        otherSpacesBeds: 0,
      },
      maxGuests: 2,
      excludeInfants: false,
      bathrooms: 1,
      children: "Welcome",
      cots: "Not available",
      size: "",
      sizeUnit: "square metres",
      bookingPreference: "instant",
      pricePerNight: "29.00",
      currency: "USD",
      promotion: true,
      startMode: "asap",
      calendarWindow: "365 days",
      calendarImport: { mode: "import", url: "" },
      longStays: null,
      payments: { mode: "Online when they book" },
      invoicing: { name: "", legalName: "", sameAddress: true, address: "" },
      agreement: {
        certifyBusiness: false,
        certifyTerms: false,
        openMonths: "18 months",
        notReadyReason: "",
      },
      ...payload,
    };
    db.properties.push(created);
    persist();
    return clone(created);
  },

  async updateProperty(id, patch = {}) {
    await delay();
    Object.assign(property(id), patch);
    persist();
    return clone(property(id));
  },

  async submitProperty(id) {
    await delay();
    Object.assign(property(id), { status: "Under review", step: STAYS_BUILDER_STEP_COUNT });
    persist();
    return clone(property(id));
  },

  async deleteProperty(id) {
    await delay();
    db.properties = db.properties.filter((p) => p.id !== id);
    db.bookings = db.bookings.filter((b) => b.propertyId !== id);
    persist();
    return { ok: true };
  },

  // ── Rate plans ────────────────────────────────────────────────────────
  async saveRatePlan(propertyId, plan) {
    await delay();
    const p = property(propertyId);
    p.ratePlans = p.ratePlans || [];
    const index = p.ratePlans.findIndex((x) => x.id === plan.id);
    if (index >= 0) p.ratePlans[index] = { ...p.ratePlans[index], ...plan };
    else p.ratePlans.push({ ...plan, id: plan.id || uid("plan") });
    persist();
    return clone(p);
  },

  async deleteRatePlan(propertyId, planId) {
    await delay();
    const p = property(propertyId);
    const plan = (p.ratePlans || []).find((x) => x.id === planId);
    const siblings = (p.ratePlans || []).filter((x) => x.roomId === plan?.roomId);
    if (plan && siblings.length <= 1) {
      throw new Error("Keep at least one rate plan for this room");
    }
    p.ratePlans = p.ratePlans.filter((x) => x.id !== planId);
    persist();
    return clone(p);
  },

  // ── Availability ──────────────────────────────────────────────────────
  async getAvailability(propertyId, { from, to } = {}) {
    await delay();
    const p = property(propertyId);
    const inRange = (date) => (!from || date >= from) && (!to || date <= to);
    const overrides = {};
    for (const [key, value] of Object.entries(db.overrides)) {
      const [roomId, date] = key.split("|");
      if (p.rooms.some((r) => r.id === roomId) && inRange(date)) {
        overrides[`${roomId}|${date}`] = clone(value);
      }
    }
    return { overrides, currency: "USD" };
  },

  async setAvailabilityCell(propertyId, { roomId, date, values }) {
    await delay();
    property(propertyId);
    db.overrides[`${roomId}|${date}`] = { ...values };
    persist();
    return { ok: true };
  },

  /** Removes the override so the room's defaults apply again. */
  async clearAvailabilityCell(propertyId, { roomId, date }) {
    await delay();
    property(propertyId);
    delete db.overrides[`${roomId}|${date}`];
    persist();
    return { ok: true };
  },

  /** Applies the same values to every selected room/date. */
  async setAvailabilityRange(propertyId, { roomIds = [], from, to, weekdays, values = {} }) {
    await delay();
    const p = property(propertyId);
    const days = isoDaysBetween(from, to).filter(
      (date) => !weekdays || weekdays.includes(weekdayOf(date)),
    );
    const rooms = p.rooms.filter((room) => roomIds.includes(room.id));
    let cells = 0;
    for (const room of rooms) {
      for (const date of days) {
        const key = `${room.id}|${date}`;
        db.overrides[key] = { ...(db.overrides[key] || {}), ...values };
        cells += 1;
      }
    }
    persist();
    return { cells };
  },

  /** Copies selected availability fields from a source range to a target range. */
  async copyAvailabilityRange(
    propertyId,
    {
      roomIds = [],
      from,
      to,
      targetFrom,
      targetTo,
      weekdays,
      fields = {},
      adjustment = null,
      overwrite = true,
    },
  ) {
    await delay();
    const p = property(propertyId);
    const targetRangeTo = targetTo || shiftISODays(targetFrom, Math.max(0, isoDaysBetween(from, to).length - 1));
    const rooms = p.rooms.filter((room) => roomIds.includes(room.id));
    const selected = {
      price: fields.price !== false,
      count: fields.count !== false,
      minStay: Boolean(fields.minStay),
      maxStay: Boolean(fields.maxStay),
      closed: Boolean(fields.closed),
      closedArrival: Boolean(fields.closedArrival),
      closedDeparture: Boolean(fields.closedDeparture),
    };
    const pairs = copyDatePairs({ from, to, targetFrom, targetTo: targetRangeTo, weekdays });
    let cells = 0;
    for (const room of rooms) {
      for (const { source: sourceDate, target: targetIso } of pairs) {
        const targetKey = `${room.id}|${targetIso}`;
        if (!overwrite && db.overrides[targetKey]) continue;
        const source = db.overrides[`${room.id}|${sourceDate}`] || {};
        const patch = {};
        if (selected.price) patch.price = applyCopyAdjustment(source.price ?? room.price, adjustment);
        if (selected.count) patch.count = source.count ?? room.count;
        if (selected.minStay) patch.minStay = source.minStay ?? 1;
        if (selected.maxStay) patch.maxStay = source.maxStay ?? 30;
        if (selected.closed) patch.closed = Boolean(source.closed);
        if (selected.closedArrival) patch.closedArrival = Boolean(source.closedArrival);
        if (selected.closedDeparture) patch.closedDeparture = Boolean(source.closedDeparture);
        db.overrides[targetKey] = { ...(db.overrides[targetKey] || {}), ...patch };
        cells += 1;
      }
    }
    persist();
    return { cells };
  },

  // ── Bookings ──────────────────────────────────────────────────────────
  async listBookings({
    status = "All",
    propertyId,
    customerId,
    guestEmail,
    guestPhone,
    guestName,
  } = {}) {
    await delay();
    const email = typeof guestEmail === "string" ? guestEmail.trim().toLowerCase() : "";
    const phone = typeof guestPhone === "string" ? guestPhone.replace(/\D/g, "") : "";
    const name = typeof guestName === "string" ? guestName.trim().toLowerCase() : "";
    const scoped = Boolean(customerId || email || phone || name);
    const rows = db.bookings.filter((b) => {
      if (status !== "All" && b.status !== status) return false;
      if (propertyId && b.propertyId !== propertyId) return false;
      if (!scoped) return true;
      return Boolean(
        (customerId && b.customerId === customerId) ||
          (email && String(b.guestEmail || "").trim().toLowerCase() === email) ||
          (phone && String(b.guestPhone || "").replace(/\D/g, "") === phone) ||
          (name && String(b.guest || "").trim().toLowerCase() === name),
      );
    });
    return clone(
      rows.map((b) => ({
        ...b,
        propertyName: db.properties.find((p) => p.id === b.propertyId)?.name || "—",
      })),
    );
  },

  async updateBookingStatus(id, status) {
    await delay();
    const booking = db.bookings.find((b) => b.id === id);
    if (!booking) throw new Error("Booking not found");
    const previous = booking.status;
    booking.status = status;
    if (previous !== status) {
      const notification = statusNotification(booking, status);
      addBookingNotification(booking, notification.type, notification.title, notification.message);
    }
    persist();
    return clone(booking);
  },

  /** Supplier-created walk-in / phone reservation (mock parity with POST /bookings). */
  async quoteStayBooking({
    propertyId,
    roomId,
    ratePlanId,
    checkIn,
    checkOut,
    guests = 1,
    adults,
    children = 0,
    childAges = [],
    valueAddIds = [],
  } = {}) {
    await delay();
    const p = property(propertyId);
    const room = (p.rooms || []).find((row) => row.id === roomId) || {};
    const plan = ratePlanId
      ? (p.ratePlans || []).find((row) => row.id === ratePlanId)
      : (p.ratePlans || []).find((row) => row.roomId === roomId);
    const from = checkIn || new Date().toISOString().slice(0, 10);
    const to = checkOut || from;
    const nights = Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000));
    const baseNightly = Number(plan?.price ?? room.price ?? 0);
    const adultCount = Number(adults) >= 1 ? Number(adults) : Math.max(1, Number(guests) - childAges.length);
    const childCount = Number(children) || childAges.length;
    const baseGuests = Math.max(1, Number(plan?.baseGuests) || 1);
    const extraAdults = Math.max(0, adultCount - baseGuests);
    const childSlots = Math.max(0, baseGuests - adultCount);
    const extraChildren = Math.max(0, childCount - childSlots);
    const occupancyPerNight =
      extraAdults * (Number(plan?.extraAdult) || 0) +
      extraChildren * (Number(plan?.extraChild) || 0);
    const groups = Array.isArray(p.childRateGroups) ? p.childRateGroups : [];
    const childPerNight = (Array.isArray(childAges) ? childAges : []).reduce((total, age) => {
      const group = groups.find(
        (entry) => Number(entry.minAge) <= Number(age) && Number(entry.maxAge) >= Number(age),
      );
      if (!group || group.rateType === "free") return total;
      if (group.rateType === "percentage") return total + baseNightly * (Number(group.value) / 100);
      return group.unit === "stay" ? total : total + Number(group.value || 0);
    }, 0);
    const childOnce = (Array.isArray(childAges) ? childAges : []).reduce((total, age) => {
      const group = groups.find(
        (entry) => Number(entry.minAge) <= Number(age) && Number(entry.maxAge) >= Number(age),
      );
      return group && group.rateType === "fixed" && group.unit === "stay"
        ? total + Number(group.value || 0)
        : total;
    }, 0);
    const adds = (p.valueAdds || []).filter((add) => valueAddIds.includes(add.id) && add.active !== false);
    const addPerNight = adds
      .filter((add) => String(add.unit || "").toLowerCase().includes("night"))
      .reduce((total, add) => total + Number(add.price || 0), 0);
    const addOnce = adds
      .filter((add) => !String(add.unit || "").toLowerCase().includes("night"))
      .reduce((total, add) => {
        const unit = String(add.unit || "").toLowerCase();
        const multiplier = unit.includes("guest") || unit.includes("person") ? adultCount + childCount : 1;
        return total + Number(add.price || 0) * multiplier;
      }, 0);
    const nightlyTotal = baseNightly + occupancyPerNight + childPerNight + addPerNight;
    const total = Math.round((nightlyTotal * nights + childOnce + addOnce) * 100) / 100;
    const nightly = Array.from({ length: nights }, (_, index) => ({
      date: shiftISODays(from, index),
      base: baseNightly,
      dynamic: 0,
      occupancy: occupancyPerNight,
      children: childPerNight,
      valueAdds: addPerNight,
      total: nightlyTotal,
    }));
    return clone({
      propertyId,
      roomId,
      roomName: room.name || null,
      ratePlanId: plan?.id || null,
      ratePlanName: plan?.name || null,
      checkIn: from,
      checkOut: to,
      nights,
      travellers: { adults: adultCount, childAges, totalGuests: adultCount + childCount },
      valueAddIds,
      total,
      currency: "USD",
      breakdown: {
        base: Math.round(baseNightly * nights * 100) / 100,
        dynamic: 0,
        occupancy: Math.round(occupancyPerNight * nights * 100) / 100,
        children: Math.round((childPerNight * nights + childOnce) * 100) / 100,
        valueAdds: Math.round((addPerNight * nights + addOnce) * 100) / 100,
        total,
      },
      nightly,
      effectiveMinStay: Number(plan?.minStay) || null,
      effectiveMaxStay: Number(plan?.maxStay) || null,
    });
  },

  async createBooking({
    propertyId,
    roomId,
    guestName,
    guestEmail,
    guestPhone,
    checkIn,
    checkOut,
    guests = 1,
    amount,
    specialRequests,
  } = {}) {
    await delay();
    const p = property(propertyId);
    const room = (p.rooms || []).find((row) => row.id === roomId) || {};
    const from = checkIn || new Date().toISOString().slice(0, 10);
    const to = checkOut || from;
    const nights = Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000));
    const total = Number(amount) > 0 ? Number(amount) : Number(room.price || 0) * nights;
    const booking = {
      id: `TG-S-${Date.now().toString().slice(-5)}`,
      reference: nextReservationReference(db.bookings),
      guest: String(guestName || "Guest").trim() || "Guest",
      guestEmail: guestEmail || "",
      guestPhone: guestPhone || "",
      propertyId,
      room: room.name || "Room",
      rooms: 1,
      from,
      to,
      amount: total,
      status: "New",
      guests: Number(guests) || 1,
      createdAt: new Date().toISOString(),
      reason: "",
      note: specialRequests || "",
      refundAmount: null,
      countsTowardRate: false,
    };
    db.bookings.push(booking);
    addBookingNotification(
      booking,
      "BOOKING_CREATED_BY_SUPPLIER",
      "Reservation created",
      `Reservation ${bookingReference(booking)} for ${booking.guest} was created.`,
    );
    persist();
    return clone(booking);
  },

  // ── Offers ────────────────────────────────────────────────────────────
  async listOffers({ filter = "All" } = {}) {
    await delay();
    const rows = withOfferStatus(db.offers);
    return clone(
      filter === "All" ? rows : rows.filter((offer) => offer.status === filter.toLowerCase()),
    );
  },

  async getOffer(id) {
    await delay();
    const offer = db.offers.find((o) => o.id === id);
    if (!offer) throw new Error("Offer not found");
    return clone(withOfferStatus([offer])[0]);
  },

  async saveOffer(offer) {
    await delay();
    const index = db.offers.findIndex((o) => o.id === offer.id);
    if (index >= 0) {
      db.offers[index] = { ...db.offers[index], ...offer };
    } else {
      db.offers.push({
        isActive: true,
        capacityType: "UNLIMITED",
        maxSpots: null,
        spotsSold: 0,
        timeSlotMode: "ALL_DAYS",
        specificWeekdays: [],
        earlyBirdAdvanceDays: 7,
        lastMinuteWindowHours: 72,
        promoCode: "",
        minQuantity: null,
        minSpendAmount: null,
        maxRedemptionsPerCustomer: null,
        stackable: false,
        targets: [],
        ...offer,
        id: offer.id || uid("offer"),
      });
    }
    persist();
    return clone(withOfferStatus(db.offers));
  },

  async toggleOffer(id) {
    await delay();
    const offer = db.offers.find((o) => o.id === id);
    if (!offer) throw new Error("Offer not found");
    offer.isActive = !offer.isActive;
    persist();
    return clone(withOfferStatus([offer])[0]);
  },

  async deleteOffer(id) {
    await delay();
    db.offers = db.offers.filter((o) => o.id !== id);
    persist();
    return { ok: true };
  },

  // ── Customers (conversations) ─────────────────────────────────────────
  async getOrCreateConversation({ recipientId, stayBookingId } = {}) {
    await delay();
    if (!recipientId) throw new Error("recipientId is required");
    if (!stayBookingId) throw new Error("stayBookingId is required");

    const booking = db.bookings.find((row) => row.id === stayBookingId);
    if (!booking) throw new Error("Reservation not found");
    if (!booking.customerId || booking.customerId !== recipientId) {
      throw new Error("This reservation is not linked to a customer account");
    }

    const conversations = db.conversations || [];
    const supplierId = "stays-supplier";
    const existing = conversations.find(
      (conversation) =>
        conversation.type === "SUPPLIER_CUSTOMER" &&
        conversation.participants.some((participant) => participant.userId === supplierId) &&
        conversation.participants.some((participant) => participant.userId === recipientId),
    );

    if (existing) {
      let changed = false;
      if (booking.propertyId && !existing.propertyId) {
        existing.propertyId = booking.propertyId;
        changed = true;
      }
      if (stayBookingId && !existing.stayBookingId) {
        existing.stayBookingId = stayBookingId;
        changed = true;
      }
      if (changed) persist();
      return clone(existing);
    }

    const knownCustomer = conversations
      .flatMap((conversation) => conversation.participants || [])
      .find((participant) => participant.userId === recipientId)?.user;
    const customer = knownCustomer || (booking
      ? {
          id: recipientId,
          name: booking.guest,
          email: booking.guestEmail,
          phone: booking.guestPhone,
          roles: ["customer"],
        }
      : null);
    if (!customer) throw new Error("Customer not found");

    const now = new Date().toISOString();
    const conversation = {
      id: uid("conv"),
      type: "SUPPLIER_CUSTOMER",
      propertyId: booking.propertyId || null,
      stayBookingId: stayBookingId || null,
      updatedAt: now,
      unreadCount: 0,
      participants: [
        {
          userId: supplierId,
          user: { id: supplierId, name: "Akwaaba Coast Hotel", roles: ["supplier"] },
          lastReadAt: now,
        },
        {
          userId: recipientId,
          user: customer,
          lastReadAt: null,
        },
      ],
      messages: [],
    };
    db.conversations = [conversation, ...conversations];
    persist();
    return clone(conversation);
  },

  async listConversations() {
    await delay();
    return clone(
      (db.conversations || []).map((conversation) => ({
        ...conversation,
        messages: conversation.messages.slice(-1),
      })),
    );
  },

  async listConversationMessages({ conversationId, limit = 50 } = {}) {
    await delay();
    const conversation = (db.conversations || []).find((row) => row.id === conversationId);
    if (!conversation) throw new Error("Conversation not found");
    return {
      messages: clone(conversation.messages.slice(-limit)),
      cursor: null,
      hasMore: false,
    };
  },

  async sendConversationMessage({ conversationId, content, attachment } = {}) {
    await delay();
    const conversation = (db.conversations || []).find((row) => row.id === conversationId);
    if (!conversation) throw new Error("Conversation not found");
    const message = {
      id: uid("msg"),
      conversationId,
      senderId: "stays-supplier",
      sender: { id: "stays-supplier", name: "Akwaaba Coast Hotel" },
      content: content || "",
      attachmentUrl: attachment?.url || null,
      attachmentType: attachment?.type || null,
      createdAt: new Date().toISOString(),
    };
    conversation.messages.push(message);
    conversation.updatedAt = message.createdAt;
    persist();
    return clone(message);
  },

  async markConversationRead(conversationId) {
    await delay();
    const conversation = (db.conversations || []).find((row) => row.id === conversationId);
    if (conversation) {
      conversation.unreadCount = 0;
      persist();
    }
    return { ok: true };
  },

  async deleteConversation(conversationId) {
    await delay();
    db.conversations = (db.conversations || []).filter((row) => row.id !== conversationId);
    persist();
    return { ok: true };
  },

  // ── Reviews ───────────────────────────────────────────────────────────
  async listReviews({ filter = "All" } = {}) {
    await delay();
    const rows = db.reviews.filter((review) =>
      filter === "All" ? true : filter === "Replied" ? Boolean(review.reply) : !review.reply,
    );
    return clone(rows);
  },

  async replyToReview(id, reply) {
    await delay();
    const review = db.reviews.find((row) => row.id === id);
    if (!review) throw new Error("Review not found");
    review.reply = reply;
    persist();
    return clone(review);
  },

  // ── Notifications ─────────────────────────────────────────────────────
  async listNotifications({ limit = 50, unreadOnly = false } = {}) {
    await delay();
    const all = [...(db.notifications || [])].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    const unreadCount = all.filter((row) => !row.read).length;
    const rows = unreadOnly ? all.filter((row) => !row.read) : all;
    return { notifications: clone(rows.slice(0, limit)), unreadCount };
  },

  async markNotificationRead(id) {
    await delay();
    const row = (db.notifications || []).find((notification) => notification.id === id);
    if (row) {
      row.read = true;
      persist();
    }
    return { ok: true };
  },

  async markAllNotificationsRead() {
    await delay();
    (db.notifications || []).forEach((notification) => {
      notification.read = true;
    });
    persist();
    return { ok: true };
  },

  async deleteNotification(id) {
    await delay();
    db.notifications = (db.notifications || []).filter((notification) => notification.id !== id);
    persist();
    return { ok: true };
  },

  async deleteAllNotifications() {
    await delay();
    db.notifications = [];
    persist();
    return { ok: true };
  },

  // ── Verification ──────────────────────────────────────────────────────
  async getVerification() {
    await delay();
    return clone(
      db.verification || {
        profile: { supplierType: "ACCOMMODATION_PROVIDER", documents: [], properties: [] },
        requirements: null,
      },
    );
  },

  async replaceDocument(docId, file) {
    await delay();
    const doc = (db.verification?.profile?.documents || []).find((row) => row.id === docId);
    if (!doc) throw new Error("Document not found");
    doc.status = "PENDING";
    doc.reviewNote = null;
    if (file?.name) doc.fileName = file.name;
    doc.uploadedAt = new Date().toISOString();
    persist();
    return clone(doc);
  },

  async addDocument({ type, file, expiryDate, ownerType, ownerId } = {}) {
    await delay();
    if (!db.verification) {
      db.verification = {
        profile: { supplierType: "ACCOMMODATION_PROVIDER", documents: [], properties: [] },
        requirements: null,
      };
    }
    if (!db.verification.profile) db.verification.profile = { documents: [], properties: [] };
    if (!db.verification.profile.documents) db.verification.profile.documents = [];
    const doc = {
      id: uid("doc"),
      type,
      ownerType: ownerType || "SUPPLIER",
      ownerId: ownerId || null,
      status: "PENDING",
      url: "",
      fileName: file?.name || null,
      expiryDate: expiryDate || null,
      reviewNote: null,
      uploadedAt: new Date().toISOString(),
    };
    db.verification.profile.documents.push(doc);
    persist();
    return clone(doc);
  },

  // ── Account (settings) ────────────────────────────────────────────────
  async getAccount() {
    await delay();
    const account = db.account || {};
    return clone({
      user: account.user || null,
      business: account.business || null,
      notificationPreferences: account.notificationPreferences || null,
      taxInfo: account.taxInfo || null,
    });
  },

  async updateAccountUser(patch = {}) {
    await delay();
    if (!db.account) db.account = {};
    db.account.user = { ...(db.account.user || {}), ...clone(patch) };
    persist();
    return clone(db.account.user);
  },

  async updateBusinessProfile(payload = {}) {
    await delay();
    if (!db.account) db.account = {};
    const business = db.account.business || {};
    db.account.business = {
      ...business,
      ...clone(payload),
      businessInfo: { ...(business.businessInfo || {}), ...(payload.businessInfo || {}) },
      operatingInfo: { ...(business.operatingInfo || {}), ...(payload.operatingInfo || {}) },
      representativeInfo: {
        ...(business.representativeInfo || {}),
        ...(payload.representativeInfo || {}),
      },
    };
    persist();
    return clone(db.account.business);
  },

  async uploadLogo() {
    await delay();
    // The demo keeps the initial mark; the live branch returns a hosted URL.
    return { logoUrl: null };
  },

  async getNotificationPreferences() {
    await delay();
    return clone(db.account?.notificationPreferences || null);
  },

  async updateNotificationPreferences(preferences = {}) {
    await delay();
    if (!db.account) db.account = {};
    db.account.notificationPreferences = {
      ...(db.account.notificationPreferences || {}),
      ...clone(preferences),
    };
    persist();
    return clone(db.account.notificationPreferences);
  },

  async listNotificationRecipients() {
    await delay();
    return clone(db.account?.notificationRecipients || []);
  },

  async addNotificationRecipient({ email, name, preferences } = {}) {
    await delay();
    if (!db.account) db.account = {};
    if (!db.account.notificationRecipients) db.account.notificationRecipients = [];
    const recipient = {
      id: uid("rec"),
      email,
      name: name || "",
      status: "PENDING",
      preferences: preferences || {},
    };
    db.account.notificationRecipients.push(recipient);
    persist();
    return clone(recipient);
  },

  async updateNotificationRecipient(id, patch = {}) {
    await delay();
    const recipient = (db.account?.notificationRecipients || []).find((row) => row.id === id);
    if (!recipient) throw new Error("Recipient not found");
    Object.assign(recipient, clone(patch));
    persist();
    return clone(recipient);
  },

  async resendNotificationRecipient(id) {
    await delay();
    const recipient = (db.account?.notificationRecipients || []).find((row) => row.id === id);
    if (!recipient) throw new Error("Recipient not found");
    return clone(recipient);
  },

  async removeNotificationRecipient(id) {
    await delay();
    if (db.account?.notificationRecipients) {
      db.account.notificationRecipients = db.account.notificationRecipients.filter(
        (row) => row.id !== id,
      );
      persist();
    }
    return { ok: true };
  },

  async getTaxInfo() {
    await delay();
    return clone({ taxInfo: db.account?.taxInfo || null });
  },

  async updateTaxInfo(payload = {}) {
    await delay();
    if (!db.account) db.account = {};
    db.account.taxInfo = { ...(db.account.taxInfo || {}), ...clone(payload) };
    persist();
    return clone({ taxInfo: db.account.taxInfo });
  },

  // ── Team ──────────────────────────────────────────────────────────────
  async listTeamMembers() {
    await delay();
    return clone(db.team || []);
  },

  async inviteTeamMember({ email, roles } = {}) {
    await delay();
    const member = {
      id: uid("tm"),
      email,
      name: "",
      roles: clone(roles) || [],
      status: "PENDING",
      invitedAt: new Date().toISOString(),
    };
    db.team.push(member);
    persist();
    return { member: clone(member), emailSent: true };
  },

  async directAddTeamMember({ email, roles } = {}) {
    await delay();
    const member = {
      id: uid("tm"),
      email,
      name: "",
      roles: clone(roles) || [],
      status: "ACTIVE",
      joinedAt: new Date().toISOString(),
    };
    db.team.push(member);
    persist();
    return clone(member);
  },

  async resendInvite(email) {
    await delay();
    const member = (db.team || []).find(
      (row) => row.status === "PENDING" && row.email?.toLowerCase() === String(email || "").toLowerCase(),
    );
    if (!member) throw httpError(404, "No pending invitation for that email");
    member.invitedAt = new Date().toISOString();
    persist();
    return { emailSent: true };
  },

  // ── Team invitation (the /team/invite accept / decline flow) ──────────
  /**
   * The token is the pending member's id; any other token resolves to the
   * first pending invitation so the demo link always opens something.
   */
  async getInviteDetails(token) {
    await delay();
    const member = pendingInviteFor(token);
    const business = db.account?.business?.businessInfo || {};
    return {
      supplierName: business.displayName || business.legalBusinessName || "TravioGhana Stays (demo)",
      invitedEmail: member.email,
      roles: clone(member.roles || []),
      invitedBy: db.account?.user?.name || "",
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    };
  },

  async acceptInvite(token) {
    await delay();
    const member = pendingInviteFor(token);
    member.status = "ACTIVE";
    member.joinedAt = new Date().toISOString();
    persist();
    return clone(member);
  },

  async declineInvite(token) {
    await delay();
    const member = pendingInviteFor(token);
    member.status = "DECLINED";
    persist();
    return { ok: true };
  },

  async updateTeamMemberRoles(id, roles = []) {
    await delay();
    const member = (db.team || []).find((row) => row.id === id);
    if (!member) throw new Error("Team member not found");
    member.roles = clone(roles);
    member.role = member.roles[0];
    persist();
    return clone(member);
  },

  async removeTeamMember(id) {
    await delay();
    db.team = (db.team || []).filter((row) => row.id !== id);
    persist();
    return { ok: true };
  },

  async revokeTeamInvite(id) {
    await delay();
    const member = (db.team || []).find((row) => row.id === id);
    if (member) {
      member.status = "REVOKED";
      persist();
    }
    return clone(member || null);
  },

  // ── Reporting ─────────────────────────────────────────────────────────
  async getCancellationSummary({ days = 90, propertyId } = {}) {
    await delay();
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const rows = db.bookings.filter(
      (booking) =>
        (!propertyId || booking.propertyId === propertyId) &&
        new Date(booking.from).getTime() >= cutoff,
    );
    const eligibleBookings = rows.length;
    const cancelledRows = rows.filter((booking) => booking.status === "Cancelled");
    const noShowRows = rows.filter((booking) => booking.status === "No-show");
    const confirmed = rows.filter(
      (booking) => booking.status === "Confirmed" || booking.status === "Checked in",
    ).length;
    const completed = rows.filter((booking) => booking.status === "Completed").length;
    const percent = (count) =>
      eligibleBookings ? Math.round((count / eligibleBookings) * 1000) / 10 : 0;
    const cancellationRate = percent(cancelledRows.length);
    const noShowRate = percent(noShowRows.length);
    const completionRate = percent(completed);

    const reasonCounts = new Map();
    for (const row of [...cancelledRows, ...noShowRows]) {
      if (row.reason) reasonCounts.set(row.reason, (reasonCounts.get(row.reason) || 0) + 1);
    }
    const mostCommonReason =
      [...reasonCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;

    const bookingValueLost = [...cancelledRows, ...noShowRows].reduce(
      (sum, booking) => sum + (booking.amount || 0),
      0,
    );

    // Same vocabulary and thresholds as the Experiences page.
    const status =
      eligibleBookings < 10
        ? "Building performance record"
        : cancellationRate <= 1
          ? "Excellent"
          : cancellationRate <= 2
            ? "Good"
            : cancellationRate <= 5
              ? "Needs attention"
              : "High";

    return {
      days,
      cancellationRate,
      eligibleBookings,
      confirmed,
      cancelled: cancelledRows.length,
      completed,
      noShowRate,
      completionRate,
      status,
      mostCommonReason,
      bookingValueLost,
    };
  },

  async listCancellationRecords({ propertyId, page = 1, limit = 25, days = 90 } = {}) {
    await delay();
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const rows = db.bookings
      .filter(
        (booking) =>
          (!propertyId || booking.propertyId === propertyId) &&
          (booking.status === "Cancelled" || booking.status === "No-show") &&
          new Date(booking.from).getTime() >= cutoff,
      )
      .sort((a, b) => new Date(b.from) - new Date(a.from))
      .map((booking) => ({
        id: booking.id,
        travelDate: new Date(booking.from).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        }),
        reason: booking.reason || "Cancelled",
        note: booking.note || "",
        bookingReference: bookingReference(booking),
        productName:
          db.properties.find((property) => property.id === booking.propertyId)?.name || "Property",
        bookingValue: booking.amount,
        refundAmount: booking.refundAmount ?? null,
        countsTowardRate: booking.countsTowardRate ?? null,
      }));

    const totalCount = rows.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const start = Math.max(0, page - 1) * limit;
    return {
      records: clone(rows.slice(start, start + limit)),
      pagination: { currentPage: page, limit, totalCount, totalPages },
    };
  },

  // ── Finance ───────────────────────────────────────────────────────────
  async getFinanceSummary() {
    await delay();
    const earnings = financeEarnings();
    const eligible = earnings.filter((row) => row.payoutStatus === "ELIGIBLE");
    const pending = earnings.filter((row) => row.payoutStatus === "PENDING");
    const paid = earnings.filter((row) => row.payoutStatus === "PAID");
    const sum = (rows) => rows.reduce((total, row) => total + row.supplierPayout, 0);
    const requests = db.finance?.payoutRequests || [];
    const cycle = db.finance?.payoutSettings?.cycle || "TWICE_MONTHLY";
    const methods = db.finance?.payoutMethods || [];

    return {
      // Every earnings row is USD; the summary carries the currency so the
      // finance page always has a currency for these amounts.
      currency: "USD",
      mixedCurrencies: false,
      availableBalance: { amount: sum(eligible), bookingCount: eligible.length, currency: "USD" },
      pendingClearance: { amount: sum(pending), bookingCount: pending.length, currency: "USD" },
      inReview: {
        total: requests.reduce((total, request) => total + request.amount, 0),
        count: requests.length,
        requestCount: requests.length,
        currency: "USD",
      },
      paidOut: { total: sum(paid), count: paid.length, currency: "USD" },
      currencies: [{
        currency: "USD",
        availableBalance: { amount: sum(eligible), bookingCount: eligible.length },
        pendingClearance: { amount: sum(pending), bookingCount: pending.length },
        inReview: {
          total: requests.reduce((total, request) => total + request.amount, 0),
          count: requests.length,
          requestCount: requests.length,
        },
        paidOut: { total: sum(paid), count: paid.length },
      }],
      withdrawalWindow: {
        open: true,
        opensAt: dayOffsetISO(-1),
        closesAt: dayOffsetISO(1),
      },
      currentCycle: { label: cycleLabel(cycle) },
      payoutPlan: {
        autoManaged: true,
        autoRunsEnabled: db.finance?.payoutSettings?.autoRunsEnabled !== false,
        cycle,
        defaultCycle: "TWICE_MONTHLY",
        nextRunAt: nextPayoutRun(),
        nextRunPeriodLabel: "the current fortnight",
        hasVerifiedPayoutMethod: methods.some((method) => method.verified),
        scheduleLabel: cycleLabel(cycle),
        options: FINANCE_CYCLE_OPTIONS,
      },
    };
  },

  async getFinanceEarnings({ payoutStatus, page = 1, limit = 25 } = {}) {
    await delay();
    let rows = financeEarnings();
    if (payoutStatus) {
      const allowed = String(payoutStatus).split(",");
      rows = rows.filter((row) => allowed.includes(row.payoutStatus));
    }
    const totalCount = rows.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const start = Math.max(0, page - 1) * limit;
    return {
      earnings: clone(rows.slice(start, start + limit)),
      pagination: { currentPage: page, totalPages, totalCount, limit },
    };
  },

  async getPayoutRequests({ page = 1, limit = 25 } = {}) {
    await delay();
    const rows = clone(db.finance?.payoutRequests || []);
    const totalCount = rows.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const start = Math.max(0, page - 1) * limit;
    return {
      requests: rows.slice(start, start + limit),
      pagination: { currentPage: page, totalPages, totalCount, limit },
      summary: {},
    };
  },

  async createPayoutRequest(payload = {}) {
    await delay();
    const eligible = financeEarnings().filter((row) => row.payoutStatus === "ELIGIBLE");
    const fallbackAmount = eligible.reduce((total, row) => total + row.supplierPayout, 0);
    // Respect an explicit request (amount and/or selected bookings); the
    // dashboard's "request all eligible" button sends `{}` and still works.
    const amount = typeof payload?.amount === "number" ? payload.amount : fallbackAmount;
    const bookingCount = Array.isArray(payload?.bookingIds) ? payload.bookingIds.length : eligible.length;
    db.finance.payoutRequests = db.finance.payoutRequests || [];
    db.finance.payoutRequests.unshift({
      id: uid("pr"),
      requestNumber: `PR-2026-${String(db.finance.payoutRequests.length + 2).padStart(3, "0")}`,
      amount,
      currency: "USD",
      bookingCount,
      methodId: payload?.methodId ?? null,
      note: payload?.note ?? "",
      status: "IN_REVIEW",
      cycleLabel: "the current fortnight",
      reference: "",
      createdAt: new Date().toISOString(),
      completedAt: null,
      rejectedReason: "",
      autoGenerated: false,
      method: "BANK TRANSFER",
    });
    persist();
    return { ok: true };
  },

  async cancelPayoutRequest(id) {
    await delay();
    db.finance.payoutRequests = (db.finance.payoutRequests || []).filter(
      (request) => request.id !== id,
    );
    persist();
    return { ok: true };
  },

  async getPayoutSettings() {
    await delay();
    const plan = db.finance?.payoutSettings || {};
    const methods = db.finance?.payoutMethods || [];
    return {
      ...plan,
      autoManaged: true,
      defaultCycle: "TWICE_MONTHLY",
      scheduleLabel: cycleLabel(plan.cycle || "TWICE_MONTHLY"),
      nextRunAt: nextPayoutRun(),
      nextRunPeriodLabel: "the current fortnight",
      hasVerifiedPayoutMethod: methods.some((method) => method.verified),
      options: FINANCE_CYCLE_OPTIONS,
    };
  },

  async updatePayoutSettings(cycle) {
    await delay();
    db.finance.payoutSettings = { ...(db.finance.payoutSettings || {}), cycle, pendingCycle: null };
    persist();
    return this.getPayoutSettings();
  },

  async listPayoutMethods() {
    await delay();
    return clone(db.finance?.payoutMethods || []);
  },

  async createPayoutMethod(data) {
    await delay();
    db.finance.payoutMethods = db.finance.payoutMethods || [];
    db.finance.payoutMethods.unshift({
      ...data,
      id: uid("pm"),
      verified: true,
      status: "VERIFIED",
      createdAt: new Date().toISOString(),
    });
    persist();
    return clone(db.finance.payoutMethods);
  },

  async updatePayoutMethod(id, data) {
    await delay();
    db.finance.payoutMethods = (db.finance.payoutMethods || []).map((method) =>
      method.id === id ? { ...method, ...data } : method,
    );
    persist();
    return clone(db.finance.payoutMethods);
  },

  async deletePayoutMethod(id) {
    await delay();
    db.finance.payoutMethods = (db.finance.payoutMethods || []).filter(
      (method) => method.id !== id,
    );
    persist();
    return { ok: true };
  },

  async getFinanceCharges() {
    await delay();
    const charges = db.bookings
      .filter((booking) => booking.status === "Cancelled")
      .map((booking) => ({
        id: `chg-${booking.id}`,
        amount: Math.round(booking.amount * 0.1),
        currency: "USD",
        reason: "Cancellation fee",
        status: "OPEN",
        notes: booking.reason || "",
        createdAt: booking.from,
        settledAt: null,
        bookingId: booking.id,
        bookingNumber: bookingReference(booking),
        payoutRequestId: null,
        payoutRequestNumber: null,
      }));
    const openTotal = charges.reduce((total, charge) => total + charge.amount, 0);
    return {
      charges: clone(charges),
      openTotals: openTotal ? [{ currency: "USD", amount: openTotal }] : [],
    };
  },

  async getFinanceDisputes({ status, page = 1, limit = 25 } = {}) {
    await delay();
    let rows = db.finance?.disputes || [];
    if (status) rows = rows.filter((row) => status.split(",").includes(row.status));
    const totalCount = rows.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const start = Math.max(0, page - 1) * limit;
    return {
      disputes: clone(rows.slice(start, start + limit)),
      pagination: { currentPage: page, totalPages, totalCount, limit },
    };
  },

  async createRefundRequest(payload) {
    await delay();
    const booking = db.bookings.find((row) => row.id === payload.bookingId);
    db.finance.disputes = db.finance.disputes || [];
    db.finance.disputes.unshift({
      id: uid("dsp"),
      disputeNumber: `RF-2026-${String(db.finance.disputes.length + 2).padStart(3, "0")}`,
      reason: payload.reason,
      description: payload.description || "",
      status: "OPEN",
      resolution: "",
      refundAmount: booking?.amount || 0,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
      bookingId: payload.bookingId,
      bookingNumber: booking?.reference || payload.bookingId,
      propertyTitle:
        db.properties.find((property) => property.id === booking?.propertyId)?.name ||
        "Property",
      travelDate: booking?.from,
      grossAmount: booking?.amount || 0,
      currency: "USD",
    });
    persist();
    return { ok: true };
  },

  async withdrawRefundRequest(id) {
    await delay();
    db.finance.disputes = (db.finance.disputes || []).filter((row) => row.id !== id);
    persist();
    return { ok: true };
  },

  async getSupplierClaims(status) {
    await delay();
    const rows = db.finance?.claims || [];
    if (!status) return clone(rows);
    // The UI filters on comma-separated status sets ("OPEN,UNDER_REVIEW"), the
    // same way the API receives them. Ignoring the argument made every filter
    // look identical to "All".
    const wanted = String(status)
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (wanted.length === 0) return clone(rows);
    return clone(rows.filter((row) => wanted.includes(row.status)));
  },

  async approveClaim(id) {
    await delay();
    const claim = (db.finance?.claims || []).find((row) => row.id === id);
    if (!claim) throw new Error("Claim not found");
    claim.status = "SUPPLIER_APPROVED";
    persist();
    return clone(claim);
  },

  async declineClaim(id, note) {
    await delay();
    const claim = (db.finance?.claims || []).find((row) => row.id === id);
    if (!claim) throw new Error("Claim not found");
    claim.status = "SUPPLIER_DECLINED";
    claim.reviewNote = note || "";
    persist();
    return clone(claim);
  },

  // ── Analytics (the Experiences analytics page's three endpoints) ──────
  async getAnalyticsSummary() {
    await delay();
    const valid = nonCancelled();
    const reviews = db.reviews || [];
    const averageRating = reviews.length
      ? Math.round((reviews.reduce((total, review) => total + review.rating, 0) / reviews.length) * 10) /
        10
      : 0;
    const totalEarnings = valid.reduce((total, booking) => total + booking.amount, 0);
    return {
      properties: {
        active: db.properties.filter((property) => property.status === "Live").length,
        total: db.properties.length,
      },
      bookings: { total: valid.length },
      earnings: {
        totalEarnings,
        currency: "USD",
        mixedCurrencies: false,
        currencies: [{ currency: "USD", totalEarnings, bookings: valid.length }],
      },
      reviews: { averageRating, total: reviews.length },
    };
  },

  async getPropertyAnalytics() {
    await delay();
    return db.properties.map((property) => {
      const rows = db.bookings.filter(
        (booking) =>
          booking.propertyId === property.id &&
          booking.status !== "Cancelled" &&
          booking.status !== "No-show",
      );
      const revenue = rows.reduce((total, booking) => total + booking.amount, 0);
      return {
        propertyId: property.id,
        name: property.name,
        bookings: rows.length,
        revenue,
        currency: "USD",
        revenueByCurrency: { USD: revenue },
        photo: property.photos?.[0] || "",
      };
    });
  },

  async getMonthlyRevenue({ months = 12 } = {}) {
    await delay();
    const now = new Date();
    const buckets = [];
    for (let index = months - 1; index >= 0; index -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      const revenue = db.bookings
        .filter(
          (booking) =>
            booking.status !== "Cancelled" &&
            booking.status !== "No-show" &&
            String(booking.from).startsWith(key),
        )
        .reduce((total, booking) => total + booking.amount, 0);
      buckets.push({ month: key, revenue });
    }
    return buckets;
  },

  async getAnalytics({ period = "90 days" } = {}) {
    await delay();
    const valid = nonCancelled();
    const gross = valid.reduce((sum, b) => sum + b.amount, 0);
    const count = valid.length;
    return {
      period,
      totalBookings: count,
      grossBookingValue: gross,
      averageBookingValue: count ? Math.round(gross / count) : 0,
      currency: "USD",
      mixedCurrencies: false,
      currencies: [{ currency: "USD", grossBookingValue: gross, bookings: count }],
      liveProperties: db.properties.filter((p) => p.status === "Live").length,
      // Illustrative series — matches the prototype's chart while the real
      // reporting endpoint is built (it is labelled as such in the UI).
      revenueTrend: [
        { month: "May", value: 12 },
        { month: "Jun", value: 24 },
        { month: "Jul", value: 18 },
        { month: "Aug", value: 45 },
        { month: "Sep", value: 34 },
        { month: "Oct", value: 62 },
      ],
      bookingsByProperty: db.properties.map((p) => ({
        id: p.id,
        name: p.name,
        count: bookingCountFor(p.id),
      })),
      bestSelling: db.properties
        .map((p) => ({
          id: p.id,
          name: p.name,
          bookings: bookingCountFor(p.id),
          revenue: db.bookings
            .filter((b) => b.propertyId === p.id && b.status !== "Cancelled")
            .reduce((sum, b) => sum + b.amount, 0),
        }))
        .sort((a, b) => b.bookings - a.bookings),
    };
  },

  // ── Photos ────────────────────────────────────────────────────────────
  async addPhotos(propertyId, dataUrls = []) {
    await delay();
    const p = property(propertyId);
    p.photos = [...(p.photos || []), ...dataUrls];
    persist();
    return clone(p.photos);
  },

  async removePhoto(propertyId, index) {
    await delay();
    const p = property(propertyId);
    p.photos.splice(index, 1);
    persist();
    return clone(p.photos);
  },
};
