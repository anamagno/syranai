"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Smartphone } from "lucide-react";

// QR code to the BoneEasy app's install page (doctors and distributors). Scanning it with the phone opens the
// page that explains how to add the app to the home screen (iPhone / Android) and turn on notifications.
export const BONEEASY_APP_INSTALL_URL = "https://bone-easy-beb14fdb.base44.app/install";

/** The QR as an image ("qrcode" makes a PNG data URL; it isn't a React component like qrcode.react). */
function QR({ size }: { size: number }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    QRCode.toDataURL(BONEEASY_APP_INSTALL_URL, { errorCorrectionLevel: "M", margin: 0, width: size * 2 })
      .then(setSrc)
      .catch(() => setSrc(""));
  }, [size]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" width={size} height={size} className="flex-shrink-0" /> : <span style={{ width: size, height: size }} className="flex-shrink-0" />;
}

// variant "card": dashboard header (QR + text); "corner": narrow, QR above the text (window corner);
// "compact": order timeline header (small QR + one line)
type AppDownloadQRProps = {
  variant?: "card" | "corner" | "compact";
  className?: string;
  qrSize?: number;
};

export function AppDownloadQR({ variant = "card", className = "", qrSize = 44 }: AppDownloadQRProps) {
  if (variant === "corner") {
    return (
      <a href={BONEEASY_APP_INSTALL_URL} target="_blank" rel="noopener noreferrer"
        className={`flex w-[150px] flex-col items-center gap-2 rounded-xl border bg-white p-3 text-center shadow-sm hover:bg-slate-50 ${className}`}>
        <QR size={96} />
        <span className="flex items-center gap-1 text-sm font-semibold">
          <Smartphone className="h-4 w-4 text-primary" aria-hidden="true" /> BoneEasy app
        </span>
        <span className="text-xs leading-snug text-muted-foreground">Scan with your phone to install</span>
      </a>
    );
  }

  if (variant === "compact") {
    return (
      <a href={BONEEASY_APP_INSTALL_URL} target="_blank" rel="noopener noreferrer" title="Scan with your phone to get the BoneEasy app"
        className={`flex items-center gap-2 rounded-lg border bg-white px-2 py-1.5 text-xs text-muted-foreground hover:bg-slate-50 ${className}`}>
        <QR size={qrSize} />
        <span className="leading-tight">
          <span className="block font-semibold text-foreground">BoneEasy app</span>
          Scan to install
        </span>
      </a>
    );
  }

  return (
    <a href={BONEEASY_APP_INSTALL_URL} target="_blank" rel="noopener noreferrer"
      className={`flex items-center gap-3 rounded-xl border bg-white p-3 shadow-sm hover:bg-slate-50 ${className}`}>
      <QR size={76} />
      <span className="max-w-[170px] text-sm leading-snug">
        <span className="flex items-center gap-1.5 font-semibold">
          <Smartphone className="h-4 w-4 text-primary" aria-hidden="true" /> Get the BoneEasy app
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          Scan with your phone: your orders, 3D designs and validations, with notifications.
        </span>
      </span>
    </a>
  );
}

export default AppDownloadQR;