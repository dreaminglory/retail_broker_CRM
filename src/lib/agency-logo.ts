/** The public bucket that holds agency logos (AD-078). */
export const AGENCY_LOGO_BUCKET = 'agency-logos';

/** The logo's public URL, or null for none (the initials show instead). */
export function agencyLogoUrl(path: string | null, baseUrl: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL): string | null {
  if (!path || !baseUrl) return null;
  return `${baseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${AGENCY_LOGO_BUCKET}/${path}`;
}
