export const DEPARTMENT_RING_STRATEGY = {
  RING_ALL: 'ring_all',
  LINEAR: 'linear',
  ROUND_ROBIN: 'round_robin',
  LONGEST_IDLE: 'longest_idle',
  RANDOM: 'random',
  /* Kept because a very old group may still have it stored, and an unknown
     stored value must still find a description. It has never been offered in
     the dropdown (MEMBER_RING_STRATEGY_OPTIONS), and the switch has never had
     an occupancy figure to act on, so it rings in the saved order. */
  LEAST_OCCUPIED: 'least_occupied',
};

/* What each choice does on the switch, checked 19 Sep 2026 against
   `department_bridge_target()` in the dialplan generator.
   Two of these used to describe behaviour that did not exist. The wording
   below is what the switch does, and where it does less than the name
   promises it says so in the first sentence rather than the last. */
export const DEPARTMENT_RING_STRATEGY_DESC = {
  [DEPARTMENT_RING_STRATEGY.RING_ALL]:
    'All phones in the group ring at the same time. The first person to answer takes the call. Best when the quickest possible answer matters more than sharing the work out.',
  [DEPARTMENT_RING_STRATEGY.LINEAR]:
    "Phones ring one after another, always in the order the people are listed. If the first is busy or doesn't answer, the call moves to the next. Use it to give somebody first refusal on every call.",
  [DEPARTMENT_RING_STRATEGY.ROUND_ROBIN]:
    'One after another, but starting one person further down the list on each call, so the first ring goes round the team instead of always landing on the same person. Use it to share the work out evenly.',
  [DEPARTMENT_RING_STRATEGY.LONGEST_IDLE]:
    'Not in effect yet. This is meant to ring whoever has been free longest, but a group has no idle figure to go on — that only exists for call queues — so calls currently ring in the saved order, exactly like Linear. Pick Round Robin if what you want is fair sharing.',
  [DEPARTMENT_RING_STRATEGY.RANDOM]:
    'One after another, in a different order for every call. Fair over many calls without following any pattern somebody could rely on.',
  [DEPARTMENT_RING_STRATEGY.LEAST_OCCUPIED]:
    'Not in effect, and no longer offered. A group has no figure for how busy each person has been, so a group saved with this setting rings in the saved order. Change it to Round Robin or Random.',
};

export const OPERATIONAL_HOUR_TYPE = {
  WEEKLY: 'weekly',
  '24_HOURS': '24_hours',
};

/* These values are both the tab titles a person reads and the keys the form's
   validation and error maps are indexed by, so every use goes through the
   constant and the wording can change in one place. */
export const DEPARTMENT_TAB_CONSTANT = {
  BASIC_INFORMATION: 'Group information',
  SETTING_PERMISSIONS: 'Settings & Permissions',
  ADD_MEMBER: 'Add people',
  RING_STRETEGY: 'Ring Strategy',
  GREETING_NOTIFICATION: 'Media',
};

export const DEPARTMENT_ERROR_TYPES_MESSAGES = {
  [DEPARTMENT_TAB_CONSTANT.BASIC_INFORMATION]: 'Group information is required',
  [DEPARTMENT_TAB_CONSTANT.SETTING_PERMISSIONS]: 'Settings are required',
  [DEPARTMENT_TAB_CONSTANT.GREETING_NOTIFICATION]: 'Media is required',
  [DEPARTMENT_TAB_CONSTANT.RING_STRETEGY]: 'Key presses are required',
  [DEPARTMENT_TAB_CONSTANT.ADD_MEMBER]: 'People and a manager are required',
};
