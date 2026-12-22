export const mathNS = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
export const drawingNS = 'http://schemas.openxmlformats.org/drawingml/2006/main';

export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function pairs(names: string, values: string): Map<string, string> {
  const chars = [...values];
  return new Map(names.split(' ').map((name, i) => [name, chars[i]]));
}

export const symbols = new Map([
  ...pairs('alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi omicron pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega',
    'αβγδϵεζηθϑικλμνξοπϖρϱσςτυϕφχψω'),
  ...pairs('Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega', 'ΓΔΘΛΞΠΣΥΦΨΩ'),
  ...pairs('pm mp times div cdot ast circ bullet star oplus otimes cap cup wedge vee', '±∓×÷⋅∗∘∙⋆⊕⊗∩∪∧∨'),
  ...pairs('le ge ne approx sim simeq equiv propto ll gg in notin ni subset supset subseteq supseteq perp parallel', '≤≥≠≈∼≃≡∝≪≫∈∉∋⊂⊃⊆⊇⊥∥'),
  ...pairs('infty partial nabla forall exists neg emptyset angle degree ell hbar prime ldots cdots vdots ddots', '∞∂∇∀∃¬∅∠°ℓℏ′…⋯⋮⋱'),
  ...pairs('to leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow mapsto uparrow downarrow longrightarrow longleftarrow Longrightarrow Longleftrightarrow', '→←↔⇒⇐⇔↦↑↓⟶⟵⟹⟺'),
  ...pairs('langle rangle lfloor rfloor lceil rceil Vert', '⟨⟩⌊⌋⌈⌉‖'),
  ...pairs(', : ; quad', '\u2009\u205f\u2004\u2003'),
]);
export const aliases = new Map(Object.entries({
  leq: 'le', geq: 'ge', neq: 'ne', rightarrow: 'to', implies: 'Rightarrow', iff: 'Leftrightarrow',
  land: 'wedge', lor: 'vee', dots: 'ldots', lVert: 'Vert', rVert: 'Vert', '|': 'Vert',
  lvert: '|', rvert: '|', vert: '|', lbrace: '{', rbrace: '}',
}));
export const accents = pairs('hat check breve acute grave tilde bar vec dot ddot', '\u0302\u030c\u0306\u0301\u0300\u0303\u0304\u20d7\u0307\u0308');
export const operators = pairs('sum prod coprod int iint iiint oint bigcup bigcap', '∑∏∐∫∬∭∮⋃⋂');
export const functions = new Set('sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh log ln exp det gcd dim arg max min sup inf lim'.split(' '));
export const fences = new Map(Object.entries({
  pmatrix: '()', bmatrix: '[]', Bmatrix: '{}', vmatrix: '||', Vmatrix: '‖‖', cases: '{',
}));
export function reverse(map: Map<string, string>): Map<string, string> {
  return new Map([...map].map(([key, value]) => [value, key]));
}