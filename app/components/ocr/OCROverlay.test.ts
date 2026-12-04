import { describe, expect, test } from 'vitest';
import { Affine, applyToPoint, getAndroidFullMatrix, getBlockAt, getFitMatrix, getQuadFrame, invert, multiply } from './OCROverlay';

const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

function expectPoint(matrix: Affine, x: number, y: number, expected: [number, number]) {
    const point = applyToPoint(matrix, x, y);
    expect(point.x).toBeCloseTo(expected[0]);
    expect(point.y).toBeCloseTo(expected[1]);
}

describe('getFitMatrix', () => {
    test('centers and scales a landscape image in a square view', () => {
        const matrix = getFitMatrix({ imageWidth: 200, imageHeight: 100, rotation: 0, viewWidth: 400, viewHeight: 400 });
        expectPoint(matrix, 0, 0, [0, 100]);
        expectPoint(matrix, 200, 100, [400, 300]);
    });

    test('rotation 90 swaps the displayed size and moves the corners clockwise', () => {
        const matrix = getFitMatrix({ imageWidth: 200, imageHeight: 100, rotation: 90, viewWidth: 400, viewHeight: 400 });
        expectPoint(matrix, 0, 0, [300, 0]);
        expectPoint(matrix, 200, 0, [300, 400]);
        expectPoint(matrix, 0, 100, [100, 0]);
    });

    test('rotation 180 flips the image around its center', () => {
        const matrix = getFitMatrix({ imageWidth: 200, imageHeight: 100, rotation: 180, viewWidth: 400, viewHeight: 400 });
        expectPoint(matrix, 0, 0, [400, 300]);
        expectPoint(matrix, 200, 100, [0, 100]);
    });

    test('negative and over-full rotations are normalized', () => {
        const base = { imageWidth: 200, imageHeight: 100, viewWidth: 400, viewHeight: 400 };
        expect(getFitMatrix({ ...base, rotation: -90 })).toEqual(getFitMatrix({ ...base, rotation: 270 }));
        expect(getFitMatrix({ ...base, rotation: 450 })).toEqual(getFitMatrix({ ...base, rotation: 90 }));
    });

    test('an empty view gives the identity', () => {
        expect(getFitMatrix({ imageWidth: 200, imageHeight: 100, rotation: 0, viewWidth: 0, viewHeight: 0 })).toEqual(IDENTITY);
    });
});

describe('multiply / invert', () => {
    test('multiply applies the first matrix then the second', () => {
        const fit = getFitMatrix({ imageWidth: 200, imageHeight: 100, rotation: 0, viewWidth: 400, viewHeight: 400 });
        const zoom: Affine = [2, 0, 0, 2, -50, -20];
        expectPoint(multiply(fit, zoom), 200, 100, [750, 580]);
    });

    test('invert maps a point back', () => {
        const matrix = multiply(getFitMatrix({ imageWidth: 200, imageHeight: 100, rotation: 90, viewWidth: 400, viewHeight: 400 }), [1.5, 0, 0, 1.5, 10, -30]);
        const mapped = applyToPoint(matrix, 70, 30);
        expectPoint(invert(matrix), mapped.x, mapped.y, [70, 30]);
    });
});

describe('getBlockAt', () => {
    const blocks = [{ box: { x: 10, y: 10, width: 100, height: 40 } }, { box: { x: 10, y: 60, width: 100, height: 40 } }, { box: { x: 0, y: 0, width: 200, height: 200 } }];

    test('finds the block under a view point through the matrix', () => {
        const matrix: Affine = [2, 0, 0, 2, 100, 0];
        expect(getBlockAt(blocks.slice(0, 2), matrix, 100 + 2 * 50, 2 * 70)).toBe(1);
    });

    test('returns -1 outside every block', () => {
        expect(getBlockAt(blocks.slice(0, 2), IDENTITY, 150, 150)).toBe(-1);
    });

    test('the smallest block wins when they overlap', () => {
        expect(getBlockAt(blocks, IDENTITY, 50, 20)).toBe(0);
        expect(getBlockAt(blocks, IDENTITY, 150, 150)).toBe(2);
    });

    test('works through a rotation', () => {
        const matrix = getFitMatrix({ imageWidth: 200, imageHeight: 100, rotation: 90, viewWidth: 400, viewHeight: 400 });
        const target = applyToPoint(matrix, 30, 20);
        expect(getBlockAt([{ box: { x: 10, y: 10, width: 40, height: 20 } }], matrix, target.x, target.y)).toBe(0);
    });
});

describe('getAndroidFullMatrix', () => {
    // measured on an emulator: a 2400x3395 drawable of a 1240x1754 OCR image, at rest in a 1080x2400 view (density 2.625)
    const base = { density: 2.625, drawableWidth: 2400, drawableHeight: 3395, imageWidth: 1240, imageHeight: 1754 };
    const atRest = [0.45, 0, 0, 0, 0.45, 436.125, 0, 0, 1];

    test('maps the pixels of the OCR image to the dips of the view', () => {
        const matrix = getAndroidFullMatrix({ ...base, values: atRest });
        // the top left corner of the image is at 436 px from the top of the view
        expectPoint(matrix, 0, 0, [0, 436.125 / 2.625]);
        expectPoint(matrix, 1240, 1754, [1080 / 2.625, (436.125 + 3395 * 0.45) / 2.625]);
    });

    test('follows the zoom and the pan of the view', () => {
        // zoom x2 around the top left corner, moved 100 px to the right
        const matrix = getAndroidFullMatrix({ ...base, values: [0.9, 0, 100, 0, 0.9, 872.25, 0, 0, 1] });
        expectPoint(matrix, 0, 0, [100 / 2.625, 872.25 / 2.625]);
        expectPoint(matrix, 620, 0, [(100 + 1200 * 0.9) / 2.625, 872.25 / 2.625]);
    });

    test('keeps the rotation of the view transform', () => {
        // rotated clockwise by 90: x' = -0.45 * y + 1080, y' = 0.45 * x
        const matrix = getAndroidFullMatrix({ ...base, values: [0, -0.45, 1080, 0.45, 0, 0, 0, 0, 1] });
        expectPoint(matrix, 0, 0, [1080 / 2.625, 0]);
        expectPoint(matrix, 1240, 0, [1080 / 2.625, (1240 * (2400 / 1240) * 0.45) / 2.625]);
    });
});

describe('getQuadFrame', () => {
    test('an upright quad is not rotated', () => {
        expect(
            getQuadFrame([
                [10, 20],
                [110, 20],
                [110, 40],
                [10, 40]
            ])
        ).toEqual({ x: 10, y: 20, angle: 0, width: 100, height: 20 });
    });

    test('follows the top edge of a tilted quad', () => {
        // 100 long and 20 high, turned 90 degrees clockwise (the text reads downwards)
        const frame = getQuadFrame([
            [50, 10],
            [50, 110],
            [30, 110],
            [30, 10]
        ]);
        expect(frame.angle).toBeCloseTo(90);
        expect(frame.width).toBeCloseTo(100);
        expect(frame.height).toBeCloseTo(20);
        expect(frame).toMatchObject({ x: 50, y: 10 });
    });
});

describe('getBlockAt with quads', () => {
    // a line tilted 45 degrees: its box covers the corner (110, 10) but the line does not
    const quad: [[number, number], [number, number], [number, number], [number, number]] = [
        [0, 0],
        [100, 100],
        [90, 110],
        [-10, 10]
    ];
    const blocks = [{ box: { x: -10, y: 0, width: 110, height: 110 }, quad }];

    test('finds the block on its quad', () => {
        expect(getBlockAt(blocks, IDENTITY, 45, 55)).toBe(0);
    });

    test('does not find it in the corner of its box', () => {
        expect(getBlockAt(blocks, IDENTITY, 90, 5)).toBe(-1);
    });
});
