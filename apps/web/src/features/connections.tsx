import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { request, useRefresh } from "../shared/api.ts";
import { ErrorNotice } from "../shared/ui.tsx";
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  List,
  Page,
  Row,
  Section,
  SkeletonList,
} from "../ui/components.tsx";
import { Alert, useToast } from "../ui/overlays.tsx";

type Connection = {
  id: string;
  clientName: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string;
};
type ConnectionsResponse = { mcpUrl: string; connections: Connection[] };

function isConnectionsResponse(value: unknown): value is ConnectionsResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "mcpUrl" in value &&
    typeof value.mcpUrl === "string" &&
    "connections" in value &&
    Array.isArray(value.connections)
  );
}

/** Settings › Connected Apps: the assistant connector address and the apps that use it. */
export function Connections() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const refresh = useRefresh("connections");
  const [revoking, setRevoking] = useState<Connection>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const query = useQuery({
    queryKey: ["connections"],
    queryFn: async () => {
      const data = await request("connections");
      if (!isConnectionsResponse(data)) throw new Error("INVALID_RESPONSE");
      return data;
    },
  });
  const date = (value: string) =>
    value
      ? new Intl.DateTimeFormat(i18n.language, {
          day: "numeric",
          month: "short",
          year: "numeric",
        }).format(new Date(value))
      : t("never");
  async function revoke() {
    if (!revoking) return;
    setBusy(true);
    try {
      await request(`connections/${revoking.id}`, "DELETE");
      toast.show(t("connectionRevoked", { name: revoking.clientName }));
      setRevoking(undefined);
      refresh();
    } catch (e) {
      setError(e);
      setRevoking(undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page
      id="page-connections"
      back={{ to: "/settings", label: t("settings") }}
      title={t("connectedApps")}
      subtitle={t("connectionsDescription")}
    >
      {error || query.error ? (
        <ErrorNotice
          error={error ?? query.error}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      <Section
        title={t("connectorAddress")}
        footer={t("connectorAddressHelp")}
        id="connections-setup"
      >
        <Card>
          <div className="copy-field">
            <input
              id="connections-mcp-url"
              className="capsule-input"
              aria-label={t("connectorAddress")}
              value={query.data?.mcpUrl ?? ""}
              readOnly
              onFocus={(event) => event.target.select()}
            />
            <Button
              id="connections-copy-url"
              variant="tinted"
              size="small"
              icon="copy"
              disabled={!query.data}
              onClick={() => {
                void navigator.clipboard
                  .writeText(query.data?.mcpUrl ?? "")
                  .then(() => toast.show(t("copied")));
              }}
            >
              {t("copy")}
            </Button>
          </div>
          <ol className="steps t-subhead secondary">
            <li>{t("connectStepClaude")}</li>
            <li>{t("connectStepChatGpt")}</li>
            <li>{t("connectStepApprove")}</li>
          </ol>
        </Card>
      </Section>
      <Section title={t("connectedApps")} id="connections-list">
        {query.isPending ? (
          <SkeletonList rows={2} label={t("loading")} />
        ) : !query.data?.connections.length ? (
          <Card>
            <EmptyState
              symbol="link"
              title={t("noConnections")}
              description={t("noConnectionsHelp")}
            />
          </Card>
        ) : (
          <List tiles>
            {query.data.connections.map((connection) => (
              <Row
                key={connection.id}
                id={`connection-${connection.id}`}
                leading={<Avatar name={connection.clientName} size={30} />}
                title={connection.clientName}
                subtitle={[
                  connection.scopes.includes("finance:write")
                    ? t("scopeWrite")
                    : t("scopeRead"),
                  t("lastUsed", { date: date(connection.lastUsedAt) }),
                  t("connectedOn", { date: date(connection.createdAt) }),
                ].join(" · ")}
                trailing={
                  <Button
                    id={`connection-revoke-${connection.id}`}
                    variant="danger-plain"
                    size="small"
                    onClick={() => setRevoking(connection)}
                  >
                    {t("disconnect")}
                  </Button>
                }
              />
            ))}
          </List>
        )}
      </Section>
      <Alert
        open={Boolean(revoking)}
        title={t("disconnectTitle", { name: revoking?.clientName ?? "" })}
        message={t("disconnectHelp")}
        confirmLabel={t("disconnect")}
        confirmId="connection-revoke-confirm"
        cancelLabel={t("cancel")}
        busy={busy}
        onConfirm={() => void revoke()}
        onCancel={() => setRevoking(undefined)}
      />
    </Page>
  );
}
