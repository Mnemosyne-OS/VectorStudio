import { MnemoCartridgeSDK } from '@mnemosyne_os/cartridge-sdk';

// Must match "name" in mnemo-plugin.json: the host keys permissions on it.
const APP_ID = '@mnemosyne-plugins/mnemo-svg';
const HOST_TIMEOUT_MS = 15_000;
const VECTORIZE_SILENCE_MS = 5 * 60_000;

export interface SvgStatus {
  canRunGpu: boolean;
  canRun: boolean;
  mode: 'cuda' | 'cuda-4bit' | 'cpu' | 'blocked';
  reason: 'NO_GPU' | 'VRAM_TOO_SMALL' | 'NO_BF16' | null;
  gpuName: string | null;
  vramMb: number | null;
  minVramMb: number;
  allowCpuOffload: boolean;
  installed: boolean;
  weightsReady: boolean;
  ready: boolean;
  warm: boolean;
  busy: boolean;
  ramMb?: number | null;
  vramUsedMb?: number | null;
  installing: boolean;
  installMode: 'cuda' | 'cuda-4bit' | 'cpu' | null;
}

export interface SvgProgress {
  tokens: number;
  stage?: string;
  tokPerSec?: number;
  elapsedMs?: number;
  ramMb?: number;
  vramMb?: number;
  device?: 'cuda' | 'cuda-4bit' | 'cpu';
  partialSvg?: string;
  partialText?: string;
  shapes?: number;
}

export interface SvgResult {
  requestId: string;
  svg: string;
  tokens: number;
  elapsedMs: number;
  device: 'cuda' | 'cuda-4bit' | 'cpu';
}

const sdk = new MnemoCartridgeSDK(APP_ID);

export async function fetchSvgStatus(): Promise<SvgStatus> {
  return sdk.invoke<SvgStatus>('unlimitedSvg.status', {}, HOST_TIMEOUT_MS);
}

export async function unloadSvgEngine(): Promise<SvgStatus> {
  return sdk.invoke<SvgStatus>('unlimitedSvg.unload', {}, HOST_TIMEOUT_MS);
}

export async function openImageSettings(): Promise<void> {
  await sdk.invoke('settings.open', { page: 'theia', tab: 'tools', section: 'unlimitedSvg' }, HOST_TIMEOUT_MS);
}

export async function streamVectorize(
  imageDataUrl: string,
  onProgress: (progress: SvgProgress) => void,
  signal: AbortSignal,
  maxTokens?: number,
): Promise<SvgResult> {
  const res = await sdk.stream<SvgResult>(
    'unlimitedSvg.vectorize',
    { imageDataUrl, ...(typeof maxTokens === 'number' ? { maxTokens } : {}) },
    {
      signal,
      timeoutMs: VECTORIZE_SILENCE_MS,
      onChunk: (chunk: string) => {
        try {
          const parsed = JSON.parse(chunk) as Partial<SvgProgress>;
          onProgress({
            tokens: typeof parsed.tokens === 'number' ? parsed.tokens : 0,
            stage: typeof parsed.stage === 'string' ? parsed.stage : undefined,
            tokPerSec: typeof parsed.tokPerSec === 'number' ? parsed.tokPerSec : undefined,
            elapsedMs: typeof parsed.elapsedMs === 'number' ? parsed.elapsedMs : undefined,
            ramMb: typeof parsed.ramMb === 'number' ? parsed.ramMb : undefined,
            vramMb: typeof parsed.vramMb === 'number' ? parsed.vramMb : undefined,
            device: parsed.device === 'cpu'
              ? 'cpu'
              : parsed.device === 'cuda-4bit'
                ? 'cuda-4bit'
                : parsed.device === 'cuda'
                  ? 'cuda'
                  : undefined,
            partialSvg: typeof parsed.partialSvg === 'string' ? parsed.partialSvg : undefined,
            partialText: typeof parsed.partialText === 'string' ? parsed.partialText : undefined,
            shapes: typeof parsed.shapes === 'number' ? parsed.shapes : undefined,
          });
        } catch {
          // Ignore malformed progress chunks.
        }
      },
    },
  );
  if (!res.data) throw new Error('SVG_EMPTY_RESULT');
  return res.data;
}
