# Design system

Personal Finance uses its own small design system, built for this app and nothing else. It has no UI library underneath: tokens are CSS custom properties, colour schemes are worked out in the browser, components are plain React, and charts are hand-drawn SVG and HTML.

![Summary, Transactions, Budgets, Plan and Reports in light and dark](screenshots/redesign/overview.png)

![Summary on a wide screen, with the sidebar](screenshots/redesign/desktop-summary.png)

## Principles

1. **60:30:10.** Calm tinted neutrals carry the page, the cards and the glass (60). One deep structure colour carries the hero header, text, budget bars and chart lines (30). One vivid accent is kept for what you act on: the add button, the current tab, the main button on a screen, switches that are on, chosen states, links and highlighted figures (10). Red means a problem or a loss, green a gain, and a category colour means that category and nothing else.
2. **Frosted glass over a quiet page.** The page is plain neutral fading into a faint accent tint at the bottom. Cards, lists, the tab bar, the sidebar, sheets and menus are frosted glass: see-through, blurred, with a bright top edge, a soft sheen and a hairline border.
3. **One way to do each thing.** Adding a transaction is the accent + beside the tab bar on a phone and Add Transaction in the sidebar on a wide screen. Everything that is not one of the five places is in the avatar menu or Settings. Creating and editing open the same sheet. Destructive actions always ask first.
4. **Say it in words.** "R$112.00 over", "About R$154.66 a day keeps you on budget", "This takes Groceries over budget." A number alone is never the whole message, and every chart has a sentence for assistive tech.
5. **The ledger reads as one story.** A reversed transaction and the entry that cancels it are both kept, but every list shows them as one line: the original, struck through, marked Reversed.
6. **Loading looks like the content.** Screens show skeletons in the shape of what is coming, never a spinner in the middle of the page.

## Source

| File                                     | What it holds                                                                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/src/ui/tokens.css`             | The default scheme's roles for light and dark, status and category colours, fonts, radii and spacing, and the roles components use. |
| `apps/web/src/ui/scheme.ts`              | Colour schemes: every role worked out from a neutral family and an accent, with contrast checks, and applying one to the page.      |
| `apps/web/src/ui/components.css`         | Styles for every component, the hero, the tab bar, the sidebar and the account cards. Uses only tokens.                             |
| `apps/web/src/ui/app.css`                | The few layouts used on one screen only.                                                                                            |
| `apps/web/src/ui/components.tsx`         | Buttons, page and hero, sections, lists, rows, controls, progress bars, empty states and skeletons.                                 |
| `apps/web/src/ui/overlays.tsx`           | Sheet, alert, menu and toasts.                                                                                                      |
| `apps/web/src/ui/charts.tsx`             | Pace, forecast, daily spending and the budget ring.                                                                                 |
| `apps/web/src/ui/report-charts.tsx`      | The Reports charts: month bars, the category split, the savings rate line, the day calendar and sparklines.                         |
| `apps/web/src/ui/icons.tsx`              | Line symbols on a 24-point grid.                                                                                                    |
| `packages/domain/src/appearance.ts`      | The category palette and symbols, how each built-in category looks, and the colour scheme IDs and their validation.                 |
| `apps/web/src/shared/category-icons.tsx` | `CategoryTile` and `categoryAppearance`.                                                                                            |

## Colour

### Schemes

A scheme is a neutral family plus one accent. From those, `scheme.ts` works out every role for light and dark, pushing each text pairing until it reaches at least 5:1 contrast (tested for every preset and for custom schemes across the whole hue circle). Six schemes come from tested 60:30:10 combinations:

| Scheme       | Neutrals | Accent                       |
| ------------ | -------- | ---------------------------- |
| Zinc Purple  | zinc     | purple (default)             |
| Slate Indigo | slate    | indigo                       |
| Navy Blurple | navy     | blurple                      |
| Navy Gold    | navy     | gold, with dark text on it   |
| Slate Pink   | slate    | pink (households start here) |
| Stone Teal   | stone    | teal                         |

A custom scheme is a neutral family (zinc, slate, stone or navy), an accent hue and a vibrancy (soft, standard or vivid), stored as `custom:<neutral>:<hue>:<vibrancy>`. Each person chooses theirs in Settings; a household has its own, chosen by any member. With Use Each Account's Colours on (the default), switching to a household switches to its colours, so it is always clear which account is open.

### Roles

| Role                                    | Zinc Purple light         | Dark                      | Job                                                           |
| --------------------------------------- | ------------------------- | ------------------------- | ------------------------------------------------------------- |
| `--canvas`, `--canvas-tint`             | #FAFAFC, #F4ECFE          | #09090C, #1A1124          | The page, fading into the tint at the bottom.                 |
| `--surface`, `--surface2`, `--line`     | #FFFFFF, #F3F4F8, #E4E4E8 | #18181D, #27272C, #323238 | Solid surfaces, grouped rows, hairlines and empty tracks.     |
| `--glass`, `--glass-strong`             | white at 50% / 70%        | zinc at 45% / 70%         | Frosted cards, lists, bars and sheets.                        |
| `--ink`, `--ink2`                       | #18181D, #57575D          | #F5F5F7, #9E9EA4          | Text.                                                         |
| `--hero-from`, `--hero-to`              | #18181D → #26262B         | #18181D → #212126         | The hero header. Text on it is white.                         |
| `--brand`                               | #18181D                   | #E4E4E8                   | The structure colour: budget bars, chart lines and bars.      |
| `--accent`, `--on-accent`               | #9833E6, white            | #B364FC, #100A18          | What you act on.                                              |
| `--brand-text`                          | #8C20D8                   | #C38EFB                   | Links and highlighted figures.                                |
| `--accent-soft`, `--accent-soft-ink`    | #EFE4FE, #8000CA          | #3C2753, #D4B3FB          | Larger chosen things: the chosen day, the what-if that is on. |
| `--positive`, `--negative`, `--warning` | #21763C, #BA2B2E, #A4630F | #76CF8A, #F47B74, #EEB154 | Gains, problems and losses, reversals. Fixed in every scheme. |

The ten category colours are blue, orange, teal, purple, yellow, indigo, mint, brown, cyan and gray, tuned separately for light and dark and checked for colour-blind separation. A category's tile is a soft tint of its colour with the symbol in full colour. Category colours appear only as tiles, small keys, the budget ring and the Where It Went split; budget bars use the structure colour so a list never turns into a rainbow.

## Type

Manrope for text and Barlow, with tabular figures, for money; both are self-hosted.

| Style       | Size / line | Weight |
| ----------- | ----------- | ------ |
| Large Title | 28 / 34     | 800    |
| Title 2     | 18 / 24     | 800    |
| Headline    | 15 / 20     | 700    |
| Body        | 16 / 22     | 500    |
| Subhead     | 14 / 19     | 500    |
| Footnote    | 12.5 / 17   | 500    |

Money: entry 60, account card 38, hero 30 to 46, tile 21, row 16. Phones never get an input under 16px, so they never zoom.

## Shape and space

Radii: tile 10, control 16, card 22, account card 24, tab bar 31, sheet 32, hero 36 (bottom corners on a phone, all corners on a wide screen). Spacing steps: 4, 8, 12, 16, 24, 32, 44. Glass is blur 28 to 34 with 200% saturation.

## Writing

Title Case for titles, buttons and section headers in English; sentence case for everything else, and for every title in Spanish and Portuguese. A button says what it does ("Add Expense to Personal", "Move R$112.00 from Groceries"), and the toast after it uses the same verb. Errors say what happened and what to do, without apologising.

## Layout

- **Phone**: each main screen opens with the hero, edge to edge, rounded at the bottom; the first card can sit over its lower edge. A frosted tab bar floats at the bottom: five symbols, the current one as an accent pill with its name, and the accent + beside it.
- **Wide screen** (1024px and up): a frosted sidebar replaces the tab bar, with the account cards on top, Add Transaction, the five places and Settings. The hero becomes a rounded card, and cards sit side by side.

## Components

- **Page and hero**: the title with a chip under it for the month, year or account, the avatar at the top right, and the screen's headline figure or chart inside the hero.
- **Account cards** (Summary hero on a phone): the open account centred with what is left to spend this month (digits roll into place), a bar, the budget and days left; the other accounts beside it, smaller and dimmer, each with its own figures, and a card to start a household when there is none. Swipe or tap to bring one forward: it slides into place while the hero fades into that account's colours, then the app opens the account. The hero ends in two slow waves instead of rounded corners; Transactions and Plan end in one, over their charts. Budgets and Reports keep rounded corners, with cards over them.
- **Avatar menu**: account switching, Household, Settings, Connected Apps and Sign Out.
- **Lists**: frosted, with hairlines that start where the text starts after a tile. Rows can carry a subtitle, a trailing value, a chevron, or a bar underneath. A reversed transaction's name and amount are struck through.
- **Sheets**: frosted, with a close button and a check mark, or Cancel and a custom header such as the account chip.
- **Expense or Income**: a capsule with a sliding accent thumb.
- **Controls**: segmented control (neutral thumb), switch (accent when on), native select with a chevron, search field, colour swatches, the hue slider and the symbol picker.
- **Alerts, menus and toasts**: frosted, with red for destructive actions.
- **Skeletons**: `SkeletonList`, `SkeletonHero`, `SkeletonChart`, `SkeletonFigures` and `SkeletonScreen`, announced once as loading.

## Charts

Every chart answers one question and has a text label for assistive tech. Lines and bars use the structure colour; the accent marks the point that matters (today, the chosen month or day) and spending next to money in; red only means saving went below zero or a budget went over.

- **Pace** (Summary): cumulative spending that counts toward budgets against a dashed even-pace line, with today marked.
- **Daily spending** (Transactions hero): each day of the month as a soft white curve along the bottom of the hero, edge to edge, with the biggest day named by its largest entry ("Rent R$1.5K").
- **Budget ring** (Budgets): each category's spending as an arc in its colour around what is left.
- **Forecast** (Plan hero): savings through the year in white, edge to edge, with the year without the chosen what-if dashed behind it and the year's end in the accent.
- **Money In and Spent** (Reports): paired bars per month; tap one to see it in full. A switch shows the same months as a table.
- **Where It Went** (Reports): one bar split by category, then each category with its share and its change from the same months a year before.
- **Savings Rate** (Reports): the share of money in that was kept, each month, with the year's average.
- **Day by Day** (Reports): the chosen month as a calendar, darker for days with more spending (shaded by rank, so one big payment does not wash out the rest), with no-spend days counted.

## Screens

- **Summary**: the account cards in the hero; Expense, Income, Move and Import; This Month (money in, spent, saved); Spending Pace; Needs Attention with a one-tap move of budget from a category that has room; the budgets closest to their limit; recent transactions.
- **Transactions**: spent and money in with the daily curve in the hero; the days of the month to jump to; search, All / Expenses / Income and a filter sheet; day groups with their net; Load More. A saved transaction opens read-only with its category, note and budget inclusion editable, and Reverse.
- **Add sheet**: the account it goes into at the top (changeable when there is a household; the entry carries over), Expense or Income, the amount, a card showing what the entry does to its budget (spent, this entry and what is left as one bar, a mark for an even pace today, and a plain verdict) or to the month's money in and savings rate, then payee, one category list with its symbol, date, Counts in Budget and note, and Add Expense to Personal at the bottom.
- **Budgets**: the budget ring over the hero with days to go and what each day can take, then every budgeted category and the ones not budgeted.
- **Plan**: the year's forecast in the hero, what-ifs as cards (tap to see the year with one), and the costs that repeat.
- **Reports**: year pills in the hero, four totals with their change and a sparkline, then the four charts above.
- **Settings**: your appearance, colours, language and date format; the account's currency, number format, timezone, first day of week, a household's colours and import defaults; then everything else.

## API support for the screens

The API gives each screen what it needs in a handful of calls, and each of these is available to assistants too:

- `GET /api/v1/reports/daily?year&month` returns one row per day with `budgetedExpenses`, the spending that counts toward budgets. Monthly and category rows carry it as well. Assistants see the pace in `get_budget_status`.
- `POST /api/v1/budgets/move` moves part of one category's budget to another for a single month, in one transaction. Assistants use `move_budget`.
- `GET /api/v1/reports/forecast` also returns `baseline` (the year without the chosen what-if) and `scenarioImpacts` (each what-if's effect on the year). Assistants see both in `get_forecast`.
- `POST /api/v1/transactions/reverse` reverses up to 500 transactions together, or none if any changed. Assistants use `reverse_transaction`.
- `GET` and `PATCH /api/v1/preferences` hold each person's language, appearance, date format, `colorScheme` and `sameColorsEverywhere`, apart from the account's settings. An account's own colours are `colorScheme` in its settings.
