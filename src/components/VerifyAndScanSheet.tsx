import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  ExternalLink,
  Loader2,
  MapPin,
  SearchCheck,
  X,
} from 'lucide-react';
import type { ClaimVerificationResponse, CrisisRecord } from '../types';

interface VerifyAndScanSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onRegionScanned: (crisis: CrisisRecord) => void;
}

const SAMPLE_CLAIMS = [
  'Red Sea shipping traffic has completely halted all Suez Canal transits this month.',
  'A magnitude 7.5 earthquake triggered a Pacific-wide tsunami warning yesterday.',
  'Global ocean surface temperatures reached a new seasonal record high this year.',
];

const SAMPLE_REGIONS = ['Taiwan Strait', 'Red Sea', 'Sahel', 'Arctic Corridor', 'Philippines'];

export function VerifyAndScanSheet({
  isOpen,
  onClose,
  onRegionScanned,
}: VerifyAndScanSheetProps) {
  const [mode, setMode] = useState<'verify' | 'scan'>('verify');
  const [claimInput, setClaimInput] = useState('');
  const [regionInput, setRegionInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<ClaimVerificationResponse | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = claimInput.trim();
    if (trimmed.length < 6) {
      setError('Enter a headline or claim of at least 6 characters to verify.');
      return;
    }
    setIsLoading(true);
    setError(null);
    setVerifyResult(null);

    try {
      const res = await fetch('/api/intel/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claim: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Claim verification failed.');
      }
      setVerifyResult(data as ClaimVerificationResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify claim right now.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleScanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = regionInput.trim();
    if (trimmed.length < 2) {
      setError('Enter a country, corridor, or region name to scan.');
      return;
    }
    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/intel/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ region: trimmed }),
      });
      const data = await res.json();
      if (!res.ok || !data.crisis) {
        throw new Error(data.error || 'Region scan failed.');
      }
      onRegionScanned(data.crisis as CrisisRecord);
      setRegionInput('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan region right now.');
    } finally {
      setIsLoading(false);
    }
  };

  const verdictStyle = (verdict: ClaimVerificationResponse['verdict']) => {
    switch (verdict) {
      case 'Verified':
        return 'text-emerald-600 dark:text-emerald-400';
      case 'Misleading':
        return 'text-red-600 dark:text-red-400';
      case 'Disputed':
        return 'text-amber-600 dark:text-amber-400';
      case 'Unsubstantiated':
        return 'text-slate-600 dark:text-slate-300';
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-start justify-end bg-slate-950/50 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="h-full w-full sm:w-[490px] bg-white dark:bg-[#111827] border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="On-demand claim verifier and custom region scanner"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              On-Demand Verification & Region Scan
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Live Google Search grounding · Up to 5 on-demand checks per 24h
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 -mr-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close verify and scan panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented Mode Switch */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setMode('verify');
                setError(null);
              }}
              className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'verify'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Claim Verifier
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('scan');
                setError(null);
              }}
              className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'scan'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Custom Region Scanner
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {mode === 'verify' ? (
            <>
              <form onSubmit={handleVerifySubmit} className="space-y-3">
                <label
                  htmlFor="claim-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Paste a viral headline, social claim, or rumor
                </label>
                <textarea
                  id="claim-input"
                  rows={3}
                  value={claimInput}
                  onChange={(e) => setClaimInput(e.target.value)}
                  placeholder="Example: A major subsea cable cut has knocked out internet across East Africa..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
                />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    Checks live primary reporting
                  </span>
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Verifying...
                      </>
                    ) : (
                      <>
                        <SearchCheck className="w-3.5 h-3.5" />
                        Verify Claim
                      </>
                    )}
                  </button>
                </div>
              </form>

              {/* Quick sample claims */}
              {!verifyResult && !isLoading && (
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Quick test claims
                  </p>
                  <div className="space-y-1.5">
                    {SAMPLE_CLAIMS.map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => setClaimInput(sample)}
                        className="w-full text-left text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white py-1.5 px-2.5 rounded-md border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              {/* Verification Result */}
              {verifyResult && (
                <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-baseline justify-between gap-3">
                    <span
                      className={`text-lg font-display font-bold ${verdictStyle(
                        verifyResult.verdict
                      )}`}
                    >
                      {verifyResult.verdict}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {verifyResult.confidenceLabel} · {verifyResult.modelUsed}
                    </span>
                  </div>

                  <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                    {verifyResult.summary}
                  </p>

                  {verifyResult.verifiedFacts.length > 0 && (
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Confirmed Context
                      </h3>
                      <ul className="space-y-1.5">
                        {verifyResult.verifiedFacts.map((fact, idx) => (
                          <li
                            key={`vf-${idx}`}
                            className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                            <span>{fact}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {verifyResult.misleadingAspects.length > 0 && (
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Caveats & Distortions
                      </h3>
                      <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed list-disc pl-4">
                        {verifyResult.misleadingAspects.map((item, idx) => (
                          <li key={`ma-${idx}`}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {verifyResult.sources.length > 0 && (
                    <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                      <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Grounded Sources
                      </h3>
                      <div className="space-y-1.5">
                        {verifyResult.sources.map((src, idx) => (
                          <a
                            key={`${src.url}-${idx}`}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-2 text-xs text-blue-600 dark:text-blue-400 hover:underline py-1"
                          >
                            <span className="truncate">{src.title}</span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <form onSubmit={handleScanSubmit} className="space-y-3">
                <label
                  htmlFor="region-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Country, city, or geopolitical corridor to assess
                </label>
                <input
                  id="region-input"
                  type="text"
                  value={regionInput}
                  onChange={(e) => setRegionInput(e.target.value)}
                  placeholder="e.g., Taiwan Strait, Red Sea, Horn of Africa, Chile..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
                />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    Pins live 0–100 score onto map
                  </span>
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Scanning...
                      </>
                    ) : (
                      <>
                        <Compass className="w-3.5 h-3.5" />
                        Scan & Pin Region
                      </>
                    )}
                  </button>
                </div>
              </form>

              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Suggested corridors & regions
                </p>
                <div className="flex flex-wrap gap-2">
                  {SAMPLE_REGIONS.map((reg) => (
                    <button
                      key={reg}
                      type="button"
                      onClick={() => setRegionInput(reg)}
                      className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <MapPin className="w-3 h-3 text-slate-400" />
                      {reg}
                    </button>
                  ))}
                </div>
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
