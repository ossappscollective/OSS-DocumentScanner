import type { OCRData } from 'plugin-documentdetector';
import { describe, expect, test } from 'vitest';
import { mergeBlockUp, removeBlock, setBlockText } from './OCRDataUpdater';

function createData(): OCRData {
    return {
        blocks: [
            { box: { height: 20, width: 100, x: 10, y: 10 }, confidence: 90, text: 'Nom' },
            {
                box: { height: 20, width: 80, x: 10, y: 40 },
                confidence: 70,
                quad: [
                    [10, 40],
                    [90, 40],
                    [90, 60],
                    [10, 60]
                ],
                text: 'Dupont'
            },
            { box: { height: 20, width: 60, x: 10, y: 70 }, confidence: 95, text: '2026' }
        ],
        imageHeight: 200,
        imageWidth: 300,
        text: 'Nom\nDupont\n2026'
    };
}

describe('setBlockText', () => {
    test('changes the block and the full text, not the other blocks', () => {
        const data = createData();
        const updated = setBlockText(data, 1, 'Durand');
        expect(updated.blocks.map((block) => block.text)).toEqual(['Nom', 'Durand', '2026']);
        expect(updated.text).toBe('Nom\nDurand\n2026');
        expect(updated.blocks[1].box).toEqual(data.blocks[1].box);
        expect(updated.blocks[0]).toBe(data.blocks[0]);
    });

    test('does not change its input', () => {
        const data = createData();
        setBlockText(data, 0, 'X');
        expect(data.text).toBe('Nom\nDupont\n2026');
        expect(data.blocks[0].text).toBe('Nom');
    });

    test('an unknown block changes nothing', () => {
        const data = createData();
        expect(setBlockText(data, 5, 'X')).toBe(data);
    });
});

describe('removeBlock', () => {
    test('removes the block and its line of the full text', () => {
        const updated = removeBlock(createData(), 1);
        expect(updated.blocks.map((block) => block.text)).toEqual(['Nom', '2026']);
        expect(updated.text).toBe('Nom\n2026');
    });

    test('an unknown block changes nothing', () => {
        const data = createData();
        expect(removeBlock(data, -1)).toBe(data);
    });
});

describe('mergeBlockUp', () => {
    test('joins the block to the previous one with a space, and covers both boxes', () => {
        const updated = mergeBlockUp(createData(), 1);
        expect(updated.blocks.map((block) => block.text)).toEqual(['Nom Dupont', '2026']);
        expect(updated.blocks[0].box).toEqual({ height: 50, width: 100, x: 10, y: 10 });
        expect(updated.blocks[0].confidence).toBe(70);
        expect(updated.text).toBe('Nom Dupont\n2026');
    });

    test('the quad of the merged line is dropped: it does not cover both', () => {
        const data = createData();
        data.blocks[0].quad = [
            [10, 10],
            [110, 10],
            [110, 30],
            [10, 30]
        ];
        expect(mergeBlockUp(data, 1).blocks[0].quad).toBeUndefined();
    });

    test('an empty block merges without extra space', () => {
        const data = setBlockText(createData(), 1, '');
        expect(mergeBlockUp(data, 1).blocks[0].text).toBe('Nom');
    });

    test('the first block has nothing above it', () => {
        const data = createData();
        expect(mergeBlockUp(data, 0)).toBe(data);
    });
});
