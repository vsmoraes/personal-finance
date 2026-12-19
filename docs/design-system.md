# Design system

Personal Finance uses its own small design system, built for this app and nothing else. It has no UI library underneath: tokens are CSS custom properties, components are plain React, charts are hand-drawn SVG. Everything here is also laid out visually, component by component, on the design canvas the redesign was reviewed on.

![Summary, Transactions, Budgets, Plan and Reports in light and dark](screenshots/redesign/overview.png)

## Principles

1. **Each colour has one job.** Green means you can tap it. Red means a problem or a loss. A category colour means that category and nothing else. Everything else is grey. Income gets a plus sign, not a colour.
2. **Content first, chrome floats.** Screens are inset grouped lists and cards on a grey background. Only things that float above content (the tab bar, the add button, the toolbar buttons, menus, toasts) are glass.
3. **One way to do each thing.** Adding a transaction is always the green + beside the tab bar. Everything that is not one of the five tabs is in the avatar menu. Creating and editing open the same sheet. Destructive actions always ask first, with Cancel and a red button.
4. **Say it in words.** "€112.00 over", "About €198 a day for the next 12 days", "€12,000 less than without the New Car what-if". A number alone is never the whole message.
5. **Loading looks like the content.** Screens show skeletons in the shape of what is coming, never a spinner in the middle of the page.
6. **Big numbers must not break.** Hero amounts shrink to fit, chart axes scale to any amount, and every single-column layout is checked at 320px wide.

## Source

| File                                     | What it holds                                                                                                                                |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/src/ui/tokens.css`             | Every colour, font, radius and spacing token, for light and dark, plus the ten category colours.                                             |
| `apps/web/src/ui/components.css`         | Styles for every component. Uses only tokens.                                                                                                |
| `apps/web/src/ui/app.css`                | The few layouts used on one screen only (login, the account button, Needs Attention).                                                        |
| `apps/web/src/ui/components.tsx`         | Buttons, page, sections, lists, rows, controls, progress bars, empty states and skeletons.                                                   |
| `apps/web/src/ui/overlays.tsx`           | Sheet, alert, menu and toasts.                                                                                                               |
| `apps/web/src/ui/charts.tsx`             | Pace chart, forecast chart and year bars.                                                                                                    |
| `apps/web/src/ui/icons.tsx`              | Line symbols on a 24-point grid.                                                                                                             |
| `packages/domain/src/appearance.ts`      | The category palette, the symbols a category can use, and how each built-in category looks. Shared by the app, the seed and assistant tools. |
| `apps/web/src/shared/category-icons.tsx` | `CategoryTile` and `categoryAppearance`, which also maps categories saved before the redesign onto the palette.                              |

## Foundations

### Colour

| Token                            | Light                 | Dark              | Job                                      |
| -------------------------------- | --------------------- | ----------------- | ---------------------------------------- |
| `--action`                       | #34C759               | #30D158           | Fill of things you tap: + , ✓, switches. |
| `--action-text`                  | #008932               | #30D158           | Text of things you tap.                  |
| `--action-tint`                  | rgba(52,199,89,.15)   | same              | Tinted buttons and selected states.      |
| `--alert` / `--alert-text`       | #FF383C / #E9152D     | #FF383C / #FF6165 | Over budget, losses, destructive.        |
| `--background`                   | #F2F2F7               | #000000           | Page.                                    |
| `--surface`                      | #FFFFFF               | #1C1C1E           | Cards, lists, sheets.                    |
| `--label` and two lighter labels | system greys          | system greys      | All other text.                          |
| `--fill`                         | rgba(118,118,128,.12) | same, stronger    | Controls and skeletons.                  |

The ten category colours are brown, orange, purple, blue, yellow, indigo, teal, cyan, mint and gray. Green, red and pink are left out so a category never looks like a button or a warning. Symbols on a tile are white, except dark on yellow. A category stores the light hex; dark mode shows its dark partner.

### Type

The system font for text and its rounded variant, with tabular figures, for money.

| Style       | Size / line | Weight   |
| ----------- | ----------- | -------- |
| Large Title | 34 / 41     | bold     |
| Title 1     | 28 / 34     | regular  |
| Title 2     | 22 / 28     | bold     |
| Title 3     | 20 / 25     | semibold |
| Headline    | 17 / 22     | semibold |
| Body        | 17 / 22     | regular  |
| Callout     | 16 / 21     | regular  |
| Subhead     | 15 / 20     | regular  |
| Footnote    | 13 / 18     | regular  |
| Caption 1   | 12 / 16     | regular  |
| Caption 2   | 11 / 13     | regular  |

Money: entry 60, hero 52 with the currency symbol at half size in a secondary label, total 34, row 17 semibold with no symbol, detail 15. Phones never get an input under 16px, so they never zoom.

### Shape and space

Radii: tile 8, keyboard key 10, small control 17, control 22, card 26, tab bar 31, sheet 38. Spacing steps: 4, 8, 12, 16, 24, 32, 44. Glass is blur 18 with 180% saturation over 66% white (dark: 62% near-black), only for floating controls.

### Writing

Title Case for titles, buttons and section headers in English; sentence case for everything else, and for every title in Spanish and Portuguese. A button says what it does ("Move €50 from Groceries"), and the toast after it uses the same verb ("Moved €50 from Groceries to Dining for this month"). Errors say what happened and what to do, without apologising.

## Components

- **Page**: large title, optional subtitle or a title that opens a menu (the month on Summary, Transactions and Budgets; the year on Plan), and up to two glass buttons at the top right. The add button is never in the top bar.
- **Tab bar**: floating glass capsule with Summary, Transactions, Budgets, Plan and Reports, and a separate green + for New Transaction (62px, 56px on phones). Labels shrink slightly on narrow phones rather than being cut short.
- **Avatar menu**: account switching (when there is a household), Household, Settings, Connected Apps and Sign Out in red.
- **Lists**: inset grouped, with hairlines that start where the text starts after a tile. Rows can carry a subtitle, a trailing value, a chevron, or a progress bar underneath.
- **Sheets**: ✕ on the left, the title, a green ✓ on the right that stays grey until the form is valid. The first field is focused. Escape and the scrim close them.
- **Alerts**: a title, one line of consequence, Cancel and a red action.
- **Menus**: glass, with headings, separators, a check mark for the current choice and red for destructive items. Arrow keys move through them.
- **Toasts**: small glass messages above the tab bar, with an optional Undo, that slip away after a few seconds.
- **Controls**: segmented control, switch, stepper, native select with a chevron, search field, the month picker, colour swatches and symbol picker.
- **Progress bar**: the category colour up to the limit, then red after a small gap for the part over.
- **Empty states**: a symbol, a title, one sentence, and the first action.
- **Skeletons**: `SkeletonList` (rows with or without tiles and bars), `SkeletonHero`, `SkeletonChart`, `SkeletonFigures` and `SkeletonScreen` for app start. Each group is announced once as loading; the blocks themselves are hidden from assistive tech. They shimmer unless reduced motion is on.

## Charts

All charts are SVG with a text label for assistive tech, scale to any amount, and draw text in label colours, never series colours.

- **Pace**: cumulative spending that counts toward budgets, against a dashed even-pace line, with Today marked. Fed by one call to `GET /reports/daily`.
- **Forecast**: cumulative savings across the year, dashed without the chosen what-if and solid with it, with a wedge between them. Fed by one call to `GET /reports/forecast`, which returns both lines and every what-if's effect.
- **Year bars**: money in (tertiary label) and spending (label) for each month.
- **Net bars**: net saved each month from a zero line; months below zero in red.
- **Where It Went**: category-coloured bars, longest first.
- **Month table**: a real table with a sticky month column that scrolls sideways on narrow screens.

## Screens

- **Summary**: Left to Spend with the pace chart, Needs Attention (an overspent category, with a one-tap move from a category that has room, for this month only), the three budgets closest to their limit, and recent transactions.
- **Transactions**: search, All / Expenses / Income, a filter sheet for category, amount and order, totals for everything that matches, day groups, and Load More. Transactions are a ledger: a saved one opens read-only, with its category, note and budget inclusion editable and a Reverse action. A reversal is a linked negative entry; the original's amount is struck through and both stay in the history.
- **Add sheet**: Expense or Income, a positive amount, one category list of that kind (no category is guessed), payee, date, Count in Budget and note.
- **Budgets**: the month's total with what is left and days to go, every budgeted category with its bar, and Not Budgeted categories with Set Budget.
- **Plan**: looks ahead. Savings by the end of the year, what-ifs (one on at a time, each showing its effect) and the costs that repeat every month.
- **Reports**: looks back. A year's money in, spending, net saved and savings rate; money in against spending; net saved by month; a month-by-month table with budget status; and where the money went, with the full category report one tap away.
- **Settings**: Your Settings (appearance, language, date format; the same in every account) and the account's settings (currency, number format, timezone, first day of week, import defaults; shared with everyone in it), each saved as it changes. Then Categories, Rules, Repeating Costs, What-Ifs, Import, Household and Connected Apps.

## API support for the screens

The API gives each screen what it needs in a handful of calls, and each of these is available to assistants too:

- `GET /api/v1/reports/daily?year&month` returns one row per day with `budgetedExpenses`, the spending that counts toward budgets. Monthly and category rows carry it as well. Assistants see the pace in `get_budget_status`.
- `POST /api/v1/budgets/move` moves part of one category's budget to another for a single month, in one transaction. Assistants use `move_budget`.
- `GET /api/v1/reports/forecast` also returns `baseline` (the year without the chosen what-if) and `scenarioImpacts` (each what-if's effect on the year). Assistants see both in `get_forecast`.
- `POST /api/v1/transactions/reverse` reverses up to 500 transactions together, or none if any changed. Assistants use `reverse_transaction`.
- `GET` and `PATCH /api/v1/preferences` hold each person's language, appearance and date format, apart from the account's settings.

Reports also read each month and category from an index built once per request instead of scanning every transaction for each one, and copying budgets and previewing rules load their lists once.
