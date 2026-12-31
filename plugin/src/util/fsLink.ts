// exFAT and some network folders have no hard links. Windows exFAT reports that as EISDIR (libuv's ERROR_INVALID_FUNCTION).
const codes = ['ENOTSUP','EOPNOTSUPP','EXDEV','EPERM','ENOSYS','EMLINK','EINVAL','EISDIR'];
export const cannotLink = (error: unknown) => codes.includes((error as NodeJS.ErrnoException).code ?? '');

type Disk = Pick<typeof import('node:fs/promises'),'link'|'copyFile'|'unlink'>;
// Publish a finished file without ever replacing one that appeared meanwhile.
export async function publish(disk: Disk, temp: string, target: string) {
  try { return await disk.link(temp,target); }
  catch (error) { if (!cannotLink(error)) throw error; }
  try { await disk.copyFile(temp,target,1); } // COPYFILE_EXCL
  catch (error) {
    // Only our own partial copy may go. EEXIST means the target is someone else's.
    if ((error as NodeJS.ErrnoException).code === 'ENOSPC') await disk.unlink(target).catch(()=>{});
    throw error;
  }
}
