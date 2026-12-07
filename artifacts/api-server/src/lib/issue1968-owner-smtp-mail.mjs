// Issue #1968 — scoped Hostinger SMTP delivery port, SOURCE ONLY / DEFAULT OFF.
// Reuses the existing B00106 SMTP environment, never its OTP subject, tickets,
// approvals, or database roles. No active API imports or real SMTP calls here.
export const ISSUE1968_OWNER_MAIL_SUBJECT =
  'Persetujuan rilis OpenAI Default-OFF CST-DEV #1968';
const TEXT = /^Kode persetujuan DEV #1968: [0-9]{8}$/;
const validEmail = s => typeof s === 'string' &&
  s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) &&
  s === s.trim().toLowerCase();
const deny = x => { throw Error('ISSUE1968_OWNER_MAIL_' + x); };

export async function createIssue1968OwnerMailPort({
  env = process.env, verifiedOwnerEmail, createTransport
} = {}) {
  if (env?.NODE_ENV !== 'development' || env?.APP_ENV !== 'development' ||
      env?.CST_DEV_ISSUE1968_OWNER_OTP_ENABLED !== 'true' ||
      env?.CST_DEV_ISSUE1968_OWNER_SMTP_ENABLED !== 'true')
    deny('DEFAULT_OFF');
  if (!validEmail(verifiedOwnerEmail))
    deny('SERVER_VERIFIED_OWNER_EMAIL_REQUIRED');
  const host = env.SMTP_HOST;
  const port = Number(env.SMTP_PORT);
  const user = env.SMTP_USER;
  const from = env.SMTP_FROM;
  const password = env.SMTP_PASS;
  if (host !== 'smtp.hostinger.com' || port !== 465 ||
      !validEmail(user) || !validEmail(from) || from !== user ||
      typeof password !== 'string' || password.length === 0)
    deny('EXISTING_HOSTINGER_SMTP_REQUIRED');
  // Only an offline Node test process may inject a transport.
  if (createTransport !== undefined &&
      !(process.env.NODE_ENV === 'test' && process.env.APP_ENV === 'development'))
    deny('TEST_TRANSPORT_INJECTION_FORBIDDEN');
  const factory = createTransport ?? (await import('nodemailer')).default.createTransport;
  const transport = factory({
    host, port, secure: true,
    auth: { user, pass: password },
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    pool: false, connectionTimeout: 10000,
    greetingTimeout: 10000, socketTimeout: 15000
  });
  if (!transport || typeof transport.sendMail !== 'function')
    deny('SMTP_TRANSPORT_NOT_AVAILABLE');

  // A port instance delivers at most one OTP. No retries or cross-issue sends.
  let attempted = false;
  return async function deliverIssue1968OwnerOtp(message) {
    if (attempted) return {ok: false};
    if (!message || typeof message !== 'object' || Array.isArray(message) ||
        Object.keys(message).sort().join('|') !== 'subject|text|to' ||
        message.to !== verifiedOwnerEmail ||
        message.subject !== ISSUE1968_OWNER_MAIL_SUBJECT ||
        typeof message.text !== 'string' || !TEXT.test(message.text))
      return {ok: false};
    attempted = true;
    try {
      const result = await transport.sendMail({
        from, to: verifiedOwnerEmail,
        subject: ISSUE1968_OWNER_MAIL_SUBJECT, text: message.text
      });
      const accepted = Array.isArray(result?.accepted) ? result.accepted : [];
      const rejected = Array.isArray(result?.rejected) ? result.rejected : [];
      return {ok: accepted.length === 1 && accepted[0] === verifiedOwnerEmail &&
        rejected.length === 0};
    } catch {
      return {ok: false};
    } finally {
      transport.close?.();
    }
  };
}
