/**
 * Bookings: status tabs with counts, search / filters / sort kept in the URL,
 * a booking panel opened from a row or a `?bookingId=` link, status changes
 * (cancelling asks first), creating a booking, pagination, and the error
 * state — all against the mock dataset.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { differenceInCalendarMonths, format, parse, parseISO } from "date-fns";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const role = vi.hoisted(() => ({ canChat: true }));
vi.mock("@/hooks/useTeamRole", () => ({
  useTeamRole: () => ({ hasPermission: () => role.canChat }),
}));

vi.mock("../../api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api")>();
  return {
    ...actual,
    listStaysBookings: vi.fn(actual.listStaysBookings),
    updateBookingStatus: vi.fn(actual.updateBookingStatus),
  };
});

import StaysBookingsPage from "../StaysBookingsPage";
import { STAYS_MOCK_STORAGE_KEY, staysMock } from "../../mock/store";
import { listStaysBookings, updateBookingStatus } from "../../api";

const listBookings = vi.mocked(listStaysBookings);
const updateStatus = vi.mocked(updateBookingStatus);

/** Push extra reservations into the persisted mock db, then reload it. */
function seedExtraBookings(count: number) {
  const stored = JSON.parse(localStorage.getItem(STAYS_MOCK_STORAGE_KEY) as string);
  for (let index = 0; index < count; index += 1) {
    stored.db.bookings.push({
      id: `TG-S-9${String(index).padStart(4, "0")}`,
      guest: `Guest ${index + 1}`,
      propertyId: "p1",
      room: "Deluxe King Room",
      from: "2026-11-01",
      to: "2026-11-03",
      amount: 1000,
      status: "Confirmed",
      guests: 2,
    });
  }
  localStorage.setItem(STAYS_MOCK_STORAGE_KEY, JSON.stringify(stored));
  staysMock.reload();
}

function Location() {
  const location = useLocation();
  return <span data-testid="location">{location.search}</span>;
}

function renderPage(initial = "/stays/bookings") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initial]}>
        <Routes>
          <Route
            path="/stays/bookings"
            element={
              <>
                <StaysBookingsPage />
                <Location />
              </>
            }
          />
          <Route path="/stays/customers" element={<Location />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const search = () => new URLSearchParams(screen.getByTestId("location").textContent ?? "");
/** Phone layout in jsdom (matchMedia → false): each booking is a list item. */
const rows = () => within(screen.getByRole("list", { name: "Reservations" })).getAllByRole("listitem");
const row = (id: string, guest: string) => screen.getByRole("listitem", { name: `Open reservation ${id} for ${guest}` });
const tab = (name: RegExp) => screen.getByRole("tab", { name });
const details = (guest: string) => screen.getByRole("region", { name: `Reservation details for ${guest}` });

/** Open a DatePicker inside `scope` and click the target day. */
async function pickDate(
  user: ReturnType<typeof userEvent.setup>,
  scope: HTMLElement,
  label: string | RegExp,
  iso: string,
) {
  await user.click(within(scope).getByLabelText(label));
  const calendar = await screen.findByRole("dialog", { name: "Choose date" });
  const target = parseISO(iso);
  const caption = within(calendar).getByRole("status").textContent ?? "";
  const shownMonth = parse(caption, "LLLL yyyy", new Date());
  const months = differenceInCalendarMonths(target, shownMonth);
  const nav = months > 0 ? "Go to the Next Month" : "Go to the Previous Month";
  for (let step = 0; step < Math.abs(months); step += 1) {
    await user.click(within(calendar).getByRole("button", { name: nav }));
  }
  // A target that is today is announced as "Today, <date>".
  await user.click(within(calendar).getByRole("button", { name: new RegExp(format(target, "PPPP")) }));
}

beforeEach(() => {
  staysMock.reset();
  vi.clearAllMocks();
  role.canChat = true;
});

describe("StaysBookingsPage", () => {
  it("shows every booking with tab counts and the booked value", async () => {
    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: "Reservations" })).toBeTruthy();
    await waitFor(() => expect(rows()).toHaveLength(15));
    expect(tab(/^All\s*15$/)).toHaveAttribute("aria-selected", "true");
    expect(tab(/^New\s*3$/)).toBeTruthy();
    expect(tab(/^Confirmed\s*5$/)).toBeTruthy();
    expect(tab(/^Checked in\s*1$/)).toBeTruthy();
    expect(tab(/^Checked-out\s*1$/)).toBeTruthy();
    // Four cancellations plus one no-show.
    expect(tab(/^Cancelled\s*5$/)).toBeTruthy();

    // Booked value excludes cancellations and no-shows.
    const summary = screen.getByText(/total$/).closest("p") as HTMLElement;
    expect(summary.textContent).toBe("15 reservations · $16,180.00 total");
    expect(screen.queryByRole("dialog")).toBeNull();

    // The card carries the location, room count and payment breakdown too.
    await waitFor(() => expect(row("TRS-739182-002", "Kwame Agyeman").textContent).toContain("Accra, Greater Accra"));
    const kwame = row("TRS-739182-002", "Kwame Agyeman");
    expect(kwame.textContent).toContain("1 × Deluxe King Room");
    expect(kwame.textContent).toContain("Commission $255.00");
    expect(kwame.textContent).toContain("You receive $1,445.00");
  });

  it("shows the six reservation summary cards", async () => {
    renderPage();
    await waitFor(() => expect(rows()).toHaveLength(15));

    const summary = screen.getByRole("region", { name: "Reservation summary" });
    const card = (name: string) => within(summary).getByRole("article", { name });
    expect(card("Total reservations").textContent).toContain("15");
    expect(card("Pending").textContent).toContain("3");
    expect(card("Confirmed").textContent).toContain("5");
    expect(card("Completed").textContent).toContain("1");
    expect(card("Cancellations").textContent).toContain("5");
    expect(card("Revenue").textContent).toContain("$16,180.00");
  });

  it("keeps spaces in the search box and searches across words", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(rows()).toHaveLength(15));

    const input = screen.getByRole("searchbox", { name: "Search reservations" });
    await user.type(input, "Sarah Johnson");
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0].textContent).toContain("Sarah Johnson");
    expect(input).toHaveValue("Sarah Johnson");
    expect(search().get("q")).toBe("Sarah Johnson");

    await user.clear(input);
    await user.type(input, "kwame accra");
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0].textContent).toContain("Kwame Agyeman");
    expect(input).toHaveValue("kwame accra");
  });

  it("filters by tab and by search, and keeps both in the URL", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(rows()).toHaveLength(15));

    await user.click(tab(/^New/));
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(rows().map((row) => row.textContent).join(" ")).toContain("Kwame Agyeman");
    expect(rows().map((row) => row.textContent).join(" ")).toContain("Esi Danso");
    expect(rows().map((row) => row.textContent).join(" ")).toContain("Ama Serwaa");
    expect(search().get("tab")).toBe("new");

    await user.click(tab(/^All/));
    await user.type(screen.getByRole("searchbox", { name: "Search reservations" }), "TRS-104857-003");
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0].textContent).toContain("Rebecca Smith");
    expect(search().get("q")).toBe("TRS-104857-003");
    expect(search().get("tab")).toBeNull();
  });

  it("restores tab and search from a shared link", async () => {
    renderPage("/stays/bookings?tab=cancelled&q=carter");
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0].textContent).toContain("Emily Carter");
    expect(tab(/^Cancelled/)).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("searchbox", { name: "Search reservations" })).toHaveValue("carter");
  });

  it("sorts by amount", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(rows()).toHaveLength(15));

    await user.click(screen.getByRole("combobox", { name: "Sort reservations" }));
    await user.click(await screen.findByRole("option", { name: "Amount, highest first" }));
    await waitFor(() => expect(rows()[0].textContent).toContain("Sarah Johnson"));
    expect(rows()[14].textContent).toContain("Nana Yaw Owusu");
    expect(search().get("sort")).toBe("amount-desc");
  });

  it("filters by check-in date from the filters sheet, with a live count and removable chips", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(rows()).toHaveLength(15));

    await user.click(screen.getByRole("button", { name: "Filters" }));
    const sheet = screen.getByRole("dialog", { name: "Filter reservations" });
    // Only Sarah (Oct 4), Kwame (Oct 10) and Rebecca (Oct 15) have fixed seed
    // dates; the others are relative to today, so the ranges avoid them.
    await pickDate(user, sheet, "From", "2026-10-04");
    await pickDate(user, sheet, "To", "2026-10-10");
    await user.click(within(sheet).getByRole("button", { name: /^Show \d+ reservations?$/ }));

    await waitFor(() => expect(rows().length).toBeGreaterThanOrEqual(2));
    const filteredText = rows().map((item) => item.textContent).join(" ");
    expect(filteredText).toContain("Kwame Agyeman");
    expect(filteredText).toContain("Sarah Johnson");
    expect(search().get("from")).toBe("2026-10-04");
    expect(screen.getByRole("button", { name: "Filters, 2 active" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Remove filter: Check-in until Sat, Oct 10, 2026" }));
    await waitFor(() => expect(screen.getByRole("listitem", { name: /Rebecca Smith/ })).toBeTruthy());
    expect(search().get("to")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Clear all" }));
    await waitFor(() => expect(rows()).toHaveLength(15));
  });

  it("reopens the filter sheet with the applied values", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(rows()).toHaveLength(15));

    await user.click(screen.getByRole("button", { name: "Filters" }));
    const sheet = screen.getByRole("dialog", { name: "Filter reservations" });
    await user.click(within(sheet).getByLabelText("Property"));
    await user.click(await screen.findByRole("option", { name: "Kumasi Gardens Lodge" }));
    await user.click(within(sheet).getByRole("button", { name: "Show 2 reservations" }));
    await waitFor(() => expect(rows()).toHaveLength(2));

    await user.click(screen.getByRole("button", { name: /^Filters/ }));
    expect(screen.getByRole("dialog", { name: "Filter reservations" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Property" })).toHaveTextContent("Kumasi Gardens Lodge");
  });

  it("says when nothing matches and offers to clear the filters", async () => {
    const user = userEvent.setup();
    renderPage("/stays/bookings?q=nobody-by-this-name");
    expect(await screen.findByText("No reservations match")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(rows()).toHaveLength(15));
  });

  it("opens a booking from its row and confirms it", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(rows()).toHaveLength(15));

    await user.click(row("TRS-739182-002", "Kwame Agyeman"));
    const panel = details("Kwame Agyeman");
    expect(search().get("bookingId")).toBe("TG-S-20494");
    expect(within(panel).getByText("Sat, Oct 10, 2026")).toBeTruthy();
    expect(within(panel).getByText("$1,700.00")).toBeTruthy();

    await user.click(within(panel).getByRole("button", { name: "Confirm reservation" }));
    expect(await within(panel).findByRole("button", { name: "Check in guest" })).toBeTruthy();
    expect(toast.success).toHaveBeenCalledWith("Reservation confirmed");
    const stored = (await staysMock.listBookings()).find((booking) => booking.id === "TG-S-20494");
    expect(stored?.status).toBe("Confirmed");
  });

  it("opens the existing Customers thread from the reservation sheet", async () => {
    const user = userEvent.setup();
    renderPage("/stays/bookings?bookingId=TG-S-20493");
    const panel = await screen.findByRole("region", { name: "Reservation details for Sarah Johnson" });

    await user.click(within(panel).getByRole("button", { name: "Message the customer" }));

    await waitFor(() => expect(search().get("conversation")).toBe("conv-1"));
  });

  it("creates a Customers thread when the customer has none yet", async () => {
    const user = userEvent.setup();
    renderPage("/stays/bookings?bookingId=TG-S-20601");
    const panel = await screen.findByRole("region", { name: "Reservation details for Ama Serwaa" });

    await user.click(within(panel).getByRole("button", { name: "Message the customer" }));

    await waitFor(() => expect(search().get("conversation")).toMatch(/^conv-/));
    const conversations = await staysMock.listConversations();
    expect(
      conversations.some(
        (conversation) =>
          conversation.id === search().get("conversation") &&
          conversation.participants.some((participant) => participant.user.name === "Ama Serwaa"),
      ),
    ).toBe(true);
  });

  it("hides messaging for unlinked guests and members without chat permission", async () => {
    renderPage("/stays/bookings?bookingId=TG-S-20602");
    const unlinked = await screen.findByRole("region", { name: "Reservation details for Kofi Boateng" });
    expect(within(unlinked).queryByRole("button", { name: "Message the customer" })).toBeNull();

    const { unmount } = renderPage("/stays/bookings?bookingId=TG-S-20493");
    const linked = await screen.findByRole("region", { name: "Reservation details for Sarah Johnson" });
    expect(within(linked).getByRole("button", { name: "Message the customer" })).toBeTruthy();
    unmount();

    role.canChat = false;
    renderPage("/stays/bookings?bookingId=TG-S-20493");
    const forbidden = await screen.findByRole("region", { name: "Reservation details for Sarah Johnson" });
    expect(within(forbidden).queryByRole("button", { name: "Message the customer" })).toBeNull();
  });

  it("reveals the whole reservation from the card caret", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(rows()).toHaveLength(15));

    const caret = screen.getByRole("button", { name: "Show details for Kwame Agyeman" });
    expect(caret).toHaveAttribute("aria-expanded", "false");
    await user.click(caret);

    const panel = await screen.findByRole("region", { name: "Reservation details for Kwame Agyeman" });
    expect(caret).toHaveAttribute("aria-expanded", "true");
    expect(within(panel).getByText("Reservation number")).toBeTruthy();
    expect(within(panel).getByText("TRS-739182-002")).toBeTruthy();
    expect(within(panel).getByText("Booked on")).toBeTruthy();
    expect(within(panel).getByText("Sat, Sep 19, 2026")).toBeTruthy();
    expect(within(panel).getByText("Location")).toBeTruthy();
    expect(within(panel).getByText("Accra, Greater Accra")).toBeTruthy();
    expect(within(panel).getByText("1 × Deluxe King Room")).toBeTruthy();
    expect(within(panel).getByText("$1,700.00")).toBeTruthy();
    expect(within(panel).getByText("Commission (15%)")).toBeTruthy();
    expect(within(panel).getByText("$255.00")).toBeTruthy();
    expect(within(panel).getByText("Total payment")).toBeTruthy();
    expect(within(panel).getByText("$1,445.00")).toBeTruthy();
  });

  it("asks before cancelling, and keeps the booking if you back out", async () => {
    const user = userEvent.setup();
    renderPage("/stays/bookings?bookingId=TG-S-20493");
    const panel = await screen.findByRole("region", { name: "Reservation details for Sarah Johnson" });

    await user.click(within(panel).getByRole("button", { name: "Cancel reservation" }));
    let confirm = screen.getByRole("alertdialog", { name: "Cancel this reservation?" });
    // Focus starts on the safe choice.
    expect(within(confirm).getByRole("button", { name: "Keep reservation" })).toHaveFocus();
    await user.click(within(confirm).getByRole("button", { name: "Keep reservation" }));
    expect(updateStatus).not.toHaveBeenCalled();

    await user.click(within(details("Sarah Johnson")).getByRole("button", { name: "Cancel reservation" }));
    confirm = screen.getByRole("alertdialog", { name: "Cancel this reservation?" });
    await user.click(within(confirm).getByRole("button", { name: "Cancel reservation" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(updateStatus).toHaveBeenCalledWith("TG-S-20493", "Cancelled");
    expect(toast.success).toHaveBeenCalledWith("Reservation cancelled");

    const inbox = await staysMock.listNotifications();
    expect(
      inbox.notifications.some(
        (notification) =>
          notification.type === "BOOKING_CANCELLED" &&
          notification.data.bookingId === "TG-S-20493",
      ),
    ).toBe(true);

    // A cancelled booking has no further actions.
    const panelAfter = details("Sarah Johnson");
    await waitFor(() => expect(within(panelAfter).queryByRole("button", { name: /Cancel reservation|Check in/ })).toBeNull());
  });

  it("reports a failed status change and leaves the booking as it was", async () => {
    const user = userEvent.setup();
    updateStatus.mockRejectedValueOnce(new Error("Server unavailable"));
    renderPage("/stays/bookings?bookingId=TG-S-20494");
    const panel = await screen.findByRole("region", { name: "Reservation details for Kwame Agyeman" });

    await user.click(within(panel).getByRole("button", { name: "Confirm reservation" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(within(panel).getByRole("button", { name: "Confirm reservation" })).toBeEnabled();
    expect((await staysMock.listBookings()).find((booking) => booking.id === "TG-S-20494")?.status).toBe("New");
  });

  it("opens straight to a booking from a link, and explains an unknown one", async () => {
    const { unmount } = renderPage("/stays/bookings?bookingId=TG-S-20493");
    expect(await screen.findByRole("region", { name: "Reservation details for Sarah Johnson" })).toBeTruthy();
    unmount();

    const user = userEvent.setup();
    renderPage("/stays/bookings?bookingId=TG-S-00000");
    expect(await screen.findByText("We couldn't find this reservation")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Back to reservations" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: /Reservation details/ })).toBeNull());
    expect(search().get("bookingId")).toBeNull();
  });

  it("creates a booking after checking the form, then opens it", async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(rows()).toHaveLength(15));

    await user.click(screen.getByRole("button", { name: "Create reservation" }));
    const dialog = screen.getByRole("dialog", { name: "Create reservation" });
    await waitFor(() => expect(within(dialog).getByLabelText(/^Property/)).not.toBeDisabled());

    await user.click(within(dialog).getByRole("button", { name: "Create reservation" }));
    expect(within(dialog).getByText("Choose a property.")).toBeTruthy();
    expect(within(dialog).getByText("Add the guest's name.")).toBeTruthy();
    // Focus moves to the first field with a problem.
    await waitFor(() => expect(within(dialog).getByLabelText(/^Property/)).toHaveFocus());

    await user.click(within(dialog).getByLabelText(/^Property/));
    await user.click(await screen.findByRole("option", { name: "Akwaaba Coast Hotel" }));
    await user.click(within(dialog).getByLabelText(/^Room/));
    await user.click(await screen.findByRole("option", { name: "Deluxe King Room" }));
    await user.type(within(dialog).getByLabelText(/^Guest name/), "Ama Mensah");
    await pickDate(user, dialog, /^Check-in/, "2026-12-02");
    await pickDate(user, dialog, /^Check-out/, "2026-12-05");
    expect(within(dialog).getByText(/Estimated total · 3 nights/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Create reservation" }));

    expect(await screen.findByRole("region", { name: "Reservation details for Ama Mensah" })).toBeTruthy();
    expect(toast.success).toHaveBeenCalledWith("Reservation created for Ama Mensah");
    expect(search().get("bookingId")).toMatch(/^TG-S-\d{5}$/);
    expect(within(await screen.findByRole("region", { name: "Reservation details for Ama Mensah" })).getByText(/^TRS-\d{6}-016$/)).toBeTruthy();
    // The open panel hides the page from assistive tech, hence `hidden`.
    await waitFor(() => expect(screen.getByRole("tab", { name: /^All\s*16$/ })).toBeTruthy());
  });

  it("paginates once the list passes 25 bookings", async () => {
    seedExtraBookings(27); // 15 seeded + 27 = 42 → 2 pages
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(rows()).toHaveLength(25));
    expect(screen.getByText(/total$/).closest("p")?.textContent).toMatch(/^42 reservations/);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(rows()).toHaveLength(17));

    // A new filter goes back to page 1.
    await user.click(tab(/^Confirmed/));
    await waitFor(() => expect(rows()).toHaveLength(25));
  });

  it("shows a retryable error instead of an empty list when loading fails", async () => {
    const user = userEvent.setup();
    listBookings.mockRejectedValueOnce(new Error("Network Error"));
    renderPage();

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("button", { name: /Try again/ })).toBeTruthy();
    expect(screen.queryByText("No reservations yet")).toBeNull();

    await user.click(within(alert).getByRole("button", { name: /Try again/ }));
    await waitFor(() => expect(rows()).toHaveLength(15));
  });
});
