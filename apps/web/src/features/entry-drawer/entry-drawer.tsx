import { useTranslation } from "react-i18next";

import { AccountBadge } from "../../shared/account-context.tsx";
import { ConfigProvider, Drawer, Grid } from "../../shared/design-system.tsx";
import { EntityForm } from "../entity-form.tsx";
import { TransactionForm } from "../transaction-form.tsx";
import type { EntryDraft } from "./entry-draft.ts";

/**
 * The sole surface for creating and editing a resource: a side drawer on
 * wide screens and a bottom sheet on phones, with actions always visible.
 */
export function EntryDrawer({
  draft,
  onClose,
  onDelete,
}: {
  draft: EntryDraft | undefined;
  onClose: () => void;
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const wide = Grid.useBreakpoint().md ?? true;
  const heading =
    draft?.resource === "transactions"
      ? t(draft.entity ? "editTransaction" : "newTransaction")
      : t(`${draft?.entity ? "editEntity" : "newEntity"}.${draft?.resource}`);
  // Name the account, so a household entry never lands in the personal one.
  const title = (
    <span className="finance-sheet-title">
      <AccountBadge />
      <span>{heading}</span>
    </span>
  );
  return (
    <Drawer
      open={Boolean(draft)}
      onClose={onClose}
      placement={wide ? "right" : "bottom"}
      {...(wide ? { width: 480 } : { height: "auto" })}
      destroyOnHidden
      title={title}
      closeIcon={null}
      extra={
        <button
          id="entry-drawer-close"
          type="button"
          className="finance-sheet-close"
          onClick={onClose}
          aria-label={t("close")}
        >
          ×
        </button>
      }
      className="finance-sheet finance-entry-sheet"
      rootClassName="finance-sheet-root"
    >
      {draft && (
        <ConfigProvider
          getPopupContainer={(trigger) =>
            trigger?.parentElement ?? document.body
          }
        >
          {draft.resource === "transactions" ? (
            <TransactionForm
              key={`transactions:${draft.entity?.id ?? "new"}`}
              {...(draft.entity ? { transaction: draft.entity } : {})}
              onSaved={onClose}
              onCancel={onClose}
              {...(draft.entity && onDelete ? { onDelete } : {})}
            />
          ) : (
            <EntityForm
              key={`${draft.resource}:${draft.entity?.id ?? "new"}`}
              resource={draft.resource}
              entity={draft.entity}
              {...(draft.initial ? { initial: draft.initial } : {})}
              onSaved={onClose}
              onCancel={onClose}
              {...(draft.entity && onDelete ? { onDelete } : {})}
            />
          )}
        </ConfigProvider>
      )}
    </Drawer>
  );
}
