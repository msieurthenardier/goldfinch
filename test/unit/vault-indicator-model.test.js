'use strict';

// Unit tests for the pure vault ("lock") indicator model (M12 Flight 2 Leg 2
// chrome-unlock, DD10). Maps the pushed `{ setUp, unlocked }` lock-state snapshot
// to the toolbar indicator's render model: hidden / locked / unlocked.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { buildVaultIndicatorModel } = require('../../src/shared/vault-indicator-model.js');

test('not set up → hidden (regardless of the unlocked flag)', () => {
  assert.deepEqual(buildVaultIndicatorModel({ setUp: false, unlocked: false }), {
    visible: false,
    state: 'locked',
    automationHeld: false,
    retiredLock: false
  });
  // A nonsensical unlocked-while-not-set-up snapshot still hides (visibility gates on setUp).
  assert.deepEqual(buildVaultIndicatorModel({ setUp: false, unlocked: true }), {
    visible: false,
    state: 'locked',
    automationHeld: false,
    retiredLock: false
  });
});

test('set up + locked → visible, locked', () => {
  assert.deepEqual(buildVaultIndicatorModel({ setUp: true, unlocked: false }), {
    visible: true,
    state: 'locked',
    automationHeld: false,
    retiredLock: false
  });
});

test('set up + unlocked → visible, unlocked', () => {
  assert.deepEqual(buildVaultIndicatorModel({ setUp: true, unlocked: true }), {
    visible: true,
    state: 'unlocked',
    automationHeld: false,
    retiredLock: false
  });
});

test('never throws on malformed / partial / missing input (defensive coercion)', () => {
  const hidden = { visible: false, state: 'locked', automationHeld: false, retiredLock: false };
  assert.deepEqual(buildVaultIndicatorModel(null), hidden);
  assert.deepEqual(buildVaultIndicatorModel(undefined), hidden);
  assert.deepEqual(buildVaultIndicatorModel({}), hidden);
  // Truthy-but-non-boolean fields coerce.
  assert.deepEqual(buildVaultIndicatorModel({ setUp: 1, unlocked: 'yes' }), {
    visible: true,
    state: 'unlocked',
    automationHeld: false,
    retiredLock: false
  });
});

test('automationHeld (Sortie 07): true only when set up AND locked AND held; coerces truthy non-booleans', () => {
  assert.deepEqual(buildVaultIndicatorModel({ setUp: false, unlocked: false, automationHeld: true }), {
    visible: false,
    state: 'locked',
    automationHeld: false,
    retiredLock: false
  });
  assert.equal(buildVaultIndicatorModel({ setUp: true, unlocked: false, automationHeld: true }).automationHeld, true);
  assert.equal(buildVaultIndicatorModel({ setUp: true, unlocked: true, automationHeld: true }).automationHeld, false);
  assert.equal(buildVaultIndicatorModel({ setUp: true, unlocked: false, automationHeld: false }).automationHeld, false);
  assert.equal(buildVaultIndicatorModel({ setUp: true, unlocked: false, automationHeld: 'yes' }).automationHeld, true);
  assert.doesNotThrow(() => buildVaultIndicatorModel({ automationHeld: {} }));
});

test('retiredLock (Mission 25 F1 leg 2): truth table over set up x locked x held x retired', () => {
  for (const setUp of [false, true]) {
    for (const unlocked of [false, true]) {
      for (const held of [false, true]) {
        for (const retired of [false, true]) {
          const m = buildVaultIndicatorModel({
            setUp,
            unlocked,
            automationHeld: held,
            retiredAdminLock: retired
          });
          assert.equal(
            m.retiredLock,
            setUp && retired,
            `setUp=${setUp} unlocked=${unlocked} held=${held} retired=${retired}`
          );
          assert.equal(m.automationHeld, setUp && !unlocked && held);
          assert.equal(m.visible, setUp);
        }
      }
    }
  }
  // Truthy non-booleans coerce; absence reads false; never throws.
  assert.equal(buildVaultIndicatorModel({ setUp: true, unlocked: true, retiredAdminLock: 'yes' }).retiredLock, true);
  assert.equal(buildVaultIndicatorModel({ setUp: true, unlocked: true }).retiredLock, false);
});
