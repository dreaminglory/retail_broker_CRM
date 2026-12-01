import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import bg from '../../../../../messages/bg.json';
import en from '../../../../../messages/en.json';
import { resolveRules } from '@/domain/exceptions/rules';

vi.mock('./actions', () => ({ saveExceptionRulesAction: vi.fn() }));
const { RulesForm } = await import('./rules-form');

function render(ui: React.ReactNode, locale: 'en' | 'bg' = 'en') {
  return renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bg} timeZone="Europe/Sofia">
      {ui}
    </NextIntlClientProvider>,
  );
}

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');

describe('RulesForm (spec rule 19, settings-rules.png)', () => {
  const defaults = resolveRules([]);

  it('one row per rule in the table\'s order, each with its anchor', () => {
    const html = render(<RulesForm rules={defaults} lastChange={null} />);
    const ids = [...html.matchAll(/<li id="([a-z_]+)"/g)].map((m) => m[1]);

    expect(ids).toEqual([
      'unassigned_inquiry', 'deal_no_next_action', 'deal_stale', 'overdue_tasks', 'owner_deactivated',
      'mandate_expiring', 'deposit_no_contract',
    ]);
  });

  it('shows thresholds with their units, "At once" at 0 and for a rule without a threshold', () => {
    const t = text(render(<RulesForm rules={defaults} lastChange={null} />));

    expect(t).toMatch(/Unassigned inquiry .*after .*min/);
    expect(t).toMatch(/Deal without next step .*At once/);
    expect(t).toMatch(/Stale deal .*after .*days/);
    expect(t).toMatch(/Overdue tasks .*At once/);
  });

  it('keeps "Owner deactivated" on and disabled, "Always on"', () => {
    const html = render(<RulesForm rules={defaults} lastChange={null} />);
    const row = html.match(/<li id="owner_deactivated"[\s\S]*?<\/li>/)![0];

    expect(text(row)).toContain('Always on');
    expect(row).toMatch(/role="switch"[^>]*aria-checked="true"[^>]*/);
    expect(row).toMatch(/data-disabled/);
  });

  it('a rule switched off shows its switch off', () => {
    const off = resolveRules([{ rule_key: 'deal_stale', enabled: false, threshold: 3, severity: 'info', updated_by: null, updated_at: null }]);
    const row = render(<RulesForm rules={off} lastChange={null} />).match(/<li id="deal_stale"[\s\S]*?<\/li>/)![0];

    expect(row).toMatch(/role="switch"[^>]*aria-checked="false"/);
    expect(row).toContain('value="3"');
  });

  it('shows the last change, or that the rules are at their defaults', () => {
    expect(text(render(<RulesForm rules={defaults} lastChange={null} />))).toContain('The rules are at their defaults.');
    const t = text(render(<RulesForm rules={defaults} lastChange={{ by: 'u', name: 'Мария К.', at: '2026-11-29T07:14:00Z' }} />, 'bg'));
    expect(t).toMatch(/Последна промяна: Мария К\. · 29 ноември.*09:14/);
  });

  it('reads in Bulgarian', () => {
    expect(text(render(<RulesForm rules={defaults} lastChange={null} />, 'bg'))).toMatch(/Правила и изключения .*Непоето запитване .*след .*мин.*Запази промените/);
  });
});

describe('switchedDraft: switching a rule off never locks the form (review fix)', () => {
  it('puts back the saved threshold when the typed one is out of range', async () => {
    const { switchedDraft } = await import('./rules-form');
    const typed = { key: 'deal_stale' as const, enabled: true, threshold: '0', severity: 'attention' as const };

    expect(switchedDraft(typed, false, '7')).toEqual({ ...typed, enabled: false, threshold: '7' });
  });

  it('keeps a valid typed threshold, and switching on changes nothing else', async () => {
    const { switchedDraft } = await import('./rules-form');
    const typed = { key: 'deal_stale' as const, enabled: true, threshold: '3', severity: 'attention' as const };

    expect(switchedDraft(typed, false, '7')).toEqual({ ...typed, enabled: false });
    expect(switchedDraft({ ...typed, enabled: false }, true, '7')).toEqual(typed);
  });
});
