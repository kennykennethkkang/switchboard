export const isYesNo = (question: string) => /^(should|shall|do|does|did|can|could|would|will|is|are|want|may|okay|ok)\b/i.test(question.trim())
/** A question the chat asked in its reply, not a dialog waiting in its terminal. */
export const canReply = (question: string) => question.trim().endsWith('?')
export const replyFor = (choice: 'yes' | 'no') => choice === 'yes' ? 'Yes' : 'No'
