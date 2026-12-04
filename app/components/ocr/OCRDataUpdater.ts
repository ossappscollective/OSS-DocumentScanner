import type { OCRData } from 'plugin-documentdetector';

type Block = OCRData['blocks'][number];

// the full text is the text of the blocks, one per line, like the OCR gives it
function withBlocks(ocrData: OCRData, blocks: Block[]): OCRData {
    return { ...ocrData, blocks, text: blocks.map((block) => block.text).join('\n') };
}

export function setBlockText(ocrData: OCRData, index: number, text: string): OCRData {
    if (!ocrData.blocks[index]) {
        return ocrData;
    }
    return withBlocks(
        ocrData,
        ocrData.blocks.map((block, blockIndex) => (blockIndex === index ? { ...block, text } : block))
    );
}

export function removeBlock(ocrData: OCRData, index: number): OCRData {
    if (!ocrData.blocks[index]) {
        return ocrData;
    }
    return withBlocks(
        ocrData,
        ocrData.blocks.filter((_block, blockIndex) => blockIndex !== index)
    );
}

// the block goes at the end of the one above it, and the box covers both
export function mergeBlockUp(ocrData: OCRData, index: number): OCRData {
    const block = ocrData.blocks[index];
    const previous = ocrData.blocks[index - 1];
    if (!block || !previous) {
        return ocrData;
    }
    const x = Math.min(previous.box.x, block.box.x);
    const y = Math.min(previous.box.y, block.box.y);
    const merged: Block = {
        ...previous,
        box: {
            x,
            y,
            width: Math.max(previous.box.x + previous.box.width, block.box.x + block.box.width) - x,
            height: Math.max(previous.box.y + previous.box.height, block.box.y + block.box.height) - y
        },
        // the corners of one line do not cover two
        quad: undefined,
        confidence: Math.min(previous.confidence, block.confidence),
        text: [previous.text, block.text].filter(Boolean).join(' ')
    };
    return withBlocks(
        ocrData,
        ocrData.blocks.flatMap((item, blockIndex) => (blockIndex === index - 1 ? [merged] : blockIndex === index ? [] : [item]))
    );
}
