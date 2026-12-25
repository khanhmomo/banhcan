'use client';

import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, Clock, Link2, MapPin, TriangleAlert } from 'lucide-react';

import { looksLikeStreetAddress } from '@/lib/location-text';
import { parseGoogleMapsLink } from '@/lib/maps-link';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';

type Suggestion = {
  id: string;
  displayName: string;
  aliases: string[];
  originalText: string;
  formattedAddress?: string;
  verification: 'unverified' | 'manual' | 'verified';
  matchKind: 'exact' | 'partial';
};

export type LocationSelection = {
  text: string;
  locationId?: string;
};

/** Live client-side interpretation preview (server re-resolves authoritatively). */
function interpret(
  text: string,
):
  | { kind: 'empty' }
  | { kind: 'link'; routable: boolean; shortened: boolean }
  | { kind: 'street' }
  | { kind: 'unresolved' } {
  const trimmed = text.trim();
  if (!trimmed) return { kind: 'empty' };
  if (/^https?:\/\//i.test(trimmed)) {
    const parsed = parseGoogleMapsLink(trimmed);
    if (!parsed.valid) return { kind: 'unresolved' };
    return {
      kind: 'link',
      routable:
        parsed.kind === 'full' &&
        ((parsed.lat !== undefined && parsed.lng !== undefined) || Boolean(parsed.placeId)),
      shortened: parsed.kind === 'shortened',
    };
  }
  if (looksLikeStreetAddress(trimmed)) return { kind: 'street' };
  return { kind: 'unresolved' };
}

export function LocationInput({
  value,
  onChange,
  inputId = 'delivery-address',
}: {
  value: LocationSelection;
  onChange: (next: LocationSelection) => void;
  inputId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const selectionRef = useRef(value.locationId);

  // Debounced autocomplete search.
  useEffect(() => {
    const handle = setTimeout(() => {
      // A confirmed exact selection doesn't need suggestions for the same text.
      if (value.locationId && selectionRef.current === value.locationId) {
        setSuggestions([]);
        return;
      }
      const query = value.text.trim();
      if (!query) {
        setSuggestions([]);
        return;
      }
      fetch(`/api/locations/search?q=${encodeURIComponent(query)}`)
        .then((response) => (response.ok ? response.json() : { suggestions: [] }))
        .then((body: { suggestions: Suggestion[] }) => setSuggestions(body.suggestions))
        .catch(() => setSuggestions([]));
    }, 200);
    return () => clearTimeout(handle);
  }, [value.text, value.locationId]);

  // Close dropdown on outside interaction.
  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  function pick(suggestion: Suggestion) {
    selectionRef.current = suggestion.id;
    onChange({ text: suggestion.displayName, locationId: suggestion.id });
    setOpen(false);
    setActiveIndex(-1);
  }

  function typeText(text: string) {
    selectionRef.current = undefined;
    onChange({ text, locationId: undefined });
    setOpen(true);
    setActiveIndex(-1);
  }

  const exact = suggestions.filter((suggestion) => suggestion.matchKind === 'exact');
  const partial = suggestions.filter((suggestion) => suggestion.matchKind !== 'exact');
  const shown = [...exact, ...partial];
  const meaning = interpret(value.text);
  const linked = Boolean(value.locationId);

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <MapPin
          className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          id={inputId}
          value={value.text}
          onChange={(event) => typeText(event.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (!open || !shown.length) return;
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActiveIndex((index) => Math.min(index + 1, shown.length - 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActiveIndex((index) => Math.max(index - 1, -1));
            } else if (event.key === 'Enter' && activeIndex >= 0) {
              event.preventDefault();
              pick(shown[activeIndex]);
            } else if (event.key === 'Escape') {
              setOpen(false);
            }
          }}
          placeholder="Street address, place name, or Google Maps link"
          aria-label="Delivery address"
          aria-expanded={open && shown.length > 0}
          aria-autocomplete="list"
          role="combobox"
          aria-controls={`${inputId}-suggestions`}
          autoComplete="off"
          className="pl-8"
        />
      </div>

      {open && shown.length ? (
        <ul
          id={`${inputId}-suggestions`}
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-border bg-popover shadow-sm"
        >
          {exact.length ? (
            <li className="px-2.5 pt-2 pb-0.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
              Saved locations
            </li>
          ) : null}
          {shown.map((suggestion, index) => (
            <li key={suggestion.id} role="option" aria-selected={index === activeIndex}>
              <button
                type="button"
                onClick={() => pick(suggestion)}
                className={cn(
                  'flex w-full items-start gap-2 px-2.5 py-2 text-left outline-none',
                  index === activeIndex
                    ? 'bg-accent'
                    : 'hover:bg-accent/70 focus-visible:bg-accent',
                )}
              >
                <span className="mt-0.5 shrink-0">
                  {suggestion.verification !== 'unverified' ? (
                    <BadgeCheck className="size-3.5 text-success" aria-hidden />
                  ) : (
                    <MapPin className="size-3.5 text-muted-foreground" aria-hidden />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">
                    {suggestion.displayName}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {suggestion.formattedAddress ?? suggestion.originalText}
                    {suggestion.aliases.length ? ` · also: ${suggestion.aliases.join(', ')}` : ''}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {partial.length && exact.length ? null : partial.length ? (
            <li className="pointer-events-none px-2.5 pt-1 pb-1 text-[10px] text-muted-foreground">
              Similar saved locations — select one or keep typing
            </li>
          ) : null}
        </ul>
      ) : null}

      {/* Interpretation preview */}
      {linked ? (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-success">
          <BadgeCheck className="size-3.5" aria-hidden />
          Linked to a saved location
        </p>
      ) : meaning.kind === 'link' ? (
        <p
          className={cn(
            'mt-1.5 flex items-center gap-1.5 text-xs',
            meaning.routable ? 'text-success' : 'text-amber-700',
          )}
        >
          <Link2 className="size-3.5" aria-hidden />
          {meaning.routable
            ? 'Google Maps link — coordinates recognized'
            : meaning.shortened
              ? 'Shortened Maps link — will need confirmation before routing'
              : 'Google Maps link — needs confirmation before routing'}
        </p>
      ) : meaning.kind === 'street' ? (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock className="size-3.5" aria-hidden />
          Street address — verification pending; confirm before delivery
        </p>
      ) : meaning.kind === 'unresolved' ? (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-amber-700">
          <TriangleAlert className="size-3.5" aria-hidden />
          Not a recognized address — order can be created, but must be resolved before delivery
        </p>
      ) : null}
    </div>
  );
}
