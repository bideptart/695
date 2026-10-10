/* Stand-in for @/services/api in the campaign component tests. Each test
   decides what the server answers by setting globalThis.__apiStub. Nothing
   here touches the network. */
const answer = (name) => (...args) => {
  const stub = (globalThis.__apiStub || {})[name];
  if (typeof stub === 'function') return stub(...args);
  return new Promise(() => {}); /* never settles: the screen stays "loading" */
};

module.exports = {
  getCallingRules: answer('getCallingRules'),
  getCampaignSkillCoverage: answer('getCampaignSkillCoverage'),
  getCampaignActivtyLogs: answer('getCampaignActivtyLogs'),
};
