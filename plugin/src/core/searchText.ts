const initials = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';

export function searchKeys(text:string) {
  const compact = text.normalize('NFC').toLowerCase().replace(/\s/g,'');
  const initial = compact.replace(/[가-힣]/g,ch=>initials[Math.floor((ch.charCodeAt(0)-0xac00)/588)]);
  return {compact,initial};
}

export function matchesKeys(keys:ReturnType<typeof searchKeys>, compactQuery:string) {
  return !!compactQuery && (keys.compact.includes(compactQuery) || keys.initial.includes(compactQuery));
}
