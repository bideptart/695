/* The capability probe, driven from the environment instead of the network.
 *
 * ROLE_MODEL_PRESENT=1 is the server half deployed; anything else is today.
 * The runner renders the same components under both, because "read-only when
 * the server cannot obey it" and "saves for real when it can" are two claims
 * and each needs its own proof. */

const present = process.env.ROLE_MODEL_PRESENT === '1';

const capability = {
  office_scope: present,
  per_company_roles: present,
  membership_roles: present,
  supervisor_duty_switch: present,
};

exports.ROLE_MODEL_CAPABILITY_KEY = ['roleModelCapability'];
exports.useRoleModelCapability = () => ({ capability, probing: false, settled: true });
exports.default = exports.useRoleModelCapability;
