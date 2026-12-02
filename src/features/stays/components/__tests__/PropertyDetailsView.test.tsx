import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PropertyDetailsView from "../PropertyDetailsView";

const property = {
  id: "prop-1",
  name: "Akwaaba Coast Hotel",
  type: "Hotel",
  bookingType: "Individual rooms",
  listingScope: "One property",
  operating: "Open now",
  status: "Live",
  city: "Accra",
  region: "Greater Accra",
  country: "Ghana",
  address: "12 Independence Ave",
  postcode: "GA-123",
  lat: 5.557,
  lng: -0.172,
  mapAddress: "Labone, Accra, Ghana",
  shortDescription: "A quiet base near the coast",
  description: "A comfortable base for discovering Accra.",
  photos: [
    "https://example.com/photo-1.jpg",
    "https://example.com/photo-2.jpg",
  ],
  facilities: ["Free WiFi", "Air conditioning"],
  services: { breakfast: "Yes", parking: "Yes, free" },
  languages: ["English", "Twi"],
  rooms: [
    {
      id: "r1",
      kind: "Deluxe Room",
      name: "Deluxe King Room",
      count: 6,
      adults: 2,
      children: 1,
      beds: "1 king bed",
      size: 38,
      price: 750,
      weekend: 850,
      bathroom: "Private",
      meal: "Breakfast included",
      amenities: ["Desk", "Flat-screen TV"],
    },
  ],
  ratePlans: [
    {
      id: "plan-r1",
      roomId: "r1",
      name: "Standard rate",
      price: 750,
      weekend: 850,
      cancellation: "Free cancellation",
      freeCancellationHours: 24,
      bookingCutoffHours: 2,
      minStay: 1,
      maxStay: 30,
      meal: "Breakfast included",
    },
  ],
  sleeping: {
    bedrooms: [{ id: "b1", name: "Bedroom 1", doubleBeds: 1, singleBeds: 0 }],
    livingRoomBeds: 1,
    otherSpacesBeds: 0,
  },
  maxGuests: 4,
  bathrooms: 2,
  size: 80,
  sizeUnit: "square metres",
  checkin: "14:00",
  checkinEnd: "18:00",
  checkoutStart: "08:00",
  checkout: "11:00",
  smoking: "No smoking",
  parties: "Not allowed",
  pets: "Not allowed",
  children: "Welcome",
  cots: "Not available",
  bookingPreference: "instant",
  payments: { mode: "Online when they book" },
  channelManager: { connected: true, name: "SiteMinder" },
  hostProfile: {
    property: { included: true, about: "A garden villa with a shaded terrace." },
    host: { included: true, name: "Ama", about: "Ama has hosted guests for ten years." },
    neighbourhood: { included: false, about: "" },
    none: false,
  },
  ratePlanSettings: {
    standard: {
      cancellation: "Free up to 1 day before arrival",
      twoGuests: 29,
      oneGuest: 26.1,
    },
    child: { free: true, maxAge: 17 },
    nonRefundable: { discount: 10 },
    weekly: { discount: 15, minNights: 7 },
  },
  startMode: "asap",
  start: "",
  calendarWindow: "365 days",
  calendarImport: { mode: "import", url: "" },
  longStays: "Yes",
  currency: "USD",
  pricePerNight: "750",
};

const FIVE_PHOTOS = Array.from(
  { length: 5 },
  (_, index) => `https://example.com/gallery-${index + 1}.jpg`,
);

function renderView({ canEdit = true, onEdit = vi.fn(), overrides = {} } = {}) {
  render(
    <PropertyDetailsView
      property={{ ...property, ...overrides }}
      onEdit={onEdit}
      canEdit={canEdit}
    />,
  );
  return { onEdit };
}

/**
 * Force matchMedia so `useBreakpoint("md")` reports a tablet/desktop (true) or
 * phone (false) viewport. The global test setup defaults to phone.
 */
function setWide(wide) {
  vi.mocked(window.matchMedia).mockImplementation((query) => ({
    matches: wide,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

/** Touch lists on both events: Radix's scroll lock also reads them. */
function swipe(target, fromX, toX) {
  const start = [{ clientX: fromX, clientY: 200 }];
  const end = [{ clientX: toX, clientY: 200 }];
  fireEvent.touchStart(target, { touches: start, targetTouches: start, changedTouches: start });
  fireEvent.touchEnd(target, { touches: [], targetTouches: [], changedTouches: end });
}

const sectionFor = (title) =>
  screen.getByRole("heading", { level: 3, name: title }).closest("section");

beforeEach(() => setWide(false));

describe("PropertyDetailsView", () => {
  it("shows the full property details", () => {
    setWide(true);
    renderView();

    expect(screen.getByText("A quiet base near the coast")).toBeTruthy();
    expect(screen.getByText("A comfortable base for discovering Accra.")).toBeTruthy();
    expect(screen.getByText("Deluxe King Room")).toBeTruthy();
    expect(screen.getByText("Standard rate")).toBeTruthy();
    expect(screen.getByText("Free WiFi")).toBeTruthy();
    expect(screen.getByText("English")).toBeTruthy();
    expect(screen.getByText("Breakfast included")).toBeTruthy();
    expect(screen.getByText("No smoking")).toBeTruthy();
    expect(screen.getByText("A garden villa with a shaded terrace.")).toBeTruthy();
    expect(screen.getByText(/12 Independence Ave/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open in Google Maps/ })).toBeTruthy();
  });

  it("shows online payment for a draft saved with the removed payment mode", () => {
    renderView({ overrides: { payments: { mode: "By card or mobile money at the property" } } });

    expect(screen.getByText("Online when they book")).toBeTruthy();
    expect(screen.queryByText("By card or mobile money at the property")).toBeNull();
  });

  it("renders the overview facts in the summary card", () => {
    renderView();

    const heading = screen.getByRole("heading", { name: "Overview" });
    const overview = within(heading.closest("section"));

    expect(heading.querySelector("svg")).toBeNull();
    expect(overview.getAllByTestId("fact-icon")).toHaveLength(6);
    expect(overview.getByText("Live")).toBeTruthy();
    expect(overview.getByText("Individual rooms")).toBeTruthy();
    expect(overview.getByText("Guests")).toBeTruthy();
    expect(overview.getByText("Bedrooms")).toBeTruthy();
    expect(overview.getByText("Bathrooms")).toBeTruthy();
    expect(overview.getByText("Room types")).toBeTruthy();
    expect(overview.getByText("Size")).toBeTruthy();
    expect(overview.getByText("Nightly price")).toBeTruthy();
    expect(overview.getByText("4")).toBeTruthy();
    expect(overview.getByText("2")).toBeTruthy();
    expect(overview.getByText("80 square metres")).toBeTruthy();
    expect(overview.getByText("$750.00")).toBeTruthy();
  });

  it("places listing and booking settings directly after About this property", () => {
    renderView();

    const headings = screen.getAllByRole("heading", { level: 3 });
    const about = headings.findIndex((heading) => heading.textContent.trim() === "About this property");
    const listing = headings.findIndex(
      (heading) => heading.textContent.trim() === "Listing and booking settings",
    );

    expect(about).toBeGreaterThanOrEqual(0);
    expect(listing).toBe(about + 1);
  });

  it("places amenities and services directly after Rooms", () => {
    renderView();

    const headings = screen.getAllByRole("heading", { level: 3 });
    const rooms = headings.findIndex((heading) => heading.textContent.trim() === "Rooms");
    const amenities = headings.findIndex(
      (heading) => heading.textContent.trim() === "Amenities and services",
    );

    expect(rooms).toBeGreaterThanOrEqual(0);
    expect(amenities).toBe(rooms + 1);
  });

  it("renders the five-photo mosaic and browses it in the lightbox on tablet and desktop", async () => {
    setWide(true);
    const user = userEvent.setup();
    renderView({ overrides: { photos: FIVE_PHOTOS } });

    expect(screen.getByTestId("preview-main-photo")).toHaveAttribute("src", FIVE_PHOTOS[0]);
    expect(screen.getByRole("button", { name: "View all 5 photos" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "View all 5 photos" }));

    const dialog = await screen.findByRole("dialog", {
      name: /Photos of Akwaaba Coast Hotel/i,
    });
    expect(within(dialog).getByText("1 / 5")).toBeTruthy();
    expect(within(dialog).getByRole("img", { name: /photo 1/i })).toHaveAttribute(
      "src",
      FIVE_PHOTOS[0],
    );

    await user.click(within(dialog).getByRole("button", { name: "Next photo" }));
    expect(within(dialog).getByText("2 / 5")).toBeTruthy();
    expect(within(dialog).getByRole("img", { name: /photo 2/i })).toHaveAttribute(
      "src",
      FIVE_PHOTOS[1],
    );

    await user.click(within(dialog).getByRole("button", { name: "Close photo viewer" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("uses a simple grid and opens the lightbox for fewer than five photos on tablet and desktop", async () => {
    setWide(true);
    const user = userEvent.setup();
    renderView();

    expect(screen.getByTestId("preview-main-photo")).toHaveAttribute("src", property.photos[0]);
    expect(screen.queryByRole("button", { name: /View all .* photos/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Open photo 2" }));

    const dialog = await screen.findByRole("dialog", {
      name: /Photos of Akwaaba Coast Hotel/i,
    });
    expect(within(dialog).getByText("2 / 2")).toBeTruthy();
    expect(within(dialog).getByRole("img", { name: /photo 2/i })).toHaveAttribute(
      "src",
      property.photos[1],
    );

    await user.click(within(dialog).getByRole("button", { name: "Close photo viewer" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("deep-links every edit action to its builder step", async () => {
    setWide(true);
    const user = userEvent.setup();
    const { onEdit } = renderView();

    const targets = [
      ["Edit photos", "/stays/properties/build/prop-1?section=photos&step=photos"],
      ["Edit property details", "/stays/properties/build/prop-1?section=property-setup&step=property-details"],
      ["Edit description", "/stays/properties/build/prop-1?section=property-setup&step=property-details"],
      ["Edit rooms", "/stays/properties/build/prop-1?section=property-setup&step=property-details"],
      ["Edit sleeping arrangements", "/stays/properties/build/prop-1?section=property-setup&step=property-details"],
      ["Edit pricing and rate plans", "/stays/properties/build/prop-1?section=pricing-calendar&step=rates"],
      ["Edit availability", "/stays/properties/build/prop-1?section=pricing-calendar&step=availability"],
      ["Edit house rules", "/stays/properties/build/prop-1?section=property-setup&step=house-rules"],
      ["Edit amenities", "/stays/properties/build/prop-1?section=property-setup&step=amenities"],
      ["Edit services", "/stays/properties/build/prop-1?section=property-setup&step=services"],
      ["Edit languages", "/stays/properties/build/prop-1?section=property-setup&step=languages"],
      ["Edit host profile", "/stays/properties/build/prop-1?section=property-setup&step=host-profile"],
      ["Edit location", "/stays/properties/build/prop-1?section=basic-information&step=location"],
      ["Edit property name", "/stays/properties/build/prop-1?section=property-setup&step=identity"],
      ["Edit type and category", "/stays/properties/build?draft=prop-1"],
      ["Edit booking type", "/stays/properties/build?draft=prop-1"],
      ["Edit listing scope", "/stays/properties/build?draft=prop-1"],
      ["Edit booking preference", "/stays/properties/build/prop-1?section=property-setup&step=booking-preference"],
      ["Edit payments", "/stays/properties/build/prop-1?section=property-setup&step=payments"],
      ["Edit nightly price", "/stays/properties/build/prop-1?section=pricing-calendar&step=price-per-night"],
      ["Edit publish status", "/stays/properties/build/prop-1?section=review-submit&step=review"],
    ];

    for (const [label, path] of targets) {
      await user.click(screen.getByRole("button", { name: label }));
      expect(onEdit).toHaveBeenLastCalledWith(path);
    }
  });

  it("hides edit actions when the viewer cannot manage the property", () => {
    renderView({ canEdit: false });

    expect(screen.queryByRole("button", { name: "Edit photos" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit house rules" })).toBeNull();
    expect(screen.getByText("Deluxe King Room")).toBeTruthy();
  });

  it("shows useful empty states", () => {
    renderView({
      overrides: {
        photos: [],
        rooms: [],
        facilities: [],
        languages: [],
        hostProfile: {},
        address: "",
        city: "",
        region: "",
        country: "",
        postcode: "",
        mapAddress: "",
        lat: null,
        lng: null,
      },
    });

    expect(screen.getByText("No photos uploaded yet")).toBeTruthy();
    expect(screen.getByText("No room types configured yet.")).toBeTruthy();
    expect(screen.getByText("No amenities selected.")).toBeTruthy();
    expect(screen.getByText("No languages selected.")).toBeTruthy();
    expect(screen.getByText("No host profile provided yet.")).toBeTruthy();
    expect(screen.getByText("No address provided yet.")).toBeTruthy();
  });

  it.each([
    ["Photos", 0],
    ["Overview", 6],
    ["About this property", 0],
    ["Listing and booking settings", 8],
    // 7 room facts (weekend differs from weekday) + the Rate plans heading.
    ["Rooms", 8],
    // Amenities, Services and Languages headings + Breakfast and Parking.
    ["Amenities and services", 5],
    // Bedroom 1 + living room; no beds in other spaces.
    ["Where guests sleep", 2],
    ["Pricing and rate-plan settings", 6],
    ["Availability", 4],
    ["House rules", 7],
    // Property and host blurbs; the neighbourhood is not included.
    ["Host profile", 2],
    // Address + map pin (differs from the address).
    ["Location", 2],
  ])("gives every labelled field in %s an icon tile", (title, count) => {
    setWide(true);
    renderView();

    expect(within(sectionFor(title)).queryAllByTestId("fact-icon")).toHaveLength(count);
  });

  it("lists each sleeping space as its own row", () => {
    setWide(true);
    renderView({ overrides: { sleeping: { bedrooms: [{ id: "b1", name: "Bedroom 1", doubleBeds: 1 }], livingRoomBeds: 2, otherSpacesBeds: 1 } } });

    const sleeping = within(sectionFor("Where guests sleep"));
    expect(sleeping.getByText("Bedroom 1")).toBeTruthy();
    expect(sleeping.getByText("1 double bed")).toBeTruthy();
    expect(sleeping.getByText("Living room")).toBeTruthy();
    expect(sleeping.getByText("2 beds")).toBeTruthy();
    expect(sleeping.getByText("Other spaces")).toBeTruthy();
    expect(sleeping.getByText("1 bed")).toBeTruthy();
  });

  describe("on tablet and desktop", () => {
    it("shows every section open with no collapse toggles", () => {
      setWide(true);
      renderView();

      expect(screen.queryAllByRole("button", { expanded: false })).toHaveLength(0);
      expect(screen.queryAllByRole("button", { expanded: true })).toHaveLength(0);
      expect(screen.getByRole("link", { name: /Open in Google Maps/ })).toBeVisible();
    });
  });

  describe("on a phone", () => {
    it("keeps Photos and Overview open and collapses every other section", () => {
      renderView();

      for (const title of ["Photos", "Overview"]) {
        expect(within(sectionFor(title)).queryByRole("button", { name: title })).toBeNull();
      }

      const collapsed = [
        "About this property",
        "Listing and booking settings",
        "Rooms",
        "Amenities and services",
        "Where guests sleep",
        "Pricing and rate-plan settings",
        "Availability",
        "House rules",
        "Host profile",
        "Location",
      ];
      for (const title of collapsed) {
        expect(screen.getByRole("button", { name: title })).toHaveAttribute("aria-expanded", "false");
      }
      expect(screen.queryByRole("link", { name: /Open in Google Maps/ })).toBeNull();
    });

    it("expands and collapses a section from its header", async () => {
      const user = userEvent.setup();
      renderView();

      const toggle = screen.getByRole("button", { name: "House rules" });
      const body = document.getElementById(toggle.getAttribute("aria-controls"));
      expect(body).not.toBeVisible();

      await user.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      expect(body).toBeVisible();
      expect(within(body).getByText("No smoking")).toBeVisible();

      await user.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(body).not.toBeVisible();
    });

    it("keeps the section pencil usable while the section is collapsed", async () => {
      const user = userEvent.setup();
      const { onEdit } = renderView();

      expect(screen.getByRole("button", { name: "House rules" })).toHaveAttribute("aria-expanded", "false");
      await user.click(screen.getByRole("button", { name: "Edit house rules" }));
      expect(onEdit).toHaveBeenLastCalledWith(
        "/stays/properties/build/prop-1?section=property-setup&step=house-rules",
      );
    });

    it("renders edit actions as 44px pencils whose text only shows from md", () => {
      renderView();

      const edit = screen.getByRole("button", { name: "Edit photos" });
      expect(edit).toHaveClass("h-11", "w-11");
      expect(within(edit).getByText("Edit")).toHaveClass("hidden", "md:inline");
    });

    it("swipes through photos in a carousel and opens the tapped one", async () => {
      const user = userEvent.setup();
      renderView({ overrides: { photos: FIVE_PHOTOS } });

      const carousel = screen.getByRole("region", { name: "Property photos" });
      expect(within(carousel).getAllByRole("button", { name: /Open photo/ })).toHaveLength(5);
      expect(screen.queryByRole("button", { name: "View all 5 photos" })).toBeNull();
      expect(screen.getByTestId("preview-main-photo")).toHaveAttribute("src", FIVE_PHOTOS[0]);
      expect(screen.getByTestId("photo-carousel-counter")).toHaveTextContent("1 / 5");

      const track = screen.getByTestId("photo-carousel-track");
      Object.defineProperty(track, "clientWidth", { configurable: true, value: 320 });
      track.scrollLeft = 640;
      fireEvent.scroll(track);
      expect(screen.getByTestId("photo-carousel-counter")).toHaveTextContent("3 / 5");

      await user.click(within(carousel).getByRole("button", { name: "Open photo 3" }));
      const dialog = await screen.findByRole("dialog", { name: /Photos of Akwaaba Coast Hotel/i });
      expect(within(dialog).getByText("3 / 5")).toBeTruthy();

      swipe(dialog, 300, 100);
      expect(within(dialog).getByText("4 / 5")).toBeTruthy();

      swipe(dialog, 100, 300);
      expect(within(dialog).getByText("3 / 5")).toBeTruthy();

      // A short drag is a tap, not a swipe.
      swipe(dialog, 200, 180);
      expect(within(dialog).getByText("3 / 5")).toBeTruthy();
    });
  });
});
