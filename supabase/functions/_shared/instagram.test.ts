import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { parseEvents, readState, signState, verifySignature } from './instagram.ts';

const sig = (secret: string, body: string) => 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');

test('webhook signature: only bodies signed with the app secret pass', async () => {
  const body = JSON.stringify({ object: 'instagram', entry: [] });
  assert.equal(await verifySignature('s3cret', body, sig('s3cret', body)), true);
  assert.equal(await verifySignature('s3cret', body + ' ', sig('s3cret', body)), false);
  assert.equal(await verifySignature('s3cret', body, sig('other', body)), false);
  assert.equal(await verifySignature('s3cret', body, null), false);
  assert.equal(await verifySignature('', body, sig('', body)), false); // unset secret never verifies
});

test('parseEvents keeps client texts and photos, drops echoes and our own account', () => {
  const ev = parseEvents({ object: 'instagram', entry: [{ id: 'biz', messaging: [
    { sender: { id: 'c1' }, message: { mid: 'm1', text: '  Classic set Friday?  ' } },
    { sender: { id: 'c1' }, message: { mid: 'm2', attachments: [{ type: 'image', payload: { url: 'x' } }] } },
    { sender: { id: 'biz' }, message: { mid: 'm3', text: 'our reply', is_echo: true } },
    { sender: { id: 'c2' }, read: { mid: 'm1' } },
    { sender: { id: 'c2' }, message: { mid: 'm4', attachments: [{ type: 'audio' }] } },
  ] }] });
  assert.deepEqual(ev, [
    { account: 'biz', sender: 'c1', text: 'Classic set Friday?', mid: 'm1' },
    { account: 'biz', sender: 'c1', text: '[photo]', mid: 'm2' },
  ]);
  assert.deepEqual(parseEvents({ object: 'page', entry: [] }), []);
  assert.deepEqual(parseEvents(null), []);
});

test('OAuth state: signed, tied to one studio, expires in 15 minutes', async () => {
  const owner = '11111111-1111-1111-1111-111111111111', t = 1_700_000_000_000;
  const s = await signState('k', owner, 'app', t);
  assert.deepEqual(await readState('k', s, t + 60_000), { owner, ret: 'app' });
  assert.equal(await readState('k', s, t + 16 * 60_000), null);
  assert.equal(await readState('other', s, t), null);
  assert.equal(await readState('k', s.replace(owner, '22222222-2222-2222-2222-222222222222'), t), null);
});
