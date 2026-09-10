/* Stands in for src/lib/utils, which plays a ringtone (new Audio) the moment
   it is imported and so cannot load under node. cn joins class names; every
   toast is recorded rather than shown. */
module.exports = {
  cn: (...parts) => parts.flat().filter((p) => typeof p === 'string' && p).join(' '),
  handleAlert: ({ text, type }) => {
    (globalThis.__mcmToasts = globalThis.__mcmToasts || []).push({ text, type });
    return null;
  },
};
