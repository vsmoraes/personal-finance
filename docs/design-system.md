# Lume design system

One calm, consistent system for every screen, in the spirit of Apple's own apps: a soft wash of the theme's accent behind frosted-glass surfaces, large bold titles, big figures, filled category icons, and spring motion.

## Principles

Every screen follows these rules. Check new UI against them before adding anything feature-specific.

1. **One name per thing.** A page, its navigation item, its button and its sheet title use the same word ("Budgets", "New budget", "Edit budget"). Labels live in `apps/web/src/locales/*.json`; reuse a key rather than writing a near-synonym.
2. **The category is a transaction's face.** A transaction, budget, rule or report row is identified by its category's icon and colour (`CategoryBadge`). The person who added an entry is a secondary detail, shown only when more than one person has added entries.
3. **Every money screen states its period, with the same control.** Use `PeriodPicker` (‹ December 2026 ›, plus Month / Year / All where they make sense) in the page header. The selected period lives in the URL (`?period=2026-12`, `?period=2026`, `?period=all`) so links, reloads and Back keep it.
4. **One way to create, view and edit.** Every entity opens in `EntryDrawer`: a right-hand drawer on wide screens and a bottom sheet on phones. Titles follow "New …" / "Edit …". Opening a row goes straight to its edit form. The form footer is sticky: a destructive action on the left, Cancel and the primary action on the right.
5. **Money reads the same everywhere.** Income is green, expenses are neutral ink, and red is reserved for overspending and negative net savings. Budget status is always words from `BudgetStatus` ("€42 under", "€20 over", "On budget"), never a bare signed number. Amounts use tabular figures.
6. **Every list has the same anatomy.** A toolbar (search, filters, count) sits inside the list's surface, rows follow, and an `EmptyState` says what the list is for and offers its first action.

## Source of truth

- `apps/web/src/design-system.scss` holds the tokens and shared component styles. `apps/web/src/styles.scss` holds page layout and feature geometry and uses only tokens from the design-system file.
- `apps/web/src/shared/design-system.tsx` is the Ant Design entry point and theme configuration, including `semanticColors()` for income, expense, over and under. Application UI imports Ant Design components from this file.
- `apps/web/src/shared/forms.tsx` owns form-field composition, validation presentation, React Hook Form bindings and the sticky `FormActions` footer.
- Shared building blocks: `PageTitle`, `StatCard`, `Amount`, `Ring` and `MonthBars` (`shared/ui/visuals.tsx`), `EmptyState`, `NotFound` (`shared/ui/`), `PeriodPicker` and `usePeriod` (`shared/period.tsx`), `BudgetStatus` and `useMoney` (`shared/money.tsx`), `CategoryBadge` and `categoryAppearance` (`shared/category-icons.tsx`), `SettingsTabs` and `ReportTabs` (`shared/section-tabs.tsx`), and the charts in `features/charts.tsx`.

## Foundations

| Token                           | Value                                                 |
| ------------------------------- | ----------------------------------------------------- |
| Typeface                        | System font (SF Pro on Apple devices), Inter fallback |
| Control height (sm / md / lg)   | 32px / 42px / 50px                                    |
| Radius (control / card / sheet) | 12px / 24px / 30px                                    |
| Spacing scale                   | 4px steps (`--ds-space-*`)                            |
| Page title                      | 34px bold (32px on phones)                            |
| Hero figure                     | 46px, cents smaller                                   |
| Stat value                      | 26px, shrinks to fit its card                         |
| Body / caption                  | 15px / 13px                                           |
| Motion                          | Spring curve `--ds-ease-spring`; press scales to 0.97 |

The page background is a fixed wash made from the theme's accent colours (`--ds-wash-*`), so light, dark and custom themes each tint the glass. Glass comes in three strengths, all mixed from `--ds-surface-base`: panel (cards, tiles, sidebar), sheet (drawers and bottom sheets, thicker in dark mode) and solid (menus and dropdowns). Glass is never nested inside glass. Dialogs and the sticky button bar of a sheet are opaque, because a blur cannot show through another blur and text must not ghost. With `prefers-reduced-transparency` every surface becomes solid. Muted text uses `--ds-muted`, chosen to meet WCAG AA on surfaces in both themes.

Form labels sit above their controls at every width. Helper text uses the muted token and errors the over/danger token. Focus has a visible accent ring, and reduced-motion preferences disable transitions. On touch devices, editable controls and dropdown text use at least 16px type so mobile Safari does not zoom when a field receives focus. The viewport remains user-scalable.

## Navigation

Wide screens have a glass sidebar: the brand, a "New transaction" button, Overview, Transactions, Budgets, Reports and Import, an Organization group (Categories, Recurring commitments, Categorization rules, What-if plans, Connected apps, Settings) and the account at the bottom. Settings groups General, Categories, Recurring commitments, Categorization rules and What-if plans as tabs (`SettingsTabs`). Reports groups the Year view and By category view as tabs (`ReportTabs`). Under 820px the sidebar is replaced by a header with the brand and the account avatar, and a floating capsule tab bar offers Overview, Transactions, a central "+" for a new transaction, Budgets and Reports. The avatar opens the More sheet with every other destination and Sign out.

The new-transaction sheet leads with an Expense/Income switch, a large centred amount typed with the system decimal keyboard, and chips for the most-used categories; it shows how much of that category's budget will be left. On phones, sheet forms are iOS-style grouped lists: label on the left, value on the right.

## Charts

Charts share one style: light horizontal gridlines, compact currency axis labels in the muted colour, a tooltip, and legends that match series colours. Income bars use the income colour and expense bars the neutral expense colour; forecast months are drawn at reduced opacity. Net savings bars are green above zero and red below. The Overview hero shows what was saved this period with twelve month bars, the selected month highlighted. Budgets use rings in the category colour that turn red past 100%.

## Themes

Light and dark palettes are selected with `data-ds-tone` on the document root. The `system` setting follows the operating system. A custom theme uses its saved background, surface, primary and secondary accents, navigation accents, and light/dark mode. Theme changes preview live on the Settings page and become permanent on Save. Foreground text on primary buttons is calculated from the chosen accent for contrast.

## Authentication surface

The sign-in page uses a glass card on the accent-lit canvas with the same brand mark as the top bar. The Google sign-in control is rendered by Google Identity Services inside the card; it is intentionally not recreated with local button styles.
