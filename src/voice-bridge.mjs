import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { MAX_SPEECH_CHARS } from './core/speech.mjs';

const HOST = '127.0.0.1';
const DESKTOP_ORIGIN = 'dsh-app://app';
const MAX_BODY = 4096;
const IDLE_MS = 5 * 60_000;

function getVoiceDirectory() {
  const base = process.platform === 'win32'
    ? process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
    : join(homedir(), 'Library', 'Application Support');
  return join(base, 'Aha DSH Voice', 'current');
}

function createWorker(directory) {
  const windows = process.platform === 'win32';
  const executable = join(directory, windows ? 'aha_voice.exe' : 'aha_voice');
  const systemRoot = process.env.SystemRoot;
  const env = windows
    ? { SystemRoot: systemRoot, PATH: systemRoot ? join(systemRoot, 'System32') : '' }
    : { PATH: '/usr/bin:/bin' };
  let instance;
  let idle;
  let nextId = 0;

  function stop(error = new Error('Voice worker stopped')) {
    clearTimeout(idle);
    const current = instance;
    instance = undefined;
    if (!current) return;
    current.pending?.reject(error);
    current.lines.close();
    current.child.kill();
  }

  function start() {
    const child = spawn(executable, ['serve', '--voice', 'normal'], {
      cwd: directory, stdio: ['pipe', 'pipe', 'ignore'], env, windowsHide: true,
    });
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const current = { child, lines, pending: undefined };
    instance = current;
    const fail = error => { if (instance === current) stop(error); };
    child.once('error', fail);
    child.stdin.on('error', fail);
    child.once('close', () => fail(new Error('Voice worker exited')));
    lines.on('line', line => {
      if (instance !== current) return;
      try {
        const reply = JSON.parse(line);
        const pending = current.pending;
        if (!pending || (pending.id === undefined ? reply.ready !== true : reply.id !== pending.id)) {
          throw new Error('Unexpected response from voice worker');
        }
        if (reply.ok === false) pending.reject(new Error(reply.error));
        else pending.resolve(reply);
      } catch (error) { fail(error); }
    });
    return current;
  }

  async function exchange(current, signal, message) {
    signal.throwIfAborted();
    const abort = () => stop(signal.reason);
    const timeout = setTimeout(() => stop(new Error('Voice worker timed out')), 45_000);
    signal.addEventListener('abort', abort, { once: true });
    try {
      return await new Promise((resolve, reject) => {
        current.pending = { resolve, reject, id: message?.id };
        if (message) current.child.stdin.write(JSON.stringify(message) + '\n');
      });
    } finally {
      current.pending = undefined;
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
    }
  }

  return {
    stop,
    async run(text, output, signal) {
      clearTimeout(idle);
      try {
        signal.throwIfAborted();
        if (!instance) {
          await access(executable, windows ? constants.F_OK : constants.X_OK);
          signal.throwIfAborted();
          await exchange(start(), signal);
        }
        await exchange(instance, signal, { id: ++nextId, op: 'speak', voice: 'normal', text, output });
      } finally {
        if (instance) {
          idle = setTimeout(stop, IDLE_MS);
          idle.unref();
        }
      }
    },
  };
}

async function getPayload(req) {
  const parts = [];
  let bytes = 0;
  for await (const part of req) {
    bytes += part.length;
    if (bytes > MAX_BODY) return null;
    parts.push(part);
  }
  try { return JSON.parse(Buffer.concat(parts)); } catch { return null; }
}

export function startVoiceBridge({
  directory = getVoiceDirectory(),
  port = 9884,
} = {}) {
  const worker = createWorker(directory);
  let queue = Promise.resolve();
  let queued = 0;
  let disposed = false;

  const server = createServer(async (req, res) => {
    if (req.headers.host !== HOST + ':' + port || req.headers.origin !== DESKTOP_ORIGIN) {
      res.writeHead(403).end();
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', DESKTOP_ORIGIN);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Cache-Control', 'no-store');
    if (req.url !== '/speak') {
      res.writeHead(404).end();
      return;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Private-Network': 'true',
      }).end();
      return;
    }
    if (req.method !== 'POST' || req.headers['content-type']?.split(';')[0] !== 'application/json') {
      res.writeHead(415).end();
      return;
    }
    let payload;
    try { payload = await getPayload(req); } catch { return; }
    const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
    if (!text || [...text].length > MAX_SPEECH_CHARS || text.includes('\0')
      || (payload.voice !== undefined && payload.voice !== 'normal')) {
      res.writeHead(400).end();
      return;
    }
    if (disposed || queued >= 3) {
      res.writeHead(409).end();
      return;
    }
    const controller = new AbortController();
    const cancel = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', cancel);
    const wait = queue;
    let complete;
    queue = new Promise(resolve => { complete = resolve; });
    queued++;
    let folder;
    try {
      await wait;
      if (disposed || res.destroyed) return;
      folder = await mkdtemp(join(tmpdir(), 'aha-dsh-voice-'));
      const wav = join(folder, 'speech.wav');
      await worker.run(text, wav, controller.signal);
      const audio = await readFile(wav);
      if (!res.destroyed) res.writeHead(200, { 'Content-Type': 'audio/wav' }).end(audio);
    } catch (error) {
      if (!res.destroyed && !res.headersSent) {
        res.writeHead(error.code === 'ENOENT' || error.code === 'EACCES' ? 424 : 503).end();
      }
    } finally {
      res.off('close', cancel);
      if (folder) await rm(folder, { recursive: true, force: true }).catch(() => {});
      queued--;
      complete();
    }
  });
  server.on('error', error => console.warn('[阿哈语音] 无法启动本地朗读。', error.message));
  server.listen(port, HOST);
  return () => {
    disposed = true;
    worker.stop();
    server.close();
    server.closeAllConnections();
  };
}
