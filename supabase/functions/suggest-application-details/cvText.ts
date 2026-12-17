export function comparableText(value: string) {
  return value.normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function quoteAppearsInCv(quote: string, cvText: string) {
  const normalizedQuote = comparableText(quote);
  return normalizedQuote.length >= 3 && comparableText(cvText).includes(normalizedQuote);
}
