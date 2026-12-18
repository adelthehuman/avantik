// Isolamento de voz no Mac, pelo AUSoundIsolation da Apple (macOS 13 em diante).
// uso: voice entrada.wav voz.wav resto.wav
// Lê um WAV e grava dois do mesmo formato: a voz isolada e o resto (o original menos a voz).
// O atraso da unidade é descontado, então os dois saem alinhados com o original, amostra por amostra.
// Vai em blocos: um arquivo de uma hora não precisa caber na memória. Escreve "p 0.42" na saída a cada passo.
import AVFoundation
import AudioToolbox
import Foundation

func fail(_ s: String) -> Never { FileHandle.standardError.write((s + "\n").data(using: .utf8)!); exit(1) }
let args = CommandLine.arguments
if args.count != 4 { fail("uso: voice entrada.wav voz.wav resto.wav") }

do {
  let inFile = try AVAudioFile(forReading: URL(fileURLWithPath: args[1]))
  let fmt = inFile.processingFormat, total = Int(inFile.length), chans = Int(fmt.channelCount)
  let engine = AVAudioEngine(), player = AVAudioPlayerNode()
  let desc = AudioComponentDescription(componentType: kAudioUnitType_Effect, componentSubType: 0x766f6973 /* 'vois' */,
                                       componentManufacturer: kAudioUnitManufacturer_Apple, componentFlags: 0, componentFlagsMask: 0)
  let fx = AVAudioUnitEffect(audioComponentDescription: desc)
  engine.attach(player); engine.attach(fx)
  engine.connect(player, to: fx, format: fmt); engine.connect(fx, to: engine.mainMixerNode, format: fmt)
  let BLOCK: AVAudioFrameCount = 4096
  try engine.enableManualRenderingMode(.offline, format: fmt, maximumFrameCount: BLOCK)
  // 0: quanto do resultado vai na saída, em %; 1: o que isolar. 0 é a voz em alta qualidade (macOS 15), 1 a voz comum
  AudioUnitSetParameter(fx.audioUnit, 0, kAudioUnitScope_Global, 0, 100, 0)
  if AudioUnitSetParameter(fx.audioUnit, 1, kAudioUnitScope_Global, 0, 0, 0) != noErr { AudioUnitSetParameter(fx.audioUnit, 1, kAudioUnitScope_Global, 0, 1, 0) }
  try engine.start()
  let lat = Int((fx.auAudioUnit.latency * fmt.sampleRate).rounded())

  let outF = engine.manualRenderingFormat, oc = Int(outF.channelCount)
  let voiceFile = try AVAudioFile(forWriting: URL(fileURLWithPath: args[2]), settings: fmt.settings, commonFormat: .pcmFormatFloat32, interleaved: false)
  let restFile = try AVAudioFile(forWriting: URL(fileURLWithPath: args[3]), settings: fmt.settings, commonFormat: .pcmFormatFloat32, interleaved: false)

  // o original fica guardado até a voz correspondente sair da unidade, `lat` amostras depois
  var held = [[Float]](repeating: [], count: chans)
  var dropped = 0, written = 0, fed = 0, lastPct = -1
  let rendered = AVAudioPCMBuffer(pcmFormat: outF, frameCapacity: BLOCK)!
  let vb = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: BLOCK)!, rb = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: BLOCK)!
  // entra mais um bloco do arquivo; no fim, silêncio para empurrar a cauda da unidade para fora
  func feed() throws {
    let inBuf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: BLOCK)!
    if fed < total { try inFile.read(into: inBuf, frameCount: AVAudioFrameCount(min(Int(BLOCK), total - fed))) }
    else { inBuf.frameLength = BLOCK; for c in 0..<chans { memset(inBuf.floatChannelData![c], 0, Int(BLOCK) * 4) } }
    let n = Int(inBuf.frameLength)
    for c in 0..<chans { held[c].append(contentsOf: UnsafeBufferPointer(start: inBuf.floatChannelData![c], count: n)) }
    fed += n; player.scheduleBuffer(inBuf, completionHandler: nil)
  }
  // o tocador fica sempre um bloco à frente do que a unidade desenha: sem isso o primeiro bloco sai mudo e atrasa tudo
  try feed(); player.play()

  while written < total {
    try feed()
    guard try engine.renderOffline(BLOCK, to: rendered) == .success else { fail("a unidade de isolamento parou") }
    var got = Int(rendered.frameLength), from = 0
    if dropped < lat { let k = min(lat - dropped, got); dropped += k; from = k; got -= k }
    got = min(got, total - written)
    if got > 0 {
      vb.frameLength = AVAudioFrameCount(got); rb.frameLength = AVAudioFrameCount(got)
      for c in 0..<chans {
        let v = rendered.floatChannelData![min(c, oc - 1)] + from, o = held[c]
        let vd = vb.floatChannelData![c], rd = rb.floatChannelData![c]
        for i in 0..<got { vd[i] = v[i]; rd[i] = o[i] - v[i] }
        held[c].removeFirst(got)
      }
      try voiceFile.write(from: vb); try restFile.write(from: rb)
      written += got
    }
    let pct = total > 0 ? written * 100 / total : 100
    if pct != lastPct { lastPct = pct; print(String(format: "p %.2f", Double(pct) / 100)); fflush(stdout) }
  }
  engine.stop()
} catch {
  fail("\(error)")
}
