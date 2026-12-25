'use client';

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="vi">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', padding: 24 }}>
        <main>
          <h1>Lỗi ứng dụng</h1>
          <p>Không hiển thị được ứng dụng. Không nên coi thao tác nào là đã thành công.</p>
          <button type="button" onClick={reset} style={{ minHeight: 44, padding: '0 16px' }}>
            Thử lại
          </button>
        </main>
      </body>
    </html>
  );
}
