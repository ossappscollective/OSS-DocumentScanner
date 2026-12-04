import SwiftUI

// Live Text look: a rounded semi-opaque white pill on every line, following its quad
struct OverlayView: View {
    let imageSize: CGSize
    let lines: [OCRLine]

    var body: some View {
        GeometryReader { proxy in
            let scale = proxy.size.width / imageSize.width
            ForEach(lines.indices, id: \.self) { index in
                pill(lines[index], scale: scale)
            }
        }
    }

    @ViewBuilder
    private func pill(_ line: OCRLine, scale: CGFloat) -> some View {
        if line.quad.count == 4 {
            let topLeft = line.quad[0]
            let topRight = line.quad[1]
            let bottomLeft = line.quad[3]
            let width = hypot(topRight.x - topLeft.x, topRight.y - topLeft.y) * scale
            let height = hypot(bottomLeft.x - topLeft.x, bottomLeft.y - topLeft.y) * scale
            let centerX = line.quad.map(\.x).reduce(0, +) / 4 * scale
            let centerY = line.quad.map(\.y).reduce(0, +) / 4 * scale
            Text(line.text)
                .font(.system(size: max(height * 0.7, 1)))
                .minimumScaleFactor(0.1)
                .lineLimit(1)
                .foregroundColor(Color(hex: "#000000"))
                .frame(width: max(width, 1), height: max(height, 1))
                .background(RoundedRectangle(cornerRadius: height * 0.3).fill(Color(hex: "#FFFFFFE0")))
                .rotationEffect(.radians(atan2(topRight.y - topLeft.y, topRight.x - topLeft.x)))
                .position(x: centerX, y: centerY)
        }
    }
}
