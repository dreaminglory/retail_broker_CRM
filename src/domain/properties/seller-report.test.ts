import { describe, expect, it } from 'vitest';
import { daysOnMarket, defaultReportFrom, mapReportRows, parseReportParams } from './seller-report';

const RANGE = { from: '2026-12-01T00:00:00.000Z', before: '2026-12-11T00:00:00.000Z' };

describe('parseReportParams', () => {
  const defaults = { from: '2026-11-20', today: '2026-12-10' };

  it('uses the defaults without params', () => {
    expect(parseReportParams({}, defaults)).toEqual({ from: '2026-11-20', to: '2026-12-10', feedback: false });
  });

  it('reads a valid range and the feedback tickbox', () => {
    expect(parseReportParams({ from: '2026-12-01', to: '2026-12-05', feedback: '1' }, defaults)).toEqual({
      from: '2026-12-01',
      to: '2026-12-05',
      feedback: true,
    });
  });

  it('falls back on malformed or impossible dates', () => {
    expect(parseReportParams({ from: 'yesterday', to: '2026-02-30' }, defaults)).toEqual({ from: '2026-11-20', to: '2026-12-10', feedback: false });
  });

  it('treats any feedback value but 1 as off', () => {
    expect(parseReportParams({ feedback: 'true' }, defaults).feedback).toBe(false);
    expect(parseReportParams({ feedback: ['1', '0'] }, defaults).feedback).toBe(true);
  });

  it('never lets from pass to', () => {
    expect(parseReportParams({ from: '2026-12-09', to: '2026-12-02' }, defaults)).toEqual({ from: '2026-12-02', to: '2026-12-02', feedback: false });
  });
});

describe('defaultReportFrom', () => {
  it('starts at the listing, in agency-local time', () => {
    expect(defaultReportFrom('2026-11-20T22:30:00Z', '2026-12-10', 'Europe/Sofia')).toBe('2026-11-21');
  });

  it('is 30 days back without a listing', () => {
    expect(defaultReportFrom(null, '2026-12-10', 'Europe/Sofia')).toBe('2026-11-10');
  });

  it('never starts after today', () => {
    expect(defaultReportFrom('2027-01-01T10:00:00Z', '2026-12-10', 'Europe/Sofia')).toBe('2026-12-10');
  });
});

describe('daysOnMarket', () => {
  it('counts agency-local calendar days', () => {
    expect(daysOnMarket('2026-11-20T10:00:00Z', '2026-12-10', 'Europe/Sofia')).toBe(20);
    expect(daysOnMarket('2026-11-20T22:30:00Z', '2026-12-10', 'Europe/Sofia')).toBe(19);
  });

  it('is 0 the day it is listed and never negative', () => {
    expect(daysOnMarket('2026-12-10T05:00:00Z', '2026-12-10', 'Europe/Sofia')).toBe(0);
    expect(daysOnMarket('2026-12-20T05:00:00Z', '2026-12-10', 'Europe/Sofia')).toBe(0);
  });

  it('is null without a listing', () => {
    expect(daysOnMarket(null, '2026-12-10', 'Europe/Sofia')).toBeNull();
  });
});

describe('mapReportRows', () => {
  const viewings = [
    { id: 'v1', status: 'done', interest: 'high', feedback: 'Харесва му', scheduled_at: '2026-12-02T09:00:00Z' },
    { id: 'v2', status: 'done', interest: 'high', feedback: null, scheduled_at: '2026-12-03T09:00:00Z' },
    { id: 'v3', status: 'done', interest: 'low', feedback: '  ', scheduled_at: '2026-12-04T09:00:00Z' },
    { id: 'v4', status: 'done', interest: null, feedback: 'стар', scheduled_at: '2026-12-05T09:00:00Z' },
    { id: 'v5', status: 'scheduled', interest: null, feedback: null, scheduled_at: '2026-12-06T09:00:00Z' },
    { id: 'v6', status: 'cancelled', interest: null, feedback: null, scheduled_at: '2026-12-06T09:00:00Z' },
    { id: 'v7', status: 'done', interest: 'medium', feedback: null, scheduled_at: '2026-11-01T09:00:00Z' },
    { id: 'v8', status: 'done', interest: 'medium', feedback: null, scheduled_at: '2026-12-11T00:00:00Z' },
  ];
  const offers = [
    { id: 'o1', created_at: '2026-12-02T10:00:00Z', amount: 170000, status: 'countered' },
    { id: 'o2', created_at: '2026-12-03T10:00:00Z', amount: 180000, status: 'pending' },
    { id: 'o3', created_at: '2026-11-02T10:00:00Z', amount: 150000, status: 'rejected' },
  ];
  const audits = [
    { id: 'a1', performed_at: '2026-12-04T08:00:00Z', old_value: '190000', new_value: '185000', metadata: { offer_type: 'sale', property_id: 'p' } },
    { id: 'a2', performed_at: '2026-11-04T08:00:00Z', old_value: '200000', new_value: '190000', metadata: { offer_type: 'sale' } },
    { id: 'a3', performed_at: '2026-12-05T08:00:00Z', old_value: null, new_value: '185000', metadata: { offer_type: 'sale' } },
  ];

  it('keeps only done viewings in range and counts them by interest', () => {
    const report = mapReportRows({ viewings, offers, priceAudits: audits, range: RANGE, showFeedback: false });
    expect(report.viewings.done).toBe(4);
    expect(report.viewings.byInterest).toEqual({ high: 2, medium: 0, low: 1, none: 1 });
  });

  it('leaves feedback out unless asked', () => {
    const report = mapReportRows({ viewings, offers, priceAudits: audits, range: RANGE, showFeedback: false });
    expect(report.viewings.feedback).toBeNull();
    expect(JSON.stringify(report)).not.toContain('Харесва му');
  });

  it('lists non-empty feedback, oldest first, when asked', () => {
    const report = mapReportRows({ viewings, offers, priceAudits: audits, range: RANGE, showFeedback: true });
    expect(report.viewings.feedback).toEqual([
      { at: '2026-12-02T09:00:00Z', interest: 'high', text: 'Харесва му' },
      { at: '2026-12-05T09:00:00Z', interest: 'none', text: 'стар' },
    ]);
  });

  it('keeps offers in range, oldest first, with date, amount and status only', () => {
    const report = mapReportRows({ viewings, offers, priceAudits: audits, range: RANGE, showFeedback: false });
    expect(report.offers).toEqual([
      { at: '2026-12-02T10:00:00Z', amount: 170000, status: 'countered' },
      { at: '2026-12-03T10:00:00Z', amount: 180000, status: 'pending' },
    ]);
  });

  it('keeps price changes in range that have both prices', () => {
    const report = mapReportRows({ viewings, offers, priceAudits: audits, range: RANGE, showFeedback: false });
    expect(report.priceChanges).toEqual([{ at: '2026-12-04T08:00:00Z', from: 190000, to: 185000, offerType: 'sale' }]);
  });

  it('drops every buyer name, phone and email, with or without feedback', () => {
    const pii = {
      attendees: [{ name: 'Иван Купувачов', contact: { display_name: 'Иван Купувачов' }, phone: '+359888123456', email: 'ivan.kupuvach@example.com' }],
      client_name: 'Иван Купувачов',
      contact_name: 'Мария Клиентова',
      deal_title: 'Сделка Иван Купувачов',
      phone: '+359888123456',
      email: 'ivan.kupuvach@example.com',
      conditions: 'Телефон 0888123456, ivan.kupuvach@example.com',
      opportunity_id: 'deal-1',
      contact_id: 'contact-1',
    };
    const input = {
      viewings: viewings.map((row) => ({ ...row, ...pii })),
      offers: offers.map((row) => ({ ...row, ...pii })),
      priceAudits: audits.map((row) => ({ ...row, ...pii, metadata: { ...row.metadata, buyer: 'Иван Купувачов' } })),
      range: RANGE,
    };
    for (const showFeedback of [false, true]) {
      const json = JSON.stringify(mapReportRows({ ...input, showFeedback }));
      for (const leak of ['Иван', 'Купувачов', 'Мария', 'Клиентова', '+359888123456', '0888123456', 'ivan.kupuvach', 'example.com', 'deal-1', 'contact-1', 'attendees']) {
        expect(json).not.toContain(leak);
      }
    }
  });
});
