import { useState } from "react";
import { useTranslation } from "react-i18next";

import { type Account, type Invite, useAccounts } from "../shared/accounts.tsx";
import { request } from "../shared/api.ts";
import { FieldRow } from "../shared/forms.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import {
  Avatar,
  Button,
  Card,
  List,
  Page,
  Row,
  Section,
} from "../ui/components.tsx";
import { Icon } from "../ui/icons.tsx";
import { Alert, useToast } from "../ui/overlays.tsx";

type Confirm = {
  id: string;
  title: string;
  body: string;
  action: string;
  run: () => Promise<void>;
};

/** Settings › Household: sharing, invites, and deleting your account. */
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
    <Page
      id="page-accounts"
      back={{ to: "/settings", label: t("settings") }}
      title={t("household")}
      subtitle={t("accountsDescription")}
    >
      {error ? <ErrorNotice error={error} /> : null}
      {accounts.invites.length > 0 ? (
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
      ) : null}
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
      <Section footer={t("deleteMyAccountHelp")} id="account-delete">
        <List>
          <Row
            id="account-delete-button"
            tone="destructive"
            title={t("deleteMyAccount")}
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
          />
        </List>
      </Section>
      <Alert
        open={Boolean(confirm)}
        title={confirm?.title ?? ""}
        message={confirm?.body ?? ""}
        confirmLabel={confirm?.action ?? ""}
        confirmId={confirm?.id ?? "confirm"}
        cancelLabel={t("cancel")}
        onConfirm={() => {
          const chosen = confirm;
          setConfirm(undefined);
          if (chosen) void act(chosen.run);
        }}
        onCancel={() => setConfirm(undefined)}
      />
    </Page>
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
    <Section
      title={t("householdInvites")}
      id="account-invites"
      {...(blocked ? { footer: t("leaveToJoin") } : {})}
    >
      <List tiles>
        {invites.map((invite) => (
          <Row
            key={invite.id}
            id={`invite-${invite.id}`}
            wrap
            leading={
              <span className="tile is-neutral" aria-hidden>
                <Icon name="home" size={18} />
              </span>
            }
            title={invite.householdName}
            subtitle={
              invite.invitedBy
                ? t("invitedBy", { name: invite.invitedBy })
                : t("invitedToHousehold")
            }
            below={
              <span className="row-full row-actions">
                <Button
                  id={`invite-decline-${invite.id}`}
                  variant="gray"
                  size="small"
                  onClick={() => void onAnswer(invite, false)}
                >
                  {t("decline")}
                </Button>
                <Button
                  id={`invite-accept-${invite.id}`}
                  variant="filled"
                  size="small"
                  disabled={blocked}
                  onClick={() => void onAnswer(invite, true)}
                >
                  {t("accept")}
                </Button>
              </span>
            }
          />
        ))}
      </List>
    </Section>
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
    <Section
      title={t("household")}
      footer={t("householdCreateHelp")}
      id="household-create"
    >
      <form
        className="page-stack"
        style={{ gap: 12 }}
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) void onCreate(name.trim());
        }}
      >
        <List>
          <FieldRow label={t("householdName")} htmlFor="household-create-name">
            <input
              id="household-create-name"
              className="row-input"
              placeholder={t("householdNamePlaceholder")}
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
          </FieldRow>
        </List>
        <Button
          id="household-create-submit"
          type="submit"
          variant="filled"
          size="large"
          wide
          loading={busy}
          disabled={!name.trim()}
        >
          {t("createHousehold")}
        </Button>
      </form>
    </Section>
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
  const toast = useToast();
  const [name, setName] = useState(household.name);
  const [email, setEmail] = useState("");
  const base = `accounts/${household.id}`;
  const renamed = name.trim() && name.trim() !== household.name;
  return (
    <>
      <Section footer={t("householdHelp")} id="household">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (renamed)
              void act(() => request(base, "PATCH", { name: name.trim() }));
          }}
        >
          <List>
            <FieldRow label={t("householdName")} htmlFor="household-name">
              <input
                id="household-name"
                className="row-input"
                value={name}
                maxLength={60}
                autoComplete="off"
                onChange={(event) => setName(event.target.value)}
              />
              {renamed ? (
                <Button
                  id="household-rename"
                  type="submit"
                  variant="plain"
                  size="small"
                  disabled={busy}
                >
                  {t("save")}
                </Button>
              ) : null}
            </FieldRow>
          </List>
        </form>
      </Section>
      <Section title={t("members")} id="household-members">
        <List tiles>
          {household.members.map((member) => (
            <Row
              key={member.id}
              id={`household-member-${member.id}`}
              leading={
                <Avatar
                  name={member.displayName}
                  size={30}
                  {...(member.pictureUrl ? { src: member.pictureUrl } : {})}
                />
              }
              title={`${member.displayName}${member.id === me ? ` (${t("you")})` : ""}`}
              {...(member.id !== me
                ? {
                    trailing: (
                      <Button
                        id={`household-remove-${member.id}`}
                        variant="danger-plain"
                        size="small"
                        onClick={() =>
                          confirm({
                            id: "household-remove-confirm",
                            title: t("removeMemberTitle", {
                              name: member.displayName,
                            }),
                            body: t("removeMemberHelp"),
                            action: t("remove"),
                            run: async () => {
                              await request(
                                `${base}/members/${member.id}`,
                                "DELETE",
                              );
                            },
                          })
                        }
                      >
                        {t("remove")}
                      </Button>
                    ),
                  }
                : {})}
            />
          ))}
          {household.invites.map((invite) => (
            <Row
              key={invite.id}
              id={`household-invite-${invite.id}`}
              leading={
                <span className="tile is-neutral" aria-hidden>
                  <Icon name="clock" size={18} />
                </span>
              }
              title={invite.email}
              subtitle={t("invitePending")}
              trailing={
                <Button
                  id={`household-cancel-invite-${invite.id}`}
                  variant="plain"
                  size="small"
                  onClick={() =>
                    void act(() =>
                      request(`${base}/invites/${invite.id}`, "DELETE"),
                    )
                  }
                >
                  {t("cancelInvite")}
                </Button>
              }
            />
          ))}
        </List>
      </Section>
      <Section title={t("inviteSomeone")} footer={t("inviteHelp")}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const address = email.trim();
            if (!address) return;
            void act(async () => {
              await request(`${base}/invites`, "POST", { email: address });
              setEmail("");
              toast.show(t("inviteSent"));
            });
          }}
        >
          <List>
            <FieldRow label={t("email")} htmlFor="household-invite-email">
              <input
                id="household-invite-email"
                className="row-input"
                type="email"
                inputMode="email"
                autoComplete="off"
                placeholder={t("emailPlaceholder")}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
              <Button
                id="household-invite-submit"
                type="submit"
                variant="plain"
                size="small"
                disabled={busy || !email.trim()}
              >
                {t("invite")}
              </Button>
            </FieldRow>
          </List>
        </form>
      </Section>
      <List>
        <Row
          id="household-leave"
          tone="destructive"
          title={t("leaveHousehold")}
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
        />
        <Row
          id="household-delete"
          tone="destructive"
          title={t("deleteHousehold")}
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
        />
      </List>
    </>
  );
}

/** Shown on Summary until each household invite is answered. */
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
    <Card id="invite-banner">
      <div className="attention-head" role="status">
        <span className="tile is-44 is-neutral" aria-hidden>
          <Icon name="home" size={24} />
        </span>
        <div className="row-main">
          <p className="t-headline">
            {invite.invitedBy
              ? t("inviteBanner", {
                  name: invite.invitedBy,
                  household: invite.householdName,
                })
              : t("inviteBannerAnonymous", { household: invite.householdName })}
          </p>
          <p className="t-subhead secondary">
            {blocked ? t("leaveToJoin") : t("inviteBannerHelp")}
          </p>
        </div>
      </div>
      {error ? <ErrorNotice error={error} /> : null}
      <div className="row-actions" style={{ marginTop: 14 }}>
        <Button
          id="invite-banner-decline"
          variant="gray"
          onClick={() => void answer(false)}
        >
          {t("decline")}
        </Button>
        <Button
          id="invite-banner-accept"
          variant="filled"
          disabled={blocked}
          onClick={() => void answer(true)}
        >
          {t("join")}
        </Button>
      </div>
    </Card>
  );
}
