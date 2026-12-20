function doPost(e) {
  try {
    return sendRecoveryEmail(e && e.postData ? e.postData.contents : '');
  } catch (_) {
    return recoveryResponse('mail_failed');
  }
}

function sendRecoveryEmail(raw) {
  const properties = PropertiesService.getScriptProperties();
  const secret = properties.getProperty('RECOVERY_RELAY_SECRET') || '';
  const origin = properties.getProperty('RECOVERY_PUBLIC_ORIGIN') || '';
  if (secret.length < 32 || !/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/i.test(origin)) {
    return recoveryResponse('misconfigured');
  }

  const envelope = parseRecoveryJSON(raw);
  if (!envelope || typeof envelope.payload !== 'string' ||
      typeof envelope.signature !== 'string' || !/^[a-f0-9]{64}$/.test(envelope.signature)) {
    return recoveryResponse('unauthorized');
  }
  const digest = Utilities.computeHmacSha256Signature(envelope.payload, secret, Utilities.Charset.UTF_8);
  const expected = digest.map(byte => (byte & 255).toString(16).padStart(2, '0')).join('');
  let difference = 0;
  for (let i = 0; i < expected.length; i++) {
    difference |= envelope.signature.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  if (difference !== 0) {
    return recoveryResponse('unauthorized');
  }

  const message = parseRecoveryJSON(envelope.payload);
  const now = Math.floor(Date.now() / 1000);
  if (!message || typeof message.email !== 'string' || message.email.length > 254 ||
      !/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(message.email) ||
      typeof message.nonce !== 'string' || !/^[a-f0-9]{32}$/.test(message.nonce) ||
      !Number.isInteger(message.issuedAt) || message.issuedAt < now - 300 || message.issuedAt > now + 30) {
    return recoveryResponse('bad_request');
  }

  const email = customerEmailContent(message, origin);
  if (!email) return recoveryResponse('bad_request');

  const issue = rememberRecoveryNonce(properties, message.nonce, message.issuedAt + 300);
  if (issue) return recoveryResponse(issue);
  if (MailApp.getRemainingDailyQuota() < 1) return recoveryResponse('mail_quota');

  MailApp.sendEmail({
    to: message.email,
    name: 'The Market Walk',
    subject: email.subject,
    body: email.body,
    htmlBody: renderMarketEmail(email),
  });
  console.info('Market Walk email sent: ' + (message.kind || 'recovery'));
  return recoveryResponse('');
}

function customerEmailContent(message, origin) {
  const profile = origin + '/profile';
  switch (message.kind) {
    case undefined: {
      const prefix = profile + '#reset=';
      if (typeof message.resetUrl !== 'string' || !message.resetUrl.startsWith(prefix) ||
          !/^[A-Za-z0-9_-]{43}$/.test(message.resetUrl.slice(prefix.length))) return null;
      return {
        subject: 'Reset your Market Walk password',
        heading: 'Reset your password',
        description: 'Choose a new password for your account. This link expires in 30 minutes and can be used once.',
        action: 'Reset my password',
        actionURL: message.resetUrl,
        note: 'If you didn’t request a password reset, you can ignore this email.',
        body: 'Use this link within 30 minutes to choose a new password for The Market Walk:\n\n' +
          message.resetUrl + '\n\nIf you did not request this, you can ignore this email.',
      };
    }
    case 'welcome':
      return {
        subject: 'Welcome to The Market Walk',
        heading: 'Welcome to The Market Walk',
        description: 'Your account is ready. Sign in to view your orders, access your receipts, and manage your account.',
        action: 'Go to my account',
        actionURL: profile,
        body: 'Your Market Walk account is ready. Sign in to view your orders and manage your account.\n\n' + profile,
      };
    case 'order': {
      if (typeof message.orderNumber !== 'string' || !/^MW-[0-9]{8}-[0-9]{6,12}$/.test(message.orderNumber) ||
          typeof message.orderTotal !== 'string' || !/^[A-Z]{3} [0-9]{1,15}\.[0-9]{2}$/.test(message.orderTotal) ||
          (message.paymentMethod !== 'cod' && message.paymentMethod !== 'counter')) return null;
      const payment = message.paymentMethod === 'cod' ? 'Pay on delivery.' : 'Pay at the billing counter.';
      return {
        subject: 'Market Walk order confirmed · ' + message.orderNumber,
        heading: 'Your order is confirmed',
        description: 'Thanks for shopping with The Market Walk. Sign in any time to view your receipt and order details.',
        details: [['Order number', message.orderNumber], ['Total', message.orderTotal], ['Payment', payment]],
        action: 'View my orders',
        actionURL: profile,
        body: 'Your Market Walk order has been placed.\n\nOrder: ' + message.orderNumber +
          '\nTotal: ' + message.orderTotal + '\nPayment: ' + payment +
          '\n\nSign in to view your order and receipt:\n' + profile,
      };
    }
    case 'order_status': {
      const labels = { paid: 'Payment received', ready: 'Ready for pickup', collected: 'Order collected',
        out_for_delivery: 'Out for delivery', delivered: 'Order delivered', cancelled: 'Order cancelled' };
      const heading = Object.hasOwn(labels, message.status) ? labels[message.status] : '';
      if (!heading || typeof message.orderNumber !== 'string' || !/^MW-[0-9]{8}-[0-9]{6,12}$/.test(message.orderNumber)) return null;
      const orders = origin + '/orders';
      return { subject: heading + ' · ' + message.orderNumber, heading,
        description: 'Sign in to see the latest details for your Market Walk order.',
        details: [['Order number', message.orderNumber]], action: 'View my orders', actionURL: orders,
        body: heading + ' for ' + message.orderNumber + '.\n\n' + orders };
    }
    case 'premium_expiry': {
      if (!Number.isSafeInteger(message.expiresAt) || message.expiresAt <= 0) return null;
      const renewal = profile + '#premium';
      const ends = Utilities.formatDate(new Date(message.expiresAt * 1000), 'Asia/Kolkata', 'd MMM yyyy, h:mm a') + ' IST';
      const description = 'Your current plan ends on ' + ends + '. Sign in to choose a renewal plan.';
      return { subject: 'Your Market Walk Premium is ending soon', heading: 'Keep your Premium benefits',
        description, action: 'View Premium', actionURL: renewal, body: description + '\n\n' + renewal };
    }
    default:
      return null;
  }
}

function renderMarketEmail(email) {
  const escape = value => value.replace(/[&<>"']/g, character =>
    ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[character]);
  const details = email.details ? `
    <table width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #d8e4dc;background:#f2f7f3;border-radius:8px">
      ${email.details.map(([label, value]) => `
        <tr>
          <th scope="row" style="padding:9px 14px;text-align:left;color:#365747;font-size:14px;font-weight:normal">${escape(label)}</th>
          <td style="padding:9px 14px;text-align:right;color:#142e24;font-size:14px;font-weight:bold">${escape(value)}</td>
        </tr>`).join('')}
    </table>` : '';

  return `<div lang="en" style="background:#f5f2e9;padding:24px 12px;color:#142e24;font-family:Arial,Helvetica,sans-serif">
    <table role="presentation" align="center" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #d8e4dc;border-radius:12px">
      <tr>
        <td style="padding:22px 28px;background:#14392b;color:#fffaf0;border-radius:11px 11px 0 0;font-size:18px;font-weight:bold">
          The Market Walk
        </td>
      </tr>
      <tr>
        <td style="padding:28px">
          <h1 style="margin:0 0 12px;color:#142e24;font:normal 30px/1.2 Georgia,'Times New Roman',serif">${escape(email.heading)}</h1>
          <p style="margin:0 0 22px;color:#365747;font-size:16px;line-height:1.55">${escape(email.description)}</p>
          ${details}
          <table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:${details ? '22px' : '0'}">
            <tr><td style="background:#14392b;border-radius:6px">
              <a href="${escape(email.actionURL)}" style="display:inline-block;padding:13px 18px;color:#ffffff;font-size:15px;font-weight:bold;line-height:1.2;text-decoration:none">${escape(email.action)}</a>
            </td></tr>
          </table>
          ${email.note ? `<p style="margin:20px 0 0;color:#506458;font-size:14px;line-height:1.5">${escape(email.note)}</p>` : ''}
        </td>
      </tr>
      <tr><td height="5" style="background:#d4ad68;line-height:5px;border-radius:0 0 11px 11px">&nbsp;</td></tr>
    </table>
  </div>`;
}

function rememberRecoveryNonce(properties, nonce, expires) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return 'relay_busy';
  try {
    const now = Math.floor(Date.now() / 1000);
    if (expires < now) return 'bad_request';
    const property = 'RECOVERY_USED_NONCES';
    const stored = JSON.parse(properties.getProperty(property) || '[]');
    const active = stored.filter(entry => entry[1] >= now);
    if (active.some(entry => entry[0] === nonce)) return 'duplicate';
    if (active.length >= 100) return 'relay_busy';
    active.push([nonce, expires]);
    properties.setProperty(property, JSON.stringify(active));
    return '';
  } finally {
    lock.releaseLock();
  }
}

function parseRecoveryJSON(raw) {
  if (typeof raw !== 'string' || raw.length > 4096) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function recoveryResponse(error) {
  return ContentService.createTextOutput(JSON.stringify(error ? { ok: false, error } : { ok: true }))
    .setMimeType(ContentService.MimeType.JSON);
}
