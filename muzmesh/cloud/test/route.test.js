import test from 'node:test';
import assert from 'node:assert/strict';
import { route } from '../src/route.ts';

test('/wsapi/* goes to the backend with the prefix stripped', () => {
  assert.deepEqual(route('/wsapi/health'), { service: 'backend', path: '/health' });
  assert.deepEqual(route('/wsapi/v1/muzmesh/about', '?x=1'), { service: 'backend', path: '/v1/muzmesh/about?x=1' });
  assert.deepEqual(route('/wsapi'), { service: 'backend', path: '/' });
});
test('/v1/* goes to the backend unchanged', () => {
  assert.deepEqual(route('/v1/nodes/redeem'), { service: 'backend', path: '/v1/nodes/redeem' });
});
test('everything else goes to the frontend, including look-alike prefixes', () => {
  assert.equal(route('/').service, 'frontend');
  assert.equal(route('/w/abc/channels').service, 'frontend');
  assert.equal(route('/v10/x').service, 'frontend');
  assert.equal(route('/wsapix/y').service, 'frontend');
});
