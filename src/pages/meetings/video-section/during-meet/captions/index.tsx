import { useLiveCaptions } from './use-live-captions';

/**
 * Mount once for the whole meeting: runs browser speech recognition for
 * captions and keeps the transcript history. Renders nothing.
 */
const LiveCaptions = () => {
  useLiveCaptions();
  return null;
};

export default LiveCaptions;
