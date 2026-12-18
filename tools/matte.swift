// Máscara de pessoa no Mac. Lê quadros BGRA já em pé (u32 largura, u32 altura, pixels)
// e escreve a máscara cinza do Vision: u16 largura, u16 altura, depois um quadro atrás do outro.
// 255 é pessoa. Sem pessoa, ou se o Vision não devolver nada, a máscara sai preta.
// O tamanho fica o do primeiro quadro, para o arquivo ter uma grade só.
import Foundation
import Darwin
import Vision
import CoreVideo
import Accelerate

let rest = Array(CommandLine.arguments.dropFirst())
let quality: VNGeneratePersonSegmentationRequest.QualityLevel = {
  switch rest.first {
  case "fast": return .fast
  case "accurate": return .accurate
  default: return .balanced
  }
}()
// largura e altura pedidas: um trecho novo da mesma máscara fica do mesmo tamanho
let askedW = rest.count > 2 ? Int(rest[1]) ?? 0 : 0
let askedH = rest.count > 2 ? Int(rest[2]) ?? 0 : 0

enum Read { case eof, data([UInt8]), short }

func readExact(_ n: Int) -> Read {
  var buf = [UInt8](repeating: 0, count: n), got = 0
  while got < n {
    let r = read(STDIN_FILENO, &buf[got], n - got)
    if r == 0 { return got == 0 ? .eof : .short }
    if r < 0 { if errno == EINTR { continue }; return .short }
    got += r
  }
  return .data(buf)
}

func die(_ s: String) -> Never { fputs(s + "\n", stderr); fflush(stderr); exit(1) }

func writeAll(_ ptr: UnsafeRawPointer, _ n: Int) {
  var off = 0
  while off < n {
    let r = write(STDOUT_FILENO, ptr.advanced(by: off), n - off)
    if r < 0 { if errno == EINTR { continue }; die("write failed") }
    if r == 0 { die("write closed") }
    off += r
  }
}

func writeBytes(_ b: [UInt8]) { if b.isEmpty { return }; b.withUnsafeBytes { if let p = $0.baseAddress { writeAll(p, b.count) } } }

func u16(_ v: Int) -> [UInt8] { let x = UInt16(clamping: v); return [UInt8(x & 0xff), UInt8(x >> 8)] }
func u32(_ b: [UInt8], _ o: Int) -> Int { Int(UInt32(b[o]) | UInt32(b[o + 1]) << 8 | UInt32(b[o + 2]) << 16 | UInt32(b[o + 3]) << 24) }

func makeBGRA(_ b: [UInt8], _ w: Int, _ h: Int) -> CVPixelBuffer? {
  var pb: CVPixelBuffer?
  let attrs = [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary
  guard CVPixelBufferCreate(kCFAllocatorDefault, w, h, kCVPixelFormatType_32BGRA, attrs, &pb) == kCVReturnSuccess, let pb else { return nil }
  CVPixelBufferLockBaseAddress(pb, [])
  guard let base = CVPixelBufferGetBaseAddress(pb) else { CVPixelBufferUnlockBaseAddress(pb, []); return nil }
  let row = CVPixelBufferGetBytesPerRow(pb)
  b.withUnsafeBytes { raw in
    let src = raw.baseAddress!
    for y in 0..<h { memcpy(base.advanced(by: y * row), src.advanced(by: y * w * 4), w * 4) }
  }
  CVPixelBufferUnlockBaseAddress(pb, [])
  return pb
}

func planar(_ pb: CVPixelBuffer) -> (w: Int, h: Int, px: [UInt8]) {
  CVPixelBufferLockBaseAddress(pb, .readOnly)
  defer { CVPixelBufferUnlockBaseAddress(pb, .readOnly) }
  let w = CVPixelBufferGetWidth(pb), h = CVPixelBufferGetHeight(pb), row = CVPixelBufferGetBytesPerRow(pb)
  let base = CVPixelBufferGetBaseAddress(pb)!
  var px = [UInt8](repeating: 0, count: w * h)
  px.withUnsafeMutableBytes { dst in for y in 0..<h { memcpy(dst.baseAddress!.advanced(by: y * w), base.advanced(by: y * row), w) } }
  return (w, h, px)
}

func scale(_ src: [UInt8], _ sw: Int, _ sh: Int, _ dw: Int, _ dh: Int) -> [UInt8] {
  if sw == dw && sh == dh { return src }
  var src = src, dst = [UInt8](repeating: 0, count: dw * dh)
  let err: vImage_Error = src.withUnsafeMutableBytes { s in
    dst.withUnsafeMutableBytes { d in
      guard let sp = s.baseAddress, let dp = d.baseAddress else { return kvImageInvalidParameter }
      var sb = vImage_Buffer(data: sp, height: vImagePixelCount(sh), width: vImagePixelCount(sw), rowBytes: sw)
      var db = vImage_Buffer(data: dp, height: vImagePixelCount(dh), width: vImagePixelCount(dw), rowBytes: dw)
      return vImageScale_Planar8(&sb, &db, nil, vImage_Flags(kvImageHighQualityResampling))
    }
  }
  if err != kvImageNoError { die("scale failed") }
  return dst
}

let req = VNGeneratePersonSegmentationRequest()
req.qualityLevel = quality
req.outputPixelFormat = kCVPixelFormatType_OneComponent8

func segment(_ bgra: [UInt8], _ w: Int, _ h: Int) throws -> (w: Int, h: Int, px: [UInt8])? {
  guard let pb = makeBGRA(bgra, w, h) else { return nil }
  try VNImageRequestHandler(cvPixelBuffer: pb, orientation: .up, options: [:]).perform([req])
  guard let mask = (req.results?.first as? VNPixelBufferObservation)?.pixelBuffer else { return nil }
  return planar(mask)
}

var lockW = askedW >= 2 && askedH >= 2 ? askedW : 0, lockH = askedW >= 2 && askedH >= 2 ? askedH : 0, wrote = false
func emit(_ px: [UInt8]) {
  if !wrote { writeBytes(u16(lockW) + u16(lockH)); wrote = true }
  writeBytes(px)
}

while true {
  switch readExact(8) {
  case .eof: exit(0)
  case .short: die("truncated header")
  case .data(let head):
    let w = u32(head, 0), h = u32(head, 4)
    if w < 2 || h < 2 || w > 4096 || h > 4096 { die("bad size") }
    switch readExact(w * h * 4) {
    case .eof, .short: die("truncated frame")
    case .data(let bgra):
      let mask: [UInt8]
      do {
        mask = try autoreleasepool {
          if let g = try segment(bgra, w, h) {
            if lockW == 0 { lockW = max(2, g.w); lockH = max(2, g.h) }
            return scale(g.px, g.w, g.h, lockW, lockH)
          }
          if lockW == 0 { lockW = max(2, w / 4); lockH = max(2, h / 4) }
          return [UInt8](repeating: 0, count: lockW * lockH)
        }
      } catch { die("vision \(error)") }
      emit(mask)
    }
  }
}
