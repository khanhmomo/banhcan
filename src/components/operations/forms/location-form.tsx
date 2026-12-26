'use client';

import { vi } from '@/lib/vi';
import { useUnsavedWork } from '@/lib/unsaved-work';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Plus, X } from 'lucide-react';

import {
  archiveLocationAction,
  createLocationAction,
  unarchiveLocationAction,
  updateLocationAction,
} from '@/server/actions/operations';
import type { LocationDto } from '@/server/dto';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const inputLabel = 'mb-1 block text-xs font-medium text-muted-foreground';

export function LocationForm({
  mode,
  location,
}: {
  mode: 'create' | 'edit';
  location?: LocationDto;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const [displayName, setDisplayName] = useState(location?.displayName ?? '');
  useUnsavedWork(
    'locationForm',
    pending || displayName !== (location?.displayName ?? ''),
    vi.pwa.unsavedLocationForm,
  );
  const [aliases, setAliases] = useState<string[]>(location?.aliases ?? []);
  const [aliasDraft, setAliasDraft] = useState('');
  const [originalText, setOriginalText] = useState(location?.originalText ?? '');
  const [formattedAddress, setFormattedAddress] = useState(location?.formattedAddress ?? '');
  const [googleMapsUrl, setGoogleMapsUrl] = useState(location?.googleMapsUrl ?? '');
  const [verification, setVerification] = useState<'unverified' | 'manual' | 'verified'>(
    location?.verification ?? 'unverified',
  );
  const [deliveryInstructions, setDeliveryInstructions] = useState(
    location?.deliveryInstructions ?? '',
  );

  function addAlias() {
    const trimmed = aliasDraft.trim();
    if (!trimmed) return;
    if (
      aliases.some((alias) => alias.toLowerCase() === trimmed.toLowerCase()) ||
      displayName.trim().toLowerCase() === trimmed.toLowerCase()
    ) {
      setAliasDraft('');
      return;
    }
    setAliases([...aliases, trimmed]);
    setAliasDraft('');
  }

  function submit() {
    setError('');
    startTransition(async () => {
      const payload = {
        displayName,
        aliases,
        originalText,
        formattedAddress,
        googleMapsUrl,
        verification,
        deliveryInstructions,
      };
      const result =
        mode === 'create'
          ? await createLocationAction(payload)
          : await updateLocationAction(location!.id, {
              ...payload,
              expectedVersion: location!.version,
            });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(`/locations/${result.id}`);
      router.refresh();
    });
  }

  function toggleArchive() {
    startTransition(async () => {
      if (!location) return;
      const result = location.archivedAt
        ? await unarchiveLocationAction(location.id)
        : await archiveLocationAction(location.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push('/locations');
      router.refresh();
    });
  }

  const inputClass = 'h-10';

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] max-w-xl gap-4">
      <div>
        <label htmlFor="loc-name" className={inputLabel}>
          {vi.locationsPage.displayName}
        </label>
        <Input
          id="loc-name"
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          placeholder="Chợ Tân Bình"
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor="loc-alias" className={inputLabel}>
          {vi.locationsPage.aliases}
        </label>
        <div className="flex gap-2">
          <Input
            id="loc-alias"
            value={aliasDraft}
            onChange={(event) => setAliasDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addAlias();
              }
            }}
            placeholder={vi.locationsPage.aliasPlaceholder}
            className={inputClass}
          />
          <Button type="button" variant="outline" size="sm" className="h-10" onClick={addAlias}>
            <Plus aria-hidden />
            {vi.locationsPage.addAlias}
          </Button>
        </div>
        {aliases.length ? (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {aliases.map((alias) => (
              <li
                key={alias}
                className="flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-1 text-xs"
              >
                {alias}
                <button
                  type="button"
                  aria-label={`${vi.locationsPage.removeAlias} ${alias}`}
                  onClick={() => setAliases(aliases.filter((entry) => entry !== alias))}
                  className="rounded-sm text-muted-foreground outline-none hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div>
        <label htmlFor="loc-original" className={inputLabel}>
          {vi.locationsPage.originalText}
        </label>
        <Input
          id="loc-original"
          value={originalText}
          onChange={(event) => setOriginalText(event.target.value)}
          placeholder="8200 Broadway St, Houston 77061"
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor="loc-formatted" className={inputLabel}>
          {vi.locationsPage.formattedAddress}
        </label>
        <Input
          id="loc-formatted"
          value={formattedAddress}
          onChange={(event) => setFormattedAddress(event.target.value)}
          placeholder="8200 Broadway St, Houston, TX 77061, USA"
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor="loc-link" className={inputLabel}>
          {vi.locationsPage.mapsLink}
        </label>
        <Input
          id="loc-link"
          value={googleMapsUrl}
          onChange={(event) => setGoogleMapsUrl(event.target.value)}
          placeholder="https://maps.app.goo.gl/…"
          className={inputClass}
          inputMode="url"
        />
      </div>

      <div>
        <label htmlFor="loc-verification" className={inputLabel}>
          {vi.locationsPage.verification}
        </label>
        <select
          id="loc-verification"
          value={verification}
          onChange={(event) =>
            setVerification(event.target.value as 'unverified' | 'manual' | 'verified')
          }
          className="h-10 w-full rounded-md border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25"
        >
          <option value="unverified">{vi.locationsPage.verificationUnverified}</option>
          <option value="manual">{vi.locationsPage.verificationManual}</option>
        </select>
      </div>

      <div>
        <label htmlFor="loc-instructions" className={inputLabel}>
          {vi.locationsPage.deliveryInstructions}
        </label>
        <Input
          id="loc-instructions"
          value={deliveryInstructions}
          onChange={(event) => setDeliveryInstructions(event.target.value)}
          placeholder={vi.locationsPage.instructionsPlaceholder}
          className={inputClass}
        />
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          disabled={pending || !displayName.trim()}
          onClick={submit}
          className="h-10"
        >
          {pending
            ? vi.common.saving
            : mode === 'create'
              ? vi.locationsPage.createLocation
              : vi.locationsPage.saveChanges}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-10"
          disabled={pending}
          onClick={() => router.back()}
        >
          {vi.common.cancel}
        </Button>
        {mode === 'edit' && location ? (
          <Button
            type="button"
            variant="outline"
            className="ml-auto h-10"
            disabled={pending}
            onClick={toggleArchive}
          >
            {location.archivedAt ? vi.locationsPage.unarchive : vi.locationsPage.archive}
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">{vi.locationsPage.archiveNote}</p>
    </div>
  );
}
