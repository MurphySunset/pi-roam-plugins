import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import {
  ModelPicker,
  shownChoice,
  type ModelPickerProps,
} from "@earendil-works/pi-roam/v1/web/providers";
import { useImperativeHandle, useRef, useState } from "react";
import { key, select } from "./filter.ts";
import styles from "./picker.module.css";

export default defineFacet((_host, self) => {
  self.contribute(Components, [
    componentOf(ModelPicker, Picker, { replaces: true }),
  ]);
});
const storage = "mourey.model-filter.v1";
function read(): string[] {
  try {
    const data = JSON.parse(localStorage.getItem(storage) ?? "[]");
    if (Array.isArray(data)) return data.filter((x) => typeof x === "string");
  } catch {
    /* Storage can be disabled. */
  }
  return [];
}
function Picker(p: ModelPickerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [favorites, setFavorites] = useState(read);
  const [all, setAll] = useState(false);
  const [query, search] = useState("");
  const [error, failed] = useState(false);
  function open() {
    if (!p.onChange || !dialog.current) return;
    if (!error) setFavorites(read());
    search("");
    setAll(false);
    dialog.current.showModal();
    dialog.current.querySelector("input")?.focus();
  }
  useImperativeHandle(p.ref, () => ({ open }));
  const value = p.value;
  const shown = value && shownChoice(p.models, value);
  const rows = (p.models ?? []).flatMap((group) =>
    group.models.map((info) => ({
      id: key(group.provider, info.model),
      provider: group.provider,
      info,
      source: group.name || group.providerName,
      label: [group.name, group.providerName, info.name, info.model].join(" "),
    })),
  );
  const current = rows.find(
    (r) => r.provider === value?.provider && r.info.model === value.model,
  );
  const available = rows.some((r) => favorites.includes(r.id));
  const list = select(rows, favorites, all, query);
  function star(id: string) {
    const next = favorites.includes(id)
      ? favorites.filter((x) => x !== id)
      : [...favorites, id];
    setFavorites(next);
    setAll(true);
    try {
      localStorage.setItem(storage, JSON.stringify(next));
      failed(false);
    } catch {
      failed(true);
    }
  }
  function choose(row: (typeof rows)[number]) {
    dialog.current?.close();
    p.onChange?.({
      provider: row.provider,
      model: row.info.model,
      thinking: value?.thinking ?? "medium",
    });
  }
  const title = shown?.name ?? (p.models ? "Choisir un modèle" : "…");
  if (!p.onChange)
    return (
      <span>
        {title} {shown?.thinking}
      </span>
    );
  if (!rows.length && !value && p.variant === "ghost") return null;
  return (
    <div className={styles.bar}>
      <button type="button" title={title} onClick={open} aria-haspopup="dialog">
        {title} ▾
      </button>
      {value && current?.info.reasoning && (
        <select
          aria-label="Raisonnement"
          value={shown?.thinking}
          onChange={(e) => {
            const thinking = current.info.thinkingLevels.find(
              (t) => t === e.target.value,
            );
            if (thinking) p.onChange?.({ ...value, thinking });
          }}
        >
          {current.info.thinkingLevels.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      )}
      <dialog
        className={styles.panel}
        ref={dialog}
        aria-label="Modèles"
        onClose={() => p.returnFocus?.()}
      >
        <header>
          <strong>Modèles</strong>
          <button
            type="button"
            aria-label="Fermer"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </header>
        <input
          type="search"
          placeholder="Rechercher un modèle ou fournisseur"
          aria-label="Rechercher"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (list[0]) choose(list[0]);
            }
          }}
        />
        <nav>
          <button
            type="button"
            disabled={!available}
            aria-pressed={available && !all}
            onClick={() => setAll(false)}
          >
            Favoris
          </button>
          <button
            type="button"
            aria-pressed={!available || all}
            onClick={() => setAll(true)}
          >
            Tous
          </button>
        </nav>
        <small>
          {error
            ? "Stockage indisponible : favoris temporaires."
            : "★ Choisis tes favoris. Ils s’afficheront seuls à la prochaine ouverture."}
        </small>
        <div className={styles.list}>
          {p.onNone && (
            <button
              type="button"
              onClick={() => {
                dialog.current?.close();
                p.onNone?.();
              }}
            >
              Aucun modèle
            </button>
          )}
          {!list.length && <p>Aucun résultat.</p>}
          {list.map((row) => (
            <div key={row.id} className={styles.row}>
              <button
                type="button"
                onClick={() => choose(row)}
                aria-current={row === current}
              >
                {row === current && "✓ "}
                {row.info.name}
                <small>
                  {row.source} · {row.info.model}
                </small>
              </button>
              <button
                type="button"
                aria-label={`Favori : ${row.info.name}`}
                aria-pressed={favorites.includes(row.id)}
                onClick={() => star(row.id)}
              >
                {favorites.includes(row.id) ? "★" : "☆"}
              </button>
            </div>
          ))}
        </div>
      </dialog>
    </div>
  );
}
