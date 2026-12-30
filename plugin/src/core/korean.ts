export function objectParticle(word: string): '을' | '를' {
  const last = word.trimEnd().normalize('NFC').slice(-1);
  const final = /[가-힣]/.test(last) ? (last.charCodeAt(0) - 0xac00) % 28 : /[013678]/.test(last);
  return final ? '을' : '를';
}
