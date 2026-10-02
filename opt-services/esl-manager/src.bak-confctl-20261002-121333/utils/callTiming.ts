import { store } from "../store";

type TimingFields = {
  start_time: string;
  answered_time: string;
};

type TimingLookup = {
  sipCallId?: string;
  callUuid?: string;
  callId?: string;
  callerUniqueId?: string;
  calledUniqueId?: string;
  bLegUuid?: string;
};

const emptyTiming = (): TimingFields => ({
  start_time: "",
  answered_time: "",
});

const asString = (value: unknown): string => {
  return typeof value === "string" ? value : "";
};

const isCallMatch = (call: any, lookupValues: string[]) => {
  return lookupValues.some(
    (value) =>
      value &&
      (call?.sipCallId === value ||
        call?.callerUniqueId === value ||
        call?.calledUniqueId === value),
  );
};

export const resolveCallTiming = (lookup: TimingLookup = {}): TimingFields => {
  const lookupValues = [
    lookup.sipCallId,
    lookup.callUuid,
    lookup.callId,
    lookup.callerUniqueId,
    lookup.calledUniqueId,
    lookup.bLegUuid,
  ]
    .map(asString)
    .filter(Boolean);

  if (lookupValues.length === 0) {
    return emptyTiming();
  }

  const { bridgeCalls = [] } = store.getState() as any;
  const matchedCall = bridgeCalls.find((call) => isCallMatch(call, lookupValues));

  if (!matchedCall) {
    return emptyTiming();
  }

  return {
    start_time: asString(matchedCall.start_time),
    answered_time: asString(matchedCall.answered_time),
  };
};

export const attachCallTiming = <T extends Record<string, any>>(event: T): T => {
  if (!event || typeof event !== "object") {
    return event;
  }

  if (event.data && typeof event.data === "object") {
    const nestedTiming = resolveCallTiming({
      sipCallId: event.data.sipCallId,
      callUuid: event.data.call_uuid,
      callId: event.data.callId,
      callerUniqueId: event.data.callerUniqueId,
      calledUniqueId: event.data.calledUniqueId,
      bLegUuid: event.data.b_leg_uuid,
    });

    return {
      ...event,
      data: {
        ...event.data,
        start_time: event.data.start_time || nestedTiming.start_time,
        answered_time: event.data.answered_time || nestedTiming.answered_time,
      },
    };
  }

  const timing = resolveCallTiming({
    sipCallId: event.sipCallId,
    callUuid: event.call_uuid,
    callId: event.callId,
    callerUniqueId: event.callerUniqueId,
    calledUniqueId: event.calledUniqueId,
    bLegUuid: event.b_leg_uuid,
  });

  return {
    ...event,
    start_time: event.start_time || timing.start_time,
    answered_time: event.answered_time || timing.answered_time,
  };
};
