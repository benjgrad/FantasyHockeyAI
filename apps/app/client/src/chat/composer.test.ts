import { describe, expect, it } from 'vitest';
import { composerNotice } from './composer';

describe('composerNotice (D-049)', () => {
  it('says nothing when the chat can send', () => {
    expect(composerNotice({ streaming: false, held: false })).toBeNull();
    expect(composerNotice({ streaming: false, held: true })).toBeNull();
  });

  it('while a reply runs, says why Send is unavailable and points at Stop', () => {
    expect(composerNotice({ streaming: true, held: false })).toMatch(/still being written.*Stop/);
  });

  it('a message sent while a reply runs is kept, and the box says so', () => {
    expect(composerNotice({ streaming: true, held: true })).toMatch(/^Your message is kept/);
  });
});
