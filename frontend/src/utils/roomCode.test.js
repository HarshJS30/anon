import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidRoomCode, normalizeRoomCode } from './roomCode.js';

test('room code normalization trims spaces and lowercases codes', () => {
    assert.equal(normalizeRoomCode(' ABCDEF123456 '), 'abcdef123456');
});

test('room code validation accepts exactly 12 hexadecimal characters', () => {
    assert.equal(isValidRoomCode('abcdef123456'), true);
    assert.equal(isValidRoomCode('ABCDEF123456'), false);
    assert.equal(isValidRoomCode('abcdef12345'), false);
    assert.equal(isValidRoomCode('abcdef1234567'), false);
    assert.equal(isValidRoomCode('abcdef12345z'), false);
});
