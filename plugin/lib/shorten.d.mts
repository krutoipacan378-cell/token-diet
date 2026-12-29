export type Variant = { text: string; saved: number; share: number }
export const LONG: number
export const ASK: string
export function tokensOf(chars: number): number
export function shorten(draft: string): Variant | null
export function acceptRewrite(draft: string, reply: string): Variant | null
