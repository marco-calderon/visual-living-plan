# MiniMax-inspired document design

## Overview

MiniMax stages itself as a Chinese AI infrastructure brand with a sophisticated dual identity. Marketing surfaces and platform pages anchor in stark white canvas with deep-black typographic emphasis — the brand voice is confident, technical, almost editorial. But each model release gets its own vibrant gradient identity card: M2.7 in volcanic coral-red, Music 2.6 in magenta-pink, Hailuo in deep blue, Speech 2.8 in saturated orange-purple. Together these vibrant tiles read like album covers laid out on the homepage — each one declaring its own product personality.

DM Sans anchors every surface from oversized 80px hero displays down to 12px micro labels. The geometric, slightly humanist character of the face suits both the dense documentation surfaces (where 14px body type carries 1.5 line-height for long-form prose) and the high-impact marketing displays (where -2px letter-spacing tightens 80px headlines). Buttons are universally pill-shaped (`rounded-full`) with a sharp two-tier system: black-pill primary (the dominant CTA) and outline-pill secondary. Cards split into two distinct families: vibrant gradient product showcases (32px corner softening) and quiet white documentation cards (16px corner softening).

**Key Characteristics:**
- Stark monochrome palette — black (`colors.primary`) and white (`colors.canvas`) — broken open by saturated brand-color gradient cards
- Distinct product-color encoding: each model line has its own vibrant brand color (coral M2.7, magenta Music 2.6, blue Hailuo, orange Speech 2.8)
- DM Sans across the entire system; Inter as fallback
- Pill-shaped buttons (`rounded.full`) and pill-shaped tabs everywhere; rectangular forms only inside data tables and dense docs
- Hero typography uses tight 1.10 line-height with -2px letter-spacing for impact
- Documentation surfaces use a 3-column layout: left sidebar nav, center prose body, right table-of-contents
- Black promo banners (`colors.primary`) above the nav for time-bound brand moments

For this app, use the documentation family only. Do not paint plan cards as vibrant product gradients. Keep coral, magenta, blue, and purple as tokens, unused on the plan page.

### Document-first plan page

The plan page reads as one document, not a stack of cards ([ADR 0039](docs/architecture/decisions/0039-document-first-page.md)). Six rules:

- **D1 · Flow.** One column of prose. Top-level blocks are separated by space. A phase and a question for the person also get a hairline above them.
- **D2 · Cards.** A card is only for a block whose content has its own format: code, diffs, diagrams, charts, tables, file trees, API contracts, schemas, JSON, and status updates. See *Card policy* under Layout.
- **D3 · Labels.** A small uppercase eyebrow names a block's kind (`RISK`, `NEEDS YOUR CHOICE`, `DONE WHEN`). The title or prompt under it is the heading.
- **D4 · State.** State is shape plus color, with one glyph set everywhere (`StatusIcon`): an empty ring is pending, a progress ring is active, a check disc is done, a ban is blocked, and an × is failed. Phases, checklist lines, and the editor's status picker use the same glyphs. Counts read `3/6` next to a segmented bar.
- **D5 · Code words.** Paths, symbols, and line ranges are mono. A file change carries a tag (NEW, MODIFY, DELETE, RENAME). A line reference is a cite chip (`L42–58`).
- **D6 · Editable in place.** There is no edit mode. Text opens where it reads with a click; a card opens its own editor where it sits, from its Edit pill, with no frame around it. + under a block adds an empty line below it. Leaving an editor keeps the change on the page; Apply changes makes the version. A block is read-only only when it carries `locked`, or is an answer card (form, questions) that has not set `locked="false"`.
- **D7 · Room.** No two blocks touch. A block after a block gets `--space-md` (a card after a card in a phase) or `--flow-gap` (at the top level); a heading after a data block starts a new part with `--space-xl`. Only endpoints in a row join into one card, on purpose.

### Bars on a phone

On a touch screen up to 720px wide, or up to 500px high, the bars leave while the person scrolls down and come back after 12px of scrolling up, over 200ms with `--ease-out` (`src/hideBars.ts`). That is the title bar on every page, and on a plan page also Plan and Workflow and the buttons at the bottom. At the end of the page the bottom buttons show again. Only a scroll by touch moves the bars, never a jump or new text, and they stay while a menu or the contents is open from one of them. With reduced motion they change at once.

### Dashboard

The dashboard is an app screen, not a document. A person sees at a glance which plan waits on them, and how far every plan is. The hosted app and the local service show the same page, `client/dashboard/`. A toggle, General or Detailed, has two icons side by side with their names in tooltips, and the chosen one is filled with ink. It is at the same position in both views. When the view changes, the old one fades out over 120ms and the new one grows into place over 240ms with `--ease-out`, from 94% into Detailed and from 104% into General. The title bar, the time filter, and the toggle stay still, and the ink slides to the chosen icon. With reduced motion the view changes at once.

- **Bar.** Tabs (All, Waiting, Working, Finished), each an icon with its count and its name in a tooltip, in the shapes and colors of the row status icons, search, one options button, the filter, and the toggle, on one line. Below 980px the tabs go to a second line. Up to 720px the first line has the toggle, the filter, a search button, and the options button, and the search field opens on a line of its own. The options popover holds *Group by project*, *Manage projects*, *Select plans*, and the search options; a blue dot on its button says a search option is on. The numbers of the chosen period and projects sit in the Activity popover in the title bar, not on the page.
- **Filter.** One button beside the toggle, at the same position in both views, with a funnel, the period, and a chevron. Its menu has All, Today, This week, and This month, each with its number of plans, then the projects, each with a check and its number of plans in the period. A period closes the menu. Projects do not, because more than one can be on; *All projects* clears them. With projects chosen, the button names the one or says *2 projects*; up to 980px a round number takes the place of the funnel. It filters General with its tabs and sections, Detailed, and the activity numbers. A plan is in a period when it was used in it, also when it waits on the person: the filter is exact. It starts at Today, and the device keeps the period the person chooses, All too. A filter without plans says so and offers *Show all plans*. Under 375px the funnel goes, or the words when there is a number, and under 355px the words, for the funnel.
- **Rows (General).** One row per plan, split by hairlines, at least 76px high. The progress ring, the name, the question pill, "2 of 7", and the last use are in a column of 248px at the left. A name has at most three lines. The steps are a line of 20px status icons: a green check, a blue ring at work, a blue question mark that waits on the person, a red cross, and a dashed gray circle not started. The line between two steps is green when the first is done. Steps that can run side by side stand together, at most three and then a number. Names are under the icons on a computer when there are 10 columns or fewer. On a phone, or with more steps, one sentence under the icons says where the plan is: "Now", "Waiting for you", "Next", or "Stopped at", with the step in bold. Order is waiting, working, idle, finished, with the newest use first. Finished plans stay 30 days, and one quiet line under the list says so when the time filter is at All.
- **Projects.** Plans sit in one section per project: a head of 45px with the name in bold, the number of plans, and a chevron, with 20px between sections. The whole head collapses its section, and a collapsed head shows how many questions wait inside. A section with a question comes first, then one with an agent at work, then the newest use; "No project" is last. A section shows five plans and every plan with a question, then Show more. A tab hides the sections it leaves empty. The Group by project choice in the options popover brings back the flat list, which also shows when no plan has a project.
- **Manage projects.** Three dots left of a section's chevron open its menu: Edit project and Remove project. "No project" has none. *Manage projects* in the options menu opens the list: one row per project with its plans and last use, and a row opens that project to change its name, color, and icon, or to merge or remove it. A name that another project has turns *Save* into *Merge* and says what happens before anything is sent. Removing asks first, in quiet red.
- **Project color and icon.** Each project has a tile before its name: 28px, 8px radius, a light tint of one of 7 colors with a 17px Lucide icon in the full color, at least 4.5:1 in both themes (`client/dashboard/projectLook.css`). The square tile is not a status, which is round. It is a gray folder until the person chooses, and "No project" has a muted folder without a tile. It shows in the section heads, the filter, the list of projects, *Move to project*, and the frames and buttons of Detailed. The picker has the colors in one line and 126 icons in 9 groups, 7 to a line, in a list that scrolls and opens at the chosen icon, with a search by name. The tile in a section's head is a button that opens it: a dropdown on a computer, a drawer on a phone, and each choice is saved at once. *Edit project* and *New project* have the same picker, and there *Save* or *Create* saves it.
- **Move plans.** A row drags with a mouse at once, or with a finger after it is held for 350 ms. The dragged row keeps its full layout and width, lifts with a shadow, and moves up and down only; its place in the list fades to 35%. The section at that height gets a 2px accent frame and takes the plan, wherever the pointer is sideways. The page scrolls when the row is held near the top or the bottom. Escape, or a drop outside another section, leaves it where it was. A drop shows at once, before the host answers: the row glides from the pointer to its new place over 250ms with `--ease-out` and loses its shadow, and the other rows glide with it. With reduced motion it fades in there. A message at the bottom says where it went. The flat list has no sections, so nothing drags there.
- **Live changes.** When an agent changes a plan while the page is open, the change moves (`src/listMotion.ts`, `client/progress/flowMotion.ts`). Rows, cards, and projects go from their old place to the new one over 300ms, and the project with the change passes over the others. A step's icon shrinks away as the next one grows, the green line draws to the next step over 260ms, and that step's icon changes when the line arrives. A new plan fades in over 200ms where the others made room, and one that is gone fades out in 150ms before the rest closes up. The changed row, or the changed cards on a diagram, are light blue (`--dash-on`) for 1.4 seconds. In Detailed the zoom moves too while nobody chose a view, and a touch of the canvas ends all movement. The first load, a filter, and a change of view do not play it. With reduced motion changes show at once, without the blue.
- **Expand and collapse a project.** An edge moves over the section's rows for 200ms with `--ease-out`, in step with the chevron, and everything below moves with it. A click midway turns it around. With reduced motion it opens and closes at once.
- **Select plans.** It starts only from *Select plans* in the options menu. A round check takes the ring's place, a click anywhere on a row selects it, and a bar at the bottom has the count, *Cancel*, and *Move to project*. A drag of one selected plan takes all of them, with their number on the row's corner.
- **Empty projects.** *New project* in the list of projects makes one. Its section stays above "No project", only on the All tab with the time filter at All, with one quiet line of text in place of rows, also when its plans finished long ago.
- **Project dialogs.** A window in the middle of the screen from 721px. Below that a drawer at the bottom edge, as wide as the screen, with a handle; a swipe down, a tap outside, and Escape close it. The field has the focus on a computer, and the heading on a phone, so the keyboard stays closed.
- **Modals.** The rule for every modal: a window from 721px, a drawer at the bottom edge up to 720px. The Delete question is a drawer as tall as its text, and a tap outside does not close it. Settings is a drawer that leaves 48px of the page in sight, with the sections as a row of pills; a swipe down scrolls a long section first, and closes from the handle or the section's top. A drawer whose request is running goes back up. Menus and popovers are not modals and stay where they open.
- **Open row.** The name is a link to the plan, only as wide as its text. A click anywhere else on the row, open or not, expands or collapses it in place, one row at a time; a finished plan's name does too, since it has no page. The actions keep their own clicks, selecting text in the open row leaves it open, and a press that only closes an open popover or menu does nothing else. The chevron, a 48px wide button, is the same control for the keyboard and screen readers, in the middle of the row's line, and on a phone level with the title's first line. The row grows and shrinks over 200ms with `--ease-out`, in step with the chevron: the rows below move along, and a click midway turns it around. With reduced motion it opens and closes at once. The row opens with its diagram: the Workflow tab's step card and lines from left to right, at one size of 204 by 72px. It scrolls sideways only, opens on the current step, and fades at an edge that has more; a press on it does not close the row. On a phone it goes to both edges of the screen. Under it, muted lines are at the left: the whole name when the row cuts it, the agent or the result, then the start, the version, and the answers, then where a local plan lives. The actions are on the same line at the right, and on a phone on a line below. They are icons only, each named by its label and tooltip: Open plan leads with an arrow in the filled button, and Versions follows with a clock and a chevron, then Move to project with a folder. That one opens a dialog where a tap on a project moves the plan at once, and a field takes a new name. Delete sits apart at the end as a red bin, and asks first.
- **Detailed.** Every diagram of the filter on one canvas, a frame per project. The canvas is not infinite: it stops when the content reaches the window's margin, and zooming out stops when all of it is in view. The filter, the toggle, and a button per project float over the top (on a computer in one line, on a phone the projects are under the toggle), the zoom buttons over the bottom left, and a map over the bottom right on a computer. Under 42% zoom the cards show only their icon, larger. It is read-only: search, selection, and actions are in General.
- **Links.** A step opens the plan at that step, and a name opens the plan. A finished plan has no page, so neither is a link.
- **Color.** Blue marks only what needs the person or is live: a waiting question, a connected agent. An idle ring is gray `#71717a` (dark `#949494`), a finished one is a green check `#0a7a38` (dark `#4ade80`), an interrupted one is amber `#8a5300` (dark `#f5c451`). The ring changes shape too, so color never carries the status alone.
- **Touch.** Every control is at least 44px high, and fields use 16px text so iOS does not zoom.

## Colors

### Brand & Accent
- **Brand Coral** (`colors.brand-coral`): `#ff502e`. Editorial emphasis only, such as a 2px left rule. Not a button fill. The older `#ff5a36` does not appear on the measured site.
- **Brand Magenta** (`colors.brand-magenta`): `#e83e8c`.
- **Brand Blue** (`colors.brand-blue`): `#2563eb`.
- **Focus Blue** (`colors.focus-blue`): `#0094fc`. Product focus rings and accent borders. Article links stay brand blue.
- **Brand Blue 700** (`colors.brand-blue-700`): `#1e40af`. Documentation tag and reference text.
- **Brand Cyan** (`colors.brand-cyan`): `#67e8f9`.
- **Brand Blue 200** (`colors.brand-blue-200`): `#dbeafe`. Code badges, info-tag backgrounds.
- **Brand Purple** (`colors.brand-purple`): `#7c3aed`.

### Surface
- **Canvas White** (`colors.canvas`): `#ffffff`. Primary page background.
- **Surface** (`colors.surface`): `#f5f5f5`. Card background, distinct from the canvas. Subtle section backgrounds, search-pill rest, sidebar-nav active state.
- **Surface Soft** (`colors.surface-soft`): `#fafafa`. Quieter section divisions.
- **Hairline** (`colors.hairline`): `#e9e9e9`. 1px input border and primary divider. Solid form of black at about 9% on white.
- **Hairline Soft** (`colors.hairline-soft`): `#f0f0f1`. Quieter table-row divider.
- **Hairline Strong** (`colors.hairline-strong`): `#d4d4d8`. Outline (secondary) button border. Hover `#a1a1aa`. Never use ink for a button border: it reads as a heavy black ring in light mode and a white ring in dark mode.

### Text
- **Ink** (`colors.ink`): `#181e25`. Primary headline and prose. The body reset before that class is `#18181b`.
- **Ink Strong** (`colors.ink-strong`): `#000000`.
- **Charcoal** (`colors.charcoal`): `#27272a`. Body text.
- **Slate** (`colors.slate`): `#3f3f46`. Secondary text, metadata.
- **Steel** (`colors.steel`): `#666666`. Secondary and tertiary text, table headers, sidebar inactive items.
- **Stone** (`colors.stone`): `#a1a1aa`. Muted captions and tab inactive labels.
- **Muted** (`colors.muted`): `#a1a1aa`. Footer link text.

### Semantic
- **Success Background** (`colors.success-bg`): `#dcfce7`.
- **Success Text** (`colors.success-text`): `#166534`.
- **Error** (`colors.error`): `#ef4d3e`. Error text on light labels is `#c9322a` on `#fff4f0`.
- **Success** (`colors.success`): `#04b54b`. Success text `#0a7a38` on `#dcf5e2`.
- **Primary** (`colors.primary`): `#171717`. Near-black pill buttons. Hover `#242424`. Active `#000000`.
- **On primary** (`colors.on-primary`): `#ffffff`.
- **On dark** (`colors.on-dark`): `#ffffff`.
- **Footer bg** (`colors.footer-bg`): `#171717`.

### Status and change tags

Tints for change tags, method and status badges, health, and status glyphs. Each pair is a background and its text. Every pair has a dark value; the text keeps 4.5:1 on its tint in both themes.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--tag-add-bg` / `--tag-add-fg` | `#dcf5e2` / `#0a7a38` | `#0f2e1b` / `#4ade80` | NEW, GET, 2xx, On track |
| `--tag-mod-bg` / `--tag-mod-fg` | `#fff3d6` / `#8a5300` | `#33270a` / `#f5c451` | MODIFY, PUT and PATCH, 4xx, At risk, PK, note markers |
| `--tag-del-bg` / `--tag-del-fg` | `#fff4f0` / `#c9322a` | `#3a1612` / `#ff8a7a` | DELETE, the DELETE method, 5xx, Off track |
| `--tag-info-bg` / `--tag-info-fg` | `#dbeafe` / `#1e40af` | `#12294a` / `#a8cdff` | RENAME, POST, 3xx, cite and FK chips |
| `--tag-purple-fg` | `#6d3fd6` | `#a98bff` | JSON booleans |
| `--rule-note` · `--rule-tip` · `--rule-risk` · `--rule-warning` · `--rule-decision` | `#a1a1aa` · `#0a7a38` · `#c9322a` · `#c98a00` · `#0094fc` | `#6e6e6e` · `#4ade80` · `#ff8a7a` · `#f2c94c` · `#0094fc` | A callout's left rule and eyebrow |
| `--status-active` · `--status-blocked` | `#0094fc` · `#c98a00` | `#0094fc` · `#f2c94c` | Active and blocked glyphs and bar segments |
| `--data-head-bg` | `var(--surface)` | `#222222` | A data card's header strip, kept apart from the canvas in dark mode |
| `--mark` | `#fff1b8` | `#4a3d0a` | Marked lines and passages |

Dark document, measured on the product theme (`data-product-color-mode=dark`), not an inversion of the light page:
- Canvas `#171717`, surface `#1c1c1c`, elevated `#262626`, hairline `#2c2c2c`, hairline strong `#4a4a4a` (hover `#666666`), ink `#ededed`, secondary text `#949494`.
- The primary pill inverts: `#ffffff` fill, `#171717` label, same 36px height. Links and focus use `#0094fc`.

## Typography

**DM Sans** for product UI and articles. Fallbacks: Helvetica Neue, Helvetica, Arial. Outfit is the marketing display face and stays off plan and account screens. No italic. Emphasis is weight 500/600/700. Code uses JetBrains Mono.

| Token | Size | Weight | Line Height | Letter Spacing | Use |
|---|---|---|---|---|---|
| hero-display | 80px | 600 | 1.10 | -2px | Homepage hero |
| display-lg | 56px | 600 | 1.10 | -1.5px | Section openers |
| heading-lg | 40px | 600 | 1.20 | -1px | Sub-page headlines |
| heading-md | 32px | 600 | 1.25 | -0.5px | Subsection headers |
| heading-sm | 24px | 600 | 1.30 | 0 | Card titles, feature headers |
| card-title | 20px | 600 | 1.40 | 0 | Product-card titles |
| subtitle | 18px | 500 | 1.50 | 0 | Section subtitles |
| body-md | 16px | 400 | 1.50 | 0 | Primary body |
| body-md-bold | 16px | 700 | 1.50 | 0 | Body emphasis |
| body-sm | 14px | 400 | 1.50 | 0 | Secondary body, table cells, navigation |
| body-sm-medium | 14px | 500 | 1.50 | 0 | Active sidebar nav, button labels |
| caption | 13px | 400 | 1.70 | 0 | Captions |
| caption-bold | 13px | 600 | 1.50 | 0 | Badge labels |
| micro | 12px | 400 | 1.50 | 0 | Chip labels |
| button-md | 14px | 500 | 1 | 0 | Pill button labels |
| eyebrow | 12px | 600 | 1.40 | 0.08em, uppercase | Block kind labels, data card captions, the plan header |

Plan titles use heading-sm or card-title, not hero-display. Body uses body-md.

## Layout

- Base unit 4px. Tokens: xxs 4, xs 8, sm 12, md 16, lg 20, xl 24, xxl 32, xxxl 40, section-sm 48, section 64, section-lg 80, hero 96.
- Documentation cards pad 16px (`space-md`). A card nested inside another card pads 12px (`space-sm`). Entries sit 16px apart. A row gaps 12px (`space-sm`). The page column is 720px by default, 1120px when wide, or the available width when full. Cards and prose use that column. A pipe table wraps cell text between words and keeps inline code on one line. It scrolls sideways only when its columns still do not fit. A data-table cell, column, or whole table can wrap, or wrap inside a percentage of the table. Data-table cells without that stay on one line and still scroll.
- No blueprint grid. No noise overlay.
- Flow (`--flow-gap`): 24px between top-level blocks. 32px, a hairline, and 24px of padding above a phase and above a choice, form, questions block, or approval.

### Card policy

| Block | Card | Treatment |
|---|---|---|
| phase | No | Hairline above, a 28px step circle that carries the status, 20px title, body aligned to the title |
| callout | No | 2px left rule in the kind's color, eyebrow `KIND · TITLE`, no fill |
| checklist | No | Eyebrow title, `n/m` count pill, segmented bar, rows split by soft hairlines |
| choice, form, questions, approve | No | Eyebrow kind, prompt heading, controls. Choice options are controls, so each keeps a hairline frame |
| Tabs, Compare, Properties | No | Layout only |
| Markdown table, DataTable | Yes | Hairline frame, surface header row |
| code, diff, AnnotatedCode | Yes | Data card |
| Mermaid, workflow, BarChart, LineChart | Yes | Data card |
| FileTree, Endpoint, DataModel, JsonView | Yes | Data card |
| Update | Yes | Canvas card with a health pill, no header strip |
| `Box surface="panel"` | Yes | The author asked for a panel |

A **data card** has a hairline frame, a 12px radius (`--data-card-radius`), a surface header strip with the title and its counts, and a canvas body. A **panel** (surface fill, 16px radius) stays for `<Box surface="panel">` and editor chrome. A card never sits inside another card.

## Elevation

Flat by default. Hairline border, no shadow, on documentation cards. Level 2 shadow `rgba(0,0,0,0.08) 0px 4px 6px` only on popovers and dropdowns. Level 4 `rgba(36,36,36,0.08) 0px 12px 16px -4px` on modals.

## Shapes

| Token | Value | Use |
|---|---|---|
| rounded.xs | 4px | Code chips |
| rounded.sm | 6px | Compact controls |
| rounded.md | 8px | Inputs |
| rounded.lg | 12px | Data cards, choice option rows, recommendation tiles |
| rounded.xl | 16px | Documentation cards |
| rounded.xxl | 20px | Larger panels |
| rounded.xxxl | 24px | Feature tiles |
| rounded.hero | 32px | Not used on the plan page |
| rounded.full | 9999px | Buttons, pill tabs, badges |

## Components to apply

- **button-primary**: `#171717` pill, white text, 36px height, 14px medium, full pill. Hover `#242424`. Active `#000000`. On a dark canvas the fill inverts to white and the label to `#171717`.
- **button-secondary** (outline): transparent pill, ink text, 1px `hairline-strong` gray border (`#d4d4d8` light, `#4a4a4a` dark), 36px height. Hover fills with surface and steps the border to `hairline-strong-hover` (`#a1a1aa` light, `#666666` dark). The border stays gray in both themes, never ink or white.
- **button-accent** (Approve, Comment on, Send): `--accent-fill` pill with `--on-accent` label. Hover `--accent-fill-hover`, active `--accent-fill-active`. `src/theme.ts` derives all three from the accent. The label is white or a deep accent-tinted ink, whichever contrasts more, and each state stays at least 4.5:1. The default `#0094fc` takes the `#1b2b37` label in both themes. Never put `--paper` or a fixed white on an accent fill.
- **button-tertiary**: canvas fill, hairline border, 36px height, pill.
- **button-danger**: `#fff4f0` fill, `#c9322a` text, `#ef4d3e` border, 36px height, pill.
- **button-ghost**: transparent pill, no border, ink icon or label, 36px height. Hover mixes 6% ink into the background. An icon-only ghost is a 36px circle; an icon with a chevron keeps the pill and horizontal padding.
- **card-base**: a panel uses surface (`#f5f5f5`) so it is visibly different from the white page. 16px radius, 16px padding, 1px hairline. On the plan page only `<Box surface="panel">` and editor chrome use it; prose blocks have no card (see Card policy).
- **data-card**: hairline frame, 12px radius, surface header strip (40px, 13.5px, title in ink 600 plus steel counts), canvas body. Rows inside split by `hairline-soft`.
- **data-table-editor**: the data card in the block editor. The label sits in the `--data-head-bg` strip with the row count and a remove button. The header row is in `surface-soft`, and each header is an input with a chevron that opens the column menu. Rows are split by `hairline-soft`, with soft vertical hairlines between columns. The active cell has a 1px accent outline, like a markdown table's active cell. The add-row and add-column bars are add-bars, the same as the markdown table's; they show on hover or focus, and always on touch. A wide table scrolls sideways inside the card.
- **eyebrow**: the eyebrow type token in steel. A callout's eyebrow takes its rule color.
- **count-pill**: 22px tall, `hairline-strong` outline, mono 11.5px, `done/total`. Beside a segmented bar of 4px segments with 3px gaps, one per item, colored by the item's state.
- **change-tag**: mono 10.5px 600, 18px tall, 4px radius, on the tag tint. Text is NEW, MODIFY, DELETE, RENAME; a screen reader hears Added, Modified, Deleted, Renamed.
- **cite-chip**: mono 11px on `--tag-info-bg`, for line ranges and foreign keys.
- **code-inline**: mono at 0.9em on `--code-inline-bg`, 0.1rem by 0.35rem padding, 0.35rem radius. Wraps anywhere in prose and stays on one line in a table cell. One rule draws it on the page and in the block editor, so code in open text keeps its place, size, and type.
- **health-pill**: 24px pill with a trend glyph: On track, At risk, Off track.
- **fact-chip**: 28px outline pill with a bold number, for the plan header (`Phase 2 of 6`, `1/6 phases done`, `3 open questions`).
- **block-tools**: 26px outline pill, a pencil with *Edit*, beside a card's first line while the pointer or focus is on it (a tap on a touch screen) and the plan can be edited. Text has none: a click opens it. Never shown on a locked block, in comment mode, or in print.
- **add-bar**: an 8px gray bar with a 10px + (its cross about 6px), 6px radius, ink at 7% (13% on hover), in the middle of the gap under the block under the pointer and as wide as it: text, cards, and phases alike. Every + bar has this height, `--add-bar-size`: under a block, under a phase, and a table's add-row and add-column bars (a column bar's width), in a narrow gap too. Its click target reaches 3px past it where the gap has room, and no further than its own edges where it does not. One bar shows at a time: inside a phase it is under the block under the pointer, and the phase's own shows on its title row and in the gap under the phase. Not under an open editor or text that is opening, nor under the plan's last block (add-block is there). Never shown in comment mode or in print. The grip's menu has the same action as *Add below*, and A does it from the keyboard.
- **block-editor**: the block's editor in its place, with no frame, ring, wash, or bar: text keeps its look, and a card shows only its own editor, with the caret in its first field (in its code for a code block). Fields show focus by their border alone. The card's own delete is a 24px button with a 14px trash in `#ef4d3e`, inside the card's top right corner; its options keep muted ones. A pipe table opens as the same card it reads as, in the same place: hairline edge, 12px radius, steel 13px header on the data header fill, rules between rows only, the page's type; its column menus show over the header's right ends on hover. While a table or a data table is open, + for a row and + for a column show the whole time, as add-bars. A double click on text opens it with the word selected, a triple click with its line. A press or a Tab outside it, or Escape, keeps what was typed, and the first key counts in the apply-bar. A bar (Cancel, Done) shows only when the edit does not render. The empty line with the caret shows *Type / to add a block* in muted text; the line the editor keeps under a card does not show.
- **apply-bar**: sticky at the bottom of the plan column while changes are not applied: canvas, hairline-strong border, shadow, 16px radius. A count (`2 changes not applied`), a muted note, a ghost Discard, and a primary *Apply changes*. After the agent writes, the note reads *The agent updated the plan. Your changes are kept on top of it.* When changes overlap, the title is `N of your changes overlap the agent's`, and a list under the bar (hairline top border, scrolls past 32vh) has one row per block: its name in ink 600, `in <phase>` and `Yours: …` in steel, and two secondary pills, *Keep mine* and *Keep the agent's*. Apply stays disabled until every row is chosen. Below 1000px the bar sits above the corner buttons.
- **add-block**: full-width dashed hairline button, muted *+ Add a block*, after the plan's last block, with 32px under it.
- **text-input**: canvas fill, hairline border, 8px radius, 36px height. Focus ring is 2px `#0094fc` and appears on `:focus-visible` with no delay.
- **badge-success**, **badge-new**, **badge-beta** as specified, pill shaped.
- **view-bar**: Plan and Workflow, in a 44px full pill that floats 8px under the title bar, centered. Canvas at 65% with a 16px background blur, hairline border, level 2 shadow. Each tab is a 36px pill with a 16px icon and its label; the selected one is the black pill. Page content starts below it and scrolls under it. Solid canvas under reduced transparency; hidden in print and behind a maximized diagram.
- **workflow-canvas**: on the Workflow tab the diagram fills the window under the title bar, edge to edge, with no frame, and the page does not scroll. The view-bar floats over it. The zoom buttons (left) and the small map (right) sit 72px above the bottom, over the corner buttons; in a window under 480px tall the zoom buttons are a row beside Contents. The contents are a drawer there at every width. The steps run from left to right; in a window up to 480px wide, a phone held upright, they run from top to bottom. A stack too long to read whole opens at 75% with the running step under the view-bar; Fit View and a turn of the phone show all of it. Returns to an earlier step run beside the stack, at its left.
- **messages-pane**: the chat with the agent, beside the plan and never over it. Full height under the title bar, on the right by default, on the left with its header button, 360px wide and resizable from 300 to 560px at its inner edge. A hairline on the plan's side, no shadow. The column, the contents, the view-bar, the diagram, and the corner buttons move clear of it together in 220ms, and the reading place holds. Closed, it is a round 48px button with a chat icon at the right, over Comment and Approve and in a review level with Contents on a phone. The bar with *Apply changes* goes over it up to 1000px wide. A ring turns around it while the agent works on a message. When a reply waits it is a blue pill with "New reply" (white on `#0b6fc7`). On the Workflow tab the small map goes over it, or beside it in a window under 480px tall. Below 720px it is a sheet on the lower half of the window, with a handle to make it full height or close it. A new part fixed to the window uses `--pane-left`, `--pane-right`, and `--pane-bottom`.
- Tabs: underline segmented tabs or black pill tabs. Settings on the local page is an icon pill in the title bar.

## Do

- The near-black pill is the primary action. One primary button per form.
- Brand coral stays off body text, off plan cards, and off standard buttons.
- Pill buttons only. Icons inside a button are 16px, `currentColor`, and decorative unless they are the only label.
- DM Sans on product UI, JetBrains Mono for code. Outfit stays on marketing titles.
- Keep prose blocks flat. Give a card only to data with its own format.
- Show state with shape and color together, and give every tag and glyph a text name for screen readers.
- Let a wide tree, table, or code block scroll inside its own card, never the page.

## Don't

- Don't use the blueprint background.
- Don't make cards the same color as the page.
- Don't put gradient backgrounds on standard buttons or plan cards.
- Don't introduce a second display typeface.
- Don't use heavy shadows on cards.
- Don't nest a card inside a card.
- Don't wrap a phase, callout, checklist, choice, form, questions block, or approval in a card.
- Don't put a fill behind a callout. Its rule and eyebrow carry the kind.
