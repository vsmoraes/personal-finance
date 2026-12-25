import { type CSSProperties, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  schemeNeutrals,
  schemeVibrancies,
} from "../../../../packages/domain/src/appearance.ts";
import { Segmented } from "../ui/components.tsx";
import { Icon } from "../ui/icons.tsx";
import {
  customValue,
  lowestContrast,
  type Neutral,
  parseCustom,
  presetIds,
  rolesFor,
  type Vibrancy,
} from "../ui/scheme.ts";

/**
 * Choosing colours: six schemes from tested 60:30:10 combinations, or a
 * custom one from a neutral family, an accent hue and how vivid it is. Every
 * choice is previewed in light and dark with its lowest text contrast.
 */
export function SchemePicker({
  id,
  value,
  fallback,
  onChange,
}: {
  id: string;
  /** The stored scheme; empty means the fallback. */
  value: string;
  fallback: string;
  onChange: (value: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const shown = value || fallback;
  const stored = parseCustom(shown);
  const [custom, setCustom] = useState(
    stored ?? {
      neutral: "zinc" as Neutral,
      hue: 150,
      vibrancy: "standard" as Vibrancy,
    },
  );
  const [editing, setEditing] = useState(Boolean(stored));
  const current = editing ? customValue(custom) : shown;
  // A custom scheme is saved once the slider rests, not on every step.
  useEffect(() => {
    if (!editing) return;
    const next = customValue(custom);
    if (next === shown) return;
    const timer = window.setTimeout(() => onChange(next), 450);
    return () => window.clearTimeout(timer);
  }, [editing, custom, shown, onChange]);
  const roles = rolesFor(current);
  const swatch = (scheme: string): CSSProperties => {
    const r = rolesFor(scheme).light;
    return {
      background: `linear-gradient(135deg, ${r.heroFrom} 0 50%, ${r.canvas} 50% 100%)`,
      "--dot": r.accent,
    } as CSSProperties;
  };
  return (
    <div className="scheme-picker" id={id}>
      <div
        className="scheme-swatches"
        role="radiogroup"
        aria-label={t("colorScheme")}
      >
        {presetIds.map((scheme) => (
          <button
            key={scheme}
            type="button"
            role="radio"
            id={`${id}-${scheme}`}
            aria-checked={!editing && shown === scheme}
            onClick={() => {
              setEditing(false);
              onChange(scheme);
            }}
          >
            <span
              className="scheme-swatch"
              style={swatch(scheme)}
              aria-hidden
            />
            {t(`scheme_${scheme}`)}
          </button>
        ))}
        <button
          type="button"
          role="radio"
          id={`${id}-custom`}
          aria-checked={editing}
          onClick={() => setEditing(true)}
        >
          <span
            className="scheme-swatch is-custom"
            style={editing ? swatch(customValue(custom)) : undefined}
            aria-hidden
          >
            {editing ? null : <Icon name="plus" size={18} weight={2.4} />}
          </span>
          {t("customScheme")}
        </button>
      </div>
      {editing ? (
        <div className="card scheme-custom">
          <Segmented
            id={`${id}-neutral`}
            label={t("neutralFamily")}
            value={custom.neutral}
            onChange={(neutral) => setCustom({ ...custom, neutral })}
            options={schemeNeutrals.map((neutral) => ({
              value: neutral,
              label: t(`neutral_${neutral}`),
            }))}
          />
          <label className="hue-slider">
            <span className="t-footnote secondary">{t("accentHue")}</span>
            <input
              id={`${id}-hue`}
              type="range"
              min={0}
              max={359}
              value={custom.hue}
              onChange={(event) =>
                setCustom({ ...custom, hue: Number(event.target.value) })
              }
              style={{ "--thumb": roles.light.accent } as CSSProperties}
            />
          </label>
          <Segmented
            id={`${id}-vibrancy`}
            label={t("vibrancy")}
            value={custom.vibrancy}
            onChange={(vibrancy) => setCustom({ ...custom, vibrancy })}
            options={schemeVibrancies.map((vibrancy) => ({
              value: vibrancy,
              label: t(`vibrancy_${vibrancy}`),
            }))}
          />
        </div>
      ) : null}
      <div className="scheme-previews" aria-hidden>
        {(["light", "dark"] as const).map((mode) => {
          const r = roles[mode];
          return (
            <div
              key={mode}
              className="scheme-preview"
              style={{ background: r.canvas, color: r.ink }}
            >
              <div
                className="scheme-preview-hero"
                style={{
                  background: `linear-gradient(160deg, ${r.heroFrom}, ${r.heroTo})`,
                }}
              >
                <span>{t(mode)}</span>
                <strong>
                  {new Intl.NumberFormat(i18n.language, {
                    style: "currency",
                    currency: "EUR",
                  }).format(2010.6)}
                </strong>
              </div>
              <div
                className="scheme-preview-row"
                style={{ background: r.surface }}
              >
                <span>{t("budgets")}</span>
                <span style={{ background: r.brand, width: "46%" }} />
              </div>
              <div className="scheme-preview-row">
                <span
                  className="scheme-preview-tab"
                  style={{ background: r.accent, color: r.onAccent }}
                >
                  {t("summary")}
                </span>
                <span
                  className="scheme-preview-link"
                  style={{ color: r.brandText }}
                >
                  {t("showAll")}
                </span>
              </div>
            </div>
          );
        })}
      </div>
      <p className="t-footnote secondary scheme-check">
        <Icon name="check" size={14} weight={2.6} />
        {t("schemeReadable", {
          ratio: lowestContrast(roles).toLocaleString(i18n.language, {
            maximumFractionDigits: 1,
          }),
        })}
      </p>
    </div>
  );
}
