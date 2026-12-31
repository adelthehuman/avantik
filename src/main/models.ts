// Modelos ONNX locais: no Windows e no Linux, no lugar das APIs exclusivas do macOS (Vision e AUSoundIsolation); no Mac, a voz isolada que se ouve.
// Baixados uma única vez em %APPDATA%\Avantik\Models com conferência SHA-256; depois rodam 100% offline.
import { app } from 'electron';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';

export interface ModelSpec {
  file: string;
  url: string;
  sha256: string;
}

// RobustVideoMatting (GPL-3.0) — recorte de pessoa
export const MATTE_FAST: ModelSpec = {
  file: 'rvm_mobilenetv3_fp32.onnx',
  url: 'https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_mobilenetv3_fp32.onnx',
  sha256: '88d4531297118f595bf2fd60f6f566aec2e559393802d1f436c380f0cbbd2828',
};
export const MATTE_ACCURATE: ModelSpec = {
  file: 'rvm_resnet50_fp32.onnx',
  url: 'https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_resnet50_fp32.onnx',
  sha256: '25db300fcb6ee27f941a1b52c97856e8d1f13c7f35817f81a612f89af0e8a85c',
};

// HTDemucs FT Vocals (MIT) — isolamento e remoção de voz
export const VOICE_MODEL: ModelSpec = {
  file: 'htdemucs_ft_vocals.onnx',
  url: 'https://huggingface.co/StemSplitio/htdemucs-ft-vocals-onnx/resolve/main/htdemucs_ft_vocals.onnx?download=true',
  sha256: '8c5d5e2da1f27050240bb80236673307ee3b40d4b064066d9350f4d64bfd544d',
};

// Mel-Band RoFormer (pesos de Kimberley Jensen, MIT; ONNX de audiojs, MIT) — voz isolada no Mac. A versão fica presa no endereço
export const VOICE_ROFORMER: ModelSpec = {
  file: 'mel-roformer.fp16.onnx',
  url: 'https://huggingface.co/audiojs/mel-roformer/resolve/c1aba02c00a0bee852d6754fe6ede8164f90a4b3/mel-roformer.fp16.onnx?download=true',
  sha256: 'adcbbb826f12453fbb86652b503242d565a9c81cdef1bca2fe0e54752eba91ef',
};

// OpenCV Zoo YuNet (MIT) — detecção de rostos com 5 pontos para cálculo de giro (yaw)
export const TRACK_FACE_MODEL: ModelSpec = {
  file: 'face_detection_yunet_2023mar.onnx',
  url: 'https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx',
  sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
};

// OpenCV Zoo VitTrack (Apache-2.0) — rastreamento de objeto
export const TRACK_OBJECT_MODEL: ModelSpec = {
  file: 'object_tracking_vittrack_2023sep.onnx',
  url: 'https://github.com/opencv/opencv_zoo/raw/main/models/object_tracking_vittrack/object_tracking_vittrack_2023sep.onnx',
  sha256: '2990f0b7cd44d92afa48cd97db6de7be113fc1d9594fddb74e2725c10478e91d',
};

// RIFE v4.9 (MIT) — interpolação de quadros por fluxo óptico (2×)
export const FLOW_MODEL: ModelSpec = {
  file: 'rife49_ensemble_True_scale_1_sim.onnx',
  url: 'https://huggingface.co/yuvraj108c/rife-onnx/resolve/main/rife49_ensemble_True_scale_1_sim.onnx?download=true',
  sha256: '76e4cef9ab42fa7dd4e8f6e4aba47462051e3faa969e4bca6479784fbab0ac6f',
};

export const modelsDir = () => path.join(app.getPath('userData'), 'Models');
const ensureDir = () => { const d = modelsDir(); fs.mkdirSync(d, { recursive: true }); return d };
export function emptyModels() { fs.rmSync(modelsDir(), { recursive: true, force: true }) }

const activeDownloads = new Map<string, Promise<string>>();

function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256'), s = fs.createReadStream(file);
    s.on('data', d => h.update(d));
    s.on('error', reject);
    s.on('end', () => resolve(h.digest('hex')));
  });
}

function downloadFile(url: string, dest: string, onPct?: (n: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const tmp = dest + '.download';
    let settled = false;
    const fail = (e: unknown) => {
      if (settled) return;
      settled = true;
      fs.rmSync(tmp, { force: true });
      reject(e);
    };
    const get = (u: string, redirects = 0) => {
      if (redirects > 8) return fail(new Error('Too many download redirects'));
      const req = https.get(u, { headers: { 'User-Agent': 'Avantik' } }, res => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode || 0) && res.headers.location) {
          res.resume();
          return get(new URL(res.headers.location, u).href, redirects + 1);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return fail(new Error(`Download returned HTTP ${res.statusCode}`));
        }
        const total = Number(res.headers['content-length']) || 0;
        let got = 0;
        const out = fs.createWriteStream(tmp);
        res.on('data', d => { got += d.length; if (total && onPct) onPct(got / total) });
        res.on('error', fail);
        out.on('error', fail);
        out.on('finish', () => out.close(() => {
          try { fs.renameSync(tmp, dest); settled = true; resolve() } catch (e) { fail(e) }
        }));
        res.pipe(out);
      });
      req.on('error', fail);
    };
    get(url);
  });
}

export function fetchModel(spec: ModelSpec, onPct?: (n: number) => void): Promise<string> {
  const dest = path.join(ensureDir(), spec.file);
  const hit = activeDownloads.get(dest);
  if (hit) return hit;
  const p = (async () => {
    if (fs.existsSync(dest) && await sha256(dest) === spec.sha256) {
      onPct?.(1);
      return dest;
    }
    fs.rmSync(dest, { force: true });
    await downloadFile(spec.url, dest, onPct);
    if (await sha256(dest) !== spec.sha256) {
      fs.rmSync(dest, { force: true });
      throw new Error('model checksum did not match');
    }
    onPct?.(1);
    return dest;
  })().finally(() => activeDownloads.delete(dest));
  activeDownloads.set(dest, p);
  return p;
}
