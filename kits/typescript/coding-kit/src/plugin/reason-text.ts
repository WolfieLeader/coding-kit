/** Characters that each stand for a syllable or a word: `类型有误` says as much as "wrong type". */
const DENSE_CHAR = /[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}]/gu;

/** How long a text is in letters: a character of Chinese, Japanese or Korean counts as three. */
export function textLength(text: string): number {
  return text.length + 2 * (text.match(DENSE_CHAR)?.length ?? 0);
}
