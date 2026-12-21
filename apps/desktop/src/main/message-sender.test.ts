import { describe, expect, it } from 'vitest';
import { compileOutgoingMessage } from './message-sender.js';

const options = {
  from: 'me@example.test', to: 'you@example.test', subject: 'Hello', text: 'Hi',
};

describe('outgoing message compilation', () => {
  it('keeps Bcc recipients in the Sent copy and envelope but out of the delivered message', async () => {
    const compiled = await compileOutgoingMessage({ ...options, bcc: 'hidden@example.test' });
    expect(compiled.message.toString()).toContain('Bcc: hidden@example.test');
    expect(compiled.delivered.toString()).not.toContain('hidden@example.test');
    expect(compiled.delivered.toString()).toContain(compiled.messageId);
    expect(compiled.envelope.to).toEqual(['you@example.test', 'hidden@example.test']);
  });

  it('delivers the Sent copy itself without Bcc recipients', async () => {
    const compiled = await compileOutgoingMessage({ ...options, bcc: [] });
    expect(compiled.delivered).toBe(compiled.message);
  });
});
