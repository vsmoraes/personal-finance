import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";

import { Avatar, Button, Select } from "../ui/components.tsx";
import { Icon } from "../ui/icons.tsx";

export type AuthUser = { id: string; displayName: string; pictureUrl: string };

type CredentialResponse = { credential?: string };
type GoogleIdentity = {
  accounts: {
    id: {
      initialize(options: {
        client_id: string;
        callback(response: CredentialResponse): void;
        ux_mode: "popup";
      }): void;
      renderButton(
        element: HTMLElement,
        options: {
          theme: "outline";
          size: "large";
          width: number;
          text: "signin_with";
          locale: string;
        },
      ): void;
      disableAutoSelect(): void;
    };
  };
};
declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

async function authFetch(path: string, init?: RequestInit) {
  const response = await fetch(`/api/v1/auth/${path}`, {
    credentials: "same-origin",
    ...init,
  });
  if (!response.ok)
    throw new Error(
      response.status === 401
        ? "Sign-in required"
        : "Authentication failed. Please try again.",
    );
  return response.json() as Promise<Record<string, unknown>>;
}

export async function currentSession(): Promise<{ user: AuthUser }> {
  const data = await authFetch("session");
  const user = data["user"];
  if (
    !user ||
    typeof user !== "object" ||
    !("id" in user) ||
    typeof user.id !== "string"
  )
    throw new Error("Invalid session");
  return { user: user as AuthUser };
}

/** Where to go after signing in: a same-origin path from ?next=, or the Overview. */
export function safeNext(): string {
  const next = new URLSearchParams(window.location.search).get("next") ?? "";
  return next.startsWith("/") &&
    !next.startsWith("//") &&
    !next.startsWith("/\\")
    ? next
    : "/";
}

export function LoginPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const mount = useRef<HTMLDivElement>(null);
  const client = useQueryClient();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const script = document.createElement("script");
    script.src = `https://accounts.google.com/gsi/client?hl=${encodeURIComponent(i18n.language)}`;
    script.async = true;
    script.onload = () => {
      void (async () => {
        try {
          const config = await authFetch("config");
          if (!live || !window.google || !mount.current) return;
          const clientId = config["clientId"];
          if (typeof clientId !== "string" || !clientId)
            throw new Error("GOOGLE_CLIENT_ID_MISSING");
          window.google.accounts.id.initialize({
            client_id: clientId,
            ux_mode: "popup",
            callback(response) {
              void (async () => {
                if (!response.credential) {
                  setError("loginNoCredential");
                  return;
                }
                setBusy(true);
                setError("");
                try {
                  const csrf = await authFetch("csrf");
                  const csrfToken = csrf["csrfToken"];
                  if (typeof csrfToken !== "string")
                    throw new Error("CSRF_TOKEN_MISSING");
                  await authFetch("google", {
                    method: "POST",
                    headers: {
                      "content-type": "application/json",
                      "x-csrf-token": csrfToken,
                    },
                    body: JSON.stringify({ credential: response.credential }),
                  });
                  const next = safeNext();
                  // OAuth consent pages are served by the API, not the SPA.
                  if (next.startsWith("/oauth/")) {
                    window.location.assign(next);
                    return;
                  }
                  void navigate(next, { replace: true });
                  await client.invalidateQueries();
                } catch {
                  setError("loginFailed");
                } finally {
                  setBusy(false);
                }
              })();
            },
          });
          mount.current.replaceChildren();
          window.google.accounts.id.renderButton(mount.current, {
            theme: "outline",
            size: "large",
            width: Math.min(340, Math.max(240, window.innerWidth - 80)),
            text: "signin_with",
            locale: i18n.language,
          });
        } catch {
          if (live) setError("loginLoadError");
        }
      })();
    };
    script.onerror = () => {
      if (live) setError("loginConnectionError");
    };
    document.head.appendChild(script);
    return () => {
      live = false;
      script.remove();
    };
  }, [client, navigate, i18n.language]);
  useEffect(() => {
    document.documentElement.lang = i18n.language;
  }, [i18n.language]);
  return (
    <main className="login">
      <div className="login-language">
        <Select
          id="login-language-select"
          label={t("language")}
          value={i18n.language}
          options={[
            { value: "en", label: "English" },
            { value: "es", label: "Español" },
            { value: "pt-BR", label: "Português (Brasil)" },
          ]}
          onChange={(language) => {
            try {
              window.localStorage.setItem("finance-login-language", language);
            } catch {
              // A private browser session can disable local storage.
            }
            void i18n.changeLanguage(language);
          }}
        />
      </div>
      <section className="login-panel">
        <span className="tile is-60 login-mark" aria-hidden>
          <Icon name="summary" size={34} weight={2.2} />
        </span>
        <h1 className="t-large-title">{t("loginTitle")}</h1>
        <p className="t-body secondary">{t("loginDescription")}</p>
        <div
          id="google-sign-in-button"
          className="login-google"
          ref={mount}
          aria-busy={busy}
        />
        {busy ? (
          <p role="status" className="t-subhead secondary">
            {t("loginSigningIn")}
          </p>
        ) : null}
        {error ? (
          <p className="t-subhead is-alert" role="alert">
            {t(error)}
          </p>
        ) : null}
        <p className="t-footnote secondary">{t("loginNote")}</p>
      </section>
    </main>
  );
}

/** Signs out and returns to the sign-in page. */
export function useSignOut() {
  const client = useQueryClient();
  return async () => {
    await authFetch("logout", { method: "POST" });
    window.google?.accounts.id.disableAutoSelect();
    client.clear();
    window.location.assign("/login");
  };
}

export function SignOutButton({ id = "sign-out-button" }: { id?: string }) {
  const { t } = useTranslation();
  const signOut = useSignOut();
  const [error, setError] = useState("");
  return (
    <>
      <Button
        id={id}
        variant="danger-plain"
        onClick={() => {
          signOut().catch(() => setError("signOutError"));
        }}
      >
        {t("signOut")}
      </Button>
      {error ? (
        <span role="alert" className="is-alert">
          {t(error)}
        </span>
      ) : null}
    </>
  );
}

/** The signed-in person's photo, or their initials. */
export function UserAvatar({
  user,
  size = 32,
}: {
  user: AuthUser;
  size?: number;
}) {
  return (
    <Avatar
      name={user.displayName}
      size={size}
      {...(user.pictureUrl ? { src: user.pictureUrl } : {})}
    />
  );
}
