// [a, b, c, d, tx, ty]: x' = a*x + c*y + tx, y' = b*x + d*y + ty
export type Affine = [number, number, number, number, number, number];

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

// applies `first`, then `second`
export function multiply(first: Affine, second: Affine): Affine {
    const [a1, b1, c1, d1, tx1, ty1] = first;
    const [a2, b2, c2, d2, tx2, ty2] = second;
    return [a2 * a1 + c2 * b1, b2 * a1 + d2 * b1, a2 * c1 + c2 * d1, b2 * c1 + d2 * d1, a2 * tx1 + c2 * ty1 + tx2, b2 * tx1 + d2 * ty1 + ty2];
}

export function invert(matrix: Affine): Affine {
    const [a, b, c, d, tx, ty] = matrix;
    const determinant = a * d - b * c;
    if (!determinant) {
        return [1, 0, 0, 1, 0, 0];
    }
    return [d / determinant, -b / determinant, -c / determinant, a / determinant, (c * ty - d * tx) / determinant, (b * tx - a * ty) / determinant];
}

export function applyToPoint(matrix: Affine, x: number, y: number) {
    return { x: matrix[0] * x + matrix[2] * y + matrix[4], y: matrix[1] * x + matrix[3] * y + matrix[5] };
}

// image pixels (OCR runs on the unrotated image) to view points, for an image rotated clockwise by a multiple of 90 and fit (aspectFit) in the view
export function getFitMatrix({
    imageHeight,
    imageWidth,
    rotation,
    viewHeight,
    viewWidth
}: {
    imageWidth: number;
    imageHeight: number;
    rotation: number;
    viewWidth: number;
    viewHeight: number;
}): Affine {
    if (!imageWidth || !imageHeight || !viewWidth || !viewHeight) {
        return [1, 0, 0, 1, 0, 0];
    }
    const quarterTurns = (((Math.round(rotation / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3;
    const cos = [1, 0, -1, 0][quarterTurns];
    const sin = [0, 1, 0, -1][quarterTurns];
    const swapped = quarterTurns % 2 === 1;
    const scale = Math.min(viewWidth / (swapped ? imageHeight : imageWidth), viewHeight / (swapped ? imageWidth : imageHeight));
    const centerX = imageWidth / 2;
    const centerY = imageHeight / 2;
    const a = scale * cos;
    const b = scale * sin;
    const c = -scale * sin;
    const d = scale * cos;
    return [a, b, c, d, viewWidth / 2 - (a * centerX + c * centerY), viewHeight / 2 - (b * centerX + d * centerY)];
}

// Android: the transform of the zoom view maps the pixels of the shown image (drawable) to the pixels of the view, the fit and the rotation included.
// The OCR runs on an image which can be another size, and the canvas draws in dips
export function getAndroidFullMatrix({
    density,
    drawableHeight,
    drawableWidth,
    imageHeight,
    imageWidth,
    values
}: {
    // `android.graphics.Matrix.getValues`
    values: ArrayLike<number>;
    density: number;
    drawableWidth: number;
    drawableHeight: number;
    imageWidth: number;
    imageHeight: number;
}): Affine {
    if (!imageWidth || !imageHeight) {
        return [1, 0, 0, 1, 0, 0];
    }
    // Android matrix values: scale x, skew x, translate x, skew y, scale y, translate y
    const zoom: Affine = [values[0] / density, values[3] / density, values[1] / density, values[4] / density, values[2] / density, values[5] / density];
    return multiply([drawableWidth / imageWidth, 0, 0, drawableHeight / imageHeight, 0, 0], zoom);
}

export type Quad = [[number, number], [number, number], [number, number], [number, number]];

// the text line of a quad: its top left corner, the angle (degrees, clockwise) of its top edge, its length and its height
export function getQuadFrame(quad: Quad) {
    const [[x, y], [rightX, rightY], , [bottomX, bottomY]] = quad;
    return { x, y, angle: (Math.atan2(rightY - y, rightX - x) * 180) / Math.PI, width: Math.hypot(rightX - x, rightY - y), height: Math.hypot(bottomX - x, bottomY - y) };
}

function isInQuad(quad: Quad, x: number, y: number) {
    let inside = false;
    for (let index = 0, previous = quad.length - 1; index < quad.length; previous = index++) {
        const [currentX, currentY] = quad[index];
        const [previousX, previousY] = quad[previous];
        if (currentY > y !== previousY > y && x < ((previousX - currentX) * (y - currentY)) / (previousY - currentY) + currentX) {
            inside = !inside;
        }
    }
    return inside;
}

// `matrix` maps image pixels to view points. -1 when no block is under the point, the smallest one when they overlap
export function getBlockAt(blocks: { box: Box; quad?: Quad }[], matrix: Affine, x: number, y: number) {
    const point = applyToPoint(invert(matrix), x, y);
    let result = -1;
    let resultArea = Infinity;
    blocks.forEach(({ box, quad }, index) => {
        const area = box.width * box.height;
        const hit = quad ? isInQuad(quad, point.x, point.y) : point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;
        if (hit && area < resultArea) {
            result = index;
            resultArea = area;
        }
    });
    return result;
}

// what the OCR pages share: the page which is shown (its index in the document) and its selected block, the text drawn on the image, and a counter to redraw after the data changed
export interface OCRViewState {
    page: number;
    block: number;
    showText: boolean;
    version: number;
}
