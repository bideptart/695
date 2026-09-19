const {test} = require('node:test');
const assert = require('node:assert/strict');
const {saveConfirmedDnd} = require('./save-confirmed-dnd.build.cjs');
const {visibleIncomingAlerts} = require('./incoming-alert-visibility.build.cjs');
const result = call_forwarding => ({data:{data:{result:{call_forwarding}}}});
for (const enabled of [true,false]) {
  test(`DND ${enabled}: persist and read back; keep unrelated rules`, async () => {
    let stored = {dnd:!enabled,status:'busy',forward_calls:{enabled:false},incoming_calls:{ring_time:25}};
    const before = structuredClone(stored);
    let reads = 0;
    assert.equal(await saveConfirmedDnd(enabled, async () => { reads++; return result(JSON.stringify(stored)); }, async payload => {
      assert.equal(payload.key,'call_forwarding'); stored=payload.value;
    }), enabled);
    assert.equal(reads,2);
    assert.deepEqual(stored,{...before,dnd:enabled});
  });
}
test('failed write never reports success', async () => {
  await assert.rejects(saveConfirmedDnd(true,async()=>result({dnd:false}),async()=>{throw Error('write failed');}), /write failed/);
});
test('read-back mismatch never reports success', async () => {
  await assert.rejects(saveConfirmedDnd(true,async()=>result({dnd:false}),async()=>{}), /could not be confirmed/);
});
test('missing user record cannot be overwritten', async () => {
  let writes=0;
  await assert.rejects(saveConfirmedDnd(true,async()=>({}),async()=>{writes++;}));
  assert.equal(writes,0);
});
const calls=[{id:'one'},{id:'two'}];
test('open dialer hides duplicate active call but retains waiting call',()=>assert.deepEqual(visibleIncomingAlerts(calls,'one',true),[calls[1]]));
test('closed dialer retains incoming answer banner',()=>assert.deepEqual(visibleIncomingAlerts(calls,'one',false),calls));
test('open dialer with unrelated active call keeps waiting alerts',()=>assert.deepEqual(visibleIncomingAlerts(calls,'established',true),calls));
test('no ringing sessions means no alert',()=>assert.deepEqual(visibleIncomingAlerts([],'one',true),[]));
