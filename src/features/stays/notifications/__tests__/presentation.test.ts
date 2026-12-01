import { describe, expect, it } from "vitest";
import { getStaysNotificationRoute, mapStaysNotification } from "../presentation";

describe("Stays notification routes", () => {
  it("opens the exact booking", () => {
    expect(getStaysNotificationRoute("BOOKING_CONFIRMED", { bookingId: "TG-S-1" })).toEqual({
      path: "/stays/bookings?bookingId=TG-S-1",
      label: "View Booking",
    });
  });

  it("opens the exact review", () => {
    expect(getStaysNotificationRoute("REVIEW_RECEIVED", { reviewId: "v1" })).toEqual({
      path: "/stays/reviews?reviewId=v1",
      label: "View Review",
    });
  });

  it("opens the exact payout request and payout", () => {
    expect(getStaysNotificationRoute("PAYOUT_REQUEST_APPROVED", { payoutRequestId: "pr-1" })).toEqual({
      path: "/stays/finance?tab=payouts&payoutRequestId=pr-1",
      label: "View Payout Request",
    });
    expect(getStaysNotificationRoute("PAYOUT_PROCESSED", { payoutId: "payout-1" })).toEqual({
      path: "/stays/finance?tab=payouts&payoutId=payout-1",
      label: "View Payout",
    });
  });

  it("prefers the dispute/refund item over a linked booking", () => {
    expect(getStaysNotificationRoute("DISPUTE_OPENED", { disputeId: "dsp-1", bookingId: "TG-S-1" })).toEqual({
      path: "/stays/finance?tab=refunds&disputeId=dsp-1",
      label: "View Refund",
    });
    expect(getStaysNotificationRoute("REFUND_CLAIM", { claimId: "clm-1" })).toEqual({
      path: "/stays/finance?tab=claims&claimId=clm-1",
      label: "View Refund Request",
    });
  });

  it("opens customer messages but not admin/support threads", () => {
    expect(
      getStaysNotificationRoute("NEW_MESSAGE", {
        conversationId: "conv-1",
        conversationType: "SUPPLIER_CUSTOMER",
      }),
    ).toEqual({ path: "/stays/customers?conversation=conv-1", label: "View Message" });

    expect(getStaysNotificationRoute("NEW_MESSAGE", { conversationId: "admin-1" })).toEqual({
      path: "/stays/notifications",
      label: "View Notifications",
    });
  });

  it("opens verification at the document and team at the team tab", () => {
    expect(getStaysNotificationRoute("DOCUMENT_REJECTED", { documentId: "vd-3" })).toEqual({
      path: "/stays/verification?documentId=vd-3",
      label: "View Verification",
    });
    expect(getStaysNotificationRoute("TEAM_INVITE_ACCEPTED", {})).toEqual({
      path: "/stays/settings?tab=team",
      label: "View Team",
    });
  });

  it("maps the backend type and action onto the notification", () => {
    const mapped = mapStaysNotification({
      id: "n1",
      type: "REVIEW_RECEIVED",
      title: "New review",
      message: "A guest reviewed you",
      createdAt: "2026-12-01T10:00:00.000Z",
      read: false,
      data: { reviewId: "v1" },
    });
    expect(mapped.type).toBe("review");
    expect(mapped.action).toBe("/stays/reviews?reviewId=v1");
    expect(mapped.actionLabel).toBe("View Review");
  });
});
