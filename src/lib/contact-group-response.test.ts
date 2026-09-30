import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSavedContactGroup, readSavedContactGroupId } from './contact-group-response';

/* The exact body contact-api returns today (read from the running service on
   104 on 16 Sep 2026), inside an axios response. */
const liveResponse = {
  status: 200,
  data: {
    success: true,
    data: {
      message: 'Lead group added successfully.',
      created: true,
      group: {
        _id: '66e0b1c2d3e4f5a6b7c8d9e0',
        groupName: 'Test',
        type: 'LEAD',
        companyId: 'd3e6c538-8a0c-4afd-a17b-579c279ae5f2',
      },
    },
  },
};

test('the live answer: the id is under data.data.group', () => {
  assert.equal(readSavedContactGroupId(liveResponse), '66e0b1c2d3e4f5a6b7c8d9e0');
  assert.deepEqual(readSavedContactGroup(liveResponse, 'typed name'), {
    id: '66e0b1c2d3e4f5a6b7c8d9e0',
    name: 'Test',
  });
});

test('this is what the screens used to read, and why they failed', () => {
  const saved = (liveResponse as any).data.data.result || (liveResponse as any).data.data;
  assert.equal(saved._id, undefined, 'nothing at the old path - hence the error message');
});

test('older shape: data.data.result carries the group itself', () => {
  const response = { data: { data: { result: { _id: 'abc123', groupName: 'Old' } } } };
  assert.equal(readSavedContactGroupId(response), 'abc123');
  assert.equal(readSavedContactGroup(response).name, 'Old');
});

test('older shape: the group sits directly on data.data', () => {
  assert.equal(readSavedContactGroupId({ data: { data: { _id: 'plain1' } } }), 'plain1');
});

test('a bare body works too, for callers that unwrap axios themselves', () => {
  assert.equal(readSavedContactGroupId({ data: { group: { _id: 'bare1' } } }), 'bare1');
});

test('id, uuid and groupId are accepted, and a Mongo $oid is unwrapped', () => {
  assert.equal(readSavedContactGroupId({ data: { data: { group: { id: 'i1' } } } }), 'i1');
  assert.equal(readSavedContactGroupId({ data: { data: { group: { uuid: 'u1' } } } }), 'u1');
  assert.equal(readSavedContactGroupId({ data: { data: { groupId: 'g1' } } }), 'g1');
  assert.equal(
    readSavedContactGroupId({ data: { data: { group: { _id: { $oid: 'o1' } } } } }),
    'o1',
  );
});

test('an answer that really names no list returns empty, so the caller can say so', () => {
  assert.equal(readSavedContactGroupId({ data: { success: true, data: { message: 'ok' } } }), '');
  assert.equal(readSavedContactGroupId(null), '');
  assert.equal(readSavedContactGroupId({}), '');
  assert.deepEqual(readSavedContactGroup(null, 'My list'), { id: '', name: 'My list' });
});

test('the group wins over anything else that happens to carry an id', () => {
  const response = {
    data: { data: { _id: 'wrapper-id', group: { _id: 'the-real-one', groupName: 'Real' } } },
  };
  assert.equal(readSavedContactGroupId(response), 'the-real-one');
});

test('whitespace and empty strings are not ids', () => {
  assert.equal(readSavedContactGroupId({ data: { data: { group: { _id: '   ' } } } }), '');
});
