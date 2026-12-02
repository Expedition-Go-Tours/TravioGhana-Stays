import type { ResolvedTheme } from "@/stores/themeStore";

/** The dashboard's brand-mark treatment in dark mode. */
export const BRAND_LOGO_DARK_FILTER = "brightness(1.55) saturate(1.15)";

/** Keep every TravioGhana logo in step with the resolved dashboard theme. */
export function brandLogoFilter(resolved: ResolvedTheme): string | undefined {
  return resolved === "dark" ? BRAND_LOGO_DARK_FILTER : undefined;
}
