// Abertura de sessões ONNX no Windows e no Linux: tenta aceleração de GPU (DirectML no Windows, CUDA no Linux quando disponível) e cai para CPU se falhar.
// Se uma placa falhar durante a inferência, grava a marcação ao lado do modelo para não tentar de novo.
import fs from 'node:fs';
import path from 'node:path';
import * as ort from 'onnxruntime-node';

export interface OpenedSession {
  session: ort.InferenceSession;
  ep: 'dml' | 'cuda' | 'cpu';
  mark: string;
}

export async function openSession(model: string, tag: string): Promise<OpenedSession> {
  const mark = path.join(path.dirname(model), tag + '-ep.txt');
  let saved = '';
  try { saved = fs.readFileSync(mark, 'utf8').trim() } catch { /* primeira execução */ }
  const gpuEp: 'dml' | 'cuda' | null = process.platform === 'win32'
    ? 'dml'
    : process.platform === 'linux' && fs.existsSync('/dev/nvidia0')
      ? 'cuda'
      : null;
  if (gpuEp && saved !== 'cpu') {
    try {
      const session = await ort.InferenceSession.create(model, { executionProviders: [gpuEp, 'cpu'], logSeverityLevel: 3 });
      return { session, ep: gpuEp, mark };
    } catch {
      try { fs.writeFileSync(mark, 'cpu') } catch { /* sem permissão para gravar marcação */ }
    }
  }
  const session = await ort.InferenceSession.create(model, { executionProviders: ['cpu'], logSeverityLevel: 3 });
  return { session, ep: 'cpu', mark };
}

export function rememberCpu(mark: string) {
  try { fs.writeFileSync(mark, 'cpu') } catch { /* sem permissão para gravar marcação */ }
}
