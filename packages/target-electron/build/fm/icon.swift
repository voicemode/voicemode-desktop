// VoiceMode's icon: the VM seal on an ink squircle (a #1c2128 to #0d1117
// gradient, a 1px #30363d rim), the seal at 92% width: at 75% it looked small.
// On Apple's 1024 grid: an 824 squircle at 100, corner radius 185.
//   swift icon.swift SEAL.png OUT.png
import AppKit

let args = CommandLine.arguments
guard args.count == 3, let seal = NSImage(contentsOfFile: args[1]) else {
    FileHandle.standardError.write(Data("usage: icon.swift SEAL.png OUT.png\n".utf8))
    exit(2)
}
func color(_ hex: UInt32) -> NSColor {
    NSColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255,
            blue: CGFloat(hex & 0xff) / 255, alpha: 1)
}
let size = 1024
guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8,
                                 samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                                 bytesPerRow: 0, bitsPerPixel: 0) else { exit(1) }
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
let rect = NSRect(x: 100, y: 100, width: 824, height: 824)
let squircle = NSBezierPath(roundedRect: rect, xRadius: 185, yRadius: 185)
NSGradient(starting: color(0x1c2128), ending: color(0x0d1117))?.draw(in: squircle, angle: -90)
let side = 824.0 * 0.92
let sealRect = NSRect(x: 512 - side / 2, y: 512 - side / 2, width: side, height: side)
squircle.addClip()
// vm-logo.png is a red disc on OPAQUE black (the disc 978 px of its 1024): at
// 92% that black showed as a square with clipped corners. Clip to the disc,
// just inside its light edge fringe, so it sits on the ink: no black.
let discR = side * 488.0 / 1024.0
NSGraphicsContext.saveGraphicsState()
NSBezierPath(ovalIn: NSRect(x: 512 - discR, y: 512 - discR, width: 2 * discR, height: 2 * discR)).addClip()
seal.draw(in: sealRect)
NSGraphicsContext.restoreGraphicsState()
color(0x30363d).setStroke()
let rim = NSBezierPath(roundedRect: rect.insetBy(dx: 3, dy: 3), xRadius: 182, yRadius: 182)
rim.lineWidth = 6
rim.stroke()
NSGraphicsContext.restoreGraphicsState()
guard let png = rep.representation(using: .png, properties: [:]) else { exit(1) }
try png.write(to: URL(fileURLWithPath: args[2]))
