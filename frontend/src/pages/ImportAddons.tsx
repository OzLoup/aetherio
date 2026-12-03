import { AlertTriangle, Check, KeyRound, Loader2, PackagePlus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getErrorDetail } from "@/api/client";
import { getDebridAccount } from "@/api/debrid";
import type { AddonPreview } from "@/api/types";
import { AddonLogo } from "@/components/addons/AddonLogo";
import { Button, buttonVariants } from "@/components/ui/button";
import { useProfiles } from "@/context/ProfileContext";
import { useAddons } from "@/hooks/useAddons";
import { addonKind, readShare, type SharedAddon } from "@/lib/shareAddons";
import { t } from "@/i18n";

type Status =
  | { kind: "checking" }
  | { kind: "ready"; preview: AddonPreview }
  | { kind: "installed" } // was already there
  | { kind: "needsKey"; preview: AddonPreview } // Torrentio/Comet without a debrid key saved
  | { kind: "blocked"; reason: string; preview?: AddonPreview }
  | { kind: "installing" }
  | { kind: "done" }
  | { kind: "failed"; reason: string };

/** "/addons/import#…": a link made with "Compartir mis addons". Installs the
 * addons it lists in the current profile. */
export default function ImportAddons() {
  const { hash } = useLocation();
  const shared = useMemo(() => readShare(hash.slice(1)), [hash]);
  const { loading, preview, install, setShowCatalogs } = useAddons();
  const { current } = useProfiles();
  const [status, setStatus] = useState<Status[]>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [hasKey, setHasKey] = useState<boolean | null>(null);

  useEffect(() => {
    getDebridAccount()
      .then((a) => setHasKey(a.connected && a.valid !== false))
      .catch(() => setHasKey(false));
  }, []);

  // Look at each addon once the profile's list is known.
  useEffect(() => {
    if (!shared || loading || hasKey === null) return;
    let cancelled = false;
    setStatus(shared.map(() => ({ kind: "checking" })));
    void Promise.all(
      shared.map(async (item, i): Promise<Status> => {
        let result: Status;
        try {
          const p = await preview(item.u);
          if (p.already_installed) result = { kind: "installed" };
          else if (p.adult && !current?.adult_content) result = { kind: "blocked", reason: t("Es +18 y este perfil no lo permite."), preview: p };
          else if (p.manifest.behaviorHints?.configurationRequired && !p.uses_debrid_key)
            result = addonKind(item.u, p.manifest) ? { kind: "needsKey", preview: p } : { kind: "blocked", reason: t("Necesita configurarse primero en su página."), preview: p };
          else result = { kind: "ready", preview: p };
        } catch (err) {
          result = { kind: "blocked", reason: getErrorDetail(err) ?? t("No se pudo leer el addon") };
        }
        if (!cancelled) setStatus((prev) => prev.map((s, j) => (j === i ? result : s)));
        return result;
      }),
    ).then((all) => {
      if (!cancelled) setPicked(new Set(all.flatMap((s, i) => (s.kind === "ready" ? [i] : []))));
    });
    return () => {
      cancelled = true;
    };
    // Once per link and profile (installing changes `addons`).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, loading, hasKey, current?.id]);

  async function installPicked() {
    if (!shared) return;
    setRunning(true);
    // One by one, in the shared order (it's the priority order).
    for (let i = 0; i < shared.length; i++) {
      const s = status[i];
      if (!picked.has(i) || s?.kind !== "ready") continue;
      setStatus((prev) => prev.map((x, j) => (j === i ? { kind: "installing" } : x)));
      let next: Status;
      try {
        const added = await install(s.preview.transport_url, s.preview.manifest);
        if (shared[i].c === 0) await setShowCatalogs(added.id, false).catch(() => {});
        next = { kind: "done" };
      } catch (err) {
        next = { kind: "failed", reason: getErrorDetail(err) ?? t("No se pudo instalar el addon") };
      }
      setStatus((prev) => prev.map((x, j) => (j === i ? next : x)));
    }
    setRunning(false);
    setFinished(true);
  }

  if (!shared) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-24 text-center">
        <AlertTriangle className="size-8 text-warning" />
        <p className="font-medium">{t("Este enlace de addons no es válido")}</p>
        <p className="text-sm text-muted-foreground">{t("Pídele a quien te lo mandó que lo copie de nuevo, completo.")}</p>
        <Link to="/addons" className={buttonVariants({ variant: "outline" })}>
          {t("Ir a Addons")}
        </Link>
      </div>
    );
  }

  const checking = status.length !== shared.length || status.some((s) => s.kind === "checking");
  const needsKey = status.some((s) => s.kind === "needsKey");
  const readyCount = status.filter((s, i) => s.kind === "ready" && picked.has(i)).length;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("Te compartieron {n} addons", { n: shared.length })}</h1>
        <p className="text-sm text-muted-foreground">
          {t("Se instalan en el perfil {name}, en este orden. Las claves de quien los compartió no vienen en el enlace.", { name: current?.name ?? "" })}
        </p>
      </div>

      {needsKey && (
        <div className="flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          <KeyRound className="mt-0.5 size-5 shrink-0 text-warning" />
          <p>
            {t("Algunos necesitan tu propia cuenta de Real-Debrid. Guarda tu clave en")}{" "}
            <Link to="/settings#debrid" className="font-medium underline">
              {t("Ajustes → Servicio debrid")}
            </Link>{" "}
            {t("y vuelve a abrir este enlace: se configuran solos.")}
          </p>
        </div>
      )}

      <ul className="flex flex-col gap-2" data-remote-start>
        {shared.map((item, i) => (
          <SharedRow
            key={`${i}-${item.u}`}
            item={item}
            status={status[i] ?? { kind: "checking" }}
            picked={picked.has(i)}
            disabled={running || finished}
            onToggle={() =>
              setPicked((prev) => {
                const next = new Set(prev);
                if (next.has(i)) next.delete(i);
                else next.add(i);
                return next;
              })
            }
          />
        ))}
      </ul>

      <div className="flex flex-wrap justify-end gap-2">
        {finished ? (
          <>
            <Link to="/addons" className={buttonVariants({ variant: "outline" })}>
              {t("Ver mis addons")}
            </Link>
            <Link to="/" className={buttonVariants()}>
              {t("Ir a Inicio")}
            </Link>
          </>
        ) : (
          <Button size="lg" onClick={installPicked} disabled={checking || running || readyCount === 0}>
            {running || checking ? <Loader2 className="animate-spin" /> : <PackagePlus />}
            {checking ? t("Revisando…") : t("Instalar {n} addons", { n: readyCount })}
          </Button>
        )}
      </div>
    </div>
  );
}

function SharedRow({
  item,
  status,
  picked,
  disabled,
  onToggle,
}: {
  item: SharedAddon;
  status: Status;
  picked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const manifest = "preview" in status ? status.preview?.manifest : undefined;
  const name = manifest?.name ?? item.n;
  const note: { text: string; tone: "muted" | "warn" | "ok" } | null =
    status.kind === "checking"
      ? { text: t("Revisando…"), tone: "muted" }
      : status.kind === "installed"
        ? { text: t("Ya lo tienes"), tone: "muted" }
        : status.kind === "needsKey"
          ? { text: t("Necesita tu clave de Real-Debrid"), tone: "warn" }
          : status.kind === "blocked" || status.kind === "failed"
            ? { text: status.reason, tone: "warn" }
            : status.kind === "installing"
              ? { text: t("Instalando…"), tone: "muted" }
              : status.kind === "done"
                ? { text: t("Instalado"), tone: "ok" }
                : null;
  const selectable = status.kind === "ready";
  const Icon =
    status.kind === "done" || status.kind === "installed" ? Check : status.kind === "failed" || status.kind === "blocked" ? X : status.kind === "checking" || status.kind === "installing" ? Loader2 : null;

  return (
    <li>
      <label className={`flex items-center gap-3 rounded-lg border border-border p-3 ${selectable && !disabled ? "cursor-pointer hover:bg-muted" : ""}`}>
        {selectable ? (
          <input type="checkbox" checked={picked} disabled={disabled} onChange={onToggle} className="size-4 shrink-0 accent-[var(--primary)]" />
        ) : (
          <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
            {Icon && <Icon className={`size-4 ${Icon === Loader2 ? "animate-spin" : ""} ${status.kind === "done" ? "text-primary" : ""}`} />}
          </span>
        )}
        <AddonLogo src={manifest?.logo} name={name} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{name}</span>
          {manifest?.description && <span className="line-clamp-1 text-xs text-muted-foreground">{manifest.description}</span>}
          {note && (
            <span className={`text-xs ${note.tone === "warn" ? "text-warning" : note.tone === "ok" ? "text-primary" : "text-muted-foreground"}`}>
              {note.text}
            </span>
          )}
        </span>
      </label>
    </li>
  );
}
