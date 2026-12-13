import { CopyOutlined, DisconnectOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { request, useRefresh } from "../shared/api.ts";
import {
  App as AntApp,
  Button,
  Input,
  Modal,
  Tag,
  Typography,
} from "../shared/design-system.tsx";
import { SettingsTabs } from "../shared/section-tabs.tsx";
import { EmptyState, ErrorNotice, Loading, PageTitle } from "../shared/ui.tsx";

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

/** Settings › Connected apps: the assistant connector address and the apps that use it. */
export function Connections() {
  const { t, i18n } = useTranslation();
  const { message } = AntApp.useApp();
  const refresh = useRefresh("connections");
  const [revoking, setRevoking] = useState<Connection>();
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
    try {
      await request(`connections/${revoking.id}`, "DELETE");
      setRevoking(undefined);
      refresh();
      void message.success(t("connectionRevoked"));
    } catch (e) {
      setError(e);
    }
  }
  return (
    <>
      <PageTitle title={t("settings")} subtitle={t("connectionsDescription")} />
      <SettingsTabs />
      <div className="finance-report-stack">
        {error || query.error ? (
          <ErrorNotice error={error ?? query.error} />
        ) : null}
        <section className="finance-surface" id="connections-setup">
          <div className="finance-surface-head">
            <span className="finance-surface-title">
              {t("connectorAddress")}
            </span>
          </div>
          <p className="finance-form-help">{t("connectorAddressHelp")}</p>
          <div className="finance-copy-field">
            <Input
              id="connections-mcp-url"
              aria-label={t("connectorAddress")}
              value={query.data?.mcpUrl ?? ""}
              readOnly
            />
            <Button
              id="connections-copy-url"
              icon={<CopyOutlined />}
              disabled={!query.data}
              onClick={() => {
                void navigator.clipboard
                  .writeText(query.data?.mcpUrl ?? "")
                  .then(() => message.success(t("copied")));
              }}
            >
              {t("copy")}
            </Button>
          </div>
          <ol className="finance-steps-list">
            <li>{t("connectStepClaude")}</li>
            <li>{t("connectStepChatGpt")}</li>
            <li>{t("connectStepApprove")}</li>
          </ol>
        </section>
        <section className="finance-surface" id="connections-list">
          <div className="finance-surface-head">
            <span className="finance-surface-title">{t("connectedApps")}</span>
          </div>
          {query.isPending ? (
            <Loading />
          ) : !query.data?.connections.length ? (
            <EmptyState
              title={t("noConnections")}
              description={t("noConnectionsHelp")}
            />
          ) : (
            <div className="finance-category-list">
              {query.data.connections.map((connection) => (
                <div
                  className="finance-category-list-row"
                  key={connection.id}
                  id={`connection-${connection.id}`}
                >
                  <span className="finance-connection-mark" aria-hidden>
                    {connection.clientName.charAt(0).toUpperCase()}
                  </span>
                  <div className="finance-category-list-main">
                    <strong>{connection.clientName}</strong>
                    <small>
                      {t("connectedOn", { date: date(connection.createdAt) })} ·{" "}
                      {t("lastUsed", { date: date(connection.lastUsedAt) })}
                    </small>
                    <span className="finance-connection-scopes">
                      <Tag bordered={false}>{t("scopeRead")}</Tag>
                      {connection.scopes.includes("finance:write") && (
                        <Tag bordered={false} color="warning">
                          {t("scopeWrite")}
                        </Tag>
                      )}
                    </span>
                  </div>
                  <Button
                    id={`connection-revoke-${connection.id}`}
                    danger
                    className="finance-danger-button"
                    icon={<DisconnectOutlined />}
                    onClick={() => setRevoking(connection)}
                  >
                    {t("disconnect")}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      <Modal
        title={t("disconnectTitle", { name: revoking?.clientName ?? "" })}
        open={Boolean(revoking)}
        onCancel={() => setRevoking(undefined)}
        onOk={() => {
          void revoke();
        }}
        okText={t("disconnect")}
        cancelText={t("cancel")}
        okButtonProps={{ id: "connection-revoke-confirm", danger: true }}
      >
        <Typography.Paragraph>{t("disconnectHelp")}</Typography.Paragraph>
      </Modal>
    </>
  );
}
