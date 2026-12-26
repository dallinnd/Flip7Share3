import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreHand } from '../scoring.mjs';

const hand = (usedCards, extras = {}) => ({usedCards, bonuses: [], ...extras});
test('original keeps its multiplier, positive bonuses and Flip 7', () => {
  assert.equal(scoreHand(hand([1, 2, 3], {mult: 2, bonuses: [4, 10]})), 26);
  assert.equal(scoreHand(hand([0, 1, 2, 3, 4, 5, 6])), 36);
});
test('revenge halves and rounds down, then subtracts each modifier', () => {
  assert.equal(scoreHand(hand([13, 12, 10], {divide2: true, bonuses: [4]}), 'revenge'), 13);
  assert.equal(scoreHand(hand([13, 12], {bonuses: [4, 4]}), 'revenge'), 17);
  assert.equal(scoreHand(hand([2], {bonuses: [10]}), 'revenge'), 0);
});
test('zero forces zero except on Flip 7', () => {
  assert.equal(scoreHand(hand([0, 12, 13]), 'revenge'), 0);
  assert.equal(scoreHand(hand([0, 1, 2, 3, 4, 5, 6]), 'revenge'), 36);
});
test('Lucky 13 and a normal 13 each count and score toward seven cards', () => {
  assert.equal(scoreHand(hand([13, 1, 2, 3, 4, 5], {lucky13: true}), 'revenge'), 56);
  assert.equal(scoreHand(hand([13], {lucky13: true}), 'revenge'), 26);
});
test('standard Revenge clamps modifiers before the bonus', () => {
  assert.equal(scoreHand(hand([1, 2, 3, 4, 5, 6, 7], {divide2: true, bonuses: [10, 10]}), 'revenge'), 15);
});
test('a bust always scores zero', () => {
  assert.equal(scoreHand(hand([1, 2, 3, 4, 5, 6, 7], {busted: true}), 'revenge'), 0);
  assert.equal(scoreHand(hand([12], {busted: true, mult: 2, bonuses: [10]})), 0);
});
