import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui";
import StaysCard from "../components/StaysCard";
import { PROMOTIONS, type PromotionCard } from "../config/promotions";
import { Trash2 } from "@/features/stays/icons";
import { listOffers, STAYS_KEYS } from "../api";

function PromotionCopy({ promotion }: { promotion: PromotionCard }) {
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="text-xl font-bold text-ink">{promotion.title}</h2>
        {promotion.isNew && (
          <span className="rounded-[3px] bg-brand px-2 py-0.5 text-xs font-semibold text-on-brand">New</span>
        )}
      </div>
      <p className="mt-2 max-w-[46rem] text-sm leading-relaxed text-ink/80 sm:text-base">
        {promotion.description}
      </p>
      {promotion.removable && (
        <button
          type="button"
          className="mt-3 inline-flex items-center gap-2 text-sm text-muted transition-colors hover:text-ink"
        >
          <Trash2 size={15} aria-hidden="true" />
          Remove in bulk
        </button>
      )}
    </div>
  );
}

function PromotionMeta({ promotion }: { promotion: PromotionCard }) {
  if (!promotion.meta) return null;
  return (
    <div className="grid gap-1 text-sm leading-relaxed text-ink/80 sm:text-base">
      {promotion.meta.bookDates && (
        <p>
          <span className="font-semibold text-ink">Book dates:</span> {promotion.meta.bookDates}
        </p>
      )}
      {promotion.meta.stayDates && (
        <p>
          <span className="font-semibold text-ink">Stay dates:</span> {promotion.meta.stayDates}
        </p>
      )}
      {promotion.meta.discount && (
        <p>
          <span className="font-semibold text-ink">Discount:</span> {promotion.meta.discount}
        </p>
      )}
    </div>
  );
}

function PromotionRow({ promotion }: { promotion: PromotionCard }) {
  const withMeta = Boolean(promotion.meta);
  return (
    <StaysCard
      className={`rounded-md shadow-none ${
        withMeta
          ? "lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(18rem,0.95fr)_auto] lg:items-center lg:gap-8"
          : "lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-8"
      }`}
    >
      <PromotionCopy promotion={promotion} />
      {withMeta && <PromotionMeta promotion={promotion} />}
      <div className="mt-4 lg:mt-0 lg:justify-self-end">
        {promotion.to ? (
          <Button asChild variant="secondary" className="w-full sm:w-auto lg:min-w-[14rem]">
            <Link to={promotion.to}>Take action</Link>
          </Button>
        ) : (
          <Button type="button" variant="secondary" className="w-full sm:w-auto lg:min-w-[14rem]">
            Take action
          </Button>
        )}
      </div>
    </StaysCard>
  );
}

/**
 * Special Offers landing page — a catalogue of the promotions a property can
 * join. Each Take action button is intentionally inert until its dedicated
 * promotion flow is added.
 */
export default function StaysOffersPage() {
  const { data: offers = [] } = useQuery({
    queryKey: STAYS_KEYS.offers("All"),
    queryFn: () => listOffers(),
    staleTime: 30_000,
  });

  return (
    <div>
      <h1 className="mb-4 text-[1.5rem] font-bold tracking-tight text-ink sm:text-3xl">Special Offers</h1>
      <div className="space-y-5">
        {PROMOTIONS.map((promotion) => (
          <PromotionRow key={promotion.key} promotion={promotion} />
        ))}
      </div>

      {offers.length > 0 && (
        <section className="mt-10">
          <h2 className="text-xl font-bold tracking-tight text-ink">Your promotions</h2>
          <p className="mt-1 text-sm text-muted">Promotions you have created for your properties.</p>
          <div className="mt-4 space-y-3">
            {offers.map((offer) => (
              <StaysCard key={offer.id} className="rounded-md shadow-none">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-semibold text-ink">{offer.name}</h3>
                    <p className="mt-0.5 text-sm text-muted">
                      {offer.promotionKind ? offer.promotionKind.replaceAll("_", " ").toLowerCase() : offer.offerType}
                      {" · "}
                      {offer.discountPercentage}% off
                      {offer.targets?.length ? ` · ${offer.targets.length} propert${offer.targets.length === 1 ? "y" : "ies"}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-surface-strong px-2.5 py-1 text-xs font-semibold capitalize text-ink">
                    {offer.status}
                  </span>
                </div>
              </StaysCard>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
