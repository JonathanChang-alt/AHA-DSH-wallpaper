export const MAX_SPEECH_CHARS = 96;
const SENTENCE_END = /[。！？!?；;…\n]/u;
const CLAUSE_END = /[，、,：:]/u;
const SPEAKABLE = /[\p{L}\p{N}]/u;

export function getReply(entries, messageId) {
  const event = entries?.findLast(({ event }) =>
    event?.type === 'assistant/message' && event.data?.message?.id === messageId)?.event;
  const content = event?.data.message.content;
  if (!Array.isArray(content)) return '';
  return content.filter(block => block.type === 'text').map(block => block.text).join('\n');
}

function findBoundary(characters, start, minimum, limit, punctuation) {
  for (let end = limit; end >= minimum; end--) {
    if (!punctuation.test(characters[end - 1])) continue;
    return end;
  }
  return 0;
}

export function splitForSpeech(markdown) {
  const text = markdown
    .replace(/^[ \t]*(?:\x60{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*(?:\x60{3,}|~{3,})[ \t]*$/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/[^\s，。？！；]+/g, '')
    .replace(/^[ \t]{0,3}(?:#{1,6}|>|[-+*]|\d+\.)[ \t]+/gm, '')
    .replace(/[\x60*_]/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim();
  if (!SPEAKABLE.test(text)) return [];

  const characters = [...text];
  if (characters.length <= MAX_SPEECH_CHARS && characters.filter(character => SPEAKABLE.test(character)).length <= 50) {
    return [text];
  }

  const chunks = [];
  let start = 0;
  while (start < characters.length) {
    const first = chunks.length === 0;
    const limit = Math.min(characters.length, start + (first ? 24 : 55));
    const minimum = start + (first ? 12 : 24);
    let end = limit;
    if (limit < characters.length) {
      end = findBoundary(characters, start, minimum, limit, SENTENCE_END)
        || findBoundary(characters, start, minimum, limit, CLAUSE_END)
        || limit;
    }
    const chunk = characters.slice(start, end).join('').trim();
    if (SPEAKABLE.test(chunk)) chunks.push(chunk);
    start = end;
  }
  return chunks;
}
