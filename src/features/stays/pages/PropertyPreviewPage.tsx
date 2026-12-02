// @ts-nocheck
// Migration marker: ported from JavaScript; props/data shapes are not annotated yet.
// Remove this directive once the file is typed — `npm run typecheck` then enforces it.
import { useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Loader2, MapPin, Pencil } from "@/features/stays/icons";
import { useTeamRole } from "@/hooks/useTeamRole";
import { useBreakpoint } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import StaysButton from "../components/StaysButton";
import StaysCard from "../components/StaysCard";
import StaysPill from "../components/StaysPill";
import PropertyDetailsView from "../components/PropertyDetailsView";
import { getProperty, STAYS_KEYS } from "../api";
import { statusTone } from "../utils/status";

function locationLabel(property) {
  return [property.city, property.region].filter(Boolean).join(", ") || "Location pending";
}

/**
 * Phone-only action bar: the main action follows the thumb instead of sitting
 * in the page header. Same pattern as the settings SaveBar.
 */
function EditListingBar({ onEdit }) {
  return (
    <div
      data-testid="edit-listing-bar"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur"
    >
      <StaysButton variant="primary" block onClick={onEdit}>
        <Pencil size={16} aria-hidden="true" />
        Edit listing
      </StaysButton>
    </div>
  );
}

/**
 * Full-page property preview. The eye action on a property card lands here
 * instead of opening a modal: the same read-only sections now live on a
 * shareable route with the dashboard's full width.
 */
export default function PropertyPreviewPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { hasPermission } = useTeamRole();
  const canEdit = hasPermission("stays.manage");
  const isDesktop = useBreakpoint("md");

  const { data: property, isLoading, isError } = useQuery({
    queryKey: STAYS_KEYS.property(id),
    queryFn: () => getProperty(id),
    enabled: Boolean(id),
    retry: false,
  });

  const backToProperties = () => navigate("/stays/properties");

  if (isLoading) {
    return (
      <div className="max-w-6xl">
        <StaysCard className="flex min-h-[240px] flex-col items-center justify-center gap-3">
          <Loader2 size={26} className="animate-spin text-emerald-600" />
          <p className="text-sm text-slate-500">Loading property details…</p>
        </StaysCard>
      </div>
    );
  }

  if (isError || !property) {
    return (
      <div className="max-w-6xl">
        <StaysCard className="flex min-h-[260px] flex-col items-center justify-center gap-3 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-amber-50 text-amber-600">
            <AlertTriangle size={22} />
          </span>
          <h1 className="text-lg font-semibold text-slate-800">Property not found</h1>
          <p className="max-w-md text-sm leading-relaxed text-slate-500">
            This property may have been removed, or the link is no longer valid.
          </p>
          <StaysButton variant="primary" onClick={backToProperties}>
            <ArrowLeft size={16} aria-hidden="true" />
            Back to properties
          </StaysButton>
        </StaysCard>
      </div>
    );
  }

  const openBuilder = () => navigate(`/stays/properties/build/${property.id}`);
  const showBar = canEdit && !isDesktop;

  return (
    <div className={cn("max-w-6xl", showBar && "pb-24")}>
      <button
        type="button"
        onClick={backToProperties}
        className="-ml-1 mb-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-sm font-medium text-slate-500 transition-colors hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 md:mb-3"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        Properties
      </button>

      <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between md:mb-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="min-w-0 break-words text-xl font-bold text-slate-800 md:text-2xl">
              {property.name}
            </h1>
            <StaysPill tone={statusTone(property.status)}>{property.status}</StaysPill>
          </div>
          <p className="mt-1 flex items-start gap-1.5 text-sm text-slate-500">
            <MapPin size={16} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="min-w-0 break-words">
              {property.type || "Property"} · {locationLabel(property)}
            </span>
          </p>
        </div>
        {canEdit && isDesktop && (
          <div className="flex flex-wrap items-center gap-3">
            <StaysButton variant="primary" onClick={openBuilder}>
              <Pencil size={16} aria-hidden="true" />
              Edit listing
            </StaysButton>
          </div>
        )}
      </div>

      <PropertyDetailsView
        property={property}
        canEdit={canEdit}
        onEdit={(path) => navigate(path)}
      />

      {showBar && <EditListingBar onEdit={openBuilder} />}
    </div>
  );
}
