import { describe, expect, it } from "vitest";
import {
  bookingReference,
  formatReservationReference,
  nextReservationReference,
  reservationSequence,
} from "../reservationReference";

describe("reservation references", () => {
  it("formats TRS-prefixed references with a padded sequence", () => {
    expect(formatReservationReference(482913, 12)).toBe("TRS-482913-012");
    expect(formatReservationReference("482913", 7)).toBe("TRS-482913-007");
    expect(formatReservationReference(1, 1000)).toBe("TRS-000001-1000");
  });

  it("reads the sequence back", () => {
    expect(reservationSequence("TRS-482913-012")).toBe(12);
    expect(reservationSequence("TRS-482913-1000")).toBe(1000);
    expect(reservationSequence("TG-S-20493")).toBeNull();
    expect(reservationSequence(null)).toBeNull();
  });

  it("continues after the highest existing sequence", () => {
    const reference = nextReservationReference([
      { reference: "TRS-111111-009" },
      { reference: "TRS-222222-003" },
    ]);
    expect(reference).toMatch(/^TRS-\d{6}-010$/);
  });

  it("falls back to the internal id for legacy rows", () => {
    expect(bookingReference({ id: "TG-S-20493" })).toBe("TG-S-20493");
    expect(bookingReference({ id: "TG-S-20493", reference: "TRS-582104-001" })).toBe("TRS-582104-001");
  });
});
