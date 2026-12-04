'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Search box that filters as you type. The committed value lives in the URL (`committed`); the box keeps its
 * own text and pushes the trimmed value through `commit` after the user pauses, so a list is not refetched on
 * every keystroke and the back button / "clear filters" still work.
 *
 * `submit()` commits immediately (Enter or the search button).
 */
export function useLiveSearch(committed: string, commit: (value: string) => void, delayMs = 350) {
  const [text, setText] = useState(committed);
  const commitRef = useRef(commit);
  commitRef.current = commit;
  // Last value this hook itself pushed to the URL. When `committed` comes back as that value it is our own
  // echo and must not overwrite what the user has typed since (e.g. "a" echoes while they already typed "ab").
  const pushed = useRef(committed);

  useEffect(() => {
    if (committed === pushed.current) return;
    pushed.current = committed;
    setText(committed);
  }, [committed]);

  useEffect(() => {
    const value = text.trim();
    if (value === committed) return;
    const id = setTimeout(() => {
      pushed.current = value;
      commitRef.current(value);
    }, delayMs);
    return () => clearTimeout(id);
  }, [text, committed, delayMs]);

  const submit = useCallback(() => {
    const value = text.trim();
    pushed.current = value;
    commitRef.current(value);
  }, [text]);

  return { text, setText, submit };
}
