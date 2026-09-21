/* The twelve keys of a telephone keypad, with the letters printed under each
   digit. One definition, shared by the idle dialler, the in-call DTMF pad and
   the add-a-person screen, so the three keypads can never drift apart. */
export const KEYPAD_KEYS: [string, string][] = [
  ['1', ''],
  ['2', 'ABC'],
  ['3', 'DEF'],
  ['4', 'GHI'],
  ['5', 'JKL'],
  ['6', 'MNO'],
  ['7', 'PQRS'],
  ['8', 'TUV'],
  ['9', 'WXYZ'],
  ['*', ''],
  ['0', '+'],
  ['#', ''],
];
