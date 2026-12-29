import { dashboardLoadingCss } from './dashboardLoading'
import { dashboardRowsCss } from './dashboardRows'
import { dashboardSearchCss } from './dashboardSearchView'
import { hostToolbarCss } from './hostToolbar'

/** The style sheet of the local dashboard's document. The hosted app has the same tokens in src/styles.css. */
export function dashboardDocumentCss(): string {
  return `    :root {
      color-scheme: light;
      --ink: #181e25;
      --charcoal: #34393f;
      --muted: #666666;
      --canvas: #ffffff;
      --surface: #f5f5f5;
      --paper: var(--canvas);
      --panel: var(--surface);
      --hairline: #e9e9e9;
      --hairline-strong: #d4d4d8;
      --hairline-strong-hover: #a1a1aa;
      --line: var(--hairline);
      --accent: #0094fc;
      --primary: #171717;
      --primary-hover: #242424;
      --on-primary: #ffffff;
      --accent-soft: #dbeafe;
      --good: #0a7a38;
      --good-soft: #dcf5e2;
      --warn: #9a3412;
      --warn-soft: #ffedd5;
      --danger: #c9372c;
      --shadow: none;
      --shadow-popover: 0 4px 6px rgba(0, 0, 0, 0.08);
      --font-body: "DM Sans", Inter, "Helvetica Neue", Helvetica, Arial, sans-serif;
      --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      --space-xxs: 4px;
      --space-xs: 8px;
      --space-sm: 12px;
      --space-md: 16px;
      --space-lg: 20px;
      --space-xl: 24px;
      --space-xxl: 32px;
      --space-section: 64px;
      --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
      --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        color-scheme: dark;
        --ink: #ededed;
        --charcoal: #ededed;
        --muted: #949494;
        --canvas: #171717;
        --surface: #1c1c1c;
        --paper: var(--canvas);
        --panel: var(--surface);
        --hairline: #2c2c2c;
        --hairline-strong: #4a4a4a;
        --hairline-strong-hover: #666666;
        --line: var(--hairline);
        --accent: #0094fc;
        --primary: #ffffff;
        --primary-hover: #f5f5f5;
        --on-primary: #171717;
        --accent-soft: rgba(147, 197, 253, 0.14);
        --good: #6edb8f;
        --good-soft: rgba(134, 239, 172, 0.12);
        --warn: #fdba74;
        --warn-soft: rgba(253, 186, 116, 0.12);
        --danger: #ffc9bd;
        --shadow: none;
        --shadow-popover: 0 4px 6px rgba(0, 0, 0, 0.08);
      }
    }
    html, body { overflow-x: clip; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      color: var(--charcoal);
      font-family: var(--font-body);
      background: var(--canvas);
    }
    ${hostToolbarCss}
    ${dashboardSearchCss()}
    ${dashboardLoadingCss()}
    ${dashboardRowsCss()}`
}
