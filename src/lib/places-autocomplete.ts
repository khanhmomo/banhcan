'use client';

import { loadMapsApi } from '@/lib/google-maps';

/**
 * Places API (New) autocomplete — the modern `AutocompleteSuggestion` class,
 * replacing the legacy `AutocompleteService` (which Google no longer
 * activates for current projects). Never throws: every failure resolves to
 * null so callers degrade to manual entry. Manual entry is always verified
 * server-side by the Geocoding API on save.
 */

export type PlaceSuggestion = {
  placeId: string;
  /** Full single-line description, e.g. "11700 Bellaire Blvd, Houston, TX, USA". */
  description: string;
  mainText: string;
  secondaryText: string;
};

type PlacesLibrary = {
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions: (request: Record<string, unknown>) => Promise<{
      suggestions?: Array<{
        placePrediction?: {
          placeId?: string;
          text?: { text?: string };
          structuredFormat?: {
            mainText?: { text?: string };
            secondaryText?: { text?: string };
          };
        };
      }>;
    }>;
  };
  AutocompleteSessionToken: new () => unknown;
};

let libraryPromise: Promise<PlacesLibrary | null> | null = null;

async function loadPlacesLibrary(): Promise<PlacesLibrary | null> {
  if (!libraryPromise) {
    libraryPromise = (async () => {
      const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY;
      if (!key) return null;
      try {
        await loadMapsApi(key);
        if (!window.google?.maps?.importLibrary) return null;
        const library = (await window.google.maps.importLibrary('places')) as PlacesLibrary;
        if (!library.AutocompleteSuggestion || !library.AutocompleteSessionToken) return null;
        return library;
      } catch {
        return null;
      }
    })();
  }
  return libraryPromise;
}

export type AutocompleteSession = {
  /** Fetch suggestions; null when Places is unavailable or the request fails. */
  fetch: (input: string) => Promise<PlaceSuggestion[] | null>;
  /** End the billing session after a selection; the next fetch starts a new one. */
  endSession: () => void;
};

/**
 * Create an autocomplete session manager. Session tokens group a user's
 * keystrokes into one billed session; the token is refreshed after every
 * selection so follow-up edits start clean sessions.
 */
export async function createAutocompleteSession(): Promise<AutocompleteSession | null> {
  const library = await loadPlacesLibrary();
  if (!library) return null;

  let token: unknown = new library.AutocompleteSessionToken();

  return {
    async fetch(input: string) {
      try {
        const { suggestions } = await library.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input,
          sessionToken: token,
          language: 'vi',
          includedRegionCodes: ['us'],
          // Greater Houston bias — a soft influence, not a fence.
          locationBias: {
            center: { lat: 29.76, lng: -95.37 },
            radius: 60000,
          },
        });
        const mapped = (suggestions ?? [])
          .map((suggestion) => suggestion.placePrediction)
          .filter((prediction): prediction is NonNullable<typeof prediction> => Boolean(
            prediction?.placeId && prediction?.text?.text,
          ))
          .slice(0, 5)
          .map((prediction) => ({
            placeId: prediction.placeId!,
            description: prediction.text!.text!,
            mainText: prediction.structuredFormat?.mainText?.text ?? prediction.text!.text!,
            secondaryText: prediction.structuredFormat?.secondaryText?.text ?? '',
          }));
        return mapped;
      } catch {
        return null;
      }
    },
    endSession() {
      token = new library.AutocompleteSessionToken();
    },
  };
}
