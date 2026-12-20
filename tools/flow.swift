// Interpolação de quadros por fluxo óptico no Mac (Apple Vision VNGenerateOpticalFlowRequest).
// Lê quadros BGRA brutos (w × h × 4) da entrada padrão, gera o quadro intermediário exato (t = 0,5)
// entre cada par consecutivo com fluxo bidirecional e proteção contra cortes secos, e grava 2x quadros na saída padrão.
// Progresso sai em stderr no formato "p 0.42".
import Foundation
import Darwin
import Vision
import CoreVideo

let args = Array(CommandLine.arguments.dropFirst())
guard args.count >= 2, let W = Int(args[0]), let H = Int(args[1]), W >= 2, H >= 2, W <= 4096, H <= 4096 else {
  fputs("uso: flow largura altura [totalQuadros]\n", stderr)
  exit(2)
}
let totalIn = args.count >= 3 ? max(1, Int(args[2]) ?? 1) : 1
let frameBytes = W * H * 4

func die(_ s: String) -> Never { fputs(s + "\n", stderr); fflush(stderr); exit(1) }

func readFrame(_ buf: inout [UInt8]) -> Bool {
  var got = 0
  return buf.withUnsafeMutableBytes { raw in
    let p = raw.baseAddress!
    while got < frameBytes {
      let r = read(STDIN_FILENO, p.advanced(by: got), frameBytes - got)
      if r == 0 { return false }
      if r < 0 { if errno == EINTR { continue }; die("read failed") }
      got += r
    }
    return true
  }
}

func writeFrame(_ buf: [UInt8]) {
  var off = 0
  buf.withUnsafeBytes { raw in
    let p = raw.baseAddress!
    while off < frameBytes {
      let r = write(STDOUT_FILENO, p.advanced(by: off), frameBytes - off)
      if r < 0 { if errno == EINTR { continue }; die("write failed") }
      if r == 0 { die("write closed") }
      off += r
    }
  }
}

func makeBGRA(_ buf: [UInt8]) -> CVPixelBuffer {
  var pb: CVPixelBuffer?
  let attrs = [
    kCVPixelBufferCGImageCompatibilityKey: true,
    kCVPixelBufferCGBitmapContextCompatibilityKey: true,
    kCVPixelBufferMetalCompatibilityKey: true,
    kCVPixelBufferIOSurfacePropertiesKey: [:],
  ] as CFDictionary
  guard CVPixelBufferCreate(kCFAllocatorDefault, W, H, kCVPixelFormatType_32BGRA, attrs, &pb) == kCVReturnSuccess, let pb else {
    die("pixel buffer failed")
  }
  CVPixelBufferLockBaseAddress(pb, [])
  let dst = CVPixelBufferGetBaseAddress(pb)!
  let row = CVPixelBufferGetBytesPerRow(pb)
  buf.withUnsafeBytes { raw in
    let src = raw.baseAddress!
    for y in 0..<H { memcpy(dst.advanced(by: y * row), src.advanced(by: y * W * 4), W * 4) }
  }
  CVPixelBufferUnlockBaseAddress(pb, [])
  return pb
}

/** diferença média rápida (amostrada a cada 8 pixels) para detectar cortes secos ou cenas paradas */
func meanDiff(_ a: [UInt8], _ b: [UInt8]) -> Float {
  var sum: Int = 0, n = 0
  a.withUnsafeBufferPointer { ap in
    b.withUnsafeBufferPointer { bp in
      var y = 0
      while y < H {
        var x = 0
        let row = y * W * 4
        while x < W {
          let i = row + x * 4
          sum += abs(Int(ap[i]) - Int(bp[i])) + abs(Int(ap[i + 1]) - Int(bp[i + 1])) + abs(Int(ap[i + 2]) - Int(bp[i + 2]))
          n += 3
          x += 8
        }
        y += 8
      }
    }
  }
  return n > 0 ? Float(sum) / Float(n) : 0
}

struct FlowField {
  let w: Int
  let h: Int
  let data: [Float] // pares (dx, dy) em pixels na escala da imagem original W × H
}

let accuracy: VNGenerateOpticalFlowRequest.ComputationAccuracy = (W * H > 2_100_000) ? .medium : .high

func computeFlow(from src: CVPixelBuffer, to dst: CVPixelBuffer) -> FlowField? {
  let req = VNGenerateOpticalFlowRequest(targetedCVPixelBuffer: dst, options: [:])
  req.revision = VNGenerateOpticalFlowRequestRevision1
  req.computationAccuracy = accuracy
  req.outputPixelFormat = kCVPixelFormatType_TwoComponent32Float
  do {
    try VNImageRequestHandler(cvPixelBuffer: src, orientation: .up, options: [:]).perform([req])
  } catch {
    fputs("vision error: \(error)\n", stderr)
    return nil
  }
  guard let obs = req.results?.first as? VNPixelBufferObservation else { return nil }
  let pb = obs.pixelBuffer
  CVPixelBufferLockBaseAddress(pb, .readOnly)
  defer { CVPixelBufferUnlockBaseAddress(pb, .readOnly) }
  let fw = CVPixelBufferGetWidth(pb), fh = CVPixelBufferGetHeight(pb)
  let rowBytes = CVPixelBufferGetBytesPerRow(pb)
  let base = CVPixelBufferGetBaseAddress(pb)!
  let sx = Float(W) / Float(max(1, fw)), sy = Float(H) / Float(max(1, fh))
  var out = [Float](repeating: 0, count: fw * fh * 2)
  out.withUnsafeMutableBufferPointer { dstBuf in
    for y in 0..<fh {
      let rowPtr = base.advanced(by: y * rowBytes).assumingMemoryBound(to: Float.self)
      let o = y * fw * 2
      for x in 0..<fw {
        dstBuf[o + x * 2] = rowPtr[x * 2] * sx
        dstBuf[o + x * 2 + 1] = rowPtr[x * 2 + 1] * sy
      }
    }
  }
  return FlowField(w: fw, h: fh, data: out)
}

@inline(__always)
func sampleBGRA(_ p: UnsafeBufferPointer<UInt8>, _ fx: Float, _ fy: Float) -> (Float, Float, Float, Float) {
  let cx = min(max(fx, 0), Float(W - 1))
  let cy = min(max(fy, 0), Float(H - 1))
  let x0 = Int(cx), y0 = Int(cy)
  let x1 = min(x0 + 1, W - 1), y1 = min(y0 + 1, H - 1)
  let tx = cx - Float(x0), ty = cy - Float(y0)
  let ix = 1 - tx, iy = 1 - ty
  let w00 = ix * iy, w10 = tx * iy, w01 = ix * ty, w11 = tx * ty
  let i00 = (y0 * W + x0) * 4, i10 = (y0 * W + x1) * 4, i01 = (y1 * W + x0) * 4, i11 = (y1 * W + x1) * 4
  let c0 = Float(p[i00]) * w00 + Float(p[i10]) * w10 + Float(p[i01]) * w01 + Float(p[i11]) * w11
  let c1 = Float(p[i00 + 1]) * w00 + Float(p[i10 + 1]) * w10 + Float(p[i01 + 1]) * w01 + Float(p[i11 + 1]) * w11
  let c2 = Float(p[i00 + 2]) * w00 + Float(p[i10 + 2]) * w10 + Float(p[i01 + 2]) * w01 + Float(p[i11 + 2]) * w11
  let c3 = Float(p[i00 + 3]) * w00 + Float(p[i10 + 3]) * w10 + Float(p[i01 + 3]) * w01 + Float(p[i11 + 3]) * w11
  return (c0, c1, c2, c3)
}

/** projeta os vetores A→B e B→A para o instante intermediário t = 0,5 (splat direto com prioridade para movimento em primeiro plano) */
func buildMidFlow(_ fab: FlowField, _ fba: FlowField) -> ([Float], [Float]) {
  let fw = fab.w, fh = fab.h, n = fw * fh
  var mx = [Float](repeating: 0, count: n), my = [Float](repeating: 0, count: n)
  var mag = [Float](repeating: -1, count: n)
  let fxScale = Float(fw) / Float(W), fyScale = Float(fh) / Float(H)
  fab.data.withUnsafeBufferPointer { abp in
    fba.data.withUnsafeBufferPointer { bap in
      for y in 0..<fh {
        let row = y * fw
        for x in 0..<fw {
          let i = (row + x) * 2
          let abx = abp[i], aby = abp[i + 1]
          let mAB = abx * abx + aby * aby
          let txA = Int((Float(x) + 0.5 * abx * fxScale).rounded())
          let tyA = Int((Float(y) + 0.5 * aby * fyScale).rounded())
          if txA >= 0 && txA < fw && tyA >= 0 && tyA < fh {
            let ti = tyA * fw + txA
            if mAB > mag[ti] { mag[ti] = mAB; mx[ti] = abx; my[ti] = aby }
          }
          let bax = bap[i], bay = bap[i + 1]
          let mBA = bax * bax + bay * bay
          let txB = Int((Float(x) + 0.5 * bax * fxScale).rounded())
          let tyB = Int((Float(y) + 0.5 * bay * fyScale).rounded())
          if txB >= 0 && txB < fw && tyB >= 0 && tyB < fh {
            let ti = tyB * fw + txB
            if mBA > mag[ti] { mag[ti] = mBA; mx[ti] = -bax; my[ti] = -bay }
          }
        }
      }
      // preenche eventuais buracos (áreas recém-reveladas atrás de um objeto) com a média simétrica local
      for i in 0..<n where mag[i] < 0 {
        let j = i * 2
        mx[i] = 0.5 * (abp[j] - bap[j])
        my[i] = 0.5 * (abp[j + 1] - bap[j + 1])
      }
    }
  }
  return (mx, my)
}

/** sintetiza o quadro intermediário em t = 0,5 combinando o fluxo A→B e o fluxo B→A em paralelo */
func synthesizeMid(_ a: [UInt8], _ b: [UInt8], _ fab: FlowField, _ fba: FlowField, into out: inout [UInt8]) {
  let fw = fab.w, fh = fab.h
  let (mx, my) = buildMidFlow(fab, fba)
  let mapX = Float(fw) / Float(W), mapY = Float(fh) / Float(H)
  a.withUnsafeBufferPointer { ap in
    b.withUnsafeBufferPointer { bp in
      mx.withUnsafeBufferPointer { mxp in
        my.withUnsafeBufferPointer { myp in
          out.withUnsafeMutableBufferPointer { op in
            DispatchQueue.concurrentPerform(iterations: H) { y in
              let fy = min(fh - 1, Int(Float(y) * mapY))
              let fRow = fy * fw
              let oRow = y * W * 4
              for x in 0..<W {
                let fx = min(fw - 1, Int(Float(x) * mapX))
                let fi = fRow + fx
                let vx = mxp[fi], vy = myp[fi]
                let ax = Float(x) - 0.5 * vx, ay = Float(y) - 0.5 * vy
                let bx = Float(x) + 0.5 * vx, by = Float(y) + 0.5 * vy
                let ca = sampleBGRA(ap, ax, ay)
                let cb = sampleBGRA(bp, bx, by)
                let oi = oRow + x * 4
                op[oi] = UInt8(min(255, max(0, Int((ca.0 + cb.0) * 0.5 + 0.5))))
                op[oi + 1] = UInt8(min(255, max(0, Int((ca.1 + cb.1) * 0.5 + 0.5))))
                op[oi + 2] = UInt8(min(255, max(0, Int((ca.2 + cb.2) * 0.5 + 0.5))))
                op[oi + 3] = UInt8(min(255, max(0, Int((ca.3 + cb.3) * 0.5 + 0.5))))
              }
            }
          }
        }
      }
    }
  }
}

var cur = [UInt8](repeating: 0, count: frameBytes)
var nxt = [UInt8](repeating: 0, count: frameBytes)
var mid = [UInt8](repeating: 0, count: frameBytes)

guard readFrame(&cur) else { exit(0) }
var curPB = makeBGRA(cur)
var idx = 0

while readFrame(&nxt) {
  writeFrame(cur)
  let nxtPB = makeBGRA(nxt)
  let diff = meanDiff(cur, nxt)
  if diff < 0.8 || diff > 52 {
    // cena parada ou corte seco: repete o quadro sem distorcer
    writeFrame(cur)
  } else if let fab = computeFlow(from: curPB, to: nxtPB), let fba = computeFlow(from: nxtPB, to: curPB) {
    synthesizeMid(cur, nxt, fab, fba, into: &mid)
    writeFrame(mid)
  } else {
    writeFrame(cur)
  }
  swap(&cur, &nxt)
  curPB = nxtPB
  idx += 1
  if idx % 2 == 0 || idx >= totalIn - 1 {
    let frac = min(0.99, Double(idx) / Double(max(1, totalIn - 1)))
    fputs(String(format: "p %.3f\n", frac), stderr)
    fflush(stderr)
  }
}

// último quadro (duplicado para manter exatamente 2 × N quadros e a mesma duração exata)
writeFrame(cur)
writeFrame(cur)
fputs("p 1.000\n", stderr)
fflush(stderr)
