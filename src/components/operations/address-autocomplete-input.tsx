'use client';

import { useEffect, useRef, useState } from 'react';

import { loadMapsApi } from '@/lib/google-maps';

type Prediction = {
  placeId: string;
  description: string;
  mainText: string;
  secondaryText: string;
};

/**
 * Address input with Google Places autocomplete (the existing mapping
 * provider). Degrades silently to a plain text input when the browser key
 * is absent, the script fails, or the Places API is not enabled — manual
 * entry always works because the server geocodes and verifies on save.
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
  const serviceRef = useRef<{ autocomplete: unknown; token: unknown } | null>(null);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressRef = useRef(false);

  useEffect(() => {
    const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY;
    if (!key) return;
    let cancelled = false;
    loadMapsApi(key)
      .then(() => {
        if (cancelled || !window.google?.maps?.places?.AutocompleteService) return;
        serviceRef.current = {
          autocomplete: new window.google.maps.places.AutocompleteService(),
          token: new window.google.maps.places.AutocompleteSessionToken(),
        };
      })
      .catch(() => {
        // Places unavailable — plain typing still works.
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
    const service = serviceRef.current;
    if (!service || input.trim().length < 3) {
      setPredictions([]);
      setOpen(false);
      return;
    }
    // Houston bias matching the server geocoder — a soft influence, not a fence.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (service.autocomplete as any).getPlacePredictions(
      {
        input,
        sessionToken: service.token,
        types: ['address'],
        componentRestrictions: { country: 'us' },
        locationBias: {
          west: -96.0,
          south: 29.3,
          east: -94.7,
          north: 30.4,
        },
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (results: any[] | null, status: string) => {
        if (status !== 'OK' || !results) {
          setPredictions([]);
          setOpen(false);
          return;
        }
        setPredictions(
          results.slice(0, 5).map((result) => ({
            placeId: result.place_id,
            description: result.description,
            mainText: result.structured_formatting?.main_text ?? result.description,
            secondaryText: result.structured_formatting?.secondary_text ?? '',
          })),
        );
        setActiveIndex(-1);
        setOpen(true);
      },
    );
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

  function choose(prediction: Prediction) {
    suppressRef.current = true;
    onChange(prediction.description);
    setPredictions([]);
    setOpen(false);
    // The chosen address ends the autocomplete session — a fresh token keeps
    // billing correct if the user edits again.
    if (serviceRef.current && window.google?.maps?.places?.AutocompleteSessionToken) {
      serviceRef.current.token = new window.google.maps.places.AutocompleteSessionToken();
    }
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
        aria-controls={open ? 'address-suggestions' : undefined}
      />
      {open && predictions.length > 0 ? (
        <ul
          id="address-suggestions"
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
