// Rastreamento no Mac, pelo Vision. Uso: track faces|object <largura> <altura> [x y w h]
// Lê quadros BGRA já em pé, um atrás do outro, e escreve uma linha JSON por quadro: [[x, y, w, h, confiança, giro], …]
// giro: para que lado o rosto está virado, em radianos (só em faces). As caixas vão de 0 a 1, com a origem no canto de cima à esquerda. faces: todos os rostos do quadro.
// object: a caixa do objeto, que no primeiro quadro está em x y w h; lista vazia depois que ele se perde.
import Foundation
import Darwin
import Vision
import CoreVideo

func die(_ s: String) -> Never { fputs(s + "\n", stderr); exit(1) }
let args = Array(CommandLine.arguments.dropFirst())
guard args.count >= 3, let w = Int(args[1]), let h = Int(args[2]), w >= 2, h >= 2, w <= 4096, h <= 4096 else { die("bad arguments") }
let faces = args[0] == "faces"
let seed = args.dropFirst(3).compactMap { Double($0) }
if !faces && (args[0] != "object" || seed.count != 4) { die("bad arguments") }

let size = w * h * 4
var buf = [UInt8](repeating: 0, count: size)
/// false: a entrada acabou entre dois quadros
func next() -> Bool {
  var got = 0
  while got < size {
    let r = buf.withUnsafeMutableBytes { read(STDIN_FILENO, $0.baseAddress!.advanced(by: got), size - got) }
    if r == 0 { if got == 0 { return false }; die("truncated frame") }
    if r < 0 { if errno == EINTR { continue }; die("read failed") }
    got += r
  }
  return true
}
/// um buffer novo por quadro: o rastreador ainda pode olhar para o anterior
func frame() -> CVPixelBuffer {
  var pb: CVPixelBuffer?
  let attrs = [kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary] as CFDictionary
  guard CVPixelBufferCreate(kCFAllocatorDefault, w, h, kCVPixelFormatType_32BGRA, attrs, &pb) == kCVReturnSuccess, let pb else { die("no memory") }
  CVPixelBufferLockBaseAddress(pb, []); defer { CVPixelBufferUnlockBaseAddress(pb, []) }
  let base = CVPixelBufferGetBaseAddress(pb)!, row = CVPixelBufferGetBytesPerRow(pb)
  buf.withUnsafeBytes { s in for y in 0..<h { memcpy(base.advanced(by: y * row), s.baseAddress!.advanced(by: y * w * 4), w * 4) } }
  return pb
}
/// o Vision conta de baixo para cima
func line(_ L: [VNDetectedObjectObservation]) {
  let s = L.map { o -> String in
    let b = o.boundingBox
    return String(format: "[%.6f,%.6f,%.6f,%.6f,%.3f,%.3f]", locale: Locale(identifier: "en_US_POSIX"), b.minX, 1 - b.maxY, b.width, b.height, o.confidence, (o as? VNFaceObservation)?.yaw?.doubleValue ?? 0)
  }
  print("[" + s.joined(separator: ",") + "]"); fflush(stdout)
}

if faces {
  while next() {
    autoreleasepool {
      let req = VNDetectFaceRectanglesRequest()
      do { try VNImageRequestHandler(cvPixelBuffer: frame(), orientation: .up, options: [:]).perform([req]) } catch { die("vision \(error)") }
      line(req.results ?? [])
    }
  }
} else {
  let seq = VNSequenceRequestHandler()
  let req = VNTrackObjectRequest(detectedObjectObservation: VNDetectedObjectObservation(boundingBox: CGRect(x: seed[0], y: 1 - seed[1] - seed[3], width: seed[2], height: seed[3])))
  req.trackingLevel = .accurate
  var lost = false
  while next() {
    autoreleasepool {
      if lost { line([]); return }
      do { try seq.perform([req], on: frame(), orientation: .up) } catch { lost = true; line([]); return } // o Vision lança quando não acha mais o objeto
      guard let o = req.results?.first as? VNDetectedObjectObservation, o.confidence >= 0.3 else { lost = true; line([]); return }
      req.inputObservation = o; line([o])
    }
  }
}
