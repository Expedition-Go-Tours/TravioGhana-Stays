import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  IconButton,
  Input,
  Money,
  Pagination,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  TAB_PANEL_TRANSITION,
  type DataColumn,
} from "@/components/ui";
import { Plus, RefreshCw, Search, SlidersHorizontal, Ticket, X } from "@/features/stays/icons";
import { useTabParam } from "@/hooks/useTabParam";
import { useTeamRole } from "@/hooks/useTeamRole";
import { getErrorMessage } from "@/lib/errorHandler";
import { queryStatus } from "@/lib/queryState";
import { cn } from "@/lib/utils";
import type { Booking, BookingListItem } from "@/types/stays";
import StaysPageHeader from "../components/StaysPageHeader";
import { BookingFiltersSheet } from "../components/bookings/BookingFiltersSheet";
import { ReservationCard } from "../components/bookings/BookingParts";
import { ReservationDetails } from "../components/bookings/ReservationDetails";
import ReservationKpis from "../components/bookings/ReservationKpis";
import { CreateBookingDialog } from "../components/bookings/CreateBookingDialog";
import { StaysSelect } from "../components/StaysForm";
import {
  activeFilterCount,
  applyFilters,
  BOOKING_SORTS,
  BOOKING_TAB_VALUES,
  BOOKING_TABS,
  bookedValue,
  EMPTY_FILTERS,
  filtersFromParams,
  inTab,
  tabCounts,
  writeFilters,
  type BookingAction,
  type BookingFilters,
  type BookingSort,
} from "../components/bookings/bookingList";
import { listProperties, listStaysBookings, STAYS_KEYS, updateBookingStatus } from "../api";
import { getOrCreateStaysConversation } from "../customersApi";
import { invalidateStaysNotifications } from "../notifications/hooks";
import { bookingReference } from "../utils/reservationReference";
import { formatStayDate } from "../utils/stayDates";

/**
 * Reservations: every stay, split into status tabs, with search, property
 * and check-in filters, and a sort. A card opens the reservation in a side panel
 * (a bottom sheet on phones) where it can be confirmed, checked in, completed
 * or cancelled. The tab, filters and open reservation live in the URL
 * (`?tab=new&q=sarah&bookingId=TG-S-20493`), so links from the dashboard and
 * notifications land on the right reservation and the back button works. The
 * visible reference is TRS-######-###; the internal id remains the link key.
 */

const PAGE_SIZE = 25;

/** The card list only needs a row key; cards render their own layout. */
const CARD_COLUMNS: DataColumn<BookingListItem>[] = [{ key: "guest", header: "Guest" }];

/** Demo covers for stored datasets saved before property photos were seeded. */
const DEMO_PROPERTY_COVERS: Record<string, string> = {
  p1: "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=320&q=80",
  p2: "https://images.unsplash.com/photo-1542314831-068cd1dbfeeb?auto=format&fit=crop&w=320&q=80",
  p3: "https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=320&q=80",
};

export default function StaysBookingsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { hasPermission } = useTeamRole();
  const canMessageCustomer = hasPermission("chat.respond");
  const [params, setParams] = useSearchParams();
  const [tab] = useTabParam("tab", BOOKING_TAB_VALUES, "all");
  const paramsKey = params.toString();
  // Memoised on the query string so the object is stable between renders.
  const filters = useMemo(() => filtersFromParams(new URLSearchParams(paramsKey)), [paramsKey]);
  const bookingId = params.get("bookingId");

  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // The sheet edits this copy; it starts from the applied filters each time.
  const [draftFilters, setDraftFilters] = useState<BookingFilters>(filters);
  const [createOpen, setCreateOpen] = useState(false);
  const [pending, setPending] = useState<{ id: string; status: string } | null>(null);
  const [messagingBookingId, setMessagingBookingId] = useState<string | null>(null);

  const bookingsQuery = useQuery({
    queryKey: STAYS_KEYS.bookings(),
    queryFn: () => listStaysBookings(),
    staleTime: 20_000,
  });
  // Location, cover and confirmation style live on the property, not the
  // booking; the cached catalogue enriches both mock and live rows.
  const propertiesQuery = useQuery({
    queryKey: STAYS_KEYS.properties(),
    queryFn: () => listProperties(),
    staleTime: 60_000,
  });
  const propertyMeta = useMemo(() => {
    const map = new Map<string, { location: string; photo?: string; instantConfirmation: boolean }>();
    for (const property of propertiesQuery.data ?? []) {
      map.set(property.id, {
        location: [property.city, property.region].filter(Boolean).join(", "),
        photo: property.photos?.[0],
        instantConfirmation: property.bookingPreference === "instant",
      });
    }
    return map;
  }, [propertiesQuery.data]);
  const status = queryStatus(bookingsQuery);
  const all = useMemo(
    () =>
      (bookingsQuery.data ?? []).map((booking) => {
        const meta = propertyMeta.get(booking.propertyId);
        return {
          ...booking,
          location: booking.location ?? meta?.location,
          photo: booking.photo ?? meta?.photo ?? DEMO_PROPERTY_COVERS[booking.propertyId],
          instantConfirmation: booking.instantConfirmation ?? meta?.instantConfirmation ?? false,
        };
      }),
    [bookingsQuery.data, propertyMeta],
  );

  const counts = useMemo(() => tabCounts(all), [all]);
  const inCurrentTab = useMemo(() => all.filter((booking) => inTab(booking, tab)), [all, tab]);
  const rows = useMemo(() => applyFilters(inCurrentTab, filters), [inCurrentTab, filters]);
  const properties = useMemo(() => {
    const seen = new Map<string, string>();
    for (const booking of all) if (!seen.has(booking.propertyId)) seen.set(booking.propertyId, booking.propertyName);
    return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [all]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const selectedIndex = bookingId ? rows.findIndex((booking) => booking.id === bookingId) : -1;
  const selectedPage = selectedIndex >= 0 ? Math.floor(selectedIndex / PAGE_SIZE) + 1 : null;
  const currentPage = Math.min(selectedPage ?? page, totalPages);
  const pageRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const selected = bookingId ? all.find((booking) => booking.id === bookingId) : undefined;
  const selectedHidden = Boolean(bookingId && selected && selectedIndex < 0);
  const filterCount = activeFilterCount(filters);
  const filtered = filterCount > 0 || Boolean(filters.query.trim());

  /* ── URL state ─────────────────────────────────────────────────────────── */

  const setTab = (next: string) => {
    setParams(
      (current) => {
        const params = new URLSearchParams(current);
        if (next === "all") params.delete("tab");
        else params.set("tab", next);
        params.delete("bookingId");
        return params;
      },
      { replace: true },
    );
    setPage(1);
  };

  const setFilters = (next: BookingFilters) => {
    setParams(
      (current) => {
        const params = writeFilters(current, next);
        params.delete("bookingId");
        return params;
      },
      { replace: true },
    );
    setPage(1);
  };

  const openBooking = (id: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set("bookingId", id);
      return next;
    });

  const toggleBooking = (id: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (next.get("bookingId") === id) next.delete("bookingId");
      else next.set("bookingId", id);
      return next;
    });

  const closeBooking = () =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("bookingId");
        return next;
      },
      { replace: true },
    );

  /** Bring a deep-linked reservation back into view without closing it. */
  const showSelected = () => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        ["tab", "property", "from", "to", "q"].forEach((key) => next.delete(key));
        return next;
      },
      { replace: true },
    );
    setPage(1);
  };

  useEffect(() => {
    if (!bookingId) return;
    const frame = requestAnimationFrame(() => {
      const card = document.querySelector(`[data-reservation-card="${bookingId}"]`);
      if (!card) return;
      const rect = card.getBoundingClientRect();
      // Keep the page where it is when the card is already comfortably visible.
      if (rect.top < 88 || rect.top > window.innerHeight - 140) {
        card.scrollIntoView({ block: "start" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [bookingId, currentPage, tab]);

  /* ── Writes ────────────────────────────────────────────────────────────── */

  const refreshAfterWrite = ({ retryNotifications = false } = {}) => {
    void queryClient.invalidateQueries({ queryKey: ["stays", "bookings"] });
    void queryClient.invalidateQueries({ queryKey: STAYS_KEYS.dashboard });
    void invalidateStaysNotifications(queryClient);
    if (retryNotifications) {
      // The status write and its notification can land in separate commits.
      // Re-check shortly after the action as well as immediately.
      window.setTimeout(() => void invalidateStaysNotifications(queryClient), 1200);
      window.setTimeout(() => void invalidateStaysNotifications(queryClient), 3000);
    }
  };

  const statusMutation = useMutation({
    mutationFn: ({ booking, action }: { booking: BookingListItem; action: BookingAction }) =>
      updateBookingStatus(booking.id, action.to),
    onMutate: ({ booking, action }) => setPending({ id: booking.id, status: action.to }),
    onSuccess: (_saved, { booking, action }) => {
      // Show the new status straight away; the refetch then confirms it.
      queryClient.setQueryData<BookingListItem[]>(STAYS_KEYS.bookings(), (current) =>
        current?.map((row) => (row.id === booking.id ? { ...row, status: action.to } : row)),
      );
      refreshAfterWrite({ retryNotifications: true });
      toast.success(action.done);
    },
    onError: (error) => toast.error(getErrorMessage(error) || "We couldn't update the reservation. Try again."),
    onSettled: () => setPending(null),
  });

  const handleCreated = (booking: Booking) => {
    setCreateOpen(false);
    toast.success(`Reservation created for ${booking.guest}`);
    refreshAfterWrite();
    openBooking(booking.id);
  };

  /** Open the existing Customers thread for this reservation's guest. */
  const handleMessageCustomer = async (booking: BookingListItem) => {
    if (!booking.customerId || messagingBookingId) return;
    setMessagingBookingId(booking.id);
    try {
      const conversation = await getOrCreateStaysConversation({
        recipientId: booking.customerId,
        stayBookingId: booking.id,
        propertyId: booking.propertyId,
      });
      if (!conversation?.id) throw new Error("Conversation could not be opened");
      navigate(`/stays/customers?conversation=${encodeURIComponent(conversation.id)}`);
    } catch (error) {
      toast.error(
        getErrorMessage(error) || "We couldn't start a conversation with this customer.",
      );
    } finally {
      setMessagingBookingId(null);
    }
  };

  /* ── Render ────────────────────────────────────────────────────────────── */

  const tabLabel = BOOKING_TABS.find((entry) => entry.value === tab)?.label ?? "All";
  const empty =
    all.length === 0 ? (
      <EmptyState
        icon={<Ticket size={22} />}
        title="No reservations yet"
        description="Reservations appear here as soon as guests make one. You can also record a walk-in or phone reservation yourself."
        action={
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus size={16} weight="bold" aria-hidden="true" />
            Create reservation
          </Button>
        }
      />
    ) : filtered ? (
      <EmptyState
        icon={<Search size={22} />}
        title="No reservations match"
        description="Try another search, or clear the filters to see every reservation in this tab."
        action={<Button onClick={() => setFilters({ ...EMPTY_FILTERS, sort: filters.sort })}>Clear filters</Button>}
      />
    ) : (
      <EmptyState icon={<Ticket size={22} />} title={`No ${tabLabel.toLowerCase()} reservations`} description="Reservations will show up here when their status matches." />
    );

  const chips: { key: keyof BookingFilters; label: string }[] = [
    filters.propertyId && {
      key: "propertyId" as const,
      label: properties.find((property) => property.id === filters.propertyId)?.name ?? "Property",
    },
    filters.from && { key: "from" as const, label: `Check-in from ${formatStayDate(filters.from)}` },
    filters.to && { key: "to" as const, label: `Check-in until ${formatStayDate(filters.to)}` },
  ].filter((chip): chip is { key: "propertyId" | "from" | "to"; label: string } => Boolean(chip));

  return (
    <div>
      <StaysPageHeader
        title="Reservations"
        subtitle="Every reservation across your properties."
        actions={
          <>
            <IconButton
              variant="secondary"
              aria-label="Refresh reservations"
              loading={bookingsQuery.isFetching && !bookingsQuery.isLoading}
              onClick={() => void bookingsQuery.refetch()}
            >
              {!(bookingsQuery.isFetching && !bookingsQuery.isLoading) && <RefreshCw size={18} />}
            </IconButton>
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus size={16} weight="bold" aria-hidden="true" />
              Create reservation
            </Button>
          </>
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList aria-label="Reservation status">
          {BOOKING_TABS.map((entry) => (
            <TabsTrigger key={entry.value} value={entry.value} count={status === "success" ? counts[entry.value] : undefined}>
              {entry.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value={tab} className={cn("pt-4", TAB_PANEL_TRANSITION)}>
          <ReservationKpis bookings={all} status={status} />

          {/* Toolbar */}
          <div className="mt-4 flex items-center gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Search reservations</span>
              <Input
                type="search"
                value={filters.query}
                placeholder="Guest, reference, property or email"
                leading={<Search size={18} aria-hidden="true" />}
                onChange={(event) => setFilters({ ...filters, query: event.target.value })}
              />
            </label>
            <div className="hidden shrink-0 md:block">
              <StaysSelect
                aria-label="Sort reservations"
                options={BOOKING_SORTS}
                value={filters.sort}
                className="w-56"
                onChange={(event) => setFilters({ ...filters, sort: event.target.value as BookingSort })}
              />
            </div>
            <Button
              variant="secondary"
              aria-label={filterCount ? `Filters, ${filterCount} active` : "Filters"}
              className={cn(filterCount > 0 && "border-brand text-brand-ink")}
              onClick={() => {
                setDraftFilters(filters);
                setFiltersOpen(true);
              }}
            >
              <SlidersHorizontal size={18} aria-hidden="true" />
              <span className="max-sm:sr-only">Filters</span>
              {filterCount > 0 && (
                <span aria-hidden="true" className="figures min-w-5 rounded-full bg-brand px-1.5 text-caption font-bold text-on-brand">
                  {filterCount}
                </span>
              )}
            </Button>
          </div>

          {/* Active filters */}
          {chips.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {chips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  aria-label={`Remove filter: ${chip.label}`}
                  onClick={() => setFilters({ ...filters, [chip.key]: "" })}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-hairline-strong bg-surface px-3 text-sm font-medium text-ink hover:bg-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {chip.label}
                  <X size={14} aria-hidden="true" />
                </button>
              ))}
              <Button variant="link" size="sm" onClick={() => setFilters({ ...EMPTY_FILTERS, query: filters.query, sort: filters.sort })}>
                Clear all
              </Button>
            </div>
          )}

          {/* Result summary */}
          {status === "success" && rows.length > 0 && (
            <p className="mt-4 text-sm text-muted" aria-live="polite">
              <span className="figures font-semibold text-ink">{rows.length.toLocaleString("en-US")}</span>{" "}
              {rows.length === 1 ? "reservation" : "reservations"}
              {bookedValue(rows) > 0 && (
                <>
                  {" · "}
                  <Money amount={bookedValue(rows)} currency={rows[0]?.currency} className="font-semibold text-ink" /> total
                </>
              )}
            </p>
          )}

          {/* Unknown deep link: explain inline instead of opening a modal. */}
          {bookingId && status === "success" && !selected && (
            <Card className="mt-3">
              <EmptyState
                compact
                icon={<Ticket size={22} />}
                title="We couldn't find this reservation"
                description="It may have been removed, or the link is out of date."
                action={<Button onClick={closeBooking}>Back to reservations</Button>}
              />
            </Card>
          )}

          {/* Deep link hidden by the active tab/filters: offer to reveal it. */}
          {selectedHidden && (
            <Card className="mt-3">
              <EmptyState
                compact
                icon={<Ticket size={22} />}
                title="This reservation is outside the current filters"
                description="Clear the active tab and filters to show it."
                action={<Button onClick={showSelected}>Show reservation</Button>}
              />
            </Card>
          )}

          <Card
            padding="none"
            className="mt-3 min-w-0 border-0 bg-transparent shadow-none"
          >
            <DataTable
              className="px-1 max-md:px-0"
              ariaLabel="Reservations"
              columns={CARD_COLUMNS}
              layout="cards"
              rows={pageRows}
              status={status}
              onRetry={() => void bookingsQuery.refetch()}
              unavailableFeature="Reservations"
              loadingRows={5}
              empty={empty}
              onRowClick={(booking) => toggleBooking(booking.id)}
              rowLabel={(booking) => `Open reservation ${bookingReference(booking)} for ${booking.guest}`}
              renderCard={(booking) => {
                const expanded = booking.id === bookingId;
                return (
                  <div data-reservation-card={booking.id} className="scroll-mt-24">
                    <ReservationCard
                      booking={booking}
                      expanded={expanded}
                      onToggle={() => toggleBooking(booking.id)}
                    />
                    <AnimatePresence initial={false}>
                      {expanded && (
                        <motion.div
                          key={`reservation-details-motion-${booking.id}`}
                          initial={{ height: 0 }}
                          animate={{ height: "auto" }}
                          exit={{ height: 0 }}
                          transition={{ duration: 0.26, ease: "easeInOut" }}
                          className="overflow-hidden"
                        >
                          <ReservationDetails
                            id={`reservation-details-${booking.id}`}
                            booking={booking}
                            onAction={(row, action) => statusMutation.mutateAsync({ booking: row, action })}
                            pendingStatus={pending?.id === booking.id ? pending.status : null}
                            canMessageCustomer={canMessageCustomer && Boolean(booking.customerId)}
                            messagePending={messagingBookingId === booking.id}
                            onMessageCustomer={() => void handleMessageCustomer(booking)}
                          />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              }}
              footer={
                <Pagination
                  className="px-4 max-md:px-0"
                  page={currentPage}
                  totalPages={totalPages}
                  totalCount={rows.length}
                  itemLabel="reservations"
                  onPageChange={(next) => {
                    if (bookingId) closeBooking();
                    setPage(next);
                  }}
                />
              }
            />
          </Card>
        </TabsContent>
      </Tabs>

      <BookingFiltersSheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        draft={draftFilters}
        onDraftChange={setDraftFilters}
        onApply={setFilters}
        bookings={inCurrentTab}
        properties={properties}
      />

      <CreateBookingDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={handleCreated} />
    </div>
  );
}
