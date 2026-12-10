import { VOICE_CUES } from './assets.generated.mjs';
import { splitForSpeech } from '../core/speech.mjs';

const SPEAK_URL = 'http://127.0.0.1:9884/speak';
const IDLE = Object.freeze({ id: null, phase: 'idle', message: '' });

export function createVoiceController() {
  let state = IDLE;
  let active;
  const listeners = new Set();

  function publish(next) {
    state = next;
    if (next.phase === 'playing') document.body.dataset.ahaSpeaking = '';
    else delete document.body.dataset.ahaSpeaking;
    for (const listener of listeners) listener();
  }

  function stop() {
    const job = active;
    active = undefined;
    job?.abort.abort();
    if (job?.audio) {
      job.audio.pause();
      job.audio.removeAttribute('src');
      job.audio.load();
    }
    if (job?.url) {
      URL.revokeObjectURL(job.url);
      job.url = undefined;
    }
    publish(IDLE);
  }

  function begin(id) {
    stop();
    active = { id, abort: new AbortController() };
    return active;
  }

  async function play(job, src) {
    if (active !== job) return;
    const audio = new Audio(src);
    job.audio = audio;
    audio.volume = 0.8;
    let aborted;
    try {
      const end = new Promise((resolve, reject) => {
        aborted = resolve;
        audio.addEventListener('ended', resolve, { once: true });
        audio.addEventListener('error', () => reject(new Error('音频无法播放。')), { once: true });
        job.abort.signal.addEventListener('abort', aborted, { once: true });
      });
      end.catch(() => {});
      await audio.play();
      if (active === job) publish({ id: job.id, phase: 'playing', message: '正在播放' });
      await end;
    } finally {
      if (aborted) job.abort.signal.removeEventListener('abort', aborted);
      job.audio = undefined;
    }
  }

  function finish(job, error) {
    if (active !== job) return;
    stop();
    if (error) publish({ id: job.id, phase: 'error', message: error.message });
  }

  async function cue(name, { automatic = false } = {}) {
    if (!VOICE_CUES[name] || automatic && (active || document.hidden)) return;
    const job = begin(name);
    try {
      await play(job, VOICE_CUES[name]);
      finish(job);
    } catch { finish(job, new Error('播放失败，请点击试听。')); }
  }

  async function requestSpeech(text, signal) {
    let response;
    try {
      response = await fetch(SPEAK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
        signal,
      });
    } catch {
      throw new Error('无法连接阿哈语音，请在桌面版安装语音包后重试。');
    }
    if (response.status === 424) throw new Error('请先安装适用于本机的阿哈离线语音包。');
    if (response.status === 409) throw new Error('阿哈正在生成语音，请稍后重试。');
    if (!response.ok) throw new Error('本机合成失败，请重试。');
    return response.blob();
  }

  async function read(id, text) {
    if (active?.id === id) {
      stop();
      return;
    }
    const job = begin(id);
    try {
      const parts = splitForSpeech(text);
      if (!parts.length) throw new Error('此回复没有可朗读的正文。');
      let pending = requestSpeech(parts[0], job.abort.signal);
      for (let i = 0; i < parts.length; i++) {
        publish({ id, phase: 'loading', message: '正在生成语音' });
        const blob = await pending;
        if (active !== job) return;
        if (i + 1 < parts.length) {
          pending = requestSpeech(parts[i + 1], job.abort.signal);
          pending.catch(() => {});
        }
        job.url = URL.createObjectURL(blob);
        await play(job, job.url);
        if (job.url) URL.revokeObjectURL(job.url);
        job.url = undefined;
        if (active !== job) return;
      }
      finish(job);
    } catch (error) { finish(job, error); }
  }

  return {
    cue, read, stop,
    hasCue: name => Boolean(VOICE_CUES[name]),
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    dispose() { stop(); listeners.clear(); },
  };
}
