'use client';

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', padding: 24 }}>
        <main>
          <h1>Application error</h1>
          <p>The application could not render. No operation should be assumed successful.</p>
          <button type="button" onClick={reset} style={{ minHeight: 44, padding: '0 16px' }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
