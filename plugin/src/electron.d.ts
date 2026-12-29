declare module 'electron' {
  export const shell: { openExternal(url: string): Promise<void>; openPath(path: string): Promise<string> };
  export const remote: { shell: { trashItem(path:string):Promise<void> } } | undefined;
  export const webFrame: { getZoomLevel(): number };
  export const webUtils: { getPathForFile(file: File): string } | undefined;
}
