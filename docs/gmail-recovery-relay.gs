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
  const prefix = origin + '/profile#reset=';
  if (!message || typeof message.email !== 'string' || message.email.length > 254 ||
      !/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(message.email) ||
      typeof message.resetUrl !== 'string' || !message.resetUrl.startsWith(prefix) ||
      !/^[A-Za-z0-9_-]{43}$/.test(message.resetUrl.slice(prefix.length)) ||
      typeof message.nonce !== 'string' || !/^[a-f0-9]{32}$/.test(message.nonce) ||
      !Number.isInteger(message.issuedAt) || message.issuedAt < now - 300 || message.issuedAt > now + 30) {
    return recoveryResponse('bad_request');
  }

  const issue = rememberRecoveryNonce(properties, message.nonce, message.issuedAt + 300);
  if (issue) return recoveryResponse(issue);
  if (MailApp.getRemainingDailyQuota() < 1) return recoveryResponse('mail_quota');

  MailApp.sendEmail({
    to: message.email,
    name: 'The Market Walk',
    subject: 'Reset your Market Walk password',
    body: 'Use this link within 30 minutes to choose a new password for The Market Walk:\n\n' +
      message.resetUrl + '\n\nIf you did not request this, you can ignore this email.',
  });
  return recoveryResponse('');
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
