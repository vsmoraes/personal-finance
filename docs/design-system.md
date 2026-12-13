# Lume design system

One calm, consistent system for every screen: pale canvas, solid content surfaces, one green accent, and glass only on the chrome that floats above the page (the top bar and the mobile tab bar).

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
- Shared building blocks: `PageTitle`, `StatCard`, `EmptyState`, `NotFound` (`shared/ui/`), `PeriodPicker` and `usePeriod` (`shared/period.tsx`), `BudgetStatus` and `useMoney` (`shared/money.tsx`), `CategoryBadge` and `categoryAppearance` (`shared/category-icons.tsx`), `SettingsTabs` and `ReportTabs` (`shared/section-tabs.tsx`), and the charts in `features/charts.tsx`.

## Foundations

| Token                           | Value                      |
| ------------------------------- | -------------------------- |
| Control height (sm / md / lg)   | 32px / 40px / 48px         |
| Radius (control / card / sheet) | 12px / 20px / 24px         |
| Spacing scale                   | 4px steps (`--ds-space-*`) |
| Page title                      | 30px (26px on phones)      |
| Hero figure                     | 40px (32px on phones)      |
| Stat value                      | 24px (20px on phones)      |
| Body / caption                  | 14px / 12.5px              |

Surfaces (`.finance-surface`, cards, stat cards, sheets) are solid `--ds-surface-base` with a hairline border and a soft shadow, so text keeps its contrast. Glass (`.finance-glass`: translucent surface and backdrop blur) is used only for the top bar and the mobile tab bar. Muted text uses `--ds-muted`, chosen to meet WCAG AA on surfaces in both themes.

Form labels sit above their controls at every width. Helper text uses the muted token and errors the over/danger token. Focus has a visible accent ring, and reduced-motion preferences disable transitions. On touch devices, editable controls and dropdown text use at least 16px type so mobile Safari does not zoom when a field receives focus. The viewport remains user-scalable.

## Navigation

The top bar shows Overview, Transactions, Budgets, Reports and Import as plain links, a global "New transaction" button, a Settings icon and the account menu (a click popover with the user's name and Sign out). Settings groups General, Categories, Recurring commitments, Categorization rules and What-if plans as tabs (`SettingsTabs`). Reports groups the Year view and By category view as tabs (`ReportTabs`). Under 820px the top bar shows only the brand and account, and a tab bar offers Overview, Transactions, a central "+" for a new transaction, Reports and More. More opens a bottom sheet with every other destination.

## Charts

Charts share one style: light horizontal gridlines, compact currency axis labels in the muted colour, a tooltip, and legends that match series colours. Income bars use the income colour and expense bars the neutral expense colour; forecast months are drawn at reduced opacity. Net savings bars are green above zero and red below. The Overview trend is the running net savings across the year with the selected month marked.

## Themes

Light and dark palettes are selected with `data-ds-tone` on the document root. The `system` setting follows the operating system. A custom theme uses its saved background, surface, primary and secondary accents, navigation accents, and light/dark mode. Theme changes preview live on the Settings page and become permanent on Save. Foreground text on primary buttons is calculated from the chosen accent for contrast.

## Authentication surface

The sign-in page uses a solid card on the accent-lit canvas with the same brand mark as the top bar. The Google sign-in control is rendered by Google Identity Services inside the card; it is intentionally not recreated with local button styles.
