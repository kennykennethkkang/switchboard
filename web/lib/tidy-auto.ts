/** Auto Tidy skips short text and slash commands: a few words gain nothing, and a command's words are its arguments. */
export const tidyWorth = (t: string) => t.trim().length >= 12 && !/^\//.test(t.trim())
