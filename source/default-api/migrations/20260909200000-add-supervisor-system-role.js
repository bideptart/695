"use strict";

/* Seed the SUPERVISOR system role.
 *
 * A supervisor watches and helps the people in the groups they BELONG to and
 * configures nothing. Not an administrator: they never change a role, a
 * scope, a person or a group (helpers/roleGuard.ts, helpers/adminScope.ts).
 * Their one write on a person - changing duty - is a company switch that
 * ships off (constants/workdayPermissions.ts). This is the row every screen
 * and every resolver reads the role from.
 *
 * WHAT IS WRITTEN
 *   roles          one PREDEFINED row, a fixed uuid so every environment
 *                  agrees on it, display 1 so it appears in the Roles list
 *                  (ADMIN is the only PREDEFINED row the list hides).
 *                  permission = the PREDEFINED AGENT row's permission JSON
 *                  plus the supervisor boxes below.
 *   role_features  one row per plan that has an AGENT row, cloned from that
 *                  AGENT row's permission with the same boxes added. This is
 *                  the tree PermissionTreeService reads first for a system
 *                  role, so the SUPERVISOR tree is plan-aware like the others.
 *
 * THE BOXES. The JSON shape is whatever the AGENT row holds - it is cloned,
 * not rebuilt, so this migration never has to know whether a plan's tree is
 * the flat `reports.action.call` shape the website's router reads or the
 * nested `reports.access.CALL_LOG.action.call` shape in interfaces/IPlan.ts.
 * Each REPORT box is set to true only when the tree already carries that
 * leaf (the tree's own vocabulary decides; a plan with no reports module
 * gets no reports box). The agent-workday boxes are always written, because
 * that module was never seeded into any tree and the server falls back to
 * the role's built-in column for keys it does not find:
 *   agent_workday.action.duty_others           = true   (still behind the company switch)
 *   agent_workday.action.reports_agents_view   = true
 *   agent_workday.action.reports_agents_export = true
 * Nothing is removed from the AGENT tree: a supervisor can do everything an
 * agent can, plus watch.
 *
 * Safe to run twice: a PREDEFINED SUPERVISOR row already there means the role
 * is skipped, and only plans that have no SUPERVISOR role_features row get
 * one. Down removes both, and refuses while anybody still holds the role.
 */

const crypto = require("node:crypto");

const SUPERVISOR_ROLE_UUID = "7c1f3b2e-5a6d-4e8f-9b0a-2d4c6e8a1f35";
const NAME = "SUPERVISOR";
const DESCRIPTION = "Watches and helps the people in their groups. Configures nothing.";
const TAG = "[add-supervisor-system-role]";

/* Set to true only when the leaf already exists, in either tree shape. */
const REPORT_BOXES_IF_PRESENT = [
  ["reports", "IS_SHOW"],
  ["reports", "action", "view"],
  ["reports", "action", "call"],
  ["reports", "action", "sms"],
  ["reports", "call_report_permission", "team"],
  ["reports", "access", "CALL_LOG", "IS_SHOW"],
  ["reports", "access", "CALL_LOG", "action", "call"],
  ["reports", "access", "CALL_LOG", "action", "sms"],
  ["reports", "access", "CALL_LOG", "call_report_permission", "team"],
  ["reports", "access", "SMS_LOG", "IS_SHOW"],
];

/* Always written (created if missing): the WORKDAY table's SUPERVISOR column. */
const WORKDAY_BOXES_ALWAYS = [
  ["agent_workday", "action", "duty_others"],
  ["agent_workday", "action", "reports_agents_view"],
  ["agent_workday", "action", "reports_agents_export"],
];

const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** A JSON column as mysql2 hands it back: already an object, or a string. */
function parseTree(value) {
  if (value == null) return null;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch (e) {
      return null;
    }
  }
  return isObject(value) ? value : null;
}

/** The module map inside a role tree: unwrap `plan_features` up to three
    levels, exactly as helpers/permissionTree.ts unwrapPlanFeatures does.
    Returns a reference INTO `tree`, so setting on it edits the tree. */
function moduleMapOf(tree) {
  let node = tree;
  for (let depth = 0; depth < 3 && isObject(node) && isObject(node.plan_features); depth += 1) {
    node = node.plan_features;
  }
  return node;
}

/** Set path to true if every segment already exists. */
function setIfPresent(root, path) {
  let node = root;
  for (let i = 0; i < path.length - 1; i += 1) {
    node = isObject(node) ? node[path[i]] : undefined;
    if (!isObject(node)) return false;
  }
  const leaf = path[path.length - 1];
  if (!isObject(node) || !(leaf in node)) return false;
  node[leaf] = true;
  return true;
}

/** Set path to true, creating objects on the way. */
function setAlways(root, path) {
  let node = root;
  for (let i = 0; i < path.length - 1; i += 1) {
    if (!isObject(node[path[i]])) node[path[i]] = {};
    node = node[path[i]];
  }
  node[path[path.length - 1]] = true;
}

/**
 * Pure: the AGENT tree -> the SUPERVISOR tree. Returns the new tree and
 * which report boxes were set / absent so the log can say so.
 */
function withSupervisorBoxes(agentPermission) {
  const clone = isObject(agentPermission) && Object.keys(agentPermission).length
    ? JSON.parse(JSON.stringify(agentPermission))
    : { plan_features: {} };
  const modules = moduleMapOf(clone);
  const set = [];
  const absent = [];
  for (const path of REPORT_BOXES_IF_PRESENT) {
    (setIfPresent(modules, path) ? set : absent).push(path.join("."));
  }
  for (const path of WORKDAY_BOXES_ALWAYS) {
    setAlways(modules, path);
    set.push(path.join("."));
  }
  return { permission: clone, set, absent };
}

async function up(queryInterface) {
  const sequelize = queryInterface.sequelize;

  const [agents] = await sequelize.query(
    "SELECT uuid, permission FROM `roles` WHERE company_uuid = 'PREDEFINED' AND name = 'AGENT' LIMIT 1",
  );
  if (!agents.length) throw new Error(`${TAG} no PREDEFINED AGENT role in \`roles\` - refusing to seed`);
  const agent = agents[0];

  const [existing] = await sequelize.query(
    "SELECT uuid FROM `roles` WHERE company_uuid = 'PREDEFINED' AND name = ? LIMIT 1",
    { replacements: [NAME] },
  );
  let roleUuid = existing.length ? String(existing[0].uuid) : null;

  if (roleUuid) {
    console.log(`${TAG} roles: PREDEFINED ${NAME} already exists (${roleUuid}) - not inserted`);
  } else {
    const built = withSupervisorBoxes(parseTree(agent.permission));
    await sequelize.query(
      "INSERT INTO `roles` (uuid, company_uuid, name, permission, description, display, created_at, updated_at) " +
        "VALUES (?, 'PREDEFINED', ?, ?, ?, 1, NOW(), NOW())",
      { replacements: [SUPERVISOR_ROLE_UUID, NAME, JSON.stringify(built.permission), DESCRIPTION] },
    );
    roleUuid = SUPERVISOR_ROLE_UUID;
    console.log(`${TAG} roles: inserted ${NAME} ${roleUuid}; boxes set ${JSON.stringify(built.set)}; absent ${JSON.stringify(built.absent)}`);
  }

  const [agentFeatures] = await sequelize.query(
    "SELECT plan_uuid, permission, description FROM `role_features` WHERE role_uuid = ?",
    { replacements: [agent.uuid] },
  );
  const [have] = await sequelize.query("SELECT plan_uuid FROM `role_features` WHERE role_uuid = ?", {
    replacements: [roleUuid],
  });
  const havePlans = new Set(have.map((r) => String(r.plan_uuid)));

  let inserted = 0;
  let skipped = 0;
  for (const row of agentFeatures) {
    const plan = String(row.plan_uuid);
    if (havePlans.has(plan)) {
      skipped += 1;
      continue;
    }
    const built = withSupervisorBoxes(parseTree(row.permission));
    const description = (String(row.description || "").replace(/\bAGENT\b/g, NAME) || `Default features for ${NAME}`).slice(0, 255);
    await sequelize.query(
      "INSERT INTO `role_features` (uuid, plan_uuid, role_uuid, permission, description, created_at, updated_at) " +
        "VALUES (?, ?, ?, ?, ?, NOW(), NOW())",
      { replacements: [crypto.randomUUID(), plan, roleUuid, JSON.stringify(built.permission), description] },
    );
    inserted += 1;
    console.log(`${TAG} role_features: plan ${plan} inserted; boxes set ${JSON.stringify(built.set)}; absent ${JSON.stringify(built.absent)}`);
  }
  console.log(`${TAG} done: role ${roleUuid}, role_features inserted ${inserted}, already present ${skipped}, AGENT plans ${agentFeatures.length}`);
}

async function down(queryInterface) {
  const sequelize = queryInterface.sequelize;
  const [rows] = await sequelize.query(
    "SELECT uuid FROM `roles` WHERE company_uuid = 'PREDEFINED' AND name = ? LIMIT 1",
    { replacements: [NAME] },
  );
  if (!rows.length) {
    console.log(`${TAG} no PREDEFINED ${NAME} row - nothing to remove`);
    return;
  }
  const roleUuid = String(rows[0].uuid);

  const [[{ users }]] = await sequelize.query(
    "SELECT COUNT(*) AS users FROM `users` WHERE role_uuid = ? AND deleted_at IS NULL",
    { replacements: [roleUuid] },
  );
  const [[{ customs }]] = await sequelize.query("SELECT COUNT(*) AS customs FROM `custom_roles` WHERE role_uuid = ?", {
    replacements: [roleUuid],
  });
  if (Number(users) > 0 || Number(customs) > 0) {
    throw new Error(`${TAG} ${users} person(s) and ${customs} custom role(s) still hold ${NAME} - move them first`);
  }

  await sequelize.query("DELETE FROM `role_features` WHERE role_uuid = ?", { replacements: [roleUuid] });
  await sequelize.query("DELETE FROM `roles` WHERE uuid = ? AND company_uuid = 'PREDEFINED' AND name = ?", {
    replacements: [roleUuid, NAME],
  });
  console.log(`${TAG} removed ${NAME} ${roleUuid} and its role_features rows`);
}

module.exports = {
  up,
  down,
  // Exported for scripts/people-rules.test.cjs.
  withSupervisorBoxes,
  moduleMapOf,
  parseTree,
  SUPERVISOR_ROLE_UUID,
  NAME,
  DESCRIPTION,
  REPORT_BOXES_IF_PRESENT,
  WORKDAY_BOXES_ALWAYS,
};
