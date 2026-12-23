declare module 'electron' {
  export const shell: { openExternal(url: string): Promise<void>; openPath(path: string): Promise<string> };
  export const webUtils: { getPathForFile(file: File): string } | undefined;
}
