'use client';

import { useEffect, useRef, useState } from 'react';

import { createAutocompleteSession, type AutocompleteSession } from '@/lib/places-autocomplete';

/**
 * Address input with Google Places API (New) autocomplete. Degrades to a
 * plain text input when the browser key is absent or Places is unavailable —
 * manual entry always works because the server geocodes and verifies on save.
 *
 * Cost and correctness controls: 300ms debounce, minimum query length,
 * stale-response sequence guard (out-of-order responses are discarded),
 * and session-token refresh after every selection.
 */
export function AddressAutocompleteInput({
  value,
  onChange,
  placeholder,
  className,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  id?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<AutocompleteSession | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestSeqRef = useRef(0);
  const suppressRef = useRef(false);
  const [predictions, setPredictions] = useState<
    Array<{ placeId: string; description: string; mainText: string; secondaryText: string }>
  >([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    let cancelled = false;
    createAutocompleteSession().then((session) => {
      if (!cancelled) sessionRef.current = session;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  function fetchPredictions(input: string) {
    const session = sessionRef.current;
    if (!session || input.trim().length < 3) {
      setPredictions([]);
      setOpen(false);
      return;
    }
    const seq = ++requestSeqRef.current;
    session.fetch(input).then((results) => {
      // Stale-response guard: a slower earlier request must never overwrite
      // the suggestions for the text the user is actually looking at.
      if (seq !== requestSeqRef.current) return;
      if (!results || results.length === 0) {
        setPredictions([]);
        setOpen(false);
        return;
      }
      setPredictions(results);
      setActiveIndex(-1);
      setOpen(true);
    });
  }

  function handleChange(next: string) {
    onChange(next);
    if (suppressRef.current) {
      suppressRef.current = false;
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchPredictions(next), 300);
  }

  function choose(prediction: { description: string }) {
    suppressRef.current = true;
    onChange(prediction.description);
    setPredictions([]);
    setOpen(false);
    // End the billing session — the selection completes it.
    sessionRef.current?.endSession();
  }

  return (
    <div ref={containerRef} className="relative min-w-0 flex-1">
      <input
        id={id}
        type="text"
        value={value}
        autoComplete="off"
        onChange={(event) => handleChange(event.target.value)}
        onFocus={() => {
          if (predictions.length > 0) setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && open) {
            event.preventDefault();
            setActiveIndex((index) => Math.min(index + 1, predictions.length - 1));
          } else if (event.key === 'ArrowUp' && open) {
            event.preventDefault();
            setActiveIndex((index) => Math.max(index - 1, -1));
          } else if (event.key === 'Escape') {
            setOpen(false);
          } else if (event.key === 'Enter') {
            if (open && activeIndex >= 0 && predictions[activeIndex]) {
              event.preventDefault();
              choose(predictions[activeIndex]);
            }
          }
        }}
        placeholder={placeholder}
        className={className}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-controls={open ? `address-suggestions-${id ?? 'default'}` : undefined}
      />
      {open && predictions.length > 0 ? (
        <ul
          id={`address-suggestions-${id ?? 'default'}`}
          role="listbox"
          className="absolute z-30 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-border bg-card shadow-lg"
        >
          {predictions.map((prediction, index) => (
            <li key={prediction.placeId} role="option" aria-selected={index === activeIndex}>
              <button
                type="button"
                onClick={() => choose(prediction)}
                onMouseEnter={() => setActiveIndex(index)}
                className={`block w-full px-3 py-2.5 text-left ${
                  index === activeIndex ? 'bg-muted' : ''
                }`}
              >
                <span className="block truncate text-sm font-medium text-foreground">
                  {prediction.mainText}
                </span>
                {prediction.secondaryText ? (
                  <span className="block truncate text-xs text-muted-foreground">
                    {prediction.secondaryText}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
