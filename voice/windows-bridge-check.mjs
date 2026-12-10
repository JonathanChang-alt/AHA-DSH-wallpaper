import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { startVoiceBridge } from '../src/voice-bridge.mjs';

const dispose = startVoiceBridge();
try {
  // The installer and bridge run under the same user, including a non-ASCII path.
  await new Promise(resolve => setTimeout(resolve, 300));
  for (const text of ['今晚的演出就要开始了，记得给我们留个位置。', '看，幕布后面藏着一场好戏。']) {
    const start = performance.now();
    const response = await fetch('http://127.0.0.1:9884/speak', {
      method: 'POST',
      headers: { Origin: 'dsh-app://app', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(60_000),
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'audio/wav');
    const wav = Buffer.from(await response.arrayBuffer());
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
    assert.equal(wav.readUInt16LE(22), 1);
    assert.equal(wav.readUInt32LE(24), 32000);
    assert.equal(wav.readUInt16LE(34), 16);
    assert.ok(wav.length > 64044);
    assert.ok(wav.subarray(44).some(value => value !== 0), 'WAV must contain audible samples');
    console.log(JSON.stringify({
      text, synthesisMs: Math.round(performance.now() - start),
      wavSeconds: (wav.length - 44) / 64_000,
    }));
  }
} finally {
  dispose();
}
