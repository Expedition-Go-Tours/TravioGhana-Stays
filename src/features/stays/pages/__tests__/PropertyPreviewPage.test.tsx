import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

import PropertyPreviewPage from "../PropertyPreviewPage";
import { staysMock } from "../../mock/store";
import { TeamRoleContext } from "@/contexts/teamRoleContext";

/** `useBreakpoint("md")`: true = tablet/desktop, false = phone (the setup default). */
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

beforeEach(() => {
  staysMock.reset();
  setWide(false);
});

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderPage(initialEntry = "/stays/properties/p1", { canEdit = true } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <TeamRoleContext.Provider value={{ hasPermission: () => canEdit, loading: false }}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <LocationProbe />
          <Routes>
            <Route path="/stays/properties/:id" element={<PropertyPreviewPage />} />
            <Route path="/stays/properties" element={<div>Properties list</div>} />
            <Route path="/stays/properties/build/:id" element={<div>Builder</div>} />
            <Route path="/stays/properties/build" element={<div>Category chooser</div>} />
          </Routes>
        </MemoryRouter>
      </TeamRoleContext.Provider>
    </QueryClientProvider>,
  );
}

describe("PropertyPreviewPage", () => {
  it("renders the full property page and back navigation", async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("heading", { name: "Akwaaba Coast Hotel" })).toBeTruthy();
    expect(screen.getByText("Deluxe King Room")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit listing" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /Properties/ }));
    await waitFor(() => {
      expect(screen.getByTestId("location").textContent).toBe("/stays/properties");
    });
  });

  it("routes the page's edit actions to the builder", async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("heading", { name: "Akwaaba Coast Hotel" });
    await user.click(screen.getByRole("button", { name: "Edit photos" }));

    await waitFor(() => {
      expect(screen.getByTestId("location").textContent).toBe(
        "/stays/properties/build/p1?section=photos&step=photos",
      );
    });
  });

  it("opens the builder root from the page's Edit listing action", async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("heading", { name: "Akwaaba Coast Hotel" });
    await user.click(screen.getByRole("button", { name: "Edit listing" }));

    await waitFor(() => {
      expect(screen.getByTestId("location").textContent).toBe("/stays/properties/build/p1");
    });
  });

  it("pins Edit listing to a bottom bar on a phone", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("heading", { name: "Akwaaba Coast Hotel" });

    const bar = screen.getByTestId("edit-listing-bar");
    expect(screen.getAllByRole("button", { name: "Edit listing" })).toHaveLength(1);
    await user.click(within(bar).getByRole("button", { name: "Edit listing" }));
    await waitFor(() => {
      expect(screen.getByTestId("location").textContent).toBe("/stays/properties/build/p1");
    });
  });

  it("shows no Edit listing bar to a viewer who cannot manage the property", async () => {
    renderPage("/stays/properties/p1", { canEdit: false });
    await screen.findByRole("heading", { name: "Akwaaba Coast Hotel" });

    expect(screen.queryByTestId("edit-listing-bar")).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit listing" })).toBeNull();
  });

  it("keeps Edit listing in the page header on tablet and desktop", async () => {
    setWide(true);
    renderPage();
    await screen.findByRole("heading", { name: "Akwaaba Coast Hotel" });

    expect(screen.queryByTestId("edit-listing-bar")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Edit listing" })).toHaveLength(1);
  });
});
