export interface AccountMessage {
  to: string;
  subject: string;
  text: string;
  idempotencyKey: string;
}
export interface MailDelivery { send(message: AccountMessage): Promise<void> }
export class MailDeliveryError extends Error {}

export function emailLinkOrigin(): string {
  const value = process.env.PUBLIC_APP_ORIGIN ?? (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5000');
  let url: URL;
  try { url = new URL(value); } catch { throw new MailDeliveryError('EMAIL_CONFIGURATION_INVALID'); }
  if (url.origin !== value || url.username || url.password || !['http:', 'https:'].includes(url.protocol) ||
      (process.env.NODE_ENV === 'production' && url.protocol !== 'https:')) throw new MailDeliveryError('EMAIL_CONFIGURATION_INVALID');
  return value;
}

// Generic transactional-email gateway contract; no dependency on a provider SDK.
// A receipt proves gateway acceptance only, not inbox delivery.
export function configuredDelivery(): MailDelivery {
  emailLinkOrigin();
  const endpoint = process.env.EMAIL_HTTP_URL;
  const from = process.env.EMAIL_FROM;
  const secret = process.env.EMAIL_HTTP_TOKEN;
  let url: URL;
  try { url = new URL(endpoint ?? ''); } catch { throw new MailDeliveryError('EMAIL_CONFIGURATION_INVALID'); }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (process.env.EMAIL_DELIVERY !== 'http' || !from || /[\r\n]/.test(from) || !secret || /[\r\n]/.test(secret) ||
      url.username || url.password || url.hash || url.search ||
      (url.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && url.protocol === 'http:' && local))) {
    throw new MailDeliveryError('EMAIL_CONFIGURATION_INVALID');
  }
  return {
    async send(message) {
      try {
        const response = await fetch(url, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
          headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json', 'Idempotency-Key': message.idempotencyKey },
          body: JSON.stringify({ from, to: message.to, subject: message.subject, text: message.text }),
        });
        if (!response.ok) { await response.body?.cancel(); throw new Error('rejected'); }
        // Bound gateway output before interpreting its acknowledgment.
        const reader = response.body?.getReader();
        if (!reader) throw new Error('empty receipt');
        let text = '';
        try {
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            text += Buffer.from(chunk.value).toString('utf8');
            if (Buffer.byteLength(text) > 4096) throw new Error('oversized receipt');
          }
        } finally { await reader.cancel(); }
        const receipt = JSON.parse(text) as { id?: unknown };
        if (typeof receipt.id !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(receipt.id)) throw new Error('invalid receipt');
      } catch { throw new MailDeliveryError('EMAIL_DELIVERY_FAILED'); }
    },
  };
}

// Explicit in-process local/test mailbox. Never exposed by an HTTP route or logged.
export class MemoryDelivery implements MailDelivery {
  readonly messages: AccountMessage[] = [];
  async send(message: AccountMessage): Promise<void> { this.messages.push({ ...message }); }
}
