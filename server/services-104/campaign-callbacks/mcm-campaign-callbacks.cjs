'use strict';
/* MCM_CAMPAIGN_CALLBACKS_V1 (12 Oct 2026) - My callbacks: list, move and pass
 * on CAMPAIGN callbacks, on the lead itself.
 *
 * A campaign callback is a lead (tenant `campaign_number`) with
 *   requestStatus      'CALLBACK_SCHEDULED'
 *   startExecutionDate when the dialler offers it again
 *   ownerExtension     who gets it (Preview offers an owned callback only to
 *                      that extension; null = whoever is free)
 * The wrap-up screen books it (contact/activity-note/save, callback_owner
 * ME | ANYONE). Until now no route could list those leads, move their time or
 * change their owner, so "My callbacks" could only show the calendar reminder.
 *
 * Three routes, all behind campaign-api's own Auth (identity forwarded by the
 * gateway), all scoped to the caller's company:
 *
 *   POST callbacks/list        { scope: 'mine' | 'team' }
 *   POST callbacks/reschedule  { id, at (ISO), note? }
 *   POST callbacks/pass        { id, to: 'TEAM' | <user_uuid> }
 *
 * Who may (the role strings the server already reads - workdayPermissions):
 *   ADMIN / SUPER-ADMIN / MANAGER / SUB-ADMIN   the whole company's callbacks
 *   anyone else (AGENT, custom)                 only their own: owned by their
 *                                               extension, handed on by them,
 *                                               or left with the team after
 *                                               they booked it
 * A person given a callback must be on that campaign's team and have an
 * extension. A lead somebody else holds on screen (Preview reservation) is
 * not moved under them.
 *
 * MCM_CAMPAIGN_CALLBACKS_V2 (13 Oct 2026) - RE-BOOKING. A reminder can outlive
 * its callback: the lead was called, closed or ran out of attempts. Then
 *   callbacks/list { phone }   finds the caller's lead(s) by number, whatever
 *                              their status (`closed: true` when not waiting)
 * and reschedule / pass accept such a lead and book it back in
 * (requestStatus CALLBACK_SCHEDULED) - unless it is on the do-not-call list,
 * being dialled right now (IN_PROCESS), waiting for consent (NO_CONSENT) or on
 * somebody's Preview screen. Who may: owners and supervisors, or a member of
 * the lead's campaign (a closed lead's owner may be stale). Besides the status
 * a re-book sets only what the dialler needs to offer it again: at least one
 * attempt left (remainingCallAttempts; at 0 an unanswered call would leave it
 * neither retried nor closed) and a clean unreached count (an ERROR lead
 * parked after ten unreached calls would otherwise park again at once).
 *
 * Nothing about how the dialler picks leads changes. This file is required by
 * the routes module of the bundle (see patch_bundle.py), which passes in the
 * bundle's own Auth, mongoose and database handles.
 */

const MARK = 'MCM_CAMPAIGN_CALLBACKS_V1';
/* The helper's own version; the bundle and gateway patches keep MARK. */
const VERSION = 'MCM_CAMPAIGN_CALLBACKS_V2';
const OPEN = 'CALLBACK_SCHEDULED';
const PHONE_LIMIT = 20;
const MAX_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;
/* A little slack for a clock a minute or two apart, and for "in 1 hour"
   picked a moment before it is sent. */
const AHEAD_SLACK_MS = 60 * 60 * 1000;
const PAST_SLACK_MS = 60 * 1000;
const LIST_LIMIT = 500;

const clean = (v) => String(v == null ? '' : v).trim();

/** 'company' for the owner and supervisor roles, 'own' for everyone else. */
const reachOf = (role) => {
  const key = clean(role).toUpperCase().replace(/_/g, '-');
  if (key === 'ADMIN' || key === 'SUPER-ADMIN' || key === 'SUPERADMIN') return 'company';
  if (key === 'MANAGER' || key === 'SUB-ADMIN') return 'company';
  return 'own';
};

const memberName = (m) =>
  [clean(m && m.first_name), clean(m && m.last_name)].filter(Boolean).join(' ') ||
  clean(m && m.username) ||
  clean(m && m.email) ||
  (clean(m && m.extension) ? 'Extension ' + clean(m.extension) : 'Someone');

/** Whose callback this is, from the caller's side. */
const relationOf = (lead, me) => {
  const owner = clean(lead && lead.ownerExtension);
  const ext = clean(me && me.extension);
  const uuid = clean(me && me.user_uuid);
  const passedBy = clean(lead && lead.callbackPassedBy);
  return {
    owner,
    mine: Boolean(owner && ext && owner === ext),
    pool: !owner,
    passedByMe: Boolean(passedBy && uuid && passedBy === uuid),
    bookedByMe: Boolean(!owner && uuid && clean(lead && lead.assignedTo) === uuid),
  };
};

/** May this caller move it or hand it on? '' when yes, else the reason. */
const refusalFor = (reach, lead, me) => {
  if (reach === 'company') return '';
  const r = relationOf(lead, me);
  if (r.mine || r.passedByMe || r.bookedByMe) return '';
  return 'Only its owner, or a supervisor, can change this callback.';
};

/** The time to move it to, or an error sentence. */
const parseAt = (value, now) => {
  const at = new Date(clean(value));
  if (!clean(value) || Number.isNaN(at.getTime())) return { error: 'That time cannot be read.' };
  const t = now instanceof Date ? now.getTime() : Number(now);
  if (at.getTime() < t - PAST_SLACK_MS) return { error: 'Pick a time in the future.' };
  if (at.getTime() > t + MAX_AHEAD_MS + AHEAD_SLACK_MS) return { error: 'Up to 30 days ahead.' };
  return { at };
};

/** Free from somebody else's Preview screen (or it is the caller's own). */
const notHeldByOthers = (uuid, now) => ({
  $or: [
    { reservedTo: null },
    { reservedTo: '' },
    { reservationExpiresAt: null },
    { reservationExpiresAt: { $lte: now } },
    ...(uuid ? [{ reservedTo: uuid }] : []),
  ],
});

/** The Mongo filter for the caller's own open callbacks. */
const mineFilter = (company, me, myCampaignIds) => {
  const ext = clean(me && me.extension);
  const uuid = clean(me && me.user_uuid);
  const or = [];
  if (ext) or.push({ ownerExtension: ext });
  if (uuid) or.push({ callbackPassedBy: uuid });
  const noOwner = { $or: [{ ownerExtension: null }, { ownerExtension: '' }, { ownerExtension: { $exists: false } }] };
  if (uuid) or.push({ $and: [noOwner, { assignedTo: uuid }] });
  if (myCampaignIds && myCampaignIds.length) or.push({ $and: [noOwner, { campaignId: { $in: myCampaignIds } }] });
  return {
    company_uuid: company,
    requestStatus: 'CALLBACK_SCHEDULED',
    isDnc: { $ne: true },
    $or: or.length ? or : [{ _id: null }],
  };
};

const lastNote = (lead) => {
  const notes = Array.isArray(lead && lead.notes) ? lead.notes : [];
  for (let i = notes.length - 1; i >= 0; i -= 1) {
    const text = clean(notes[i] && notes[i].note);
    if (text) return text;
  }
  return '';
};

/** One lead as the page reads it. */
const rowOf = (lead, campaign, now) => {
  const members = (campaign && Array.isArray(campaign.members) ? campaign.members : []).filter(Boolean);
  const owner = clean(lead.ownerExtension);
  const ownerMember = owner ? members.find((m) => clean(m.extension) === owner) : null;
  const assigned = clean(lead.assignedTo);
  const bookedMember = assigned ? members.find((m) => clean(m.user_uuid) === assigned) : null;
  const passedBy = clean(lead.callbackPassedBy);
  const passedMember = passedBy ? members.find((m) => clean(m.user_uuid) === passedBy) : null;
  const t = now instanceof Date ? now : new Date(now);
  const held =
    clean(lead.reservedTo) && lead.reservationExpiresAt && new Date(lead.reservationExpiresAt).getTime() > t.getTime();
  const change = lead.callbackLastChange && typeof lead.callbackLastChange === 'object' ? lead.callbackLastChange : null;
  return {
    id: String(lead._id),
    campaignId: String(lead.campaignId || ''),
    contactName: clean(lead.contactName),
    contactNumber: clean(lead.contactNumber),
    at: lead.startExecutionDate ? new Date(lead.startExecutionDate).toISOString() : null,
    ownerExtension: owner || null,
    ownerName: owner ? (ownerMember ? memberName(ownerMember) : 'Extension ' + owner) : null,
    ownerUuid: ownerMember ? clean(ownerMember.user_uuid) || null : null,
    bookedBy: assigned || null,
    bookedByName: bookedMember ? memberName(bookedMember) : null,
    passedBy: passedBy || null,
    passedByName: passedMember ? memberName(passedMember) : clean(change && change.byName) || null,
    requestStatus: clean(lead.requestStatus) || null,
    closed: clean(lead.requestStatus) !== OPEN,
    attempts: Number(lead.totalCallAttempts) || 0,
    attemptsLeft: Number(lead.remainingCallAttempts) || 0,
    note: lastNote(lead),
    heldBy: held ? clean(lead.reservedTo) : null,
    lastChange: change
      ? {
          at: change.at ? new Date(change.at).toISOString() : null,
          by: clean(change.by) || null,
          byName: clean(change.byName) || null,
          action: clean(change.action) || null,
          text: clean(change.text) || null,
        }
      : null,
  };
};

const campaignOf = (c) => ({
  id: String(c._id),
  name: clean(c.name) || 'Campaign',
  dialMethod: clean(c.dialMethod).toUpperCase() || null,
  campaignStatus: clean(c.campaignStatus).toUpperCase() || null,
  timezone: clean(c.timezone) || null,
  agentOwnedRecords: c.agentOwnedRecords === true,
  members: (Array.isArray(c.members) ? c.members : [])
    .filter((m) => m && clean(m.user_uuid))
    .map((m) => ({ user_uuid: clean(m.user_uuid), name: memberName(m), extension: clean(m.extension) || null })),
});

/** Who "to" names, or an error sentence. */
const passTarget = (to, campaign, lead, rebook = false) => {
  const want = clean(to);
  if (!want) return { error: 'Say who should take it.' };
  if (want.toUpperCase() === 'TEAM') {
    if (!rebook && !clean(lead && lead.ownerExtension)) return { error: 'It is already with the team.' };
    return { team: true, extension: null, user_uuid: null, name: null };
  }
  const members = campaign && Array.isArray(campaign.members) ? campaign.members : [];
  const m = members.find((x) => x && clean(x.user_uuid) === want);
  if (!m) return { error: "That person is not on this campaign's team." };
  const ext = clean(m.extension);
  if (!ext) return { error: 'That person has no extension, so the dialler cannot offer it to them.' };
  if (!rebook && ext === clean(lead && lead.ownerExtension)) return { error: 'It is already theirs.' };
  return { team: false, extension: ext, user_uuid: clean(m.user_uuid), name: memberName(m) };
};

/** The last ten digits of a number, or '' when there are fewer than seven. */
const phoneDigits = (value) => {
  const digits = clean(value).replace(/\D/g, '');
  if (digits.length < 7) return '';
  return digits.length > 10 ? digits.slice(-10) : digits;
};

/** A regex that finds those digits at the end of a stored number however it
    is written ("+1 605-971-3935"). Only digits go in, each escaped anyway. */
const phonePattern = (digits) =>
  new RegExp(digits.split('').map((d) => d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\D*') + '\\D*$');

const isMember = (campaign, uuid) =>
  Boolean(uuid && campaign && Array.isArray(campaign.members) && campaign.members.some((m) => m && clean(m.user_uuid) === uuid));

/** May this closed lead be booked back in by this caller? '' when yes. */
const rebookRefusal = (reach, lead, campaign, me) => {
  if (lead && lead.isDnc === true) return 'This number is on the do-not-call list, so it cannot be booked again.';
  const status = clean(lead && lead.requestStatus);
  if (status === 'IN_PROCESS') return 'The dialler is calling this contact right now. Try again when the call is over.';
  if (status === 'NO_CONSENT') return 'This campaign needs consent on file before it calls them, and there is none.';
  if (!campaign) return 'The campaign this contact belongs to is gone.';
  if (reach === 'company' || isMember(campaign, me && me.user_uuid)) return '';
  return "You're not on " + (clean(campaign.name) || 'this campaign') + "'s team, so you can't book them back in. Ask your supervisor.";
};

/** What every re-book writes besides who and when. */
const rebookUpdate = (me, now, text, note) => ({
  $set: {
    requestStatus: OPEN,
    reservedTo: null,
    reservedAt: null,
    reservationExpiresAt: null,
    dialerHeldReason: null,
    unreachedAttempts: 0,
    dialerUnreachedReason: null,
    callbackLastChange: { at: now, by: me.user_uuid, byName: me.name, action: 'rebooked', text },
  },
  $max: { remainingCallAttempts: 1 },
  $push: {
    notes: {
      note: 'Booked back into the dialler by ' + me.name + (note ? ': ' + note : ''),
      name: me.name, extension: me.extension || '-', user_uuid: me.user_uuid || '-', source: 'LEAD', createdAt: now,
    },
  },
});

const whoAmI = (user) => ({
  user_uuid: clean(user && user.user_uuid),
  extension: clean(user && user.extension),
  name: [clean(user && user.first_name), clean(user && user.last_name)].filter(Boolean).join(' ') ||
    clean(user && user.username) ||
    (clean(user && user.extension) ? 'Extension ' + clean(user.extension) : 'Someone'),
});

class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const register = (router, path, deps) => {
  const { Auth, mongoose, getMainDB, getTenantDB } = deps;
  const ObjectId = mongoose.Types.ObjectId;

  const send = (work) => async (req, res) => {
    try {
      const result = await work(req.body || {}, req.user || {});
      return res.status(200).send({ success: true, data: { message: 'Success', result } });
    } catch (error) {
      const status = error instanceof Refusal ? error.status : 422;
      if (!(error instanceof Refusal)) console.error('[' + MARK + ']', error && error.message);
      return res.status(status).json({ success: false, error: { message: (error && error.message) || 'Something went wrong.' } });
    }
  };

  const models = async (user) => {
    const tenant = await getTenantDB(user);
    const main = await getMainDB();
    return { Lead: tenant.models.campaign_number, Campaign: main.models.campaign };
  };

  const loadLead = async (Lead, id, company) => {
    if (!ObjectId.isValid(clean(id))) throw new Refusal(422, 'That callback id cannot be read.');
    const lead = await Lead.findOne({ _id: new ObjectId(clean(id)), company_uuid: company }).lean();
    if (!lead) throw new Refusal(404, 'No campaign lead has this id any more.');
    return lead;
  };

  const CAMPAIGN_FIELDS = { name: 1, members: 1, dialMethod: 1, timezone: 1, agentOwnedRecords: 1, campaignStatus: 1 };

  const loadCampaign = async (Campaign, lead, company) =>
    Campaign.findOne({ _id: lead.campaignId, company_uuid: company }, CAMPAIGN_FIELDS).lean();

  /* Who may change it: the open-callback rules for a waiting one, the re-book
     rules for a closed one. Returns { rebook } or throws. */
  const mayChange = (reach, lead, campaign, me) => {
    if (lead.requestStatus === OPEN) {
      const refusal = refusalFor(reach, lead, me);
      if (refusal) throw new Refusal(403, refusal);
      return { rebook: false };
    }
    const refusal = rebookRefusal(reach, lead, campaign, me);
    if (refusal) throw new Refusal(refusal.startsWith("You're not on") ? 403 : 409, refusal);
    return { rebook: true };
  };

  /* Atomic: only while it is still in the state that was read, and free of
     anybody else's Preview screen. */
  const write = async (Lead, lead, company, me, now, update) => {
    const result = await Lead.updateOne(
      { _id: lead._id, company_uuid: company, requestStatus: lead.requestStatus, isDnc: { $ne: true }, ...notHeldByOthers(me.user_uuid, now) },
      update,
      { strict: false },
    );
    if (!result || !result.matchedCount) {
      throw new Refusal(409, 'Somebody has this contact on screen right now, or it was just called. Try again in a minute.');
    }
  };

  const LEAD_FIELDS = {
    campaignId: 1, contactName: 1, contactNumber: 1, startExecutionDate: 1, ownerExtension: 1, assignedTo: 1,
    callbackPassedBy: 1, callbackLastChange: 1, totalCallAttempts: 1, remainingCallAttempts: 1, notes: { $slice: -3 },
    reservedTo: 1, reservationExpiresAt: 1, requestStatus: 1, updatedAt: 1,
  };

  const listed = async (Campaign, leads, company, extra) => {
    const ids = Array.from(new Set(leads.map((l) => String(l.campaignId || '')).filter((x) => ObjectId.isValid(x))));
    const campaigns = ids.length
      ? await Campaign.find({ _id: { $in: ids.map((x) => new ObjectId(x)) }, company_uuid: company }, CAMPAIGN_FIELDS).lean()
      : [];
    const byId = new Map(campaigns.map((c) => [String(c._id), c]));
    const now = new Date();
    return {
      marker: MARK,
      version: VERSION,
      ...extra,
      rows: leads.map((l) => rowOf(l, byId.get(String(l.campaignId || '')), now)),
      campaigns: campaigns.map(campaignOf),
    };
  };

  /* list */
  router.post(`${path}callbacks/list`, Auth, send(async (body, user) => {
    const company = clean(user.company_uuid);
    const me = whoAmI(user);
    const reach = reachOf(user.role);
    const { Lead, Campaign } = await models(user);
    const myCampaignIds = async () =>
      me.user_uuid
        ? (await Campaign.find({ company_uuid: company, 'members.user_uuid': me.user_uuid }, { _id: 1 }).lean()).map((c) => c._id)
        : [];

    /* One number's leads, whatever their status: what a stale reminder is
       resolved with before it is booked back in. */
    if (clean(body.phone)) {
      const digits = phoneDigits(body.phone);
      if (!digits) throw new Refusal(422, 'That number is too short to look up.');
      const filter = { company_uuid: company, isDnc: { $ne: true }, contactNumber: { $regex: phonePattern(digits) } };
      let elsewhere = 0;
      if (reach !== 'company') {
        const mine = await myCampaignIds();
        elsewhere = await Lead.countDocuments({ ...filter, campaignId: { $nin: mine } });
        filter.campaignId = { $in: mine };
      }
      const leads = await Lead.find(filter, LEAD_FIELDS)
        .setOptions({ strictQuery: false })
        .sort({ updatedAt: -1, _id: -1 })
        .limit(PHONE_LIMIT)
        .lean();
      return listed(Campaign, leads, company, {
        scope: 'phone', reach, me: { user_uuid: me.user_uuid, extension: me.extension }, elsewhere, truncated: leads.length >= PHONE_LIMIT,
      });
    }

    const scope = clean(body.scope).toLowerCase() === 'team' ? 'team' : 'mine';
    if (scope === 'team' && reach !== 'company') throw new Refusal(403, "Only owners and supervisors see the team's callbacks.");
    const filter = scope === 'team'
      ? { company_uuid: company, requestStatus: OPEN, isDnc: { $ne: true } }
      : mineFilter(company, me, await myCampaignIds());
    const leads = await Lead.find(filter, LEAD_FIELDS)
      /* callbackPassedBy is not in the lead schema; never let a strict query drop it. */
      .setOptions({ strictQuery: false })
      .sort({ startExecutionDate: 1, _id: 1 })
      .limit(LIST_LIMIT)
      .lean();
    return listed(Campaign, leads, company, {
      scope, reach, me: { user_uuid: me.user_uuid, extension: me.extension }, truncated: leads.length >= LIST_LIMIT,
    });
  }));

  /* reschedule */
  router.post(`${path}callbacks/reschedule`, Auth, send(async (body, user) => {
    const company = clean(user.company_uuid);
    const me = whoAmI(user);
    const now = new Date();
    const parsed = parseAt(body.at, now);
    if (parsed.error) throw new Refusal(422, parsed.error);
    const note = clean(body.note).slice(0, 500);
    const { Lead, Campaign } = await models(user);
    const lead = await loadLead(Lead, body.id, company);
    const campaign = lead.requestStatus === OPEN ? null : await loadCampaign(Campaign, lead, company);
    const { rebook } = mayChange(reachOf(user.role), lead, campaign, me);
    let update;
    if (rebook) {
      /* A re-book from here is a "call me back": it is the caller's. */
      const text = 'Booked back in for ' + parsed.at.toISOString() + ' by ' + me.name + (note ? ' - "' + note + '"' : '');
      update = rebookUpdate(me, now, text, note);
      Object.assign(update.$set, {
        startExecutionDate: parsed.at,
        ownerExtension: me.extension || null,
        assignedTo: me.user_uuid || null,
        callbackPassedBy: null,
      });
    } else {
      const text = 'Moved to ' + parsed.at.toISOString() + ' by ' + me.name + (note ? ' - "' + note + '"' : '');
      update = {
        $set: {
          startExecutionDate: parsed.at,
          reservedTo: null,
          reservedAt: null,
          reservationExpiresAt: null,
          dialerHeldReason: null,
          callbackLastChange: { at: now, by: me.user_uuid, byName: me.name, action: 'moved', text },
        },
      };
      if (note) {
        update.$push = {
          notes: { note: 'Callback moved: ' + note, name: me.name, extension: me.extension || '-', user_uuid: me.user_uuid || '-', source: 'LEAD', createdAt: now },
        };
      }
    }
    await write(Lead, lead, company, me, now, update);
    return { id: String(lead._id), at: parsed.at.toISOString(), rebooked: rebook };
  }));

  /* pass on */
  router.post(`${path}callbacks/pass`, Auth, send(async (body, user) => {
    const company = clean(user.company_uuid);
    const me = whoAmI(user);
    const now = new Date();
    const { Lead, Campaign } = await models(user);
    const lead = await loadLead(Lead, body.id, company);
    const campaign = await loadCampaign(Campaign, lead, company);
    const { rebook } = mayChange(reachOf(user.role), lead, campaign, me);
    if (!campaign) throw new Refusal(404, 'The campaign this callback belongs to is gone.');
    const target = passTarget(body.to, campaign, lead, rebook);
    if (target.error) throw new Refusal(422, target.error);
    const who = target.team ? 'the ' + (clean(campaign.name) || 'campaign') + ' team' : target.name;
    const owner = {
      ownerExtension: target.extension,
      callbackPassedBy: me.user_uuid || null,
      ...(target.team ? {} : { assignedTo: target.user_uuid }),
    };
    let update;
    if (rebook) {
      /* Its old time stands if it is still ahead; otherwise it is due now. */
      const at = lead.startExecutionDate && new Date(lead.startExecutionDate).getTime() > now.getTime()
        ? new Date(lead.startExecutionDate)
        : now;
      update = rebookUpdate(me, now, 'Booked back in for ' + who + ' by ' + me.name, '');
      Object.assign(update.$set, owner, { startExecutionDate: at });
    } else {
      const text = target.team ? 'Passed to ' + who + ' by ' + me.name : 'Given to ' + who + ' by ' + me.name;
      update = {
        $set: {
          ...owner,
          reservedTo: null,
          reservedAt: null,
          reservationExpiresAt: null,
          callbackLastChange: { at: now, by: me.user_uuid, byName: me.name, action: target.team ? 'team' : 'given', text },
        },
      };
    }
    await write(Lead, lead, company, me, now, update);
    return { id: String(lead._id), to: target.team ? 'TEAM' : target.user_uuid, extension: target.extension, name: target.name, rebooked: rebook };
  }));
};

module.exports = {
  MARK,
  VERSION,
  phoneDigits,
  phonePattern,
  rebookRefusal,
  rebookUpdate,
  MAX_AHEAD_MS,
  reachOf,
  relationOf,
  refusalFor,
  parseAt,
  mineFilter,
  rowOf,
  campaignOf,
  passTarget,
  memberName,
  notHeldByOthers,
  register,
};
