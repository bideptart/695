//@ts-nocheck

import React from 'react';
import PhoneInput from 'react-phone-input-2';

export const filterPhoneNumber = (number) => (number ? (number.startsWith('+') ? number : `+${number}`) : '');

const NumberWithFlag = ({ number = null, type = null }) => {
  if (!number) return '---';
  return (
    <PhoneInput
      country={'us'}
      value={filterPhoneNumber(number)}
      onChange={() => {}}
      disableDropdown={true}
      disabled={true}
      readOnly={true}
      inputStyle={{ backgroundColor: 'transparent' }}
      containerClass={`${type === 'readonly' ? 'pointer-events-none opacity-60 call-log-phone' : 'call-log-phone'}`}
      inputClass="bg-transparent cursor-not-allowed "
      enableAreaCodes={true}
      //   containerClass={`call-log-phone ${type === 'readonly' ? 'readonly-container' : ''}`}
    />
  );
};

export const CellRenderer = ({ value = '' }) => {
    const isPhoneNumber = /^\+\s?\d+$/.test(value);
    return isPhoneNumber ? <NumberWithFlag number={value} /> : <span>{value || '---'}</span>;
  };

export default NumberWithFlag;
