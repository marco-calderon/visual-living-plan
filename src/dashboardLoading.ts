/**
 * Loading states for the dashboard: skeleton rows and search results while nothing has arrived yet,
 * and a small spinner.
 */

/** Title widths per skeleton row, so the placeholder does not read as one repeated block. */
export const ROW_SKELETON_WIDTHS = ['52%', '38%', '61%', '45%', '56%', '34%']

export function dashboardLoadingCss(): string {
  return `
    .dash-skeleton {
      display: block;
      height: 12px;
      max-width: 100%;
      border-radius: 6px;
      background: color-mix(in srgb, var(--ink) 8%, transparent);
    }
    .dash-skeleton.pill { border-radius: 999px; }
    .row-skeleton { display: flex; align-items: center; gap: 14px; height: 52px; border-bottom: 1px solid var(--line); }
    .row-skeleton .skel-ring { width: 22px; height: 22px; flex: none; border-radius: 50%; }
    .row-skeleton .skel-title { height: 14px; }
    .search-skeleton .dash-skeleton + .dash-skeleton { margin-top: 10px; }
    .search-skeleton .skel-heading { height: 15px; width: 44%; }
    .search-skeleton .skel-label { height: 18px; width: 48px; border-radius: 999px; }
    .search-skeleton .skel-where { height: 10px; width: 30%; }
    .search-skeleton .skel-line { height: 12px; width: 86%; }
    .dash-spinner {
      display: inline-block;
      flex: none;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      border: 2px solid color-mix(in srgb, var(--muted) 30%, transparent);
      border-top-color: var(--accent);
      vertical-align: -2px;
    }
    @keyframes dash-spin { to { transform: rotate(360deg); } }
    @keyframes dash-shimmer {
      from { background-position: 100% 0; }
      to { background-position: -100% 0; }
    }
    .dash-spinner { animation: dash-spin 0.8s linear infinite; }
    @media (prefers-reduced-motion: no-preference) {
      .dash-skeleton {
        background: linear-gradient(
          90deg,
          color-mix(in srgb, var(--ink) 8%, transparent) 30%,
          color-mix(in srgb, var(--ink) 4%, transparent) 50%,
          color-mix(in srgb, var(--ink) 8%, transparent) 70%
        );
        background-size: 200% 100%;
        animation: dash-shimmer 1.4s ease-in-out infinite;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .dash-spinner { animation-duration: 1.6s; }
    }
  `
}
