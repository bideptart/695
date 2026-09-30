type CallHangupEmitter = (callUuid: string) => void;

let emitCallHangupImpl: CallHangupEmitter | null = null;

export const registerCallHangupEmitter = (emit: CallHangupEmitter | null) => {
  emitCallHangupImpl = emit;
};

export const emitCallHangup = (callUuid: string) => {
  const uuid = callUuid.trim();
  if (!uuid || !emitCallHangupImpl) return;
  emitCallHangupImpl(uuid);
};
