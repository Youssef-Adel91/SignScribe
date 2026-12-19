/**
 * What a person can do to their words with the hand (point and hold) in the "My words" panel, and from the review
 * screen. Sent through the machine as { type: 'CONTENT', action } so the study logger and the tests see it like
 * every other gesture; src/content/ContentBridge.tsx turns it into a change of the store.
 */
export type ContentAction =
  /** hide a built-in word, or show it again */
  | { kind: 'toggleHide'; key: string }
  /** first step of deleting one of the user's words: the panel asks "really delete?" */
  | { kind: 'askDelete'; key: string }
  | { kind: 'confirmDelete' }
  | { kind: 'cancelDelete' }
  /** one place up in the list */
  | { kind: 'moveUp'; key: string }
  /** undo the last change */
  | { kind: 'undo' }
  /** add the words of the current message (spelt with the letter flow) to this place */
  | { kind: 'saveWords'; words: string[] };
