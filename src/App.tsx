import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchSvgStatus,
  openImageSettings,
  streamVectorize,
  unloadSvgEngine,
  type SvgProgress,
  type SvgResult,
  type SvgStatus,
} from './host';
import { detectLang, t, type Lang, type StringKey } from './i18n/strings';
import { extrudeSvgToGlb } from './lib/svgToGlb';

interface LoadedImage {
  name: string;
  dataUrl: string;
  width: number;
  height: number;
}

const TOKEN_PRESETS = [
  { label: '2k', value: 2048 },
  { label: '6k', value: 6144 },
  { label: '16k', value: 16384 },
  { label: '30k', value: 30000 },
] as const;

const MAX_TOKENS_STORAGE_KEY = 'mnemo-svg:maxTokens';

function readStoredMaxTokens(): number {
  try {
    const raw = Number(localStorage.getItem(MAX_TOKENS_STORAGE_KEY));
    if (TOKEN_PRESETS.some((p) => p.value === raw)) return raw;
  } catch {
    // Storage unavailable in sandboxed/headless environments.
  }
  return 6144;
}

const STAGE_LABEL_KEY: Record<string, StringKey> = {
  starting: 'stageStarting',
  loading_tokenizer: 'stageLoadingTokenizer',
  loading_weights: 'stageLoadingWeights',
  quantizing_4bit: 'stageQuantizing4Bit',
  moving_to_device: 'stageMovingDevice',
  model_ready: 'stageModelReady',
  preparing: 'stagePreparing',
  encoding: 'stageEncoding',
  prefill: 'stagePrefill',
  generating: 'stageGenerating',
  validating: 'stageValidating',
};

/** Maps raw backend stage names to the 4 user-facing pipeline steps (0..3). */
function pipelineStepIndex(stage: string | null): number {
  switch (stage) {
    case 'starting':
      return 0;
    case 'loading_tokenizer':
    case 'loading_weights':
    case 'quantizing_4bit':
    case 'moving_to_device':
    case 'model_ready':
      return 1;
    case 'preparing':
    case 'encoding':
    case 'prefill':
      return 2;
    case 'generating':
    case 'validating':
      return 3;
    default:
      return 0;
  }
}

function formatMemMb(mb: number | null | undefined, lang: Lang): string | null {
  if (typeof mb !== 'number' || !Number.isFinite(mb) || mb <= 0) return null;
  if (mb >= 1024) {
    const gb = (mb / 1024).toFixed(1);
    return lang === 'fr' ? `${gb.replace('.', ',')} Go` : `${gb} GB`;
  }
  return lang === 'fr' ? `${Math.round(mb)} Mo` : `${Math.round(mb)} MB`;
}

function formatElapsed(sec: number): string {
  if (sec < 60) return `${sec.toFixed(0)} s`;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function PreviewIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="2.5" width="12" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="6" cy="6.5" r="1.2" fill="currentColor" />
      <path d="M3.5 11.5L7 8l2.5 2.5L11 9l1.5 2.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CodeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M5.5 4.5L2.5 8l3 3.5M10.5 4.5L13.5 8l-3 3.5M9 3.5L7 12.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CheckerIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.3" />
      <rect x="3" y="3" width="5" height="5" fill="currentColor" opacity="0.45" />
      <rect x="8" y="8" width="5" height="5" fill="currentColor" opacity="0.45" />
    </svg>
  );
}

/**
 * Converts raw SVG markup into a safe data URI for an <img> element so any
 * scripts or event handlers inside model output can never execute in the DOM.
 */
function svgToSafeImgSrc(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export default function App() {
  const lang = detectLang();
  const [status, setStatus] = useState<SvgStatus | null>(null);
  const [statusErr, setStatusErr] = useState<string | null>(null);
  const [image, setImage] = useState<LoadedImage | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [running, setRunning] = useState(false);
  const [tokens, setTokens] = useState(0);
  const [stage, setStage] = useState<string | null>(null);
  const [tokPerSec, setTokPerSec] = useState<number | null>(null);
  const [liveRamMb, setLiveRamMb] = useState<number | null>(null);
  const [liveVramMb, setLiveVramMb] = useState<number | null>(null);
  const [liveSvg, setLiveSvg] = useState<string | null>(null);
  const [liveText, setLiveText] = useState<string | null>(null);
  const [liveShapes, setLiveShapes] = useState<number>(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [unloading, setUnloading] = useState(false);
  const [memoryFreedNotice, setMemoryFreedNotice] = useState(false);
  const [result, setResult] = useState<SvgResult | null>(null);
  const [runErr, setRunErr] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [checker, setChecker] = useState(true);
  const [copied, setCopied] = useState(false);
  const [exportingGlb, setExportingGlb] = useState(false);
  const [maxTokens, setMaxTokens] = useState<number>(readStoredMaxTokens);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const keptPartialRef = useRef(false);
  const startedAtRef = useRef<number | null>(null);
  const freedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const s = await fetchSvgStatus();
      setStatus(s);
      setStatusErr(null);
    } catch (err) {
      setStatusErr(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    return () => {
      abortRef.current?.abort();
      if (freedTimerRef.current) clearTimeout(freedTimerRef.current);
    };
  }, [refreshStatus]);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      if (startedAtRef.current !== null) {
        setElapsedSec((Date.now() - startedAtRef.current) / 1000);
      }
    }, 500);
    return () => clearInterval(id);
  }, [running]);

  const loadFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const probe = new Image();
      probe.onload = () => {
        setImage({ name: file.name, dataUrl, width: probe.naturalWidth, height: probe.naturalHeight });
        setRunErr(null);
      };
      probe.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }, []);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) loadFile(file);
  };

  const handleSelectMaxTokens = (value: number) => {
    setMaxTokens(value);
    try {
      localStorage.setItem(MAX_TOKENS_STORAGE_KEY, String(value));
    } catch {
      // Ignore storage failures.
    }
  };

  const handleVectorize = async () => {
    if (!image || running) return;
    keptPartialRef.current = false;
    setRunErr(null);
    setResult(null);
    setTokens(0);
    setTokPerSec(null);
    setLiveSvg(null);
    setLiveText(null);
    setLiveShapes(0);
    setLiveRamMb(status?.ramMb ?? null);
    setLiveVramMb(status?.vramUsedMb ?? null);
    setStage(status?.warm ? 'preparing' : 'starting');
    setElapsedSec(0);
    setMemoryFreedNotice(false);
    startedAtRef.current = Date.now();
    setRunning(true);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const res = await streamVectorize(
        image.dataUrl,
        (p: SvgProgress) => {
          setTokens(p.tokens);
          if (p.stage) setStage(p.stage);
          if (typeof p.tokPerSec === 'number') setTokPerSec(p.tokPerSec);
          if (typeof p.ramMb === 'number') setLiveRamMb(p.ramMb);
          if (typeof p.vramMb === 'number') setLiveVramMb(p.vramMb);
          if (p.partialSvg) setLiveSvg(p.partialSvg);
          if (p.partialText) setLiveText(p.partialText);
          if (typeof p.shapes === 'number') setLiveShapes(p.shapes);
        },
        ac.signal,
        maxTokens,
      );
      if (!keptPartialRef.current) {
        setResult(res);
        setLiveSvg(null);
        setLiveText(null);
      }
    } catch (err) {
      if (!keptPartialRef.current) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.includes('SVG_CANCELLED')) setRunErr(msg);
      }
    } finally {
      abortRef.current = null;
      startedAtRef.current = null;
      setRunning(false);
      setStage(null);
      void refreshStatus();
    }
  };

  const handleCancel = () => {
    keptPartialRef.current = false;
    abortRef.current?.abort();
  };

  const handleKeepCurrent = () => {
    if (!liveSvg) return;
    keptPartialRef.current = true;
    const device = status?.installMode === 'cpu'
      ? 'cpu'
      : status?.installMode === 'cuda-4bit'
        ? 'cuda-4bit'
        : 'cuda';
    setResult({
      requestId: 'partial',
      svg: liveSvg,
      tokens,
      elapsedMs: Math.round(elapsedSec * 1000),
      device,
    });
    setLiveSvg(null);
    setLiveText(null);
    abortRef.current?.abort();
  };

  const handleUnload = async () => {
    if (running || unloading) return;
    setUnloading(true);
    setRunErr(null);
    try {
      const next = await unloadSvgEngine();
      setStatus(next);
      setLiveRamMb(null);
      setLiveVramMb(null);
      setMemoryFreedNotice(true);
      if (freedTimerRef.current) clearTimeout(freedTimerRef.current);
      freedTimerRef.current = setTimeout(() => setMemoryFreedNotice(false), 3000);
    } catch (err) {
      setRunErr(err instanceof Error ? err.message : String(err));
    } finally {
      setUnloading(false);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.svg);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in headless/sandbox tests.
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const blob = new Blob([result.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = (image?.name ?? 'vector').replace(/\.[^.]+$/, '');
    a.download = `${base}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportGlb = async () => {
    if (!result || exportingGlb) return;
    setExportingGlb(true);
    setRunErr(null);
    try {
      const { glb } = await extrudeSvgToGlb(result.svg);
      const blob = new Blob([glb], { type: 'model/gltf-binary' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const base = (image?.name ?? 'vector').replace(/\.[^.]+$/, '');
      a.download = `${base}.glb`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setRunErr(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingGlb(false);
    }
  };

  const statusPill = () => {
    if (!status && !statusErr) return <span className="status-pill">{t('loading', undefined, lang)}</span>;
    if (statusErr) {
      return (
        <button className="btn" onClick={() => { void refreshStatus(); }}>
          {t('retry', undefined, lang)}
        </button>
      );
    }
    if (status?.ready) {
      return (
        <span className="status-pill ok">
          {status.installMode === 'cpu'
            ? t('statusReadyCpu', undefined, lang)
            : status.installMode === 'cuda-4bit'
              ? t('statusReadyGpu4Bit', undefined, lang)
              : t('statusReadyGpu', undefined, lang)}
        </span>
      );
    }
    return (
      <button
        type="button"
        className="status-pill warn clickable"
        onClick={() => { void openImageSettings(); }}
      >
        {status?.mode === 'blocked' ? t('statusBlocked', undefined, lang) : t('statusNotInstalled', undefined, lang)} ↗
      </button>
    );
  };

  const stageLabel = stage && STAGE_LABEL_KEY[stage]
    ? t(STAGE_LABEL_KEY[stage], undefined, lang)
    : t('generating', { tokens }, lang);

  const memReadout = (() => {
    const parts: string[] = [];
    const vram = formatMemMb(running ? liveVramMb : status?.vramUsedMb, lang);
    const ram = formatMemMb(running ? liveRamMb : status?.ramMb, lang);
    if (vram) parts.push(`VRAM ${vram}`);
    if (ram) parts.push(`RAM ${ram}`);
    return parts.join(' · ');
  })();

  const activeSvg = result?.svg ?? liveSvg;
  const activeCode = result?.svg ?? liveText ?? liveSvg;
  const isLivePreview = running && Boolean(liveSvg);
  const activeStep = pipelineStepIndex(stage);
  const pipelineSteps: StringKey[] = ['stepEngine', 'stepModel', 'stepEncode', 'stepGenerate'];

  return (
    <div className="view">
      <header className="toolbar">
        <div className="toolbar-title">{t('title', undefined, lang)}</div>
        {memoryFreedNotice && (
          <span className="status-pill ok">{t('memoryFreed', undefined, lang)}</span>
        )}
        {status?.warm && !running && (
          <button
            type="button"
            className="btn"
            disabled={unloading}
            onClick={() => { void handleUnload(); }}
          >
            {unloading
              ? t('freeingMemory', undefined, lang)
              : memReadout
                ? `${t('freeMemory', undefined, lang)} (${memReadout})`
                : t('freeMemory', undefined, lang)}
          </button>
        )}
        {statusPill()}
        <button className="btn" onClick={() => { void openImageSettings(); }}>
          {t('settings', undefined, lang)} ↗
        </button>
      </header>

      <main className="split">
        <section className="pane">
          <div className="pane-head">
            <span>{t('sourcePane', undefined, lang)}</span>
            {image && (
              <button className="btn" onClick={() => fileInputRef.current?.click()} disabled={running}>
                {t('changeImage', undefined, lang)}
              </button>
            )}
          </div>

          <div className="pane-body">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/bmp,image/gif"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) loadFile(file);
                e.target.value = '';
              }}
            />

            {!image ? (
              <div
                className={`dropzone${dragOver ? ' over' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click(); }}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
              >
                <strong>{t('dropHint', undefined, lang)}</strong>
                <span className="meta-line">{t('dropSub', undefined, lang)}</span>
              </div>
            ) : (
              <div className={`preview-frame${checker ? ' checker' : ''}`}>
                <img src={image.dataUrl} alt={image.name} />
              </div>
            )}

            {status && !status.ready && (
              <div className="install-banner">
                <span>{t('needInstall', undefined, lang)}</span>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => { void openImageSettings(); }}
                >
                  {t('openInstallSettings', undefined, lang)}
                </button>
              </div>
            )}
            {runErr && <div className="error-banner">{runErr}</div>}
          </div>

          <div className="pane-foot">
            <div className="token-presets" role="group" aria-label={t('maxTokensLabel', undefined, lang)}>
              <span className="meta-line">{t('maxTokensLabel', undefined, lang)}</span>
              <div className="segmented">
                {TOKEN_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    className={`btn chip-btn${maxTokens === preset.value ? ' chosen' : ''}`}
                    disabled={running}
                    aria-pressed={maxTokens === preset.value}
                    onClick={() => handleSelectMaxTokens(preset.value)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="segmented">
              {running ? (
                <>
                  {liveSvg && (
                    <button type="button" className="btn primary" onClick={handleKeepCurrent}>
                      {t('keepCurrent', undefined, lang)}
                    </button>
                  )}
                  <button type="button" className="btn" onClick={handleCancel}>
                    {t('cancel', undefined, lang)}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn primary"
                  disabled={!image || !status?.ready}
                  onClick={() => { void handleVectorize(); }}
                >
                  {t('vectorize', undefined, lang)}
                </button>
              )}
            </div>
          </div>
        </section>

        <section className="pane">
          <div className="pane-head">
            <span>{t('outputPane', undefined, lang)}</span>
            <div className="segmented">
              <button
                className={`btn icon-btn${checker ? ' chosen' : ''}`}
                title={t('toggleChecker', undefined, lang)}
                aria-label={t('toggleChecker', undefined, lang)}
                onClick={() => setChecker((c) => !c)}
              >
                <CheckerIcon />
              </button>
              <button
                className={`btn icon-btn${viewMode === 'preview' ? ' chosen' : ''}`}
                title={t('viewPreview', undefined, lang)}
                aria-label={t('viewPreview', undefined, lang)}
                onClick={() => setViewMode('preview')}
              >
                <PreviewIcon />
              </button>
              <button
                className={`btn icon-btn${viewMode === 'code' ? ' chosen' : ''}`}
                title={t('viewCode', undefined, lang)}
                aria-label={t('viewCode', undefined, lang)}
                onClick={() => setViewMode('code')}
              >
                <CodeIcon />
              </button>
            </div>
          </div>

          <div className="pane-body">
            {viewMode === 'code' ? (
              activeCode ? (
                <pre className="code-box">{activeCode}</pre>
              ) : running ? (
                <div className="preview-frame">
                  <div className="trace-hud inline" role="status" aria-live="polite">
                    <div className="trace-hud-top">
                      <span className="live-bar-stage">
                        <span className="live-dot" aria-hidden="true" />
                        <span>{stageLabel}</span>
                      </span>
                      <span className="live-bar-stats">
                        <span>{formatElapsed(elapsedSec)}</span>
                        <span>{memReadout || (status?.installMode === 'cpu' ? 'CPU' : 'GPU')}</span>
                      </span>
                    </div>
                    <span className="meta-line">{t('streamingCode', undefined, lang)}</span>
                  </div>
                </div>
              ) : (
                <div className="preview-frame">
                  <span className="meta-line">{t('emptyOutput', undefined, lang)}</span>
                </div>
              )
            ) : running ? (
              <div className={`preview-frame trace-stage${checker ? ' checker' : ''}`}>
                {image && (
                  <img
                    src={image.dataUrl}
                    alt=""
                    aria-hidden="true"
                    className={`trace-ghost${isLivePreview ? ' tracing' : ''}`}
                  />
                )}
                {!isLivePreview && <div className="trace-scan" aria-hidden="true" />}
                {activeSvg && (
                  <img
                    src={svgToSafeImgSrc(activeSvg)}
                    alt="Vectorized SVG"
                    className="trace-live-svg"
                  />
                )}
                {isLivePreview && (
                  <span className="live-badge">
                    <span className="live-dot" aria-hidden="true" />
                    {t('liveBadge', undefined, lang)}
                  </span>
                )}
                <div className="trace-hud" role="status" aria-live="polite">
                  <div className="trace-hud-top">
                    <span className="live-bar-stage">
                      <span className="live-dot" aria-hidden="true" />
                      <span>{stageLabel}</span>
                    </span>
                    <span className="live-bar-stats">
                      {liveShapes > 0 && <span>{t('shapesCount', { count: liveShapes }, lang)}</span>}
                      {tokens > 0 && <span>{t('tokensCount', { tokens }, lang)}</span>}
                      {tokPerSec !== null && tokPerSec > 0 && (
                        <span>{t('tokPerSec', { rate: tokPerSec.toFixed(1) }, lang)}</span>
                      )}
                      <span>{formatElapsed(elapsedSec)}</span>
                      <span>{memReadout || (status?.installMode === 'cpu' ? 'CPU' : 'GPU')}</span>
                    </span>
                  </div>
                  <ol className="trace-steps">
                    {pipelineSteps.map((key, idx) => {
                      const state = idx < activeStep ? 'done' : idx === activeStep ? 'active' : 'pending';
                      return (
                        <li key={key} className={`trace-step ${state}`}>
                          <span className="trace-step-bar" aria-hidden="true" />
                          <span>{t(key, undefined, lang)}</span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </div>
            ) : activeSvg ? (
              <div className={`preview-frame${checker ? ' checker' : ''}`}>
                <img src={svgToSafeImgSrc(activeSvg)} alt="Vectorized SVG" />
              </div>
            ) : (
              <div className="preview-frame">
                <span className="meta-line">{t('emptyOutput', undefined, lang)}</span>
              </div>
            )}
          </div>

          <div className="pane-foot">
            <span className="meta-line">
              {result
                ? t('metaDone', {
                  tokens: result.tokens,
                  sec: (result.elapsedMs / 1000).toFixed(1),
                  device: result.device.toUpperCase(),
                }, lang)
                : ''}
            </span>
            <div className="segmented">
              <button className="btn" disabled={!result} onClick={() => { void handleCopy(); }}>
                {copied ? t('copied', undefined, lang) : t('copySvg', undefined, lang)}
              </button>
              <button className="btn" disabled={!result || exportingGlb} onClick={() => { void handleExportGlb(); }}>
                {exportingGlb ? t('exportingGlb', undefined, lang) : t('exportGlb', undefined, lang)}
              </button>
              <button className="btn primary" disabled={!result} onClick={handleDownload}>
                {t('downloadSvg', undefined, lang)}
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
