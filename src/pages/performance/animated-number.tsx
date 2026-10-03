import { useAnimatedNumber } from './use-animated-number';

/**
 * A number that rolls to its new value, as its own tiny component.
 *
 * `useAnimatedNumber` sets state on every animation frame while it runs. Called
 * at the top of a page, that re-renders the whole page 60 times a second for
 * the length of the roll - and on a screen polled every couple of seconds the
 * rolls overlap, so the page was being redrawn almost continuously. Called
 * here, only this span re-renders; the page around it renders once per poll.
 */
const AnimatedNumber = ({
  value,
  format = (n: number) => String(Math.round(n)),
  durationMs,
}: {
  value: number | null;
  format?: (n: number) => string;
  durationMs?: number;
}) => {
  const shown = useAnimatedNumber(value, durationMs);
  return <>{format(shown)}</>;
};

export default AnimatedNumber;
