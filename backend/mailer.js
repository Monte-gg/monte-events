import 'dotenv/config';

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderMonteEmail({
  subject,
  heading,
  bodyHtml,
  ctaLabel,
  ctaUrl,
  footerNote = 'Plan it. Invite them. Monte it.',
}) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f0f6ff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f0f6ff;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #d6e6ff;box-shadow:0 12px 30px rgba(15,23,42,0.08);">
            <tr>
              <td align="center" style="background-color:#0f172a;padding:28px 24px;">
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 auto 12px auto;">
                  <tr>
                    <td align="center" valign="middle" width="56" height="56" style="width:56px;height:56px;border-radius:50%;background-color:#1A6BFF;border:2px solid #93c5fd;color:#ffffff;font-size:28px;font-weight:900;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;line-height:56px;text-align:center;">
                      M
                    </td>
                  </tr>
                </table>
                <div style="color:#ffffff;font-size:20px;font-weight:900;letter-spacing:1.5px;text-transform:uppercase;">
                  MONTE EVENTS
                </div>
                <div style="color:#93c5fd;font-size:12px;font-weight:600;margin-top:4px;">
                  Plan it. Invite them. Monte it.
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:32px 28px;">
                <h1 style="margin:0 0 14px 0;font-size:22px;line-height:1.3;font-weight:800;color:#0f172a;">
                  ${escapeHtml(heading)}
                </h1>
                <div style="font-size:15px;line-height:1.65;color:#334155;">
                  ${bodyHtml}
                </div>
                ${
                  ctaLabel && ctaUrl
                    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:26px 0 8px 0;">
                        <tr>
                          <td align="center" style="border-radius:12px;background-color:#2563eb;">
                            <a href="${escapeHtml(ctaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:800;color:#ffffff;text-decoration:none;border-radius:12px;">
                              ${escapeHtml(ctaLabel)}
                            </a>
                          </td>
                        </tr>
                      </table>`
                    : ''
                }
              </td>
            </tr>
            <tr>
              <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 28px;text-align:center;font-size:12px;color:#64748b;">
                ${escapeHtml(footerNote)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendEmail({ to, toName, subject, html }) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.EMAIL_FROM || 'samuelnzunga405@gmail.com';

  if (!apiKey) {
    console.warn('[monte-mailer] BREVO_API_KEY is not set; skipping email send.');
    return { sent: false, error: 'BREVO_API_KEY not configured' };
  }

  if (!to) {
    return { sent: false, error: 'Recipient email is required' };
  }

  try {
    const res = await fetch(BREVO_ENDPOINT, {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: 'Monte Events', email: senderEmail },
        to: [{ email: to, name: toName || to }],
        subject,
        htmlContent: html,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`[monte-mailer] Brevo API returned ${res.status}: ${errText}`);
      return { sent: false, error: `Brevo ${res.status}` };
    }

    const data = await res.json().catch(() => ({}));
    return { sent: true, messageId: data.messageId || null };
  } catch (err) {
    console.error('[monte-mailer] Failed to send email via Brevo:', err);
    return { sent: false, error: err?.message || 'Network error' };
  }
}

export async function sendConfirmEmailViaBrevo({ email, name, confirmUrl }) {
  const safeName = name ? escapeHtml(name.split(' ')[0]) : 'there';
  const subject = 'Confirm your Monte Events email address';
  const html = renderMonteEmail({
    subject,
    heading: `Confirm your email, ${safeName}!`,
    bodyHtml: `
      <p style="margin:0 0 12px 0;">
        Welcome to <strong>Monte Events</strong>! Tap the button below to confirm your email address and activate your account.
      </p>
      <p style="margin:0;color:#64748b;font-size:13px;">
        If you didn't create a Monte Events account, you can safely ignore this email.
      </p>
    `,
    ctaLabel: 'Confirm Email Address',
    ctaUrl: confirmUrl,
  });
  return sendEmail({ to: email, toName: name || email, subject, html });
}

export async function sendWelcomeEmail({ email, name, frontendUrl }) {
  const safeName = name ? escapeHtml(name.split(' ')[0]) : 'there';
  const subject = 'Welcome to Monte Events!';
  const html = renderMonteEmail({
    subject,
    heading: `Welcome to Monte Events, ${safeName}!`,
    bodyHtml: `
      <p style="margin:0 0 12px 0;">
        Your account is ready. Create event rooms for roadtrips, birthdays, and getaways, track M-PESA payments, manage transparent budgets, and share photos &amp; videos with your squad.
      </p>
    `,
    ctaLabel: 'Open Monte Events',
    ctaUrl: frontendUrl,
  });
  return sendEmail({ to: email, toName: name || email, subject, html });
}

export async function sendPasswordResetEmail({ email, name, resetLink }) {
  const subject = 'Reset Your Password — Monte Events';
  const html = renderMonteEmail({
    subject,
    heading: 'Reset your Monte Events password',
    bodyHtml: `
      <p style="margin:0 0 12px 0;">
        We received a request to reset the password for <strong>${escapeHtml(email)}</strong>. Click below to choose a new password.
      </p>
    `,
    ctaLabel: 'Set New Password',
    ctaUrl: resetLink,
    footerNote: 'If you did not request this, you can safely ignore this email.',
  });
  return sendEmail({ to: email, toName: name || email, subject, html });
}

export async function sendAccountDeletedEmail({ email, name, frontendUrl }) {
  const safeName = name ? escapeHtml(name.split(' ')[0]) : 'there';
  const subject = 'Account Deleted — Monte Events';
  const html = renderMonteEmail({
    subject,
    heading: 'Your Monte Events account has been deleted',
    bodyHtml: `
      <p style="margin:0 0 12px 0;">
        Hi ${safeName}, this confirms that your Monte Events account (<strong>${escapeHtml(email)}</strong>) has been permanently removed.
      </p>
    `,
    ctaLabel: 'Visit Monte Events',
    ctaUrl: frontendUrl,
  });
  return sendEmail({ to: email, toName: name || email, subject, html });
}

export async function sendRoomJoinedEmail({ email, name, room, frontendUrl }) {
  const roomName = room?.name || 'Monte Event';
  const roomDate = room?.date || 'TBA';
  const roomLocation = room?.location || 'TBA';
  const cost = Number(room?.cost_per_person || 0).toLocaleString('en-KE');
  const roomUrl = `${frontendUrl}/?room=${encodeURIComponent(room.id)}`;
  const subject = `You're in! ${roomName} — Monte Events`;

  const html = renderMonteEmail({
    subject,
    heading: `You’re in for ${roomName}!`,
    bodyHtml: `
      <p style="margin:0 0 14px 0;">
        Awesome — you’ve joined <strong>${escapeHtml(roomName)}</strong> on Monte Events:
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f0f6ff;border-radius:12px;border:1px solid #d6e6ff;padding:14px 16px;margin-bottom:14px;">
        <tr><td style="padding:4px 0;font-size:13px;color:#475569;"><strong>Date:</strong> ${escapeHtml(roomDate)}</td></tr>
        <tr><td style="padding:4px 0;font-size:13px;color:#475569;"><strong>Location:</strong> ${escapeHtml(roomLocation)}</td></tr>
        <tr><td style="padding:4px 0;font-size:13px;color:#1d4ed8;"><strong>Budget per person:</strong> KES ${escapeHtml(cost)}</td></tr>
      </table>
    `,
    ctaLabel: 'Open Room',
    ctaUrl: roomUrl,
  });
  return sendEmail({ to: email, toName: name || email, subject, html });
}

export async function sendPaymentSubmittedToHostEmail({
  hostEmail,
  hostName,
  guestName,
  mpesaCode,
  amount,
  room,
  frontendUrl,
}) {
  if (!hostEmail) return { sent: false, error: 'Missing hostEmail' };
  const roomName = room?.name || 'Monte Event';
  const formattedAmt = Number(amount || room?.cost_per_person || 0).toLocaleString('en-KE');
  const roomUrl = `${frontendUrl}/?room=${encodeURIComponent(room.id)}`;
  const subject = `Verify M-PESA Payment (${mpesaCode}) — ${roomName}`;

  const html = renderMonteEmail({
    subject,
    heading: `${guestName} submitted an M-PESA code`,
    bodyHtml: `
      <p style="margin:0 0 14px 0;">
        Hi ${escapeHtml(hostName || 'Host')}, <strong>${escapeHtml(guestName)}</strong> submitted their M-PESA confirmation code for <strong>${escapeHtml(roomName)}</strong>.
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f0f6ff;border-radius:12px;border:1px solid #d6e6ff;padding:14px 16px;margin-bottom:14px;">
        <tr><td style="padding:4px 0;font-size:13px;color:#475569;"><strong>M-PESA Code:</strong> <span style="font-family:monospace;font-size:15px;color:#0f172a;">${escapeHtml(mpesaCode)}</span></td></tr>
        <tr><td style="padding:4px 0;font-size:13px;color:#1d4ed8;"><strong>Amount:</strong> KES ${escapeHtml(formattedAmt)}</td></tr>
      </table>
      <p style="margin:0;">Open the room and click <strong>Approve Payment</strong> once verified.</p>
    `,
    ctaLabel: 'Review & Approve Payment',
    ctaUrl: roomUrl,
  });
  return sendEmail({ to: hostEmail, toName: hostName || hostEmail, subject, html });
}

export async function sendPaymentConfirmedToGuestEmail({
  email,
  name,
  amount,
  mpesaCode,
  room,
  frontendUrl,
}) {
  if (!email) return { sent: false, error: 'Missing guest email' };
  const roomName = room?.name || 'Monte Event';
  const formattedAmt = Number(amount || room?.cost_per_person || 0).toLocaleString('en-KE');
  const roomUrl = `${frontendUrl}/?room=${encodeURIComponent(room.id)}`;
  const subject = `Payment Confirmed — You're in! (${roomName})`;

  const html = renderMonteEmail({
    subject,
    heading: 'Payment Confirmed — You’re in!',
    bodyHtml: `
      <p style="margin:0 0 14px 0;">
        Hi ${escapeHtml(name || 'there')}, the host verified your M-PESA payment for <strong>${escapeHtml(roomName)}</strong>!
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#ecfdf5;border-radius:12px;border:1px solid #a7f3d0;padding:14px 16px;margin-bottom:14px;">
        <tr><td style="padding:4px 0;font-size:13px;color:#065f46;"><strong>Status:</strong> In the Event ✓</td></tr>
        <tr><td style="padding:4px 0;font-size:13px;color:#065f46;"><strong>Amount:</strong> KES ${escapeHtml(formattedAmt)}</td></tr>
        ${mpesaCode ? `<tr><td style="padding:4px 0;font-size:13px;color:#065f46;"><strong>M-PESA Code:</strong> ${escapeHtml(mpesaCode)}</td></tr>` : ''}
      </table>
    `,
    ctaLabel: 'Open Event Room',
    ctaUrl: roomUrl,
  });
  return sendEmail({ to: email, toName: name || email, subject, html });
}

export async function sendHostWithdrawalAlertEmail({
  eventName,
  hostName,
  amount,
  phone,
  transferId,
  frontendUrl,
}) {
  const adminEmail = process.env.EMAIL_FROM || 'samuelnzunga405@gmail.com';
  const formattedAmt = Math.round(Number(amount || 0)).toLocaleString('en-KE');
  const subject = `Host Withdrawal Alert: KES ${formattedAmt} to ${phone} (${eventName})`;

  const html = renderMonteEmail({
    subject,
    heading: `Host Withdrew KES ${formattedAmt}`,
    bodyHtml: `
      <p style="margin:0 0 14px 0;">
        <strong>${escapeHtml(hostName || 'An event host')}</strong> just initiated an automatic M-PESA B2C withdrawal via ProwlPay for <strong>${escapeHtml(eventName || 'Monte Event')}</strong>.
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f0f6ff;border-radius:12px;border:1px solid #d6e6ff;padding:14px 16px;margin-bottom:14px;">
        <tr><td style="padding:4px 0;font-size:13px;color:#0a1e5c;"><strong>Amount Withdrawn:</strong> KES ${escapeHtml(formattedAmt)}</td></tr>
        <tr><td style="padding:4px 0;font-size:13px;color:#0a1e5c;"><strong>Host M-PESA Phone:</strong> ${escapeHtml(phone)}</td></tr>
        ${transferId ? `<tr><td style="padding:4px 0;font-size:13px;color:#0a1e5c;"><strong>ProwlPay Transfer ID:</strong> ${escapeHtml(transferId)}</td></tr>` : ''}
      </table>
      <p style="margin:0;font-size:13px;color:#475569;">
        Remember to top up your ProwlPay B2C wallet from your KCB collection channel if needed.
      </p>
    `,
    ctaLabel: 'Open Monte Events',
    ctaUrl: frontendUrl || 'https://monte-gg.github.io/monte-events',
  });
  return sendEmail({ to: adminEmail, toName: 'Monte Events Owner', subject, html });
}

export async function sendWithdrawalOtpEmail({
  email,
  hostName,
  eventName,
  amount,
  phone,
  otpCode,
}) {
  const formattedAmt = Math.round(Number(amount || 0)).toLocaleString('en-KE');
  const subject = `Your Monte Events Withdrawal Code: ${otpCode}`;

  const html = renderMonteEmail({
    subject,
    heading: 'Confirm Your M-PESA Withdrawal',
    bodyHtml: `
      <p style="margin:0 0 14px 0;">
        Hi ${escapeHtml(hostName || 'Host')}, use the 6-digit verification code below to authorize your Room Wallet M-PESA withdrawal for <strong>${escapeHtml(eventName || 'your event')}</strong>.
      </p>
      <div style="margin:18px 0;padding:18px;border-radius:14px;background-color:#f0f6ff;border:1px solid #bfdbfe;text-align:center;">
        <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#1e3a8a;margin-bottom:6px;">
          6-Digit Security Code
        </div>
        <div style="font-size:32px;font-weight:900;letter-spacing:8px;color:#0b2e8f;font-family:monospace;">
          ${escapeHtml(String(otpCode))}
        </div>
        <div style="font-size:12px;color:#475569;margin-top:8px;">
          Expires in 10 minutes · Never share this code with anyone
        </div>
      </div>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;border-radius:12px;border:1px solid #e2e8f0;padding:12px 16px;margin-bottom:14px;">
        <tr><td style="padding:3px 0;font-size:13px;color:#0f172a;"><strong>Event:</strong> ${escapeHtml(eventName || 'Monte Event')}</td></tr>
        <tr><td style="padding:3px 0;font-size:13px;color:#0f172a;"><strong>Amount:</strong> KES ${escapeHtml(formattedAmt)}</td></tr>
        ${phone ? `<tr><td style="padding:3px 0;font-size:13px;color:#0f172a;"><strong>Destination M-PESA:</strong> ${escapeHtml(phone)}</td></tr>` : ''}
      </table>
      <p style="margin:0;font-size:12px;color:#64748b;">
        If you did not request this withdrawal, ignore this email and change your Monte Events password immediately.
      </p>
    `,
  });
  return sendEmail({ to: email, toName: hostName || email, subject, html });
}

export async function sendAdminOtpEmail({ email, adminName, otpCode, actionLabel }) {
  const subject = `Monte Admin Security Code: ${otpCode}`;
  const html = renderMonteEmail({
    subject,
    heading: 'Monte Admin Action Verification',
    bodyHtml: `
      <p style="margin:0 0 14px 0;">
        Hi ${escapeHtml(adminName || 'Admin')}, use the 6-digit security code below to authorize a sensitive Monte Admin action${actionLabel ? ` (<strong>${escapeHtml(actionLabel)}</strong>)` : ''}.
      </p>
      <div style="margin:18px 0;padding:18px;border-radius:14px;background-color:#f0f6ff;border:1px solid #bfdbfe;text-align:center;">
        <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#1e3a8a;margin-bottom:6px;">
          Admin 6-Digit OTP
        </div>
        <div style="font-size:32px;font-weight:900;letter-spacing:8px;color:#0b2e8f;font-family:monospace;">
          ${escapeHtml(String(otpCode))}
        </div>
        <div style="font-size:12px;color:#475569;margin-top:8px;">
          Expires in 10 minutes · Never share this code with anyone
        </div>
      </div>
    `,
  });
  return sendEmail({ to: email, toName: adminName || email, subject, html });
}

export async function sendAccountBannedEmail({ email, name, reason }) {
  const subject = 'Notice: Your Monte Events Account Has Been Suspended';
  const html = renderMonteEmail({
    subject,
    heading: 'Your Monte Events Account Was Suspended',
    bodyHtml: `
      <p style="margin:0 0 14px 0;">
        Hi ${escapeHtml(name || 'there')}, your Monte Events account has been suspended by a platform administrator.
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#fef2f2;border-radius:12px;border:1px solid #fecaca;padding:14px 16px;margin-bottom:14px;">
        <tr><td style="padding:4px 0;font-size:13px;color:#991b1b;"><strong>Account Status:</strong> Suspended</td></tr>
        ${reason ? `<tr><td style="padding:4px 0;font-size:13px;color:#991b1b;"><strong>Note:</strong> ${escapeHtml(reason)}</td></tr>` : ''}
      </table>
      <p style="margin:0;font-size:13px;color:#475569;">
        While suspended, you will not be able to sign in, join rooms, make payments, or withdraw funds. If you believe this was a mistake, reply to this email to contact Monte Events support.
      </p>
    `,
  });
  return sendEmail({ to: email, toName: name || email, subject, html });
}

export async function sendAccountUnbannedEmail({ email, name, frontendUrl }) {
  const subject = 'Good News: Your Monte Events Account Has Been Restored';
  const html = renderMonteEmail({
    subject,
    heading: 'Your Monte Events Account Is Active Again!',
    bodyHtml: `
      <p style="margin:0 0 14px 0;">
        Hi ${escapeHtml(name || 'there')}, your Monte Events account has been restored by our admin team.
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#ecfdf5;border-radius:12px;border:1px solid #a7f3d0;padding:14px 16px;margin-bottom:14px;">
        <tr><td style="padding:4px 0;font-size:13px;color:#065f46;"><strong>Account Status:</strong> Active ✓</td></tr>
      </table>
      <p style="margin:0;font-size:13px;color:#475569;">
        You can now sign back in to Monte Events and resume managing your rooms, chats, and M-PESA payments.
      </p>
    `,
    ctaLabel: 'Open Monte Events',
    ctaUrl: frontendUrl || 'https://monte-gg.github.io/monte-events',
  });
  return sendEmail({ to: email, toName: name || email, subject, html });
}
