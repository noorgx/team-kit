import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sum } from './src/calc.js';

test('sum of a few numbers', () => assert.equal(sum([2, 3, 4]), 9));
