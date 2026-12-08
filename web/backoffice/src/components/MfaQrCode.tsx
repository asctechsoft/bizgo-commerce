'use client';

import { useEffect, useState } from 'react';

/**
 * QR for the TOTP `otpauth://` URL. Rendered entirely in the browser (no third-party QR service), so the
 * secret never leaves the page. While it renders (or if it fails) an empty placeholder keeps the layout
 * stable; the text secret stays available next to it.
 */
export function MfaQrCode({
  value,
  alt,
  size = 176,
}: {
  value: string;
  alt: string;
  size?: number;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    import('qrcode')
      .then((m) => m.toDataURL(value, { errorCorrectionLevel: 'M', margin: 1, width: size * 2 }))
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });
    return () => {
      cancelled = true;
    };
  }, [value, size]);

  return (
    <div
      className="shrink-0 rounded-card bg-surface p-3 shadow-card"
      style={{ width: size + 24, height: size + 24 }}
    >
      {src ? <img src={src} alt={alt} width={size} height={size} /> : null}
    </div>
  );
}
