/* @/hooks/use-user, answered from memory: one administrator of one company. */
const USER = {
  user_info: {
    uuid: 'u-admin',
    extension: '1001',
    site_uuid: 'site-1',
    site_detail: { name: 'Head office', timezone: 'Asia/Kolkata' },
    company_uuid: 'c-1',
  },
  company: { uuid: 'c-1', name: 'Disposable Co' },
};

exports.USER = USER;
exports.useUser = () => ({ user: USER, setUser: () => {}, isLoading: false });
