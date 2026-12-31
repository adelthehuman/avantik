// Abertura de sessões ONNX: tenta aceleração de GPU (DirectML no Windows, CUDA no Linux quando disponível, WebGPU no Mac) e cai para CPU se falhar.
// Se uma placa falhar durante a inferência, grava a marcação ao lado do modelo para não tentar de novo.
// AVANTIK_EP=cpu pula a placa: é como voice.ts refaz o trabalho quando o driver derruba o processo inteiro, o que nenhum catch daqui pega.
import fs from 'node:fs';
import path from 'node:path';
import * as ort from 'onnxruntime-node';

export interface OpenedSession {
  session: ort.InferenceSession;
  ep: 'dml' | 'cuda' | 'webgpu' | 'cpu';
  mark: string;
}

/** Sessão só na CPU. Sem estas duas opções o ONNX pede a memória de trabalho em blocos de mais de 2 GB nos modelos grandes,
 *  e o alocador do Electron derruba o processo (SIGTRAP), no Linux e no Mac. O resultado e a velocidade são os mesmos */
export const cpuSession = (model: string) => ort.InferenceSession.create(model, { executionProviders: ['cpu'], logSeverityLevel: 3, enableCpuMemArena: false, enableMemPattern: false });

export async function openSession(model: string, tag: string, onGpu?: () => void): Promise<OpenedSession> {
  const mark = path.join(path.dirname(model), tag + '-ep.txt');
  let saved = '';
  try { saved = fs.readFileSync(mark, 'utf8').trim() } catch { /* primeira execução */ }
  const gpuEp: 'dml' | 'cuda' | 'webgpu' | null = process.platform === 'win32'
    ? 'dml'
    : process.platform === 'darwin' ? 'webgpu'
    : process.platform === 'linux' && fs.existsSync('/dev/nvidia0')
      ? 'cuda'
      : null;
  if (gpuEp && saved !== 'cpu' && process.env.AVANTIK_EP !== 'cpu') {
    onGpu?.();
    try {
      const session = await ort.InferenceSession.create(model, { executionProviders: [gpuEp, 'cpu'], logSeverityLevel: 3, enableCpuMemArena: false, enableMemPattern: false });
      return { session, ep: gpuEp, mark };
    } catch {
      try { fs.writeFileSync(mark, 'cpu') } catch { /* sem permissão para gravar marcação */ }
    }
  }
  const session = await cpuSession(model);
  return { session, ep: 'cpu', mark };
}

export function rememberCpu(mark: string) {
  try { fs.writeFileSync(mark, 'cpu') } catch { /* sem permissão para gravar marcação */ }
}
