import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PROFILE_UPLOAD_FALLBACK,
  STORAGE_FULL_MESSAGE,
  storeFailureMessage,
  uploadFailureMessage,
} from './profile-photo-messages';

const axiosError = (data: unknown, status = 422) => ({ response: { status, data } });

test('the storage-quota refusal is said in plain words', () => {
  assert.equal(
    uploadFailureMessage(
      axiosError({ success: false, error: { message: 'Storage limit exceeded', details: {} } }),
    ),
    STORAGE_FULL_MESSAGE,
  );
});

test('any other server message is shown as the server said it', () => {
  assert.equal(
    uploadFailureMessage(axiosError({ success: false, error: { message: 'Invalid image type' } })),
    'Invalid image type',
  );
  assert.equal(
    uploadFailureMessage(axiosError({ success: false, message: 'Plan not found' }, 404)),
    'Plan not found',
  );
});

test('no message at all falls back to one sentence', () => {
  assert.equal(uploadFailureMessage(new Error('Network Error')), PROFILE_UPLOAD_FALLBACK);
  assert.equal(uploadFailureMessage(axiosError({ success: false, error: { message: '   ' } })), PROFILE_UPLOAD_FALLBACK);
  assert.equal(uploadFailureMessage(undefined), PROFILE_UPLOAD_FALLBACK);
});

test('a refused presigned PUT names the status', () => {
  assert.equal(storeFailureMessage(403), 'The photo could not be stored (HTTP 403). Try again.');
});
