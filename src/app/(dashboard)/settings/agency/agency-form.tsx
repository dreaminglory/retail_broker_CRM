"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertTriangle, ImageUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { AGENCY_LOGO_BUCKET } from "@/lib/agency-logo";
import { initials } from "@/lib/initials";
import { LOGO_TYPES, logoFileError, logoObjectPath, type LogoType } from "@/domain/agencies/profile";
import { updateAgencyProfileAction } from "./actions";

const DEFAULT_ZONE = "Europe/Sofia";

/** Europe/Sofia first, then every zone the browser knows (spec rule 17). */
function timeZones(current: string): string[] {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const rest = [...new Set([...all, current])].filter((zone) => zone !== DEFAULT_ZONE).sort();
  return [DEFAULT_ZONE, ...rest];
}

type AgencyFormProps = {
  agencyId: string;
  name: string;
  timezone: string;
  logoPath: string | null;
  logoUrl: string | null;
  canEdit: boolean;
};

/**
 * The agency profile (FR-SET-07): name, timezone and logo. The logo goes from the browser straight
 * to the agency's folder in `agency-logos` (the Storage policy checks the owner), then the action
 * saves its path. Managers and brokers see the same fields read-only, with no save button.
 */
export function AgencyForm({ agencyId, name: initialName, timezone: initialZone, logoPath, logoUrl, canEdit }: AgencyFormProps) {
  const t = useTranslations("SettingsAgency");
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [zone, setZone] = useState(initialZone);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(logoUrl);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  const zones = useMemo(() => timeZones(initialZone), [initialZone]);

  const zoneChanged = zone !== initialZone;
  const dirty = name.trim() !== initialName || zoneChanged || file !== null || removeLogo;

  function pickFile(next: File | undefined) {
    if (!next) return;
    const error = logoFileError(next);
    if (error) {
      setFileError(t(error));
      if (fileInput.current) fileInput.current.value = "";
      return;
    }
    setFileError(null);
    setFile(next);
    setRemoveLogo(false);
    setPreview(URL.createObjectURL(next));
  }

  function clearLogo() {
    setFile(null);
    setPreview(null);
    setRemoveLogo(true);
    setFileError(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  function save(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const supabase = createSupabaseBrowser();
      let nextPath: string | null = removeLogo ? null : logoPath;
      let uploaded: string | null = null;
      try {
        if (file) {
          uploaded = logoObjectPath(agencyId, file.type as LogoType);
          const { error } = await supabase.storage.from(AGENCY_LOGO_BUCKET).upload(uploaded, file, { contentType: file.type, upsert: false });
          if (error) {
            toast.error(t("uploadFailed"));
            return;
          }
          nextPath = uploaded;
        }
        const result = await updateAgencyProfileAction({ name, timezone: zone, logo_path: nextPath });
        if (!result.success) {
          // The new file is not referenced: take it back out.
          if (uploaded) await supabase.storage.from(AGENCY_LOGO_BUCKET).remove([uploaded]);
          toast.error(result.fieldErrors ? Object.values(result.fieldErrors).flat()[0] ?? result.error : result.error);
          return;
        }
        toast.success(t("saved"));
        setFile(null);
        setRemoveLogo(false);
        router.refresh();
      } catch {
        if (uploaded) await supabase.storage.from(AGENCY_LOGO_BUCKET).remove([uploaded]).catch(() => {});
        toast.error(t("saveFailed"));
      }
    });
  }

  return (
    <form onSubmit={save} className="space-y-6 rounded-lg border border-border bg-surface p-6">
      {!canEdit && (
        <p className="rounded-md bg-info-soft px-3 py-2 text-body text-ink" role="note">
          {t("ownerOnly")}
        </p>
      )}

      <div className="space-y-2">
        <Label htmlFor="agency_name">{t("name")}</Label>
        <Input
          id="agency_name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          minLength={2}
          maxLength={100}
          required
          readOnly={!canEdit}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="agency_timezone">{t("timezone")}</Label>
        <Select value={zone} onValueChange={(value) => setZone((value as string) ?? zone)} disabled={!canEdit}>
          <SelectTrigger id="agency_timezone" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {zones.map((value) => (
              <SelectItem key={value} value={value}>
                {value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">{t("timezoneHelp")}</p>
        {zoneChanged && (
          <p className="flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-body text-warning-ink" role="alert">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t("timezoneWarning", { zone })}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <span id="agency_logo_label" className="text-sm font-medium">{t("logo")}</span>
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-primary text-title text-primary-foreground">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element -- a blob preview or a Storage URL; next/image can't take either without config
              <img src={preview} alt={t("logoAlt")} className="size-full bg-surface object-contain" />
            ) : (
              <span aria-hidden>{initials(name || initialName)}</span>
            )}
          </span>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileInput}
                id="agency_logo"
                type="file"
                accept={Object.keys(LOGO_TYPES).join(",")}
                className="sr-only"
                aria-labelledby="agency_logo_label"
                onChange={(event) => pickFile(event.target.files?.[0])}
              />
              <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
                <ImageUp className="size-4" aria-hidden />
                {preview ? t("replaceLogo") : t("uploadLogo")}
              </Button>
              {preview && (
                <Button type="button" variant="ghost" size="sm" onClick={clearLogo}>
                  <Trash2 className="size-4" aria-hidden />
                  {t("removeLogo")}
                </Button>
              )}
            </div>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t("logoHelp")}</p>
        {fileError && (
          <p className="text-xs text-destructive" role="alert">
            {fileError}
          </p>
        )}
      </div>

      {canEdit && (
        <div className="flex justify-end">
          <Button type="submit" disabled={!dirty || pending} emphasis="action">
            {pending ? t("saving") : t("save")}
          </Button>
        </div>
      )}
    </form>
  );
}
