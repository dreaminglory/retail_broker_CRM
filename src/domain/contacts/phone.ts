/**
 * Phone number normalization utilities.
 * AD-012: E.164 enforcement adopted in Sprint 1 (reverses AD-010).
 * AD-041: parsing by libphonenumber-js (min metadata) with BG as the default region.
 *
 * Accepted inputs:
 *   0888 123 456      → +359888123456   (BG mobile, local format)
 *   02 987 6543       → +35929876543    (BG landline)
 *   359888123456      → +359888123456   (missing the +)
 *   +44 7700 900123   → +447700900123   (foreign, with country code)
 *   00447700900123    → +447700900123   (foreign, international prefix)
 */

import { parsePhoneNumberFromString } from 'libphonenumber-js/min';

/**
 * Normalizes a raw phone string to E.164.
 * Returns null if the input cannot be normalized.
 */
export function normalizePhone(raw: string): string | null {
  // extract: false rejects a number buried in other text instead of pulling it out.
  const parsed = parsePhoneNumberFromString(raw, { defaultCountry: 'BG', extract: false });

  if (!parsed) return null;

  // Foreign numbers only need a possible length: min metadata lags new ranges abroad,
  // and rejecting a real caller costs more than storing a typo. BG numbers are checked fully,
  // except that any 9 national digits stay accepted: AD-012 did, so stored data holds them.
  const accepted =
    parsed.countryCallingCode === '359'
      ? parsed.isValid() || parsed.nationalNumber.length === 9
      : parsed.isPossible();

  return accepted ? parsed.number : null;
}

/**
 * A stored E.164 number grouped for reading ("+359 88 812 3456"). Anything that doesn't parse
 * comes back unchanged, so an odd old value still shows.
 */
export function formatPhoneForDisplay(e164: string): string {
  const parsed = parsePhoneNumberFromString(e164, { extract: false });
  return parsed ? parsed.formatInternational() : e164;
}

/**
 * Returns a user-friendly validation error message for an invalid phone.
 */
export function phoneValidationMessage(): string {
  return (
    'validation.invalid_phone'
  );
}
