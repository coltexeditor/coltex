import type { ProjectTree } from '@coltex/shared'

export type WriteFileOptions = { createOnly?: boolean; updateOnly?: boolean }

export type ProjectContent = string | Buffer | (() => Promise<Buffer>)

/**
 * Where project source files live. Project metadata and permissions are in
 * the database; this interface only deals with files. Drivers: local disk
 * (`local.ts`, the default) and S3-compatible buckets (`s3.ts`).
 */
export interface ProjectStore {
  /** Create a project directory with initial files and (possibly empty) folders. */
  createProject(id: string, files: ReadonlyMap<string, ProjectContent>, folders?: Iterable<string>): Promise<void>
  checkDeletable?(id: string): Promise<void>
  deleteProject(id: string): Promise<void>

  /** All files plus all folders (including empty ones). */
  listTree(id: string): Promise<ProjectTree>
  /** Cheap change check, without fetching the object's bytes. */
  fileVersion?(id: string, filePath: string): Promise<string | null>
  /** Verify a file exists and is readable without loading its contents; throws like `readFile` for missing files, folders and other errors. */
  checkFile(id: string, filePath: string): Promise<void>
  /** Freeze a source file for archival while holding the project lock. */
  snapshotFile?(id: string, filePath: string, destination: string): Promise<void>
  readFile(id: string, filePath: string): Promise<Buffer>
  /** Check for conflicts on creation or a missing source on update before writing. */
  writeFile(id: string, filePath: string, content: Buffer | string, opts?: WriteFileOptions): Promise<void>
  deleteFile(id: string, filePath: string): Promise<void>
  createFolder(id: string, folderPath: string): Promise<void>
  /** Remove only an empty directory. Missing directories are a no-op. */
  removeEmptyFolder(id: string, folderPath: string): Promise<void>
  /** Recursive. */
  deleteFolder(id: string, folderPath: string): Promise<void>
  /** Move or rename a file or folder. Never overwrites; fails with ConflictError instead. */
  move(id: string, from: string, to: string): Promise<void>
  /**
   * Bring the copy the compiler reads (`DATA_DIR/projects/<id>`) up to date.
   * The local driver keeps the files there already.
   */
  syncForCompile(id: string): Promise<void>
}
