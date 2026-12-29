/**
 * What the message box says while it cannot send. One reply runs per chat at a time, so while a
 * reply is being written (including one this page reattached to after a reload), Send is
 * replaced by Stop. Pressing Enter then must never do nothing silently: the box says why, keeps
 * the text, and points at Stop (D-049).
 */
export function composerNotice(s: { streaming: boolean; held: boolean }): string | null {
  if (!s.streaming) return null;
  return s.held
    ? 'Your message is kept: a reply is still being written. Stop it to send yours now.'
    : 'A reply is still being written. Stop it to send a new message.';
}
