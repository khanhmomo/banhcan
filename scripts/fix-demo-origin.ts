// One-off: give the demo origin real coordinates via a Maps link so the
// interactive map renders the start marker. The family should replace this
// with their real Điểm xuất phát in Cài đặt.
import { readFileSync } from 'node:fs';

for (const file of ['.env.local', '.env']) {
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (match && process.env[match[1]] === undefined) {
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
      }
    }
  } catch {
    // missing file
  }
}

const settingsSvc = await import('../src/server/services/settings.ts');
await settingsSvc.setDeliveryOrigin(
  { device: 'houston-demo-origin' },
  { text: 'https://www.google.com/maps/place/11700+Bellaire+Blvd/@29.7038,-95.5677,17z' },
);
const origin = await settingsSvc.getDeliveryOrigin();
console.log(
  `origin: verified lat=${origin?.lat} lng=${origin?.lng} url=${origin?.googleMapsUrl?.slice(0, 60)}`,
);
process.exit(0);
