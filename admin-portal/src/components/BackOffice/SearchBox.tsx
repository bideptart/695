/* A search box that keeps its typing to itself.
 *
 * What is being typed is this component's own state, so a keystroke redraws
 * the box and nothing else. The screen hears about it once the typing has
 * paused (or at once on Enter), and only if the text really changed - so a
 * six-letter search is one request, not six.
 */
import { memo, useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";

interface SearchBoxProps {
  id: string;
  label: string;
  placeholder: string;
  /** Called with the trimmed text once typing has paused. Must be stable (useCallback). */
  onSearch: (text: string) => void;
  delay?: number;
  className?: string;
}

export const SEARCH_PAUSE_MS = 350;

const SearchBox = ({ id, label, placeholder, onSearch, delay = SEARCH_PAUSE_MS, className = "" }: SearchBoxProps) => {
  const [text, setText] = useState("");
  const sent = useRef("");

  useEffect(() => {
    const wanted = text.trim();
    if (wanted === sent.current) return undefined;
    const timer = window.setTimeout(() => {
      sent.current = wanted;
      onSearch(wanted);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [text, delay, onSearch]);

  const sendNow = (value: string) => {
    const wanted = value.trim();
    if (wanted === sent.current) return;
    sent.current = wanted;
    onSearch(wanted);
  };

  return (
    <label className={`relative flex min-w-0 items-center ${className}`}>
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute left-2.5 h-4 w-4 text-grey-700" aria-hidden="true" />
      <input
        id={id}
        type="search"
        autoComplete="off"
        value={text}
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") sendNow(text);
        }}
        className="h-8 w-full min-w-0 rounded-lg border border-grey-400 bg-white pl-8 pr-8 text-[13px] text-secondary outline-none placeholder:normal-case! placeholder:text-grey-700 focus:border-primary [&::-webkit-search-cancel-button]:hidden"
      />
      {text ? (
        <button
          type="button"
          aria-label="Clear the search"
          onClick={() => {
            setText("");
            sendNow("");
          }}
          className="absolute right-1.5 grid h-6 w-6 place-items-center rounded-md text-grey-700 hover:bg-[#f2f4f7] hover:text-secondary"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </label>
  );
};

export default memo(SearchBox);
