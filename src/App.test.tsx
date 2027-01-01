import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import App from './App';

const mockFetchStatus = vi.fn();
const mockOpenSettings = vi.fn();
const mockStreamVectorize = vi.fn();
const mockUnloadEngine = vi.fn();

vi.mock('./host', () => ({
  fetchSvgStatus: () => mockFetchStatus(),
  openImageSettings: () => mockOpenSettings(),
  streamVectorize: (...args: unknown[]) => mockStreamVectorize(...args),
  unloadSvgEngine: () => mockUnloadEngine(),
}));

const blockedStatus = {
  canRunGpu: false,
  canRun: false,
  mode: 'blocked' as const,
  reason: 'VRAM_TOO_SMALL' as const,
  gpuName: 'NVIDIA GeForce RTX 4050 Laptop GPU',
  vramMb: 6141,
  minVramMb: 12000,
  allowCpuOffload: false,
  installed: false,
  weightsReady: false,
  ready: false,
  warm: false,
  busy: false,
  installing: false,
  installMode: null,
};

const readyStatus = {
  ...blockedStatus,
  canRunGpu: true,
  canRun: true,
  mode: 'cuda' as const,
  reason: null,
  vramMb: 12288,
  installed: true,
  weightsReady: true,
  ready: true,
  installMode: 'cuda' as const,
};

describe('Vector Studio (mnemo-svg) App', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows blocked status and opens Settings > Images > Tools on click', async () => {
    mockFetchStatus.mockResolvedValue(blockedStatus);
    render(<App />);
    expect(await screen.findByText(/12 GB VRAM|12 Go VRAM|12 GB VRAM/i)).toBeInTheDocument();
    const installBtn = screen.getByRole('button', { name: /Install in Settings|Installer dans Réglages|Instalar en Ajustes/i });
    fireEvent.click(installBtn);
    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('shows GPU Ready badge when model is installed and keeps Vectorize disabled until an image is loaded', async () => {
    mockFetchStatus.mockResolvedValue(readyStatus);
    render(<App />);
    expect(await screen.findByText(/GPU Ready|GPU prêt|GPU lista/i)).toBeInTheDocument();
    const vectorizeBtn = screen.getByRole('button', { name: /vectorize|vectoriser|vectorizar/i });
    expect(vectorizeBtn).toBeDisabled();
  });

  it('renders a retry button if status fetch fails', async () => {
    mockFetchStatus.mockRejectedValueOnce(new Error('BRIDGE_DOWN'));
    render(<App />);
    const retryBtn = await screen.findByRole('button', { name: /retry|réessayer|reintentar/i });
    expect(retryBtn).toBeInTheDocument();

    mockFetchStatus.mockResolvedValueOnce(readyStatus);
    fireEvent.click(retryBtn);
    await waitFor(() => {
      expect(screen.getByText(/GPU Ready|GPU prêt|GPU lista/i)).toBeInTheDocument();
    });
  });

  it('shows free memory button when model is warm and unloads on click', async () => {
    const warmStatus = { ...readyStatus, warm: true, ramMb: 7168 };
    mockFetchStatus.mockResolvedValue(warmStatus);
    mockUnloadEngine.mockResolvedValue({ ...readyStatus, warm: false, ramMb: null });

    render(<App />);
    const freeBtn = await screen.findByRole('button', { name: /Free memory|Libérer mémoire|Liberar memoria/i });
    expect(freeBtn.textContent).toMatch(/7[.,]0\s*(GB|Go)/i);

    fireEvent.click(freeBtn);
    await waitFor(() => {
      expect(mockUnloadEngine).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Memory freed|Mémoire libérée|Memoria liberada/i)).toBeInTheDocument();
    });
  });
});
