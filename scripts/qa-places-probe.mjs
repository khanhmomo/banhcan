import { launchBrowser } from './qa-lib.mjs';
import { readFileSync } from 'node:fs';

const envFile = Object.fromEntries(
  readFileSync('.env.local', 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.split('=')[0].trim(), l.split('=').slice(1).join('=').trim()]),
);
const browser = await launchBrowser();
const page = await (await browser.newContext()).newPage();
const apiCalls = [];
page.on('response', (res) => {
  if (/googleapis|google\.com/.test(res.url())) apiCalls.push(`${res.status()} ${res.url().slice(0, 110)}`);
});
page.on('console', (msg) => {
  if (msg.type() === 'error' || msg.type() === 'warning') console.log('console:', msg.text().slice(0, 200));
});
await page.goto('http://localhost:3000');
await page.fill('input[type="password"], input[type="text"]', envFile.ACCESS_PASSCODE);
await page.keyboard.press('Enter');
await page.waitForTimeout(2000);
await page.goto('http://localhost:3000/settings');
await page.waitForTimeout(2000);

const probe = await page.evaluate(async () => {
  const out = { importLibrary: false, hasSuggestion: false, hasToken: false, fetchResult: null, error: null };
  try {
    if (!window.google?.maps?.importLibrary) return { ...out, error: 'no importLibrary on google.maps' };
    out.importLibrary = true;
    const lib = await window.google.maps.importLibrary('places');
    out.hasSuggestion = Boolean(lib.AutocompleteSuggestion);
    out.hasToken = Boolean(lib.AutocompleteSessionToken);
    if (out.hasSuggestion && out.hasToken) {
      try {
        const result = await lib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: '11700 Bellaire',
          sessionToken: new lib.AutocompleteSessionToken(),
          language: 'vi',
          includedRegionCodes: ['us'],
        });
        out.fetchResult = `ok: ${(result.suggestions ?? []).length} suggestions`;
      } catch (err) {
        out.error = `fetch failed: ${err?.message ?? err}`;
      }
    }
  } catch (err) {
    out.error = `library load failed: ${err?.message ?? err}`;
  }
  return out;
});
console.log(JSON.stringify(probe, null, 1));
console.log('api calls:');
for (const call of apiCalls.slice(0, 12)) console.log(' ', call);
await browser.close();
