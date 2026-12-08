'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, Copy, ExternalLink, QrCode, X } from 'lucide-react';

interface UpiQrModalProps {
  open: boolean;
  tripName: string;
  payerName: string;
  recipientName: string;
  recipientUpiId?: string | null;
  amountMajor: number;
  amountFormatted: string;
  currency: string;
  onMarkCompleted: () => void;
  busy?: boolean;
  onClose: () => void;
}

export default function UpiQrModal({
  open,
  tripName,
  payerName,
  recipientName,
  recipientUpiId,
  amountMajor,
  amountFormatted,
  currency,
  onMarkCompleted,
  busy = false,
  onClose,
}: UpiQrModalProps) {
  const [upiInput, setUpiInput] = useState(recipientUpiId ?? '');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    setUpiInput(recipientUpiId ?? '');
  }, [recipientUpiId, open]);

  const cleanUpi = upiInput.trim();
  const upiValid = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/.test(cleanUpi);
  const upiUri = upiValid
    ? `upi://pay?pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(recipientName)}&am=${amountMajor.toFixed(2)}&cu=${encodeURIComponent(currency || 'INR')}&tn=${encodeURIComponent(`TripSplit: ${tripName} (${payerName})`)}`
    : '';

  useEffect(() => {
    if (!open || !upiUri) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(upiUri, {
      width: 240,
      margin: 2,
      color: { dark: '#292638', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, upiUri]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div
        className="modal-card stack"
        style={{ maxWidth: 440, gap: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="between">
          <div className="row" style={{ gap: 8 }}>
            <QrCode size={18} color="var(--primary)" />
            <h3 style={{ margin: 0 }}>Pay via UPI / QR</h3>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="card-subtle">
          <div className="muted" style={{ fontSize: '0.8rem' }}>
            {payerName} → <strong>{recipientName}</strong>
          </div>
          <div className="mono" style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: 2 }}>
            {amountFormatted}
          </div>
        </div>

        <div className="field">
          <label htmlFor="upi-modal-input">Recipient UPI ID</label>
          <input
            id="upi-modal-input"
            className="input"
            placeholder="e.g. aman@okicici or 98xxxxxx@upi"
            value={upiInput}
            onChange={(e) => setUpiInput(e.target.value)}
          />
          {!upiValid && (
            <span className="soft" style={{ fontSize: '0.75rem' }}>
              Enter {recipientName}&apos;s UPI ID (or save it in Settings) to generate an instant QR &amp; app pay link.
            </span>
          )}
        </div>

        {upiValid && qrDataUrl && (
          <div
            className="stack"
            style={{
              alignItems: 'center',
              padding: 14,
              borderRadius: 14,
              border: '1px solid var(--border)',
              background: '#ffffff',
            }}
          >
            <img
              src={qrDataUrl}
              alt={`UPI QR to pay ${recipientName} ${amountFormatted}`}
              style={{ width: 210, height: 210, display: 'block' }}
            />
            <span style={{ fontSize: '0.76rem', color: '#594477', fontWeight: 700 }}>
              Scan with GPay · PhonePe · Paytm · BHIM
            </span>
          </div>
        )}

        <div className="row" style={{ gap: 8, justifyContent: 'space-between', flexWrap: 'wrap' }}>
          {upiUri && (
            <div className="row" style={{ gap: 6 }}>
              <a
                href={upiUri}
                className="btn btn-sm"
                style={{ textDecoration: 'none' }}
              >
                <ExternalLink size={13} /> Open UPI App
              </a>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  navigator.clipboard?.writeText(cleanUpi).catch(() => {});
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 1800);
                }}
              >
                <Copy size={13} /> {copiedLink ? 'Copied ID' : 'Copy UPI ID'}
              </button>
            </div>
          )}

          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() => {
              onMarkCompleted();
              onClose();
            }}
          >
            <CheckCircle2 size={14} /> I Paid — Mark Completed
          </button>
        </div>
      </div>
    </div>
  );
}
