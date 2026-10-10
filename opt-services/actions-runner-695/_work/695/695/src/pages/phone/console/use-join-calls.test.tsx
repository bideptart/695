import React, { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useJoinCalls } from './use-join-calls';

vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
void React;

const leg = (id: string, over: any = {}) => ({
  id,
  status: 'confirmed',
  hasAnswered: true,
  remoteNumber: '',
  headers: { 'call-id': [{ raw: `sip-${id}` }] },
  liveCallData: { call_uuid: `uuid-${id}`, sip_call_id: `sip-${id}` },
  ...over,
});

let api: ReturnType<typeof useJoinCalls>;
const Harness = ({ sessions, mounted, emit, handleTransfer }: any) => {
  const dialpad = { sessions, handleTransfer, endCall: vi.fn() };
  const value = useJoinCalls({
    session: sessions.a || null,
    dialpad,
    socketEventsManager: { emit },
    conferenceOwner: '1000',
  });
  useEffect(() => {
    api = value;
  });
  /* `mounted` stands in for the stage swapping to its dialing screen: the
     children change, the hook's owner does not. */
  return mounted ? <span>active</span> : <i>dialing</i>;
};

describe('useJoinCalls', () => {
  let root: ReturnType<typeof createRoot>;
  const emit = vi.fn();
  const handleTransfer = vi.fn();
  const render = (sessions: any, mounted = true) =>
    act(() => root.render(<Harness {...{ sessions, mounted, emit, handleTransfer }} />));

  beforeEach(() => {
    vi.useFakeTimers();
    emit.mockReset();
    handleTransfer.mockReset();
    root = createRoot(document.createElement('div'));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it('an added call is NOT merged when it answers; Merge is a separate press', () => {
    render({ a: leg('a') });
    act(() => api.startAdd('78678 69278', 'SK SK'));
    expect(handleTransfer).toHaveBeenCalledWith('speak_first', '7867869278');

    /* ringing: the stage shows its dialing screen */
    render({ a: leg('a'), b: leg('b', { hasAnswered: false, status: 'calling', remoteNumber: '+917867869278' }) }, false);
    act(() => vi.advanceTimersByTime(3000));
    expect(emit).not.toHaveBeenCalled();
    expect(api.job?.phase).toBe('calling');

    /* answered: the job ends and nothing is joined */
    const sessions = { a: leg('a'), b: leg('b', { remoteNumber: '+917867869278' }) };
    render(sessions);
    act(() => vi.advanceTimersByTime(1500));
    expect(emit).not.toHaveBeenCalled();
    expect(api.job).toBeNull();
    expect(api.failed).toBeNull();

    /* the agent presses Merge */
    act(() => api.startMerge(sessions.b as any, 'SK SK'));
    act(() => vi.advanceTimersByTime(800));
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][0]).toBe('add-call-conf');
  });

  it('merges two existing calls from one press', () => {
    const sessions = { a: leg('a'), b: leg('b') };
    render(sessions);
    act(() => api.startMerge(sessions.b as any, 'SK SK'));
    act(() => vi.advanceTimersByTime(800));
    expect(emit).toHaveBeenCalledTimes(1);
    expect(handleTransfer).not.toHaveBeenCalled();
  });

  it('keeps retrying while the leg ids are missing, then reports it without ending a call', () => {
    const bare = (id: string) => leg(id, { headers: {}, liveCallData: {} });
    const sessions = { a: bare('a'), b: bare('b') };
    render(sessions);
    act(() => api.startMerge(sessions.b as any, 'SK SK'));
    act(() => vi.advanceTimersByTime(3000));
    expect(api.job).not.toBeNull();
    act(() => vi.advanceTimersByTime(10000));
    expect(emit).not.toHaveBeenCalled();
    expect(api.job).toBeNull();
    expect(api.failed).toMatch(/still up/);
  });

  it('gives up when the person never answers and hangs up', () => {
    render({ a: leg('a') });
    act(() => api.startAdd('1852', 'Hanif'));
    render({ a: leg('a'), b: leg('b', { hasAnswered: false, status: 'calling' }) }, false);
    act(() => vi.advanceTimersByTime(1500));
    render({ a: leg('a') });
    act(() => vi.advanceTimersByTime(800));
    expect(api.job).toBeNull();
    expect(api.failed).toMatch(/did not join/);
    expect(emit).not.toHaveBeenCalled();
  });
});
