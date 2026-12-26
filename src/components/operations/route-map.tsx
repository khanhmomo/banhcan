'use client';

import { useEffect, useRef, useState } from 'react';

import type { TripProposal } from '@/server/services/trips';
import { vi } from '@/lib/vi';
import { decodePolyline, loadMapsApi } from '@/lib/google-maps';

/**
 * Route visualization. Uses the interactive Google Maps JS API when a browser
 * key is configured; otherwise renders a labeled schematic so planning never
 * blocks on missing credentials. Never invents route geometry.
 */
export function RouteMap({ proposal }: { proposal: TripProposal }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [browserKey, setBrowserKey] = useState<string | null>(null);
  const [mapFailed, setMapFailed] = useState(false);

  useEffect(() => {
    // NEXT_PUBLIC keys are public-by-design (HTTP-referrer restricted in
    // Google Cloud) and inlined at build time. Deferred to avoid cascading
    // render warnings — the value is constant per build.
    const timer = setTimeout(
      () => setBrowserKey(process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY ?? null),
      0,
    );
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!browserKey || !containerRef.current) return;
    let cancelled = false;
    loadMapsApi(browserKey)
      .then(() => {
        if (cancelled || !containerRef.current || !window.google) return;
        const google = window.google;
        const map = new google.maps.Map(containerRef.current, {
          disableDefaultUI: true,
          zoomControl: true,
          gestureHandling: 'greedy',
        });
        const bounds = new google.maps.LatLngBounds();
        const points: Array<{ lat: number; lng: number }> = [];
        if (proposal.origin.lat != null && proposal.origin.lng != null) {
          points.push({ lat: proposal.origin.lat, lng: proposal.origin.lng });
          new google.maps.Marker({
            map,
            position: points[0],
            label: { text: '★', color: '#ffffff' },
            title: vi.settings.originTitle,
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              scale: 13,
              fillColor: '#16a34a',
              fillOpacity: 1,
              strokeColor: '#ffffff',
              strokeWeight: 2,
            },
          });
        }
        proposal.stops.forEach((stop, index) => {
          if (stop.lat == null || stop.lng == null) return;
          const position = { lat: stop.lat, lng: stop.lng };
          points.push(position);
          new google.maps.Marker({
            map,
            position,
            title: stop.orders[0]?.customerName ?? stop.addressText,
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              scale: 13,
              fillColor: '#b9480d',
              fillOpacity: 1,
              strokeColor: '#ffffff',
              strokeWeight: 2,
            },
            label: { text: String(index + 1), color: '#ffffff', fontWeight: 'bold' },
          });
        });
        if (proposal.polyline) {
          const path = decodePolyline(proposal.polyline).map(([lat, lng]) => ({ lat, lng }));
          new google.maps.Polyline({
            map,
            path,
            strokeColor: '#b9480d',
            strokeWeight: 4,
            strokeOpacity: 0.8,
          });
          path.forEach((point) => bounds.extend(point));
        } else if (points.length > 1) {
          new google.maps.Polyline({
            map,
            path: points,
            strokeColor: '#b9480d',
            strokeWeight: 3,
            strokeOpacity: 0.7,
            icons: [
              {
                icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, scale: 3 },
                offset: '0',
                repeat: '14px',
              },
            ],
          });
        }
        points.forEach((point) => bounds.extend(point));
        if (!bounds.isEmpty()) map.fitBounds(bounds, 48);
      })
      .catch(() => setMapFailed(true));
    return () => {
      cancelled = true;
    };
  }, [browserKey, proposal]);

  if (browserKey && !mapFailed) {
    return (
      <div
        ref={containerRef}
        className="h-64 w-full overflow-hidden rounded-lg border border-border sm:h-80"
        aria-label={vi.trips.previewTitle}
      />
    );
  }

  // Schematic fallback — positional relationships only, no invented geometry.
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div data-qa-scroller className="flex items-center gap-2 overflow-x-auto px-4 py-5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-success text-base font-bold text-white">
          ★
        </span>
        {proposal.stops.map((stop, index) => (
          <span key={stop.locationKey} className="flex shrink-0 items-center gap-2">
            <span className="h-0.5 w-8 bg-primary/60" aria-hidden />
            <span className="flex flex-col items-center gap-0.5">
              <span className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                {index + 1}
              </span>
              <span className="max-w-20 truncate text-[10px] text-muted-foreground">
                {stop.orders[0]?.customerName}
                {stop.orders.length > 1 ? ` +${stop.orders.length - 1}` : ''}
              </span>
            </span>
          </span>
        ))}
        <span className="flex shrink-0 items-center gap-2">
          <span
            className="h-0.5 w-8 border-t-2 border-dashed border-success/70 bg-transparent"
            aria-hidden
          />
          <span className="flex size-9 items-center justify-center rounded-full bg-success text-base font-bold text-white">
            ★
          </span>
        </span>
      </div>
    </div>
  );
}
