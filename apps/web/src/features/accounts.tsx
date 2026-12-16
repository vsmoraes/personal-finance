import {
  DeleteOutlined,
  HomeOutlined,
  LogoutOutlined,
  MailOutlined,
  UserDeleteOutlined,
} from "@ant-design/icons";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { type Account, type Invite, useAccounts } from "../shared/accounts.tsx";
import { request } from "../shared/api.ts";
import {
  App as AntApp,
  Avatar,
  Button,
  Input,
  Modal,
  Typography,
} from "../shared/design-system.tsx";
import { SettingsTabs } from "../shared/section-tabs.tsx";
import { ErrorNotice, PageTitle } from "../shared/ui.tsx";

type Confirm = {
  id: string;
  title: string;
  body: string;
  action: string;
  run: () => Promise<void>;
};

/** Settings › Accounts: the household, invites, and deleting your account. */
export function AccountsPage() {
  const { t } = useTranslation();
  const accounts = useAccounts();
  const [error, setError] = useState<unknown>();
  const [confirm, setConfirm] = useState<Confirm>();
  const [busy, setBusy] = useState(false);
  async function act(work: () => Promise<unknown>) {
    setError(undefined);
    setBusy(true);
    try {
      await work();
      await accounts.refresh();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle title={t("settings")} subtitle={t("accountsDescription")} />
      <SettingsTabs />
      <div className="finance-report-stack">
        {error ? <ErrorNotice error={error} /> : null}
        {accounts.invites.length > 0 && (
          <InviteList
            invites={accounts.invites}
            blocked={Boolean(accounts.household)}
            onAnswer={(invite, accept) =>
              act(async () => {
                await request(
                  `invites/${invite.id}/${accept ? "accept" : "decline"}`,
                  "POST",
                );
                if (accept) accounts.switchTo(invite.householdId);
              })
            }
          />
        )}
        {accounts.household ? (
          <Household
            household={accounts.household}
            me={accounts.user.id}
            busy={busy}
            act={act}
            confirm={setConfirm}
          />
        ) : (
          <CreateHousehold
            busy={busy}
            onCreate={(name) =>
              act(async () => {
                const created = (await request("households", "POST", {
                  name,
                })) as { id: string };
                accounts.switchTo(created.id);
              })
            }
          />
        )}
        <section className="finance-surface" id="account-delete">
          <div className="finance-surface-head">
            <span className="finance-surface-title">
              {t("deleteMyAccount")}
            </span>
          </div>
          <p className="finance-form-help">{t("deleteMyAccountHelp")}</p>
          <Button
            id="account-delete-button"
            danger
            className="finance-danger-button"
            icon={<UserDeleteOutlined />}
            onClick={() =>
              setConfirm({
                id: "account-delete-confirm",
                title: t("deleteMyAccountTitle"),
                body: t("deleteMyAccountConfirm"),
                action: t("deleteMyAccount"),
                run: async () => {
                  await request("profile", "DELETE");
                  window.location.replace("/login");
                },
              })
            }
          >
            {t("deleteMyAccount")}
          </Button>
        </section>
      </div>
      <Modal
        title={confirm?.title}
        open={Boolean(confirm)}
        onCancel={() => setConfirm(undefined)}
        onOk={() => {
          const chosen = confirm;
          setConfirm(undefined);
          if (chosen) void act(chosen.run);
        }}
        okText={confirm?.action}
        cancelText={t("cancel")}
        okButtonProps={{
          ...(confirm ? { id: confirm.id } : {}),
          danger: true,
        }}
      >
        <Typography.Paragraph>{confirm?.body}</Typography.Paragraph>
      </Modal>
    </>
  );
}

function InviteList({
  invites,
  blocked,
  onAnswer,
}: {
  invites: Invite[];
  blocked: boolean;
  onAnswer: (invite: Invite, accept: boolean) => Promise<void>;
}) {
  const { t } = useTranslation();
  return (
    <section className="finance-surface" id="account-invites">
      <div className="finance-surface-head">
        <span className="finance-surface-title">{t("householdInvites")}</span>
      </div>
      {blocked && <p className="finance-form-help">{t("leaveToJoin")}</p>}
      <div className="finance-category-list">
        {invites.map((invite) => (
          <div
            className="finance-category-list-row"
            key={invite.id}
            id={`invite-${invite.id}`}
          >
            <span className="finance-connection-mark" aria-hidden>
              <HomeOutlined />
            </span>
            <div className="finance-category-list-main">
              <strong>{invite.householdName}</strong>
              <small>
                {invite.invitedBy
                  ? t("invitedBy", { name: invite.invitedBy })
                  : t("invitedToHousehold")}
              </small>
            </div>
            <div className="finance-row-actions">
              <Button
                id={`invite-decline-${invite.id}`}
                onClick={() => void onAnswer(invite, false)}
              >
                {t("decline")}
              </Button>
              <Button
                id={`invite-accept-${invite.id}`}
                type="primary"
                disabled={blocked}
                onClick={() => void onAnswer(invite, true)}
              >
                {t("accept")}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function CreateHousehold({
  busy,
  onCreate,
}: {
  busy: boolean;
  onCreate: (name: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  return (
    <section className="finance-surface" id="household-create">
      <div className="finance-surface-head">
        <span className="finance-surface-title">{t("household")}</span>
      </div>
      <p className="finance-form-help">{t("householdCreateHelp")}</p>
      <form
        className="finance-inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) void onCreate(name.trim());
        }}
      >
        <Input
          id="household-create-name"
          aria-label={t("householdName")}
          placeholder={t("householdNamePlaceholder")}
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
        />
        <Button
          id="household-create-submit"
          type="primary"
          htmlType="submit"
          icon={<HomeOutlined />}
          loading={busy}
          disabled={!name.trim()}
        >
          {t("createHousehold")}
        </Button>
      </form>
    </section>
  );
}

function Household({
  household,
  me,
  busy,
  act,
  confirm,
}: {
  household: Account;
  me: string;
  busy: boolean;
  act: (work: () => Promise<unknown>) => Promise<void>;
  confirm: (value: Confirm) => void;
}) {
  const { t } = useTranslation();
  const { message } = AntApp.useApp();
  const [name, setName] = useState(household.name);
  const [email, setEmail] = useState("");
  const base = `accounts/${household.id}`;
  return (
    <section className="finance-surface" id="household">
      <div className="finance-surface-head">
        <span className="finance-surface-title">{t("household")}</span>
      </div>
      <p className="finance-form-help">{t("householdHelp")}</p>
      <form
        className="finance-inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void act(() => request(base, "PATCH", { name: name.trim() }));
        }}
      >
        <Input
          id="household-name"
          aria-label={t("householdName")}
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
        />
        <Button
          id="household-rename"
          htmlType="submit"
          disabled={busy || !name.trim() || name.trim() === household.name}
        >
          {t("save")}
        </Button>
      </form>

      <h3 className="finance-subheading">{t("members")}</h3>
      <div className="finance-category-list" id="household-members">
        {household.members.map((member) => (
          <div
            className="finance-category-list-row"
            key={member.id}
            id={`household-member-${member.id}`}
          >
            <Avatar src={member.pictureUrl || undefined} size={36}>
              {member.displayName.charAt(0).toUpperCase()}
            </Avatar>
            <div className="finance-category-list-main">
              <strong>
                {member.displayName}
                {member.id === me ? ` (${t("you")})` : ""}
              </strong>
            </div>
            {member.id !== me && (
              <Button
                id={`household-remove-${member.id}`}
                danger
                className="finance-danger-button"
                onClick={() =>
                  confirm({
                    id: "household-remove-confirm",
                    title: t("removeMemberTitle", { name: member.displayName }),
                    body: t("removeMemberHelp"),
                    action: t("remove"),
                    run: async () => {
                      await request(`${base}/members/${member.id}`, "DELETE");
                    },
                  })
                }
              >
                {t("remove")}
              </Button>
            )}
          </div>
        ))}
        {household.invites.map((invite) => (
          <div
            className="finance-category-list-row"
            key={invite.id}
            id={`household-invite-${invite.id}`}
          >
            <span className="finance-connection-mark" aria-hidden>
              <MailOutlined />
            </span>
            <div className="finance-category-list-main">
              <strong>{invite.email}</strong>
              <small>{t("invitePending")}</small>
            </div>
            <Button
              id={`household-cancel-invite-${invite.id}`}
              onClick={() =>
                void act(() =>
                  request(`${base}/invites/${invite.id}`, "DELETE"),
                )
              }
            >
              {t("cancelInvite")}
            </Button>
          </div>
        ))}
      </div>

      <h3 className="finance-subheading">{t("inviteSomeone")}</h3>
      <p className="finance-form-help">{t("inviteHelp")}</p>
      <form
        className="finance-inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          const address = email.trim();
          if (!address) return;
          void act(async () => {
            await request(`${base}/invites`, "POST", { email: address });
            setEmail("");
            void message.success(t("inviteSent"));
          });
        }}
      >
        <Input
          id="household-invite-email"
          type="email"
          inputMode="email"
          autoComplete="off"
          aria-label={t("email")}
          placeholder={t("emailPlaceholder")}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Button
          id="household-invite-submit"
          type="primary"
          htmlType="submit"
          icon={<MailOutlined />}
          disabled={busy || !email.trim()}
        >
          {t("invite")}
        </Button>
      </form>

      <div className="finance-danger-row">
        <Button
          id="household-leave"
          icon={<LogoutOutlined />}
          onClick={() =>
            confirm({
              id: "household-leave-confirm",
              title: t("leaveHouseholdTitle", { name: household.name }),
              body:
                household.members.length > 1
                  ? t("leaveHouseholdHelp")
                  : t("leaveLastHelp"),
              action: t("leaveHousehold"),
              run: async () => {
                await request(`${base}/members/${me}`, "DELETE");
              },
            })
          }
        >
          {t("leaveHousehold")}
        </Button>
        <Button
          id="household-delete"
          danger
          className="finance-danger-button"
          icon={<DeleteOutlined />}
          onClick={() =>
            confirm({
              id: "household-delete-confirm",
              title: t("deleteHouseholdTitle", { name: household.name }),
              body: t("deleteHouseholdHelp"),
              action: t("deleteHousehold"),
              run: async () => {
                await request(base, "DELETE");
              },
            })
          }
        >
          {t("deleteHousehold")}
        </Button>
      </div>
    </section>
  );
}

/** Shown on the Overview until each household invite is answered. */
export function InviteBanner() {
  const { t } = useTranslation();
  const accounts = useAccounts();
  const [error, setError] = useState<unknown>();
  const invite = accounts.invites[0];
  if (!invite) return null;
  const blocked = Boolean(accounts.household);
  async function answer(accept: boolean) {
    if (!invite) return;
    try {
      await request(
        `invites/${invite.id}/${accept ? "accept" : "decline"}`,
        "POST",
      );
      await accounts.refresh();
      if (accept) accounts.switchTo(invite.householdId);
    } catch (e) {
      setError(e);
    }
  }
  return (
    <section
      className="finance-callout finance-invite-banner"
      id="invite-banner"
      role="status"
    >
      <HomeOutlined aria-hidden className="finance-invite-icon" />
      <div className="finance-invite-text">
        <strong>
          {invite.invitedBy
            ? t("inviteBanner", {
                name: invite.invitedBy,
                household: invite.householdName,
              })
            : t("inviteBannerAnonymous", { household: invite.householdName })}
        </strong>
        <small>{blocked ? t("leaveToJoin") : t("inviteBannerHelp")}</small>
        {error ? <ErrorNotice error={error} /> : null}
      </div>
      <div className="finance-row-actions">
        <Button id="invite-banner-decline" onClick={() => void answer(false)}>
          {t("decline")}
        </Button>
        <Button
          id="invite-banner-accept"
          type="primary"
          disabled={blocked}
          onClick={() => void answer(true)}
        >
          {t("accept")}
        </Button>
      </div>
    </section>
  );
}
