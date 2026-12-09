import { AlertTriangle, Check, Copy, KeyRound, Share2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { InstalledAddon } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { shareable, shareLink, type SharedAddon } from "@/lib/shareAddons";
import { AddonLogo } from "./AddonLogo";
import { t } from "@/i18n";

/** Pick addons and get a link that installs them in another account. */
export function ShareAddonsDialog({
  open,
  onOpenChange,
  addons,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  addons: InstalledAddon[];
}) {
  const rows = useMemo(
    () =>
      addons.map((a) => ({ addon: a, ...shareable(a.transport_url, a.manifest) })).filter((r) => r.url !== null),
    [addons],
  );
  // Off by default: addons that may carry personal settings, +18 and turned off ones.
  const defaults = useMemo(
    () => new Set(rows.filter((r) => !r.personal && !r.addon.adult && r.addon.enabled).map((r) => r.addon.id)),
    [rows],
  );
  const [picked, setPicked] = useState<Set<number>>(defaults);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (open) {
      setPicked(defaults);
      setCopied(false);
    }
  }, [open, defaults]);

  // Addons whose URL may carry the owner's keys never go in the link.
  const chosen = rows.filter((r) => picked.has(r.addon.id) && !r.personal);
  const link = useMemo(
    () =>
      shareLink(
        chosen.map((r): SharedAddon => ({ u: r.url!, n: r.addon.manifest.name, ...(r.addon.show_catalogs === false ? { c: 0 as const } : {}) })),
      ),
    [chosen],
  );
  const canShareNatively = typeof navigator !== "undefined" && typeof navigator.share === "function";

  function toggle(id: number) {
    setCopied(false);
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function share() {
    try {
      await navigator.share({ title: t("Mis addons de AetherIO"), url: link });
    } catch {
      // cancelled
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-lg flex-col">
        <DialogHeader>
          <DialogTitle>{t("Compartir mis addons")}</DialogTitle>
          <DialogDescription>
            {t("Elige cuáles. Quien abra el enlace (con su cuenta) los instala con un clic, en el mismo orden.")}
          </DialogDescription>
        </DialogHeader>

        <ul className="-mx-1 flex min-h-0 flex-col gap-1 overflow-y-auto px-1">
          {rows.map((r) => {
            const on = picked.has(r.addon.id);
            return (
              <li key={r.addon.id}>
                <label
                  className={`flex items-start gap-3 rounded-lg p-2 ${r.personal ? "opacity-70" : "cursor-pointer hover:bg-muted focus-within:bg-muted"}`}
                >
                  <input
                    type="checkbox"
                    checked={on && !r.personal}
                    disabled={r.personal}
                    onChange={() => toggle(r.addon.id)}
                    className="mt-3 size-4 shrink-0 accent-[var(--primary)]"
                  />
                  <AddonLogo src={r.addon.manifest.logo} name={r.addon.manifest.name} />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium">{r.addon.manifest.name}</span>
                    {r.settingsDropped && (
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <KeyRound className="size-3.5 shrink-0" />
                        {t("Su configuración va cifrada: se comparte sin ella ni tu clave. Quien lo instale usará su propia clave.")}
                      </span>
                    )}
                    {r.keyRemoved && !r.settingsDropped && (
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <KeyRound className="size-3.5 shrink-0" />
                        {t("Sin tu clave del debrid: usará la de quien lo instale.")}
                      </span>
                    )}
                    {r.personal && (
                      <span className="flex items-start gap-1 text-xs text-warning">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                        {t("No se puede compartir: su URL lleva una configuración que puede incluir tus claves. Quien lo quiera debe instalarlo desde la página del addon.")}
                      </span>
                    )}
                    {r.addon.adult && <span className="text-xs text-muted-foreground">{t("+18: solo se instala en perfiles que lo permitan.")}</span>}
                    {!r.addon.enabled && <span className="text-xs text-muted-foreground">{t("Desactivado en este perfil.")}</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>

        <DialogFooter className="gap-2 sm:justify-between">
          <p className="self-center text-sm text-muted-foreground">{t("{n} seleccionados", { n: chosen.length })}</p>
          <div className="flex gap-2">
            {canShareNatively && (
              <Button variant="outline" onClick={share} disabled={!chosen.length}>
                <Share2 />
                {t("Compartir")}
              </Button>
            )}
            <Button onClick={copy} disabled={!chosen.length}>
              {copied ? <Check /> : <Copy />}
              {copied ? t("Enlace copiado") : t("Copiar enlace")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
