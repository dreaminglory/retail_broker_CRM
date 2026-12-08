import { describe, expect, it } from 'vitest';
import { LOGO_MAX_BYTES, agencyProfileSchema, logoFileError, logoObjectPath } from './profile';

const AGENCY = '11111111-1111-1111-1111-111111111111';

describe('agencyProfileSchema', () => {
  it('trims the name and accepts a known zone and a path in the agency folder', () => {
    const parsed = agencyProfileSchema(AGENCY).parse({ name: '  Alpha  ', timezone: 'Europe/Sofia', logo_path: `${AGENCY}/a.png` });
    expect(parsed).toEqual({ name: 'Alpha', timezone: 'Europe/Sofia', logo_path: `${AGENCY}/a.png` });
  });

  it('refuses a 1-character name, an unknown zone and a foreign folder', () => {
    const schema = agencyProfileSchema(AGENCY);
    expect(schema.safeParse({ name: 'A', timezone: 'Europe/Sofia', logo_path: null }).success).toBe(false);
    expect(schema.safeParse({ name: 'Alpha', timezone: 'Mars/Olympus', logo_path: null }).success).toBe(false);
    expect(schema.safeParse({ name: 'Alpha', timezone: 'Europe/Sofia', logo_path: '22222222-2222-2222-2222-222222222222/a.png' }).success).toBe(false);
    expect(schema.safeParse({ name: 'Alpha', timezone: 'Europe/Sofia', logo_path: `${AGENCY}/../x.png` }).success).toBe(false);
  });

  it('accepts no logo', () => {
    expect(agencyProfileSchema(AGENCY).parse({ name: 'Alpha', timezone: 'Europe/Sofia', logo_path: null }).logo_path).toBeNull();
  });
});

describe('logoFileError', () => {
  it('accepts PNG, JPEG and WebP up to 512 KB', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/webp']) expect(logoFileError({ type, size: LOGO_MAX_BYTES })).toBeNull();
  });

  it('refuses a larger file and another type with an i18n key', () => {
    expect(logoFileError({ type: 'image/png', size: LOGO_MAX_BYTES + 1 })).toBe('logoTooLarge');
    expect(logoFileError({ type: 'image/svg+xml', size: 100 })).toBe('logoWrongType');
  });
});

describe('logoObjectPath', () => {
  it('puts a random name with the type extension in the agency folder', () => {
    const path = logoObjectPath(AGENCY, 'image/jpeg', () => 'r4nd0m');
    expect(path).toBe(`${AGENCY}/r4nd0m.jpg`);
  });
});
