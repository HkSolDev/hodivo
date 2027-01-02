import React, { useEffect, useRef, useState } from 'react';
import { PanelSkeleton, TypingDots } from './loading';
import { MathText } from './math-text';
import { useAiRequest, type AiTarget } from './use-ai-request';
import styles from './ai.module.css';

const WORDS = {
  en: {
    placeholder: 'Type your doubt',
    suggestions: [
      'Explain it more simply',
      'Give me a similar example',
      'Is there a faster method?',
    ],
  },
  hi: {
    placeholder: 'अपना सवाल लिखें',
    suggestions: [
      'इसे और आसान करके समझाइए',
      'ऐसा ही एक और उदाहरण दीजिए',
      'क्या कोई तेज़ तरीका है?',
    ],
  },
};
const DEVANAGARI = /[\u0900-\u097F]/;
const MAX_LENGTH = 500;

type Message = { role: string; text: string };
type Reply =
  | { status: 'ready'; reply: string; left: number }
  | { status: 'limit' | 'unavailable' | 'diagram' | 'failed' };

const NOTICES = {
  limit: 'No more messages today. Please come back tomorrow.',
  unavailable: 'Chat is not available right now.',
  diagram: 'Chat for diagram questions is coming later.',
  failed: 'No reply this time. Your message was not counted.',
};

export function ChatPanel({
  target,
  language,
  shownExplanation,
  onClose,
}: {
  target: AiTarget;
  language: 'en' | 'hi';
  shownExplanation: React.RefObject<string | undefined>;
  onClose: () => void;
}) {
  const { send, busy, error, setError } = useAiRequest(target);
  const [messages, setMessages] = useState<Message[]>([]);
  const [left, setLeft] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const loaded = useRef(false);
  const log = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  // Follow new replies unless the student scrolled up to read.
  const follow = useRef(true);

  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    void send<{ messages: Message[]; left: number }>('chat').then((history) => {
      if (!history) return;
      setMessages(history.messages);
      setLeft(history.left);
    });
  });

  useEffect(() => close.current?.focus(), []);

  useEffect(() => {
    if (log.current && follow.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [messages, pending]);

  async function ask(message: string) {
    if (!message.trim() || busy) return;
    // Show the question at once; the dots stand where the reply will appear.
    follow.current = true;
    setPending(message);
    if (message === draft) setDraft('');
    const result = await send<Reply>('chat', {
      message,
      explanationId: shownExplanation.current,
    });
    setPending(null);
    if (result?.status !== 'ready') {
      // Give the words back so they can be sent again.
      setDraft((typed) => (typed ? `${message} ${typed}` : message));
      if (result?.status === 'limit') setLeft(0);
      if (result) setError(NOTICES[result.status]);
      return;
    }
    setMessages((earlier) => [
      ...earlier,
      { role: 'user', text: message },
      { role: 'model', text: result.reply },
    ]);
    setLeft(result.left);
  }

  const closed = left === 0;
  // The suggestions speak the way the student last wrote.
  const lastAsked =
    pending ?? messages.findLast((message) => message.role === 'user')?.text;
  const words =
    WORDS[lastAsked ? (DEVANAGARI.test(lastAsked) ? 'hi' : 'en') : language];

  return (
    <section
      className={styles.chat}
      aria-label="Ask a question"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className={styles.chatTop}>
        <strong>
          Ask a question <span className="badge">Beta</span>
        </strong>
        <button
          ref={close}
          type="button"
          className={styles.close}
          aria-label="Close chat"
          onClick={onClose}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <div
        ref={log}
        className={styles.messages}
        role="log"
        aria-busy={busy}
        onScroll={({ currentTarget: box }) => {
          follow.current =
            box.scrollHeight - box.scrollTop - box.clientHeight < 40;
        }}
      >
        {messages.map((message, index) => (
          <div key={index} className={styles.message} data-role={message.role}>
            <MathText text={message.text} />
          </div>
        ))}
        {pending ? (
          <>
            <div className={styles.message} data-role="user">
              {pending}
            </div>
            <div className={styles.message} data-role="model">
              <TypingDots label="Writing a reply" />
            </div>
          </>
        ) : busy ? (
          <PanelSkeleton />
        ) : null}
      </div>
      {error ? (
        <p className="notice" role="status">
          {error}
        </p>
      ) : null}
      {/* Out of the way while typing, when the keyboard takes the room. */}
      <div className={styles.suggestions} hidden={draft !== ''}>
        {words.suggestions.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            className={styles.chip}
            disabled={busy || closed}
            onClick={() => void ask(suggestion)}
          >
            {suggestion}
          </button>
        ))}
      </div>
      <form
        className={styles.chatForm}
        onSubmit={(event) => {
          event.preventDefault();
          void ask(draft);
        }}
      >
        <input
          className={styles.input}
          aria-label="Your question"
          placeholder={words.placeholder}
          maxLength={MAX_LENGTH}
          value={draft}
          disabled={closed}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button
          type="submit"
          className="button button-primary button-auto"
          disabled={busy || closed || !draft.trim()}
        >
          Send
        </button>
      </form>
      <p className="small muted">
        {left === null ? '' : `${left} messages left today. `}Chats are saved
        and may be read to improve Hodivo. Don&apos;t type personal details.
      </p>
    </section>
  );
}
