'use strict';

// This helper is deliberately not wired to an HTTP route or a timer. It may
// run only after the API authenticated the current user and supplied the
// tenant domain and extension from that identity, never from the request body.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOMAIN = /^[a-z0-9][a-z0-9.-]{0,253}$/i;
const EXTENSION = /^\d{3,6}$/;
const CALL_ID = /^[\x21-\x7e]{1,255}$/;

function domainFromName(name) {
  const value = String(name || '');
  const at = value.lastIndexOf('@');
  return at < 0 ? '' : value.slice(at + 1).split(':')[0].toLowerCase();
}

function extensionFromName(name) {
  const value = String(name || '');
  const match = value.match(/^sofia\/internal\/(\d{3,6})(?:_web)?@/i);
  return match ? match[1] : '';
}

function parseChannels(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.trim().startsWith('-ERR')) {
    throw new Error('switch did not return a channel list');
  }
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed?.rows)) throw new Error('switch returned an invalid channel list');
  return parsed.rows.filter((row) => row && UUID.test(String(row.uuid || '')));
}

function isBrowserContact(value) {
  // Unified's browser SIP contact is sip:<token>@<token>.invalid. A desk phone
  // or carrier leg must never be selected by the browser unload fallback.
  return /(?:^|@)[a-z0-9]{8,12}\.invalid(?:[;>:]|$)/i.test(String(value || ''));
}

function isSimpleBridge(agent, peer) {
  return String(agent.application || '').toLowerCase() === 'bridge' &&
    String(agent.callstate || '').toUpperCase() === 'ACTIVE' &&
    String(peer.application || '').toLowerCase() !== 'conference' &&
    String(peer.callstate || '').toUpperCase() === 'ACTIVE';
}

async function inspectOwnedCall({ switchApi, identity, sipCallId }) {
  const domain = String(identity?.domain || '').trim().toLowerCase();
  const extension = String(identity?.extension || '').trim();
  const callId = String(sipCallId || '').trim();
  if (!DOMAIN.test(domain) || !EXTENSION.test(extension) || !CALL_ID.test(callId)) {
    return { ok: false, reason: 'invalid_identity_or_call_id' };
  }

  let channels;
  try {
    channels = parseChannels(await switchApi('show channels as json', ''));
  } catch {
    return { ok: false, reason: 'switch_unavailable' };
  }

  const ownWebChannels = channels.filter((row) =>
    domainFromName(row.name) === domain && extensionFromName(row.name) === extension,
  );
  const matches = [];
  try {
    for (const agent of ownWebChannels) {
      const uuid = String(agent.uuid);
      const actualCallId = String(await switchApi('uuid_getvar', `${uuid} sip_call_id`)).trim();
      if (actualCallId !== callId) continue;
      const contact = await switchApi('uuid_getvar', `${uuid} sip_contact_uri`);
      if (!isBrowserContact(contact)) continue;
      matches.push(agent);
    }
  } catch {
    return { ok: false, reason: 'switch_unavailable' };
  }

  if (matches.length === 0) return { ok: false, reason: 'no_owned_live_call' };
  if (matches.length !== 1) return { ok: false, reason: 'ambiguous_agent_leg' };
  const agent = matches[0];
  const group = channels.filter((row) => String(row.call_uuid || '') === String(agent.call_uuid || ''));
  if (!agent.call_uuid || group.length !== 2) {
    return { ok: false, reason: 'complex_call_topology' };
  }
  const peer = group.find((row) => row.uuid !== agent.uuid);
  if (!peer || !isSimpleBridge(agent, peer)) {
    return { ok: false, reason: 'complex_call_topology' };
  }

  try {
    const bridgeUuid = String(await switchApi('uuid_getvar', `${agent.uuid} bridge_uuid`)).trim();
    if (bridgeUuid !== String(peer.uuid)) {
      return { ok: false, reason: 'bridge_changed' };
    }
  } catch {
    return { ok: false, reason: 'switch_unavailable' };
  }

  return { ok: true, agentUuid: String(agent.uuid), peerUuid: String(peer.uuid) };
}

async function requestOwnedCallHangup({ switchApi, identity, sipCallId, enabled = false }) {
  const first = await inspectOwnedCall({ switchApi, identity, sipCallId });
  if (!first.ok) return first;
  if (!enabled) return { ok: false, reason: 'disabled_pending_live_proof', agentUuid: first.agentUuid, peerUuid: first.peerUuid };

  // Recheck immediately before the destructive switch command. A consultation,
  // transfer or conference can change the bridge after the first observation.
  const second = await inspectOwnedCall({ switchApi, identity, sipCallId });
  if (!second.ok || second.agentUuid !== first.agentUuid || second.peerUuid !== first.peerUuid) {
    return { ok: false, reason: 'call_changed_before_hangup' };
  }
  try {
    const response = String(await switchApi('uuid_kill', `${second.agentUuid} NORMAL_CLEARING`)).trim();
    if (!response.startsWith('+OK')) return { ok: false, reason: 'switch_rejected_hangup' };
  } catch {
    return { ok: false, reason: 'switch_unavailable' };
  }
  return { ok: true, action: 'agent_leg_hangup_requested', agentUuid: second.agentUuid };
}

module.exports = { parseChannels, inspectOwnedCall, requestOwnedCallHangup };
