import { visionBridge } from './bridge';
import { VisionEngine } from './engine';

export { VisionEngine } from './engine';
export type { VisionBridge, VisionBridgeResult } from './engine';

export function createVisionEngine() {
    return new VisionEngine(visionBridge);
}
