#!/usr/bin/env node
/**
 * One-time importer for the four seeded Stays demo reservations.
 *
 * It talks to the production API with a supplier access token, maps the demo
 * properties/rooms by name, creates the bookings, applies their statuses and
 * verifies whether notifications were generated.
 *
 * Usage (from the repo root):
 *
 *   STAYS_AUTH_TOKEN="<auth_token from localStorage>" DRY_RUN=1 \
 *     node scripts/seed-stays-demo-reservations.mjs
 *
 *   STAYS_AUTH_TOKEN="<auth_token from localStorage>" LIVE=1 \
 *     node scripts/seed-stays-demo-reservations.mjs
 *
 * DRY_RUN defaults to on; nothing is written unless LIVE=1 is set.
 *
 * To get the token: sign in at https://stays.travioghana.com, open DevTools →
 * Application → Local Storage → https://stays.travioghana.com and copy the
 * `auth_token` value. Treat it as a password and clear it after the import.
 */
const API_BASE = (process.env.STAYS_API_BASE || "https://api.travioghana.com/api").replace(/\/+$/, "");
const TOKEN = process.env.STAYS_AUTH_TOKEN || process.env.AUTH_TOKEN || "";
const LIVE = process.env.LIVE === "1";
const S = "/travioghana/supplier/stays";

if (!TOKEN) {
  console.error("Missing STAYS_AUTH_TOKEN. Sign in to production and copy localStorage.auth_token.");
  process.exit(1);
}

function isoDate(offsetDays) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

const DEMO_RESERVATIONS = [
  {
    key: "ama-serwaa",
    guest: "Ama Serwaa",
    guestEmail: "ama.serwaa@example.com",
    guestPhone: "+233 24 555 0101",
    propertyName: "Akwaaba Coast Hotel",
    roomName: "Deluxe King Room",
    checkIn: isoDate(12),
    checkOut: isoDate(15),
    guests: 2,
    status: "New",
    specialRequests: "High floor, late arrival. [STAYS-DEMO-IMPORT]",
  },
  {
    key: "kofi-boateng",
    guest: "Kofi Boateng",
    guestEmail: "kofi.boateng@example.com",
    propertyName: "Kumasi Gardens Lodge",
    roomName: "Garden View Room",
    checkIn: isoDate(19),
    checkOut: isoDate(21),
    guests: 1,
    status: "Confirmed",
    specialRequests: "[STAYS-DEMO-IMPORT]",
  },
  {
    key: "adjoa-nyarko",
    guest: "Adjoa Nyarko",
    guestPhone: "+233 20 777 0303",
    propertyName: "Cape Coast Heritage Inn",
    roomName: "Garden View Room",
    checkIn: isoDate(-2),
    checkOut: isoDate(3),
    guests: 2,
    status: "Checked in",
    specialRequests: "[STAYS-DEMO-IMPORT]",
  },
  {
    key: "efua-owusu",
    guest: "Efua Owusu",
    guestEmail: "efua.owusu@example.com",
    propertyName: "Cape Coast Heritage Inn",
    roomName: "Garden View Room",
    checkIn: isoDate(-12),
    checkOut: isoDate(-9),
    guests: 2,
    status: "Completed",
    specialRequests: "Anniversary stay. [STAYS-DEMO-IMPORT]",
  },
];

async function request(path, { method = "GET", body } = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.message || payload?.error || response.statusText;
    throw new Error(`${method} ${path} failed (${response.status}): ${message}`);
  }
  return payload;
}

const normalize = (value) => String(value || "").trim().toLowerCase();

/**
 * The API only accepts the same transitions the dashboard offers, so a demo
 * row that starts as New has to walk through Confirmed before it can be
 * checked in or completed.
 */
const STATUS_TRANSITIONS = {
  New: ["Confirmed", "Cancelled"],
  Confirmed: ["Checked in", "Cancelled", "No-show"],
  "Checked in": ["Completed"],
  Completed: [],
  Cancelled: [],
  "No-show": [],
};

function statusPath(from, to) {
  if (from === to) return [];
  const queue = [[from]];
  const seen = new Set([from]);
  while (queue.length) {
    const path = queue.shift();
    const current = path[path.length - 1];
    for (const next of STATUS_TRANSITIONS[current] || []) {
      if (seen.has(next)) continue;
      const candidate = [...path, next];
      if (next === to) return candidate;
      seen.add(next);
      queue.push(candidate);
    }
  }
  return null;
}

async function applyStatus(bookingId, from, to) {
  const path = statusPath(from, to);
  if (!path) throw new Error(`Cannot move a booking from ${from} to ${to}`);
  for (const status of path) {
    await request(`${S}/bookings/${bookingId}/status`, {
      method: "PATCH",
      body: { status },
    });
  }
  return path;
}

async function main() {
  const propertiesPayload = await request(`${S}/properties`);
  const properties = propertiesPayload?.data?.properties || [];
  const bookingsPayload = await request(`${S}/bookings`);
  const bookings = bookingsPayload?.data?.bookings || [];

  const mappings = DEMO_RESERVATIONS.map((reservation) => {
    const property = properties.find((row) => normalize(row.name) === normalize(reservation.propertyName));
    const room = property?.rooms?.find((row) => normalize(row.name) === normalize(reservation.roomName));
    return { reservation, property, room };
  });

  const missing = mappings.filter(({ property, room }) => !property || !room);
  if (missing.length) {
    console.error("Cannot import: these demo properties/rooms do not exist in production.");
    for (const { reservation, property, room } of missing) {
      console.error(
        `- ${reservation.guest}: ${reservation.propertyName} / ${reservation.roomName}` +
          ` (property=${property ? "found" : "missing"}, room=${room ? "found" : "missing"})`,
      );
    }
    console.error("Create/rename the properties and rooms first, or update the names in this script.");
    process.exit(1);
  }

  console.log(`Mode: ${LIVE ? "LIVE WRITE" : "dry run"} · ${DEMO_RESERVATIONS.length} reservations`);
  const created = [];

  for (const { reservation, property, room } of mappings) {
    const existing = bookings.find(
      (row) =>
        normalize(row.guest) === normalize(reservation.guest) &&
        row.propertyId === property.id &&
        (String(row.specialRequests || row.note || "").includes("STAYS-DEMO-IMPORT") ||
          normalize(row.room) === normalize(reservation.roomName)),
    );
    if (existing) {
      const currentStatus = existing.status || "New";
      const path = statusPath(currentStatus, reservation.status);
      if (!path) {
        throw new Error(
          `Existing booking ${existing.id} for ${reservation.guest} is ${currentStatus}; cannot move it to ${reservation.status}`,
        );
      }
      if (!LIVE) {
        console.log(
          path.length
            ? `PLAN  ${reservation.guest}: already imported as ${existing.id}, status ${currentStatus} → ${path.join(" → ")}`
            : `SKIP  ${reservation.guest}: already imported as ${existing.id}`,
        );
      } else if (path.length) {
        await applyStatus(existing.id, currentStatus, reservation.status);
        console.log(
          `STATUS ${reservation.guest}: ${currentStatus} → ${path.join(" → ")} (${existing.id})`,
        );
      } else {
        console.log(`SKIP  ${reservation.guest}: already imported as ${existing.id}`);
      }
      created.push({ reservation, booking: existing, skipped: true });
      continue;
    }

    const payload = {
      propertyId: property.id,
      roomId: room.id,
      guestName: reservation.guest,
      guestEmail: reservation.guestEmail,
      guestPhone: reservation.guestPhone,
      checkIn: reservation.checkIn,
      checkOut: reservation.checkOut,
      guests: reservation.guests,
      specialRequests: reservation.specialRequests,
    };

    if (!LIVE) {
      const path = statusPath("New", reservation.status);
      if (!path) throw new Error(`Cannot move a new booking to ${reservation.status}`);
      console.log(
        `PLAN  ${reservation.guest}: ${property.name} / ${room.name} ${reservation.checkIn} → ${reservation.checkOut} · ${reservation.guests} guest(s) · ${reservation.status}${path.length ? ` (New → ${path.join(" → ")})` : ""}`,
      );
      continue;
    }

    const createPayload = await request(`${S}/bookings`, { method: "POST", body: payload });
    const booking = createPayload?.data?.booking;
    if (!booking?.id) throw new Error(`No booking returned for ${reservation.guest}`);

    await applyStatus(booking.id, "New", reservation.status);

    console.log(`CREATE ${reservation.guest}: ${booking.id} / ${booking.reference || booking.bookingNumber || "no reference"}`);
    created.push({ reservation, booking, skipped: false });
  }

  if (!LIVE) {
    console.log("Dry run complete. Re-run with LIVE=1 to create the bookings.");
    return;
  }

  const notificationsPayload = await request(`${S}/notifications?domain=stays&limit=50`);
  const notifications = notificationsPayload?.data?.notifications || [];
  for (const { reservation, booking } of created) {
    const matches = notifications.filter((row) => row?.data?.bookingId === booking.id);
    console.log(
      `${matches.length ? "NOTIFIED" : "NO NOTIFICATION"} ${reservation.guest}: ${matches.length} event(s)`,
    );
  }

  const createdCount = created.filter((row) => !row.skipped).length;
  console.log(`Done: ${createdCount} created, ${created.length - createdCount} already present.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
