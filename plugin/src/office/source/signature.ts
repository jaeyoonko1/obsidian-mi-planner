export const isZip = (b: Uint8Array) => b[0] === 80 && b[1] === 75 && b[2] === 3 && b[3] === 4;
