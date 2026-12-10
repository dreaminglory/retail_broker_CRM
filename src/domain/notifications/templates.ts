import { createFormatter, createTranslator } from 'next-intl';
import bg from '../../../messages/bg.json';
import en from '../../../messages/en.json';
import type { Digest, DigestBrand, DigestInquiryRow, DigestSection, DigestTaskRow, NotificationLocale } from './types';
import { initials } from '@/lib/initials';
import { durationParts } from '@/components/domain/reports/duration';
import type { Delta } from '@/domain/reports/periods';
import type { ReportedWeek, WeeklyMemberRow, WeeklyReport } from './weekly-report';

/**
 * Email templates (AD-042). A digest renders to subject, HTML and plain text in the recipient's
 * locale, with times in the agency's timezone. Every interpolated value is HTML-escaped, and the
 * input types hold names and task titles only, so a phone, note or inquiry subject can't appear.
 */
export type RenderedEmail = { subject: string; html: string; text: string };

const MESSAGES = { bg, en };

type RenderDigestInput = {
  digest: Digest;
  recipientName: string;
  locale: NotificationLocale;
  timezone: string;
  appUrl: string;
  /** The agency's name and logo for the header (FR-SET-07); none, no header. */
  brand?: DigestBrand;
};

const DATE_TIME = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
const TIME = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function link(appUrl: string, path: string): string {
  return `${appUrl.replace(/\/+$/, '')}${path}`;
}

function sectionTotal(section: DigestSection<unknown>): number {
  return section.rows.length + section.more;
}

type SectionView = { title: string; section: DigestSection<unknown>; lines: string[] };

/** The agency's logo, or its initials on the primary colour, then its name. */
function brandHeader(brand: DigestBrand): string {
  const mark = brand.logoUrl
    ? `<img src="${escapeHtml(brand.logoUrl)}" alt="${escapeHtml(brand.name)}" height="40" style="height:40px;max-width:160px;display:block;border:0">`
    : `<span style="display:inline-block;width:40px;height:40px;line-height:40px;text-align:center;border-radius:8px;background:#2b63c6;color:#ffffff;font-weight:bold">${escapeHtml(initials(brand.name))}</span>`;
  return [
    `<table data-brand role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px"><tr>`,
    `<td style="vertical-align:middle;padding-right:12px">${mark}</td>`,
    `<td style="vertical-align:middle;font-weight:bold">${escapeHtml(brand.name)}</td>`,
    `</tr></table>`,
  ].join('');
}

export function renderDailyDigest({ digest, recipientName, locale, timezone, appUrl, brand }: RenderDigestInput): RenderedEmail {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: 'notifications' });
  const format = createFormatter({ locale, timeZone: timezone });
  const ownTotal = sectionTotal(digest.overdue) + sectionTotal(digest.dueToday) + sectionTotal(digest.newInquiries);
  const agencyTotal = digest.agency ? digest.agency.unassignedInquiries + digest.agency.overdueTasks : 0;
  // Not added together: an own overdue task is also in the agency's overdue count.
  const total = ownTotal > 0 ? ownTotal : agencyTotal;
  const todayUrl = link(appUrl, '/today');
  const exceptionsUrl = link(appUrl, '/exceptions');
  const agencyLines = digest.agency
    ? [
        ...(digest.agency.unassignedInquiries > 0 ? [t('digest.agencyUnassigned', { count: digest.agency.unassignedInquiries })] : []),
        ...(digest.agency.overdueTasks > 0 ? [t('digest.agencyOverdue', { count: digest.agency.overdueTasks })] : []),
      ]
    : [];

  const taskLine = (row: DigestTaskRow, withDate: boolean) =>
    `${row.title} — ${format.dateTime(new Date(row.dueAt), withDate ? DATE_TIME : TIME)}`;
  const inquiryLine = (row: DigestInquiryRow) => row.callerName?.trim() || t('unknownCaller');
  const more = (count: number) => t('digest.more', { count });

  const views: SectionView[] = [
    {
      title: t('digest.overdue', { count: sectionTotal(digest.overdue) }),
      section: digest.overdue,
      lines: digest.overdue.rows.map((row) => taskLine(row, true)),
    },
    {
      title: t('digest.dueToday', { count: sectionTotal(digest.dueToday) }),
      section: digest.dueToday,
      lines: digest.dueToday.rows.map((row) => taskLine(row, false)),
    },
    {
      title: t('digest.newInquiries', { count: sectionTotal(digest.newInquiries) }),
      section: digest.newInquiries,
      lines: digest.newInquiries.rows.map(inquiryLine),
    },
  ].filter(({ section }) => sectionTotal(section) > 0);

  const greeting = t('digest.greeting', { name: recipientName });

  const html = [
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:560px">`,
    ...(brand ? [brandHeader(brand)] : []),
    `<p style="font-size:18px;font-weight:bold;margin:0 0 8px">${escapeHtml(greeting)}</p>`,
    `<p style="margin:0 0 16px">${escapeHtml(t('digest.intro'))}</p>`,
    ...views.flatMap(({ title, section, lines }) => [
      `<p style="font-weight:bold;margin:16px 0 4px">${escapeHtml(title)}</p>`,
      `<ul style="margin:0;padding-left:20px">`,
      ...lines.map((line) => `<li>${escapeHtml(line)}</li>`),
      ...(section.more > 0 ? [`<li style="color:#666666">${escapeHtml(more(section.more))}</li>`] : []),
      `</ul>`,
    ]),
    ...(agencyLines.length > 0
      ? [
          `<p style="font-weight:bold;margin:16px 0 4px">${escapeHtml(t('digest.agencyTitle'))}</p>`,
          `<ul style="margin:0;padding-left:20px">`,
          ...agencyLines.map((line) => `<li>${escapeHtml(line)}</li>`),
          `</ul>`,
          `<p style="margin:8px 0 0"><a href="${escapeHtml(exceptionsUrl)}" style="color:#1a1a1a">${escapeHtml(t('digest.agencyOpen'))}</a></p>`,
        ]
      : []),
    `<p style="margin:24px 0"><a href="${escapeHtml(todayUrl)}" style="background:#1a1a1a;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none">${escapeHtml(t('digest.open'))}</a></p>`,
    `<p style="font-size:12px;color:#666666">${escapeHtml(t('digest.footer'))}</p>`,
    `</div>`,
  ].join('\n');

  const text = [
    greeting,
    '',
    t('digest.intro'),
    ...views.flatMap(({ title, section, lines }) => [
      '',
      title,
      ...lines.map((line) => `- ${line}`),
      ...(section.more > 0 ? [`- ${more(section.more)}`] : []),
    ]),
    ...(agencyLines.length > 0
      ? ['', t('digest.agencyTitle'), ...agencyLines.map((line) => `- ${line}`), `${t('digest.agencyOpen')}: ${exceptionsUrl}`]
      : []),
    '',
    `${t('digest.open')}: ${todayUrl}`,
    '',
    t('digest.footer'),
  ].join('\n');

  return { subject: t('digest.subject', { count: total }), html, text };
}

type NoticeInput = {
  subject: string;
  greeting: string;
  body: string;
  action: string;
  url: string;
  footer: string;
};

/** A short email with one message and one link. */
function renderNotice({ subject, greeting, body, action, url, footer }: NoticeInput): RenderedEmail {
  const html = [
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:560px">`,
    `<p style="font-size:18px;font-weight:bold;margin:0 0 8px">${escapeHtml(greeting)}</p>`,
    `<p style="margin:0 0 16px">${escapeHtml(body)}</p>`,
    `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="background:#1a1a1a;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none">${escapeHtml(action)}</a></p>`,
    `<p style="font-size:12px;color:#666666">${escapeHtml(footer)}</p>`,
    `</div>`,
  ].join('\n');
  const text = [greeting, '', body, '', `${action}: ${url}`, '', footer].join('\n');
  return { subject, html, text };
}

type RenderAssignedInput = {
  recipientName: string;
  callerName: string | null;
  locale: NotificationLocale;
  appUrl: string;
  /** Set when a conversion made the recipient the owner: the email is about the opportunity. */
  opportunityId?: string;
};

export function renderInquiryAssigned({ recipientName, callerName, locale, appUrl, opportunityId }: RenderAssignedInput): RenderedEmail {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: 'notifications' });
  const caller = callerName?.trim() || t('unknownCaller');
  const kind = opportunityId ? 'opportunity' : 'inquiry';
  return renderNotice({
    subject: t(`assigned.${kind}.subject`, { caller }),
    greeting: t('assigned.greeting', { name: recipientName }),
    body: t(`assigned.${kind}.body`, { caller }),
    action: t(`assigned.${kind}.open`),
    url: link(appUrl, opportunityId ? `/opportunities/${opportunityId}` : '/inquiries'),
    footer: t('assigned.footer'),
  });
}

type RenderImportSummaryInput = {
  recipientName: string;
  count: number;
  locale: NotificationLocale;
  appUrl: string;
};

export function renderImportSummary({ recipientName, count, locale, appUrl }: RenderImportSummaryInput): RenderedEmail {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: 'notifications' });
  return renderNotice({
    subject: t('assigned.import.subject', { count }),
    greeting: t('assigned.greeting', { name: recipientName }),
    body: t('assigned.import.body', { count }),
    action: t('assigned.import.open'),
    url: link(appUrl, '/inquiries'),
    footer: t('assigned.footer'),
  });
}

type RenderWeeklyReportInput = {
  report: WeeklyReport;
  week: ReportedWeek;
  recipientName: string;
  locale: NotificationLocale;
  appUrl: string;
  brand?: DigestBrand;
};

/**
 * The weekly owner report (AD-087): last week's figures against the week before, the open
 * exceptions now and one row per member. Names and counts only; every value is escaped.
 */
export function renderWeeklyReport({ report, week, recipientName, locale, appUrl, brand }: RenderWeeklyReportInput): RenderedEmail {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: 'notifications.weekly' });
  const dashboard = createTranslator({ locale, messages: MESSAGES[locale], namespace: 'Dashboard.report.duration' });
  const rules = createTranslator({ locale, messages: MESSAGES[locale], namespace: 'SettingsRules.rules' });
  // Dates are calendar keys, so they are formatted in UTC: no timezone can move them a day.
  const format = createFormatter({ locale, timeZone: 'UTC' });
  const day = (key: string) => format.dateTime(new Date(`${key}T00:00:00Z`), { day: 'numeric', month: 'short' });
  const range = `${day(week.from)} – ${day(week.to)}`;
  const number = (value: number) => format.number(value);
  const money = (value: number) => format.number(value, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const duration = (seconds: number) => {
    const parts = durationParts(seconds);
    return dashboard(parts.key, parts.values);
  };

  const deltaText = (d: Delta) => {
    if (d.kind === 'none') return t('deltaNone');
    const signed = `${d.value > 0 ? '+' : ''}${number(d.value)}`;
    return d.kind === 'percent' ? t('deltaPercent', { value: signed }) : t('deltaDifference', { value: signed });
  };
  const { figures } = report;
  const lines: { label: string; value: string; delta: string; note?: string }[] = [
    { label: t('won'), value: number(figures.won.value ?? 0), delta: deltaText(figures.won.delta) },
    {
      label: t('wonValue'),
      value: money(figures.wonValue.value ?? 0),
      delta: deltaText(figures.wonValue.delta),
      note: report.wonWithoutValue > 0 ? t('withoutValue', { count: report.wonWithoutValue }) : undefined,
    },
    { label: t('newInquiries'), value: number(figures.newInquiries.value ?? 0), delta: deltaText(figures.newInquiries.delta) },
    { label: t('viewings'), value: number(figures.viewings.value ?? 0), delta: deltaText(figures.viewings.delta) },
    {
      label: t('speed'),
      value: figures.speed.value === null ? t('noData') : duration(figures.speed.value),
      delta: deltaText(figures.speed.delta),
    },
  ];
  const ruleLines = report.exceptions.topRules.map(({ rule, count }) => t('exceptionRule', { rule: rules(`${rule}.name`), count }));
  const name = (member: WeeklyMemberRow) => member.display_name?.trim() || t('noName');
  const dashboardUrl = link(appUrl, '/dashboard');
  const exceptionsUrl = link(appUrl, '/exceptions');
  const greeting = t('greeting', { name: recipientName });
  const intro = t('intro', { range });
  const cell = 'padding:4px 8px;border-bottom:1px solid #e5e5e5';

  const html = [
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:560px">`,
    ...(brand ? [brandHeader(brand)] : []),
    `<p style="font-size:18px;font-weight:bold;margin:0 0 8px">${escapeHtml(greeting)}</p>`,
    `<p style="margin:0 0 16px">${escapeHtml(intro)}</p>`,
    `<p style="font-weight:bold;margin:16px 0 4px">${escapeHtml(t('figuresTitle'))}</p>`,
    `<table data-figures role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%">`,
    ...lines.map(
      (line) =>
        `<tr><td style="${cell}">${escapeHtml(line.label)}</td><td style="${cell};font-weight:bold;text-align:right">${escapeHtml(line.value)}</td><td style="${cell};color:#666666;font-size:13px">${escapeHtml(line.delta)}${line.note ? ` · ${escapeHtml(line.note)}` : ''}</td></tr>`,
    ),
    `</table>`,
    `<p style="font-weight:bold;margin:16px 0 4px">${escapeHtml(t('exceptionsTitle', { count: report.exceptions.open }))}</p>`,
    ...(report.exceptions.open === 0
      ? [`<p style="margin:0">${escapeHtml(t('exceptionsNone'))}</p>`]
      : [
          `<ul style="margin:0;padding-left:20px">`,
          ...ruleLines.map((line) => `<li>${escapeHtml(line)}</li>`),
          `</ul>`,
          `<p style="margin:8px 0 0"><a href="${escapeHtml(exceptionsUrl)}" style="color:#1a1a1a">${escapeHtml(exceptionsUrl)}</a></p>`,
        ]),
    ...(report.members.length > 0
      ? [
          `<p style="font-weight:bold;margin:16px 0 4px">${escapeHtml(t('teamTitle'))}</p>`,
          `<table data-members role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%">`,
          `<tr><th style="${cell};text-align:left">${escapeHtml(t('member'))}</th><th style="${cell};text-align:right">${escapeHtml(t('memberWon'))}</th><th style="${cell};text-align:right">${escapeHtml(t('memberViewings'))}</th><th style="${cell};text-align:right">${escapeHtml(t('memberOverdue'))}</th></tr>`,
          ...report.members.map(
            (member) =>
              `<tr><td style="${cell}">${escapeHtml(name(member))}</td><td style="${cell};text-align:right">${number(member.won_count)}</td><td style="${cell};text-align:right">${number(member.viewings_done)}</td><td style="${cell};text-align:right">${number(member.overdue)}</td></tr>`,
          ),
          `</table>`,
        ]
      : []),
    `<p style="margin:24px 0"><a href="${escapeHtml(dashboardUrl)}" style="background:#1a1a1a;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none">${escapeHtml(t('open'))}</a></p>`,
    `<p style="font-size:12px;color:#666666">${escapeHtml(t('footer'))}</p>`,
    `</div>`,
  ].join('\n');

  const text = [
    greeting,
    '',
    intro,
    '',
    t('figuresTitle'),
    ...lines.map((line) => `- ${line.label}: ${line.value} (${line.delta})${line.note ? ` · ${line.note}` : ''}`),
    '',
    t('exceptionsTitle', { count: report.exceptions.open }),
    ...(report.exceptions.open === 0 ? [t('exceptionsNone')] : [...ruleLines.map((line) => `- ${line}`), exceptionsUrl]),
    ...(report.members.length > 0
      ? [
          '',
          t('teamTitle'),
          ...report.members.map(
            (member) =>
              `- ${t('memberLine', { name: name(member), won: member.won_count, viewings: member.viewings_done, overdue: member.overdue })}`,
          ),
        ]
      : []),
    '',
    `${t('open')}: ${dashboardUrl}`,
    '',
    t('footer'),
  ].join('\n');

  return { subject: t('subject', { range }), html, text };
}
