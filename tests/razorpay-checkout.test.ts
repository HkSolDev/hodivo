import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractSessionEmail,
  fetchSignedInEmail,
} from '../lib/advertise/session-email';
import { openRazorpayCheckout } from '../app/advertise/razorpay-checkout';

interface FakeScript {
  src: string;
  listeners: Map<string, Set<() => void>>;
  removed: boolean;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
  remove: () => void;
  emit: (type: string) => void;
}

function setupBrowserDom(context: test.TestContext) {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalDocument = (globalThis as { document?: unknown }).document;
  const appendedScripts: FakeScript[] = [];
  const windowObj: Record<string, unknown> = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };

  const documentObj = {
    createElement(tag: string): FakeScript {
      assert.equal(tag, 'script');
      const listeners = new Map<string, Set<() => void>>();
      const script: FakeScript = {
        src: '',
        listeners,
        removed: false,
        addEventListener(type, listener) {
          const set = listeners.get(type) ?? new Set<() => void>();
          set.add(listener);
          listeners.set(type, set);
        },
        removeEventListener(type, listener) {
          listeners.get(type)?.delete(listener);
        },
        remove() {
          script.removed = true;
        },
        emit(type) {
          for (const listener of [...(listeners.get(type) ?? [])]) {
            listener();
          }
        },
      };
      return script;
    },
    head: {
      appendChild(script: FakeScript) {
        appendedScripts.push(script);
        return script;
      },
    },
  };

  (globalThis as { window?: unknown }).window = windowObj;
  (globalThis as { document?: unknown }).document = documentObj;
  context.after(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
    if (originalDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = originalDocument;
    }
  });

  return { windowObj, appendedScripts };
}

test('loadRazorpayCheckout reuses one in-flight promise and appends one script tag', async (context) => {
  const { windowObj, appendedScripts } = setupBrowserDom(context);
  const { loadRazorpayCheckout } =
    await import('../app/advertise/razorpay-checkout?case=concurrent');

  class MockRazorpay {
    open() {}
  }

  const first = loadRazorpayCheckout();
  const second = loadRazorpayCheckout();
  assert.equal(first, second);
  assert.equal(appendedScripts.length, 1);

  windowObj.Razorpay = MockRazorpay;
  appendedScripts[0]?.emit('load');

  const [loadedFirst, loadedSecond] = await Promise.all([first, second]);
  assert.equal(loadedFirst, MockRazorpay);
  assert.equal(loadedSecond, MockRazorpay);
});

test('loadRazorpayCheckout clears cached promise on error and succeeds on retry', async (context) => {
  const { windowObj, appendedScripts } = setupBrowserDom(context);
  const { loadRazorpayCheckout } =
    await import('../app/advertise/razorpay-checkout?case=retry');

  class MockRazorpay {
    open() {}
  }

  const failedAttempt = loadRazorpayCheckout();
  assert.equal(appendedScripts.length, 1);
  appendedScripts[0]?.emit('error');
  await assert.rejects(failedAttempt, /Could not load Razorpay Checkout/);
  assert.equal(appendedScripts[0]?.removed, true);

  const retryAttempt = loadRazorpayCheckout();
  assert.equal(appendedScripts.length, 2);
  windowObj.Razorpay = MockRazorpay;
  appendedScripts[1]?.emit('load');

  assert.equal(await retryAttempt, MockRazorpay);
});

test('loadRazorpayCheckout returns window.Razorpay immediately when already loaded', async (context) => {
  const { windowObj, appendedScripts } = setupBrowserDom(context);
  const { loadRazorpayCheckout } =
    await import('../app/advertise/razorpay-checkout?case=already-loaded');

  class MockRazorpay {
    open() {}
  }
  windowObj.Razorpay = MockRazorpay;

  const loaded = await loadRazorpayCheckout();
  assert.equal(loaded, MockRazorpay);
  assert.equal(appendedScripts.length, 0);
});

test('openRazorpayCheckout includes trimmed email prefill when provided and omits when blank or missing', async () => {
  const receivedOptions: Array<Record<string, unknown>> = [];
  const sampleOrder = {
    id: 'order_123',
    key: 'rzp_test_123',
    amount: 10000,
    currency: 'INR' as const,
  };
  const sampleCallback = {
    razorpay_order_id: 'order_123',
    razorpay_payment_id: 'pay_456',
    razorpay_signature: 'sig_789',
  };

  class CapturingRazorpay {
    private options: {
      handler: (callback: typeof sampleCallback) => void;
      modal: { ondismiss: () => void };
    } & Record<string, unknown>;

    constructor(
      options: {
        handler: (callback: typeof sampleCallback) => void;
        modal: { ondismiss: () => void };
      } & Record<string, unknown>,
    ) {
      this.options = options;
      receivedOptions.push(options);
    }

    open() {
      if (receivedOptions.length === 1) {
        this.options.handler(sampleCallback);
      } else {
        this.options.modal.ondismiss();
      }
    }
  }

  const paid = await openRazorpayCheckout(
    CapturingRazorpay as never,
    sampleOrder,
    '  user@example.com  ',
  );
  assert.deepEqual(paid, sampleCallback);
  assert.deepEqual(receivedOptions[0]?.prefill, { email: 'user@example.com' });
  assert.deepEqual(receivedOptions[0]?.retry, { enabled: false });

  const dismissedBlank = await openRazorpayCheckout(
    CapturingRazorpay as never,
    sampleOrder,
    '   ',
  );
  assert.equal(dismissedBlank, undefined);
  assert.equal('prefill' in (receivedOptions[1] ?? {}), false);
  assert.deepEqual(receivedOptions[1]?.retry, { enabled: false });

  const dismissedMissing = await openRazorpayCheckout(
    CapturingRazorpay as never,
    sampleOrder,
  );
  assert.equal(dismissedMissing, undefined);
  assert.equal('prefill' in (receivedOptions[2] ?? {}), false);
});

test('extractSessionEmail trims valid emails and rejects missing, blank, or non-string emails', () => {
  assert.equal(
    extractSessionEmail({ user: { email: '  founder@hodivo.app  ' } }),
    'founder@hodivo.app',
  );
  assert.equal(extractSessionEmail({ user: { email: '   ' } }), undefined);
  assert.equal(extractSessionEmail({ user: { email: 42 } }), undefined);
  assert.equal(extractSessionEmail({ user: {} }), undefined);
  assert.equal(extractSessionEmail(null), undefined);
});

test('fetchSignedInEmail skips fetch when cookie is missing and returns undefined on errors', async () => {
  let fetchCalls = 0;
  const countingFetch: typeof fetch = async () => {
    fetchCalls += 1;
    return Response.json({ user: { email: '  user@hodivo.app ' } });
  };

  assert.equal(
    await fetchSignedInEmail(null, 'http://127.0.0.1:8081', countingFetch),
    undefined,
  );
  assert.equal(fetchCalls, 0);

  assert.equal(
    await fetchSignedInEmail(
      new Headers({ cookie: 'sid=abc' }),
      'http://127.0.0.1:8081',
      countingFetch,
    ),
    'user@hodivo.app',
  );
  assert.equal(fetchCalls, 1);

  const nonOkFetch: typeof fetch = async () =>
    new Response('unauthorized', { status: 401 });
  assert.equal(
    await fetchSignedInEmail(
      new Headers({ cookie: 'sid=abc' }),
      'http://127.0.0.1:8081',
      nonOkFetch,
    ),
    undefined,
  );

  const throwingFetch: typeof fetch = async () => {
    throw new Error('network down');
  };
  assert.equal(
    await fetchSignedInEmail(
      new Headers({ cookie: 'sid=abc' }),
      'http://127.0.0.1:8081',
      throwingFetch,
    ),
    undefined,
  );
});
