import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  clearUnsavedWork,
  getUnsavedWork,
  hasUnsavedWork,
  registerUnsavedWork,
} from '../src/lib/unsaved-work';

describe('unsaved work registry', () => {
  it('tracks registered and cleared work', () => {
    assert.equal(hasUnsavedWork(), false);
    registerUnsavedWork('a', 'đơn hàng chưa lưu');
    registerUnsavedWork('b', 'thanh toán đang nhập');
    assert.equal(hasUnsavedWork(), true);
    assert.deepEqual(getUnsavedWork(), ['đơn hàng chưa lưu', 'thanh toán đang nhập']);
    clearUnsavedWork('a');
    assert.deepEqual(getUnsavedWork(), ['thanh toán đang nhập']);
    clearUnsavedWork('b');
    assert.equal(hasUnsavedWork(), false);
  });

  it('re-registration under the same id replaces rather than duplicates', () => {
    registerUnsavedWork('a', 'x');
    registerUnsavedWork('a', 'x');
    assert.equal(getUnsavedWork().length, 1);
    clearUnsavedWork('a');
  });
});
