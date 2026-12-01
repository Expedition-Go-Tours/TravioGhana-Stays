import { describe, expect, it } from "vitest";
import type { BookingListItem, Conversation } from "@/types/stays";
import {
  bookingScopeForCustomer,
  bookingsForCustomer,
  customerFromConversation,
} from "../customerIdentity";

const booking = (overrides: Partial<BookingListItem>): BookingListItem => ({
  id: "TG-S-1",
  guest: "Guest",
  propertyId: "p1",
  propertyName: "Akwaaba Coast Hotel",
  room: "Deluxe King Room",
  from: "2026-10-04",
  to: "2026-10-08",
  amount: 100,
  status: "Confirmed",
  guests: 2,
  ...overrides,
});

const conversation = (participants: Conversation["participants"]): Conversation => ({
  id: "conv-1",
  type: "SUPPLIER_CUSTOMER",
  updatedAt: "2026-10-01T09:00:00.000Z",
  unreadCount: 0,
  participants,
  messages: [],
});

const supplier = {
  userId: "stays-supplier",
  user: { id: "stays-supplier", name: "Akwaaba Coast Hotel", roles: ["supplier"] },
  lastReadAt: null,
};

const sarah = {
  userId: "guest-1",
  user: {
    id: "guest-1",
    name: "Sarah Johnson",
    email: "sarah@example.com",
    phone: "+233 24 000 0001",
    roles: ["customer"],
  },
  lastReadAt: null,
};

describe("customerFromConversation", () => {
  it("picks the customer even when the supplier id differs from the signed-in user", () => {
    const customer = customerFromConversation(conversation([supplier, sarah]), "user-ama");
    expect(customer?.name).toBe("Sarah Johnson");
  });

  it("falls back to the other participant when roles are missing", () => {
    const other = {
      userId: "guest-2",
      user: { id: "guest-2", name: "Kwame Agyeman" },
      lastReadAt: null,
    };
    const customer = customerFromConversation(conversation([supplier, other]), "user-ama");
    expect(customer?.name).toBe("Kwame Agyeman");
  });
});

describe("bookingScopeForCustomer", () => {
  it("builds the query scope from the customer identity", () => {
    expect(bookingScopeForCustomer(sarah.user)).toEqual({
      customerId: "guest-1",
      guestEmail: "sarah@example.com",
      guestPhone: "+233 24 000 0001",
      guestName: "Sarah Johnson",
    });
  });

  it("returns an empty scope without a customer", () => {
    expect(bookingScopeForCustomer(null)).toEqual({});
  });
});

describe("bookingsForCustomer", () => {
  const rows = [
    booking({ id: "account", guest: "Sarah Johnson", customerId: "guest-1" }),
    booking({ id: "email", guest: "Sarah Johnson", guestEmail: "SARAH@example.com" }),
    booking({ id: "phone", guest: "Sarah Johnson", guestPhone: "+233 24 000 0001" }),
    booking({ id: "legacy", guest: "Sarah Johnson" }),
    booking({ id: "other-sarah", guest: "Sarah Johnson", guestEmail: "other@example.com" }),
    booking({ id: "someone-else", guest: "Kwame Agyeman", guestEmail: "kwame@example.com" }),
  ];

  it("matches customer id, email and phone, and includes legacy name-only rows", () => {
    const result = bookingsForCustomer(rows, sarah.user);
    expect(result.map((row) => row.id)).toEqual(["account", "email", "phone", "legacy"]);
  });

  it("falls back to name when the customer has no contact details", () => {
    const result = bookingsForCustomer(rows, { name: "sarah johnson" });
    expect(result.map((row) => row.id)).toEqual([
      "account",
      "email",
      "phone",
      "legacy",
      "other-sarah",
    ]);
  });

  it("returns nothing without a customer", () => {
    expect(bookingsForCustomer(rows, null)).toEqual([]);
  });
});
