/* One company and one person, so the role panel can be rendered without the
   whole user context, axios and the socket behind it.

   ROLE_MODEL_OWNER=1 makes this person the account owner (stored as the role
   string ADMIN — the storage is not renamed by C1), which is the control for
   "the account-owner grant is shown only to an account owner". */

const COMPANY = 'c0000000-0000-4000-8000-0000000000aa';

exports.COMPANY_UUID = COMPANY;
exports.useUser = () => ({
  user: {
    company_info: { uuid: COMPANY, is_trial: 'N' },
    user_info: {
      uuid: 'u0000000-0000-4000-8000-0000000000bb',
      role: process.env.ROLE_MODEL_OWNER === '1' ? 'ADMIN' : 'MANAGER',
    },
  },
});
