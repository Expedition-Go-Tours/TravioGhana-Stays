import type { PropertyListItem } from "@/types/stays";

/** The create-booking form, as typed (every field a string). */
export type CreateBookingForm = {
  propertyId: string;
  roomId: string;
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  checkIn: string;
  checkOut: string;
  guests: string;
  children: string;
  childAges: string;
  specialRequests: string;
};

export type CreateBookingErrors = Partial<Record<keyof CreateBookingForm, string>>;

export const EMPTY_BOOKING_FORM: CreateBookingForm = {
  propertyId: "",
  roomId: "",
  guestName: "",
  guestEmail: "",
  guestPhone: "",
  checkIn: "",
  checkOut: "",
  guests: "1",
  children: "0",
  childAges: "",
  specialRequests: "",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Field-level checks; the API repeats them, this only saves a round trip. */
export function validateBookingForm(form: CreateBookingForm, properties: PropertyListItem[]): CreateBookingErrors {
  const errors: CreateBookingErrors = {};
  const property = properties.find((item) => item.id === form.propertyId);
  const room = property?.rooms.find((item) => item.id === form.roomId);

  if (!property) errors.propertyId = "Choose a property.";
  else if (!room) errors.roomId = "Choose a room.";
  if (!form.guestName.trim()) errors.guestName = "Add the guest's name.";
  if (form.guestEmail.trim() && !EMAIL.test(form.guestEmail.trim())) errors.guestEmail = "Enter a valid email address.";
  if (!form.checkIn) errors.checkIn = "Choose the check-in date.";
  if (!form.checkOut) errors.checkOut = "Choose the check-out date.";
  else if (form.checkIn && form.checkOut <= form.checkIn) errors.checkOut = "Check-out must be after check-in.";

  const guests = Number(form.guests);
  const children = Number(form.children);
  const capacity = room ? (Number(room.adults) || 0) + (Number(room.children) || 0) : 0;
  if (!Number.isInteger(guests) || guests < 1) errors.guests = "At least 1 guest.";
  else if (capacity > 0 && guests > capacity) errors.guests = `This room sleeps up to ${capacity}.`;
  if (!Number.isInteger(children) || children < 0) errors.children = "Children cannot be negative.";
  else if (Number.isInteger(guests) && children > guests) errors.children = "Children cannot exceed total guests.";
  else if (children > 0) {
    const ages = form.childAges
      .split(/[,\s]+/)
      .map((value) => value.trim())
      .filter(Boolean);
    if (ages.length !== children) errors.childAges = "Add an age for each child.";
    else if (ages.some((value) => !Number.isInteger(Number(value)) || Number(value) < 0 || Number(value) > 17)) {
      errors.childAges = "Child ages must be between 0 and 17.";
    }
  }

  return errors;
}
