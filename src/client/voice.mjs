import React from 'react';
import { getReply } from '../core/speech.mjs';

const h = React.createElement;

export function createReadButton(voice) {
  return function ReadButton({ messageId, readReply }) {
    const state = React.useSyncExternalStore(voice.subscribe, voice.getSnapshot);
    const selection = React.useRef('');
    const engaged = state.id === messageId && ['loading', 'playing'].includes(state.phase);

    function selectedReply(button) {
      const picked = document.getSelection();
      if (!picked || picked.isCollapsed) return '';
      const turn = button.closest('[data-chat-turn]')?.dataset.chatTurn;
      const isReply = node => {
        const element = node?.nodeType === 1 ? node : node?.parentElement;
        return turn && element?.closest('[data-chat-turn]')?.dataset.chatTurn === turn
          && !element.closest('[data-message-bubble], [data-variant="think"], [data-step-process]');
      };
      return isReply(picked.anchorNode) && isReply(picked.focusNode) ? picked.toString() : '';
    }

    return h('span', { className: 'aha-read-action' },
      h('button', {
        type: 'button',
        className: 'aha-voice-button',
        title: '朗读回复或选中的正文',
        'data-aha-read': '',
        onPointerDown: event => { selection.current = selectedReply(event.currentTarget); },
        onClick: event => {
          const picked = selection.current || selectedReply(event.currentTarget);
          selection.current = '';
          void voice.read(messageId, picked || readReply?.(messageId) || '');
        },
      }, engaged ? '停止朗读' : '听阿哈念'),
      state.id === messageId && h('span', { className: 'aha-voice-action-status', role: 'status' }, state.message));
  };
}

export function getSessionReply(ctx, sessionId, messageId) {
  const entries = ctx.sessions?.binding?.(sessionId)?.session?.eventSource?.getSnapshot?.()?.entries;
  return getReply(entries, messageId);
}
