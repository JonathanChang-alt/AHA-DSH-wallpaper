import { startVoiceBridge } from './voice-bridge.mjs';

export function apply(ctx) {
  ctx.effect(() => startVoiceBridge(), 'aha-dsh: local voice');
}
