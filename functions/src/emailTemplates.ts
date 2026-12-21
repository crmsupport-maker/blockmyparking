import { appBaseUrl, defaultFrom } from './mail';

/**
 * Branded HTML email templates (Ratna Corp. palette: white, deep blue
 * #064B87, turquoise #20BFC0). Every template also returns a plain-text
 * fallback. Tables + inline styles keep it safe across email clients.
 */

const BLUE = '#064B87';
const TURQUOISE = '#20BFC0';
const INK = '#17324D';
const LIGHT_TURQUOISE = '#E8F8F8';
const LIGHT_BLUE = '#EEF5FC';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function logoUrl(): string {
  return `${appBaseUrl()}/ratna-logo.png`;
}

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

interface ShellOptions {
  preheader: string;
  heading: string;
  intro: string;
  rows?: { label: string; value: string }[];
  bodyHtml?: string;
  bodyText?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  note?: string;
}

export function brandShell(options: ShellOptions): { html: string; text: string } {
  const rowsHtml = (options.rows ?? [])
    .map(
      (row) => `
        <tr>
          <td style="padding:8px 0;border-bottom:1px solid #E3EDF5;font-size:12px;color:#5B7691;text-transform:uppercase;letter-spacing:.06em;">${escapeHtml(row.label)}</td>
          <td style="padding:8px 0;border-bottom:1px solid #E3EDF5;font-size:14px;color:${INK};font-weight:600;text-align:right;">${escapeHtml(row.value)}</td>
        </tr>`,
    )
    .join('');

  const ctaHtml =
    options.ctaLabel && options.ctaUrl
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 8px;"><tr><td style="border-radius:10px;background:${TURQUOISE};">
           <a href="${escapeHtml(options.ctaUrl)}" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:10px;">${escapeHtml(options.ctaLabel)}</a>
         </td></tr></table>
         <p style="margin:6px 0 0;font-size:12px;line-height:1.6;color:#5B7691;word-break:break-all;">Or open this link: <a href="${escapeHtml(options.ctaUrl)}" style="color:${BLUE};">${escapeHtml(options.ctaUrl)}</a></p>`
      : '';

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(options.heading)}</title>
  </head>
  <body style="margin:0;padding:0;background:${LIGHT_BLUE};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(options.preheader)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${LIGHT_BLUE};padding:28px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #D9E8F6;">
            <tr>
              <td style="padding:22px 28px;background:${BLUE};">
                <img src="${logoUrl()}" alt="Ratna Corp." width="52" height="52" style="display:block;border-radius:10px;background:#FFFFFF;object-fit:contain;" />
                <p style="margin:10px 0 0;font-size:11px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:rgba(255,255,255,.7);">BMP - Block My Parking</p>
              </td>
            </tr>
            <tr>
              <td style="padding:30px 28px 8px;">
                <h1 style="margin:0;font-size:22px;line-height:1.25;color:${INK};">${escapeHtml(options.heading)}</h1>
                <p style="margin:12px 0 0;font-size:14px;line-height:1.7;color:#3F5F7D;">${escapeHtml(options.intro)}</p>
                ${
                  rowsHtml
                    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;border-top:1px solid #E3EDF5;">${rowsHtml}</table>`
                    : ''
                }
                ${options.bodyHtml ?? ''}
                ${ctaHtml}
                ${
                  options.note
                    ? `<div style="margin-top:22px;padding:14px 16px;border-radius:10px;background:${LIGHT_TURQUOISE};border:1px solid #A9E7E7;font-size:12.5px;line-height:1.6;color:#0A6366;">${escapeHtml(options.note)}</div>`
                    : ''
                }
              </td>
            </tr>
            <tr>
              <td style="padding:22px 28px 28px;">
                <p style="margin:0;font-size:11.5px;line-height:1.7;color:#8AA2B8;">
                  This is an automated message from BMP - Block My Parking, a Ratna Corp. platform.
                  For help, reply to this email or contact your society office.
                </p>
              </td>
            </tr>
          </table>
          <p style="margin:14px 0 0;font-size:11px;color:#8AA2B8;">&copy; 2026 Ratna Corp.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const textLines = [
    options.heading,
    '',
    options.intro,
    '',
    ...(options.rows ?? []).map((row) => `${row.label}: ${row.value}`),
    ...(options.bodyText ? ['', options.bodyText] : []),
    ...(options.ctaLabel && options.ctaUrl ? ['', `${options.ctaLabel}: ${options.ctaUrl}`] : []),
    ...(options.note ? ['', options.note] : []),
    '',
    'BMP - Block My Parking | Ratna Corp.',
  ];
  return { html, text: textLines.join('\n') };
}

export function invitationEmail(params: {
  customerName: string;
  customerCode: string;
  projectName: string;
  blockName: string;
  flatNumber: string;
  bhkType?: string | null;
  inviteUrl: string;
  expiresOn: string;
}): EmailContent {
  const shell = brandShell({
    preheader: `Your BMP parking allocation invitation for ${params.projectName}.`,
    heading: `Welcome to BMP, ${params.customerName}`,
    intro:
      'Your society has created a personalised parking allocation portal for you. Use the secure link below to activate your account, review the parking available to your apartment and submit your selection.',
    rows: [
      { label: 'Customer ID', value: params.customerCode },
      { label: 'Project', value: params.projectName },
      { label: 'Block', value: params.blockName },
      { label: 'Flat / unit', value: params.flatNumber },
      ...(params.bhkType ? [{ label: 'Apartment', value: params.bhkType }] : []),
      { label: 'Invitation expires', value: params.expiresOn },
    ],
    ctaLabel: 'Activate my account',
    ctaUrl: params.inviteUrl,
    note: 'This invitation link can be used only once. If it has expired, ask your society office for a fresh invitation.',
  });
  return {
    subject: 'Your BMP Parking Allocation Invitation',
    html: shell.html,
    text: shell.text,
  };
}

export function emailChangeVerificationEmail(params: {
  customerName: string;
  newEmail: string;
  verifyUrl: string;
  expiresOn: string;
}): EmailContent {
  const shell = brandShell({
    preheader: 'Confirm your new BMP communication email.',
    heading: 'Confirm your new email address',
    intro: `Hello ${params.customerName}, we received a request to use this address for your BMP booking updates. Confirm it below; until then your existing verified email stays in use.`,
    rows: [
      { label: 'New email', value: params.newEmail },
      { label: 'Link expires', value: params.expiresOn },
    ],
    ctaLabel: 'Verify this email',
    ctaUrl: params.verifyUrl,
    note: 'If you did not request this change, ignore this email - nothing will change.',
  });
  return { subject: 'Verify your new BMP email address', html: shell.html, text: shell.text };
}

export function emailChangeNoticeEmail(params: {
  customerName: string;
  newEmail: string;
}): EmailContent {
  const shell = brandShell({
    preheader: 'A change to your BMP communication email was requested.',
    heading: 'Email change requested',
    intro: `Hello ${params.customerName}, a request was made to change your BMP communication email to ${params.newEmail}. The new address will only be used after it is verified.`,
    note: 'If this was not you, contact your society office immediately. Your Customer ID never changes.',
  });
  return { subject: 'BMP email change requested', html: shell.html, text: shell.text };
}

export function bookingConfirmationEmail(params: {
  customerName: string;
  customerCode: string;
  bookingRef: string;
  projectName: string;
  blockName: string;
  flatNumber: string;
  basementName: string;
  parkingNumbers: string[];
  submittedOn: string;
  statusLabel: string;
  detailsUrl: string;
}): EmailContent {
  const shell = brandShell({
    preheader: `Parking selection ${params.bookingRef} received - pending society approval.`,
    heading: 'Your parking selection was received',
    intro:
      'Your selection is now pending CRM approval by the society office. This is not a final allocation yet - you will receive a separate confirmation once it is approved.',
    rows: [
      { label: 'Customer ID', value: params.customerCode },
      { label: 'Booking reference', value: params.bookingRef },
      { label: 'Project', value: params.projectName },
      { label: 'Block', value: params.blockName },
      { label: 'Flat / unit', value: params.flatNumber },
      { label: 'Basement', value: params.basementName },
      { label: 'Selected parking', value: params.parkingNumbers.join(', ') },
      { label: 'Submitted on', value: params.submittedOn },
      { label: 'Current status', value: params.statusLabel },
    ],
    ctaLabel: 'Track my request',
    ctaUrl: params.detailsUrl,
    note: 'Parking is only allotted after the society office approves your request.',
  });
  return {
    subject: 'Your BMP Parking Selection Confirmation',
    html: shell.html,
    text: shell.text,
  };
}

export function senderLine(): string {
  const from = defaultFrom();
  return `${from.name} <${from.email}>`;
}

// ── Booking decision emails ────────────────────────────────────────────────

export function parkingApprovedEmail(params: {
  customerName: string;
  projectName: string;
  blockName: string;
  flatNumber: string;
  parkingNumber: string;
  basementName?: string | null;
  bookingRef: string;
  allocationRef: string;
  portalPath: string;
}): EmailContent {
  const shell = brandShell({
    preheader: `Parking ${params.parkingNumber} approved for ${params.bookingRef}.`,
    heading: 'Your parking request is approved',
    intro: `Dear ${params.customerName}, the Ratna Corp. parking office has approved your request. Parking ${params.parkingNumber} is now allotted to you.`,
    rows: [
      { label: 'Project', value: params.projectName },
      { label: 'Block', value: params.blockName },
      { label: 'Flat / unit', value: params.flatNumber },
      { label: 'Allocated parking bay', value: params.parkingNumber },
      ...(params.basementName ? [{ label: 'Basement', value: params.basementName }] : []),
      { label: 'Booking reference', value: params.bookingRef },
      { label: 'Allocation reference', value: params.allocationRef },
    ],
    ctaLabel: 'View your allotment & letter',
    ctaUrl: `${appBaseUrl()}${params.portalPath}`,
    note: 'Your allotment letter is generated after approval and appears in your document vault, usually within a few moments.',
  });
  return {
    subject: `Parking approved: ${params.parkingNumber} (${params.bookingRef})`,
    html: shell.html,
    text: shell.text,
  };
}

export function parkingRejectedEmail(params: {
  customerName: string;
  projectName: string;
  blockName: string;
  flatNumber: string;
  parkingNumber: string;
  bookingRef: string;
  reason?: string | null;
  portalPath: string;
}): EmailContent {
  const shell = brandShell({
    preheader: `Update on your parking request ${params.bookingRef}.`,
    heading: 'Your parking request was not approved',
    intro: `Dear ${params.customerName}, after reviewing your request the Ratna Corp. parking office could not approve it. The parking bay has been released.`,
    rows: [
      { label: 'Project', value: params.projectName },
      { label: 'Block', value: params.blockName },
      { label: 'Flat / unit', value: params.flatNumber },
      { label: 'Requested parking', value: params.parkingNumber },
      { label: 'Booking reference', value: params.bookingRef },
      ...(params.reason ? [{ label: 'Reason', value: params.reason }] : []),
    ],
    ctaLabel: 'View request & choose another bay',
    ctaUrl: `${appBaseUrl()}${params.portalPath}`,
    note: 'You can submit a new request for any other available parking bay from your resident portal.',
  });
  return {
    subject: `Parking request ${params.bookingRef} declined`,
    html: shell.html,
    text: shell.text,
  };
}

/** Plain diagnostic email used by the temporary "Send test email" action. */
export function testEmail(params: { to: string; sentAt: string; region: string }): EmailContent {
  const shell = brandShell({
    preheader: 'BMP SMTP delivery test.',
    heading: 'BMP email delivery test',
    intro: 'This is a test message sent from the BMP backend using the configured mail service. No action is required.',
    rows: [
      { label: 'Recipient', value: params.to },
      { label: 'Sent at', value: params.sentAt },
      { label: 'Backend region', value: params.region },
    ],
    note: 'If you received this message, outbound email delivery from BMP is working.',
  });
  return { subject: 'BMP test email - delivery check', html: shell.html, text: shell.text };
}
