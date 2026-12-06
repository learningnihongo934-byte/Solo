// Draws Solo's app icon (one person in an orange speech bubble, a crowd of grey bubbles around)
// into an .iconset folder, plus the menu bar template icon.
// usage: swift tools/make-icon.swift build/icon.iconset src/assets
import AppKit

let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "build/icon.iconset"
let assets = CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : "src/assets"
try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
try? FileManager.default.createDirectory(atPath: assets, withIntermediateDirectories: true)

func c(_ hex: UInt32, _ a: CGFloat = 1) -> NSColor {
  NSColor(srgbRed: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: a)
}

func canvas(_ px: Int, _ body: (CGFloat) -> Void) -> NSBitmapImageRep {
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
                             hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  body(CGFloat(px))
  NSGraphicsContext.restoreGraphicsState()
  return rep
}

// a speech bubble: circle with a little tail at the bottom left
func bubble(_ cx: CGFloat, _ cy: CGFloat, _ r: CGFloat) -> NSBezierPath {
  let p = NSBezierPath(ovalIn: NSRect(x: cx - r, y: cy - r, width: r * 2, height: r * 2))
  let tail = NSBezierPath()
  tail.move(to: NSPoint(x: cx - r * 0.62, y: cy - r * 0.55))
  tail.line(to: NSPoint(x: cx - r * 0.98, y: cy - r * 1.08))
  tail.line(to: NSPoint(x: cx - r * 0.12, y: cy - r * 0.9))
  tail.close()
  p.append(tail)
  return p
}

func person(_ cx: CGFloat, _ cy: CGFloat, _ r: CGFloat, _ color: NSColor) {
  color.setFill()
  NSBezierPath(ovalIn: NSRect(x: cx - r * 0.2, y: cy + r * 0.12, width: r * 0.4, height: r * 0.4)).fill()
  let body = NSBezierPath()
  body.move(to: NSPoint(x: cx - r * 0.46, y: cy - r * 0.42))
  body.curve(to: NSPoint(x: cx + r * 0.46, y: cy - r * 0.42), controlPoint1: NSPoint(x: cx - r * 0.46, y: cy + r * 0.12), controlPoint2: NSPoint(x: cx + r * 0.46, y: cy + r * 0.12))
  body.close()
  body.fill()
}

func appIcon(_ px: Int) -> NSBitmapImageRep {
  canvas(px) { S in
    let s = S / 1024
    let bg = NSBezierPath(roundedRect: NSRect(x: 100 * s, y: 100 * s, width: 824 * s, height: 824 * s), xRadius: 185 * s, yRadius: 185 * s)
    c(0xF5F2EE).setFill(); bg.fill()
    c(0xDDD8D2).setStroke(); bg.lineWidth = 3 * s; bg.stroke()
    NSGraphicsContext.saveGraphicsState(); bg.addClip()
    // the crowd: quiet grey bubbles
    for (x, y, r, col) in [(250.0, 760.0, 70.0, 0xD9D4CE), (770.0, 780.0, 58.0, 0xE1DCD6), (800.0, 300.0, 76.0, 0xD9D4CE),
                            (230.0, 330.0, 52.0, 0xE1DCD6), (650.0, 860.0, 40.0, 0xE6E1DB), (880.0, 540.0, 44.0, 0xE6E1DB)] {
      c(UInt32(col)).setFill(); bubble(CGFloat(x) * s, CGFloat(y) * s, CGFloat(r) * s).fill()
    }
    // you: the one orange bubble
    let sh = NSShadow(); sh.shadowColor = c(0x000000, 0.18); sh.shadowBlurRadius = 24 * s; sh.shadowOffset = NSSize(width: 0, height: -8 * s)
    NSGraphicsContext.saveGraphicsState(); sh.set()
    c(0xE8590C).setFill(); bubble(520 * s, 530 * s, 230 * s).fill()
    NSGraphicsContext.restoreGraphicsState()
    person(520 * s, 520 * s, 230 * s, c(0xFFFFFF))
    NSGraphicsContext.restoreGraphicsState()
  }
}

func trayIcon(_ px: Int) -> NSBitmapImageRep {
  canvas(px) { S in
    let s = S / 18
    let b = bubble(9.6 * s, 9.6 * s, 7 * s)
    NSColor.black.setStroke(); b.lineWidth = 1.5 * s; b.stroke()
    person(9.6 * s, 9.4 * s, 7 * s, NSColor.black)
  }
}

for (name, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128), ("128x128@2x", 256),
                   ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
  try! appIcon(px).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(out)/icon_\(name).png"))
}
try! trayIcon(18).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(assets)/trayTemplate.png"))
try! trayIcon(36).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(assets)/trayTemplate@2x.png"))
print("icons -> \(out), \(assets)")
