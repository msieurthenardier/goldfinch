'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createUnloadGuard, PENDING_TTL_MS, BYPASS_TTL_MS, CONFIRM_TIMEOUT_MS } = require('../../src/main/unload-guard');

const tick = () => new Promise((r) => setImmediate(r));

function makeGuard(overrides = {}) {
  const clock = { t: 1000 };
  const timers = [];
  const dialogs = [];
  const traces = [];
  const watchers = [];
  const guard = createUnloadGuard({
    showConfirm: (win, options, signal) =>
      new Promise((resolve, reject) => {
        const d = { win, options, signal, resolve, reject };
        dialogs.push(d);
      }),
    watch: (sender, win, onGone) => {
      const w = { sender, win, onGone, disposed: false };
      watchers.push(w);
      return () => {
        w.disposed = true;
      };
    },
    now: () => clock.t,
    setTimeout: (fn, ms) => {
      const timer = { fn, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeout: (timer) => {
      timer.cleared = true;
    },
    logger: { warn() {} },
    trace: (line) => traces.push(line),
    ...overrides
  });
  return { guard, clock, timers, dialogs, traces, watchers };
}

function makeEvent() {
  return {
    prevented: 0,
    preventDefault() {
      this.prevented += 1;
    }
  };
}

const win = () => ({ id: 1 });
const info = (w, extra = {}) => ({
  wcId: 7,
  win: w,
  url: 'https://shop.example.test/cart',
  sender: { id: 7 },
  ...extra
});

test('(a) operator verb + guard: no preventDefault, one dialog with the fixed text, parented on the window', async () => {
  const t = makeGuard();
  const w = win();
  t.guard.noteOperatorVerb(7, () => {});
  const ev = makeEvent();
  assert.equal(t.guard.onWillPreventUnload(ev, info(w)), 'asked');
  assert.equal(ev.prevented, 0);
  await tick();
  assert.equal(t.dialogs.length, 1);
  const d = t.dialogs[0];
  assert.equal(d.win, w);
  assert.equal(d.options.title, 'Leave page?');
  assert.equal(d.options.message, 'Leave shop.example.test?');
  assert.equal(d.options.detail, 'Changes you made may not be saved.');
  assert.deepEqual(d.options.buttons, ['Stay', 'Leave']);
  assert.equal(d.options.defaultId, 0);
  assert.equal(d.options.cancelId, 0);
  assert.equal(d.options.noLink, true);
  assert.ok(d.signal instanceof AbortSignal);
});

test('(b) Leave: replay once, next event within 5 s proceeds and consumes the bypass; a second does not', async () => {
  const t = makeGuard();
  const w = win();
  let replays = 0;
  t.guard.noteOperatorVerb(7, () => {
    replays += 1;
    // the replay re-enters the verb path, which notes itself again
    t.guard.noteOperatorVerb(7, () => {});
  });
  t.guard.onWillPreventUnload(makeEvent(), info(w));
  await tick();
  t.dialogs[0].resolve({ response: 1 });
  await tick();
  assert.equal(replays, 1);
  t.clock.t += 1000;
  const second = makeEvent();
  assert.equal(t.guard.onWillPreventUnload(second, info(w)), 'proceed-bypass');
  assert.equal(second.prevented, 1);
  // bypass consumed AND the replay's own pending record cleared: a third event is DR3
  const third = makeEvent();
  assert.equal(t.guard.onWillPreventUnload(third, info(w)), 'none');
  assert.equal(third.prevented, 0);
  assert.ok(t.traces.includes('[unload-guard] decision=asked outcome=leave'));
  assert.ok(t.traces.includes('[unload-guard] decision=proceed-bypass'));
});

test('(c) Stay: no replay, no bypass', async () => {
  const t = makeGuard();
  let replays = 0;
  t.guard.noteOperatorVerb(7, () => {
    replays += 1;
  });
  t.guard.onWillPreventUnload(makeEvent(), info(win()));
  await tick();
  t.dialogs[0].resolve({ response: 0 });
  await tick();
  assert.equal(replays, 0);
  const ev = makeEvent();
  t.guard.onWillPreventUnload(ev, info(win()));
  assert.equal(ev.prevented, 0);
  assert.ok(t.traces.includes('[unload-guard] decision=asked outcome=stay'));
});

test('(d) automation verb: preventDefault, no dialog', async () => {
  const t = makeGuard();
  t.guard.noteAutomationVerb(7);
  const ev = makeEvent();
  assert.equal(t.guard.onWillPreventUnload(ev, info(win())), 'proceed-automation');
  assert.equal(ev.prevented, 1);
  await tick();
  assert.equal(t.dialogs.length, 0);
});

test('(e) latest noted wins between operator and automation', async () => {
  const t = makeGuard();
  t.guard.noteOperatorVerb(7, () => {});
  t.guard.noteAutomationVerb(7);
  const a = makeEvent();
  assert.equal(t.guard.onWillPreventUnload(a, info(win())), 'proceed-automation');
  t.guard.noteAutomationVerb(7);
  t.guard.noteOperatorVerb(7, () => {});
  const b = makeEvent();
  assert.equal(t.guard.onWillPreventUnload(b, info(win())), 'asked');
  assert.equal(b.prevented, 0);
});

test('(f) no record: no preventDefault, no dialog, traced none', async () => {
  const t = makeGuard();
  const ev = makeEvent();
  assert.equal(t.guard.onWillPreventUnload(ev, info(win())), 'none');
  assert.equal(ev.prevented, 0);
  await tick();
  assert.equal(t.dialogs.length, 0);
  assert.deepEqual(t.traces, ['[unload-guard] decision=none']);
});

test('(g) busy window: a second request is Stay with no second dialog', async () => {
  const t = makeGuard();
  const w = win();
  t.guard.noteOperatorVerb(7, () => {});
  t.guard.onWillPreventUnload(makeEvent(), info(w));
  t.guard.noteOperatorVerb(8, () => {});
  const ev = makeEvent();
  assert.equal(t.guard.onWillPreventUnload(ev, info(w, { wcId: 8 })), 'busy');
  assert.equal(ev.prevented, 0);
  await tick();
  assert.equal(t.dialogs.length, 1);
  assert.ok(t.traces.includes('[unload-guard] decision=busy'));
});

async function openedWith(t, replay) {
  const w = win();
  t.guard.noteOperatorVerb(7, replay);
  t.guard.onWillPreventUnload(makeEvent(), info(w));
  await tick();
  return { w, d: t.dialogs[t.dialogs.length - 1] };
}

for (const [label, trigger] of [
  ['commit / destroyed / window close (the watch fires)', (t) => t.watchers[0].onGone()],
  ['a new operator verb on the tab', (t) => t.guard.noteOperatorVerb(7, () => {})],
  ['tabInactive', (t) => t.guard.tabInactive(7)],
  ['the 60 s timer', (t) => t.timers.find((x) => x.ms === CONFIRM_TIMEOUT_MS).fn()]
]) {
  test(`(h) abort by ${label}: the signal fires and a later Leave never replays`, async () => {
    const t = makeGuard();
    let replays = 0;
    const { w, d } = await openedWith(t, () => {
      replays += 1;
    });
    trigger(t);
    assert.equal(d.signal.aborted, true);
    d.resolve({ response: 1 }); // the promise may still settle Leave later
    await tick();
    assert.equal(replays, 0);
    assert.ok(t.watchers[0].disposed);
    // the slot is released on the abort
    t.guard.noteOperatorVerb(9, () => {});
    assert.equal(t.guard.onWillPreventUnload(makeEvent(), info(w, { wcId: 9 })), 'asked');
  });
}

test('(h) the 60 s abort traces timeout; destroyed `forget` leaves nothing behind', async () => {
  const t = makeGuard();
  await openedWith(t, () => {});
  t.timers.find((x) => x.ms === CONFIRM_TIMEOUT_MS).fn();
  assert.ok(t.traces.includes('[unload-guard] decision=asked outcome=timeout'));
  t.guard.noteAutomationVerb(7);
  t.guard.forget(7);
  assert.equal(t.guard.onWillPreventUnload(makeEvent(), info(win())), 'none');
});

test('(h) settled never touches an open dialog (the cancelled attempt fires did-stop-loading while it is up)', async () => {
  const t = makeGuard();
  const { d } = await openedWith(t, () => {});
  t.guard.settled(7);
  assert.equal(d.signal.aborted, false);
});

test('(i) pending record expires after 3 s; bypass after 5 s; single-use', async () => {
  const t = makeGuard();
  t.guard.noteAutomationVerb(7);
  t.clock.t += PENDING_TTL_MS + 1;
  const stale = makeEvent();
  assert.equal(t.guard.onWillPreventUnload(stale, info(win())), 'none');
  assert.equal(stale.prevented, 0, 'a stale automation record does not bypass a page-initiated guard');

  t.guard.noteAutomationVerb(7);
  assert.equal(t.guard.onWillPreventUnload(makeEvent(), info(win())), 'proceed-automation');
  assert.equal(t.guard.onWillPreventUnload(makeEvent(), info(win())), 'none', 'single-use');

  // bypass expiry
  let replays = 0;
  const { d } = await openedWith(t, () => {
    replays += 1;
  });
  d.resolve({ response: 1 });
  await tick();
  assert.equal(replays, 1);
  t.clock.t += BYPASS_TTL_MS + 1;
  const late = makeEvent();
  assert.equal(t.guard.onWillPreventUnload(late, info(win())), 'none');
  assert.equal(late.prevented, 0);
});

test('stop clears the pending record', () => {
  const t = makeGuard();
  t.guard.noteAutomationVerb(7);
  t.guard.clearPending(7);
  assert.equal(t.guard.onWillPreventUnload(makeEvent(), info(win())), 'none');
});

test('(j) the host is cleaned; `this page` for no host', async () => {
  const t = makeGuard();
  t.guard.noteOperatorVerb(7, () => {});
  t.guard.onWillPreventUnload(makeEvent(), info(win(), { url: 'https://xn--e\u202Evil.test/' }));
  await tick();
  assert.ok(!/[\u202E]/.test(t.dialogs[0].options.message));
  for (const url of ['', 'about:blank', 'not a url', undefined]) {
    const t2 = makeGuard();
    t2.guard.noteOperatorVerb(7, () => {});
    t2.guard.onWillPreventUnload(makeEvent(), info(win(), { url }));
    await tick();
    assert.equal(t2.dialogs[0].options.message, 'Leave this page?', String(url));
  }
});

test('(k) every method rejects a non-integer wcId and malformed input without throwing', () => {
  const t = makeGuard();
  for (const bad of [1.5, '7', null, undefined, NaN, {}, [], 7n]) {
    t.guard.noteOperatorVerb(bad, () => {});
    t.guard.noteAutomationVerb(bad);
    t.guard.clearPending(bad);
    t.guard.settled(bad);
    t.guard.forget(bad);
    t.guard.tabInactive(bad);
    assert.equal(t.guard.onWillPreventUnload(makeEvent(), { wcId: bad, win: win() }), 'none');
  }
  t.guard.noteOperatorVerb(7, 'not a function');
  for (const ev of [null, undefined, {}, { preventDefault: 1 }, 'x']) {
    assert.equal(t.guard.onWillPreventUnload(ev, info(win())), 'none');
  }
  for (const i of [null, undefined, 5, 'x', {}]) {
    assert.equal(t.guard.onWillPreventUnload(makeEvent(), i), 'none');
  }
  // an operator record with a malformed window is Stay (never a dialog, never preventDefault)
  for (const w of [null, undefined, 'win', 3]) {
    t.guard.noteOperatorVerb(7, () => {});
    const ev = makeEvent();
    assert.equal(t.guard.onWillPreventUnload(ev, info(w)), 'none');
    assert.equal(ev.prevented, 0);
  }
  // a throwing preventDefault is swallowed
  t.guard.noteAutomationVerb(7);
  assert.equal(
    t.guard.onWillPreventUnload(
      {
        preventDefault() {
          throw new Error('x');
        }
      },
      info(win())
    ),
    'none'
  );
});

test('(l) showConfirm rejecting or throwing is Stay and releases the slot', async () => {
  for (const make of [
    () => Promise.reject(new Error('boom')),
    () => {
      throw new Error('sync boom');
    }
  ]) {
    const t = makeGuard({ showConfirm: make });
    const w = win();
    let replays = 0;
    t.guard.noteOperatorVerb(7, () => {
      replays += 1;
    });
    t.guard.onWillPreventUnload(makeEvent(), info(w));
    await tick();
    await tick();
    assert.equal(replays, 0);
    t.guard.noteOperatorVerb(7, () => {});
    assert.equal(t.guard.onWillPreventUnload(makeEvent(), info(w)), 'asked', 'slot released');
  }
});

test('a throwing watch dep is an aborted Stay with the slot released', async () => {
  const t = makeGuard({
    watch: () => {
      throw new Error('no emitter');
    }
  });
  const w = win();
  t.guard.noteOperatorVerb(7, () => {});
  t.guard.onWillPreventUnload(makeEvent(), info(w));
  await tick();
  assert.equal(t.dialogs.length, 0);
  t.guard.noteOperatorVerb(7, () => {});
  assert.equal(t.guard.onWillPreventUnload(makeEvent(), info(w)), 'asked');
});

test('a throwing replay is logged and swallowed', async () => {
  const warned = [];
  const t = makeGuard({ logger: { warn: (...a) => warned.push(a) } });
  const { d } = await openedWith(t, () => {
    throw new Error('replay boom');
  });
  d.resolve({ response: 1 });
  await tick();
  assert.equal(warned.length, 1);
});

test('the trace never carries a URL, host or title', async () => {
  const t = makeGuard();
  const { d } = await openedWith(t, () => {});
  d.resolve({ response: 1 });
  await tick();
  for (const line of t.traces) assert.match(line, /^\[unload-guard\] decision=[a-z-]+( outcome=[a-z]+)?$/);
  assert.ok(!t.traces.join('\n').includes('example'));
});

async function leave(t, w) {
  t.guard.noteOperatorVerb(7, () => {});
  t.guard.onWillPreventUnload(makeEvent(), info(w));
  await tick();
  t.dialogs[0].resolve({ response: 1 });
  await tick();
}

test('(j) an armed bypass is dropped by a main-frame commit with no replay event', async () => {
  const t = makeGuard();
  const w = win();
  await leave(t, w);
  t.guard.committed(7);
  const later = makeEvent();
  assert.equal(t.guard.onWillPreventUnload(later, info(w)), 'none');
  assert.equal(later.prevented, 0);
});

test('(k) Leave then the replay event is bypassed, and the later commit changes nothing', async () => {
  const t = makeGuard();
  const w = win();
  await leave(t, w);
  const replay = makeEvent();
  assert.equal(t.guard.onWillPreventUnload(replay, info(w)), 'proceed-bypass');
  assert.equal(replay.prevented, 1);
  t.guard.committed(7);
  t.guard.committed('x');
});

test('(l) settled does not drop the bypass', async () => {
  const t = makeGuard();
  const w = win();
  await leave(t, w);
  t.guard.settled(7);
  assert.equal(t.guard.onWillPreventUnload(makeEvent(), info(w)), 'proceed-bypass');
});
