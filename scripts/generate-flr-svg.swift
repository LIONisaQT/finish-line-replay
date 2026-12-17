import AppKit
import CoreText
import Foundation

let fontURL = URL(fileURLWithPath: CommandLine.arguments[1])
let outputURL = URL(fileURLWithPath: CommandLine.arguments[2])
var registrationError: Unmanaged<CFError>?

guard CTFontManagerRegisterFontsForURL(
  fontURL as CFURL,
  .process,
  &registrationError
) else {
  let error = registrationError?.takeRetainedValue()
  fatalError("Unable to register Saira font: \(String(describing: error))")
}

let font = CTFontCreateWithName("Saira ExtraCondensed Italic" as CFString, 300, nil)
let characters = Array("FLR".utf16)
var glyphs = Array(repeating: CGGlyph(), count: characters.count)
let foundGlyphs = characters.withUnsafeBufferPointer { characterBuffer in
  glyphs.withUnsafeMutableBufferPointer { glyphBuffer in
    CTFontGetGlyphsForCharacters(
      font,
      characterBuffer.baseAddress!,
      glyphBuffer.baseAddress!,
      characters.count
    )
  }
}
guard foundGlyphs else {
  fatalError("Saira font does not contain all FLR glyphs")
}

var advances = Array(repeating: CGSize.zero, count: glyphs.count)
let advanceCount = glyphs.withUnsafeBufferPointer { glyphBuffer in
  advances.withUnsafeMutableBufferPointer { advanceBuffer in
    CTFontGetAdvancesForGlyphs(
      font,
      .horizontal,
      glyphBuffer.baseAddress!,
      advanceBuffer.baseAddress!,
      glyphs.count
    )
  }
}
guard advanceCount > 0 else {
  fatalError("Unable to measure Saira glyphs")
}

let textPath = CGMutablePath()
var cursorX: CGFloat = 0
for (glyph, advance) in zip(glyphs, advances) {
  guard let glyphPath = CTFontCreatePathForGlyph(font, glyph, nil) else {
    fatalError("Unable to create Saira glyph path")
  }
  textPath.addPath(glyphPath, transform: CGAffineTransform(translationX: cursorX, y: 0))
  cursorX += advance.width
}

let bounds = textPath.boundingBoxOfPath
let scale = min(420 / bounds.width, 300 / bounds.height)
var transform = CGAffineTransform(
  a: scale,
  b: 0,
  c: 0,
  d: -scale,
  tx: 256 - bounds.midX * scale,
  ty: 256 + bounds.midY * scale
)
guard let centeredPath = textPath.copy(using: &transform) else {
  fatalError("Unable to position Saira glyphs")
}

var pathData = ""
func coordinate(_ point: CGPoint) -> String {
  "\(String(format: "%.2f", Double(point.x))),\(String(format: "%.2f", Double(point.y)))"
}

centeredPath.applyWithBlock { elementPointer in
  let element = elementPointer.pointee
  let points = element.points
  switch element.type {
  case .moveToPoint:
    pathData += "M\(coordinate(points[0]))"
  case .addLineToPoint:
    pathData += "L\(coordinate(points[0]))"
  case .addQuadCurveToPoint:
    pathData += "Q\(coordinate(points[0])) \(coordinate(points[1]))"
  case .addCurveToPoint:
    pathData += "C\(coordinate(points[0])) \(coordinate(points[1])) \(coordinate(points[2]))"
  case .closeSubpath:
    pathData += "Z"
  @unknown default:
    fatalError("Unexpected Saira glyph path element")
  }
}

let svg = """
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="76" fill="#101820"/>
  <path d="\(pathData)" fill="#f2f4f6"/>
</svg>
"""
try (svg + "\n").write(to: outputURL, atomically: true, encoding: .utf8)
