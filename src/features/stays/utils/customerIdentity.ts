import type { BookingListItem, ChatUser, Conversation } from "@/types/stays";

type Participant = Conversation["participants"][number];

/**
 * The customer in a Stays conversation. Role wins over ids: a signed-in
 * supplier's auth id does not necessarily match the participant row stored
 * with the conversation, which previously made the list and profile show the
 * supplier as the customer.
 */
export function customerParticipant(
  conversation: Pick<Conversation, "participants"> | null | undefined,
  currentUserId?: string | null,
): Participant | null {
  const participants = conversation?.participants ?? [];
  const customers = participants.filter((participant) =>
    participant.user?.roles?.includes("customer"),
  );
  const nonSuppliers = participants.filter(
    (participant) => !participant.user?.roles?.includes("supplier"),
  );

  return (
    customers.find((participant) => !currentUserId || participant.userId !== currentUserId) ??
    customers[0] ??
    nonSuppliers.find((participant) => !currentUserId || participant.userId !== currentUserId) ??
    nonSuppliers[0] ??
    participants.find((participant) => !currentUserId || participant.userId !== currentUserId) ??
    participants[0] ??
    null
  );
}

export function customerFromConversation(
  conversation: Pick<Conversation, "participants"> | null | undefined,
  currentUserId?: string | null,
): ChatUser | null {
  return customerParticipant(conversation, currentUserId)?.user ?? null;
}

export type CustomerBookingScope = {
  customerId?: string;
  guestEmail?: string;
  guestPhone?: string;
  guestName?: string;
};

/** The server-side scope for one customer's reservation list. */
export function bookingScopeForCustomer(
  customer: (Pick<ChatUser, "name" | "email" | "phone"> & { id?: string }) | null | undefined,
): CustomerBookingScope {
  if (!customer) return {};
  return {
    customerId: customer.id?.trim() || undefined,
    guestEmail: customer.email?.trim() || undefined,
    guestPhone: customer.phone?.trim() || undefined,
    guestName: customer.name?.trim() || undefined,
  };
}

function normalizeName(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function normalizeEmail(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function normalizePhone(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

/**
 * Reservations belonging to one customer, strongest identity first:
 * email, then phone, then a name fallback for older bookings that carry no
 * contact details. A name match is not used when the same name has a
 * different email on file.
 */
export function bookingsForCustomer(
  bookings: BookingListItem[],
  customer: (Pick<ChatUser, "name" | "email" | "phone"> & { id?: string }) | null | undefined,
): BookingListItem[] {
  if (!customer) return [];

  const customerId = String(customer.id ?? "").trim();
  const email = normalizeEmail(customer.email);
  const phone = normalizePhone(customer.phone);
  const name = normalizeName(customer.name);

  const byContact = bookings.filter(
    (booking) =>
      (customerId && booking.customerId === customerId) ||
      (email && normalizeEmail(booking.guestEmail) === email) ||
      (phone && normalizePhone(booking.guestPhone) === phone),
  );

  const legacyByName = bookings.filter(
    (booking) =>
      name &&
      !booking.guestEmail &&
      !booking.guestPhone &&
      normalizeName(booking.guest) === name,
  );

  if (byContact.length) {
    const seen = new Set(byContact.map((booking) => booking.id));
    return [...byContact, ...legacyByName.filter((booking) => !seen.has(booking.id))];
  }

  return bookings.filter((booking) => name && normalizeName(booking.guest) === name);
}
