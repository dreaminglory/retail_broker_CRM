import { describe, expect, it } from 'vitest';
import { agencyLogoUrl } from './agency-logo';

describe('agencyLogoUrl', () => {
  it('builds the public URL of the object', () => {
    expect(agencyLogoUrl('a1/logo.png', 'http://127.0.0.1:54321/')).toBe(
      'http://127.0.0.1:54321/storage/v1/object/public/agency-logos/a1/logo.png',
    );
  });

  it('is null without a logo or a base URL', () => {
    expect(agencyLogoUrl(null, 'http://x')).toBeNull();
    expect(agencyLogoUrl('a1/logo.png', '')).toBeNull();
  });
});
