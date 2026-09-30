import assert from 'node:assert/strict';
import test from 'node:test';
import {
  attributeCampaignCall,
  attributionNote,
  headerValue,
  saysCampaign,
} from './campaign-call-identity';

const serverDialed = (mode?: string | null) =>
  ['PROGRESSIVE', 'PREDICTIVE'].includes(String(mode || '').toUpperCase());

/* The exact header shape the queue script puts on a server-dialled agent leg. */
const SERVER_DIALLED_LEG = {
  'X-ForwardType': ['CAMPAIGN'],
  'X-ForwardValue': ['68b1f0c9c0de5a0012aa0011'],
};

test('a header is read whatever its case', () => {
  assert.equal(headerValue(SERVER_DIALLED_LEG, 'x-forwardtype'), 'CAMPAIGN');
  assert.equal(headerValue(SERVER_DIALLED_LEG, 'X-FORWARDVALUE'), '68b1f0c9c0de5a0012aa0011');
  assert.equal(headerValue(SERVER_DIALLED_LEG, 'x-campaignuuid'), '');
  assert.equal(headerValue(null, 'x-forwardtype'), '');
  assert.equal(headerValue({ 'X-ForwardType': 'CAMPAIGN' }, 'x-forwardtype'), 'CAMPAIGN');
});

test('only X-ForwardType CAMPAIGN counts as the switch saying campaign', () => {
  assert.equal(saysCampaign(SERVER_DIALLED_LEG), true);
  assert.equal(saysCampaign({ 'X-ForwardType': ['QUEUE'] }), false);
  assert.equal(saysCampaign({}), false);
  assert.equal(saysCampaign(undefined), false);
});

test('a campaign the switch names is used as given, never inferred over', () => {
  const result = attributeCampaignCall({
    headers: SERVER_DIALLED_LEG,
    campaignIdFromHeader: '6aa68597990a3d907db9a9ea',
    joinedCampaignId: 'a-different-campaign',
    joinedCampaignDialMethod: 'PREDICTIVE',
    isServerDialed: serverDialed,
  });
  assert.deepEqual(result, { campaignId: '6aa68597990a3d907db9a9ea', source: 'header' });
});

test('a CAMPAIGN leg with no campaign id takes the campaign this tab joined', () => {
  const result = attributeCampaignCall({
    headers: SERVER_DIALLED_LEG,
    campaignIdFromHeader: '',
    joinedCampaignId: '6aa68597990a3d907db9a9ea',
    joinedCampaignDialMethod: 'PROGRESSIVE',
    isServerDialed: serverDialed,
  });
  assert.deepEqual(result, { campaignId: '6aa68597990a3d907db9a9ea', source: 'joined-campaign' });
});

test('predictive is inferred the same way as progressive', () => {
  const result = attributeCampaignCall({
    headers: SERVER_DIALLED_LEG,
    joinedCampaignId: 'c1',
    joinedCampaignDialMethod: 'PREDICTIVE',
    isServerDialed: serverDialed,
  });
  assert.equal(result.source, 'joined-campaign');
});

test('a preview campaign is never inferred - it names itself or it is nothing', () => {
  const result = attributeCampaignCall({
    headers: SERVER_DIALLED_LEG,
    joinedCampaignId: 'c1',
    joinedCampaignDialMethod: 'PREVIEW',
    isServerDialed: serverDialed,
  });
  assert.deepEqual(result, { campaignId: '', source: 'none' });
});

test('a queue call is left alone even while a campaign is joined', () => {
  const result = attributeCampaignCall({
    headers: { 'X-ForwardType': ['QUEUE'], 'X-ForwardValue': ['q1'] },
    joinedCampaignId: 'c1',
    joinedCampaignDialMethod: 'PROGRESSIVE',
    isServerDialed: serverDialed,
  });
  assert.deepEqual(result, { campaignId: '', source: 'none' });
});

test('an ordinary call with no forward headers is left alone', () => {
  const result = attributeCampaignCall({
    headers: {},
    joinedCampaignId: 'c1',
    joinedCampaignDialMethod: 'PROGRESSIVE',
    isServerDialed: serverDialed,
  });
  assert.deepEqual(result, { campaignId: '', source: 'none' });
});

test('no join means no claim, so nothing changes for an agent who never joined', () => {
  const result = attributeCampaignCall({
    headers: SERVER_DIALLED_LEG,
    joinedCampaignId: '',
    joinedCampaignDialMethod: 'PROGRESSIVE',
    isServerDialed: serverDialed,
  });
  assert.deepEqual(result, { campaignId: '', source: 'none' });
});

test('the console line is written only for an inference, and names both ends', () => {
  assert.equal(attributionNote({ campaignId: 'c1', source: 'header' }, 'q1'), '');
  assert.equal(attributionNote({ campaignId: '', source: 'none' }, 'q1'), '');
  const note = attributionNote({ campaignId: 'c1', source: 'joined-campaign' }, 'q1');
  assert.match(note, /queue q1/);
  assert.match(note, /c1/);
});
