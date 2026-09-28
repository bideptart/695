import { useContext } from 'react';
import { JitsiContext } from '@/context/jitsi-context';

export const useJitsi = () => useContext(JitsiContext);
