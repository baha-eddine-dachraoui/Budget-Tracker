import type { MediaStorePort, PlatformBridgePort } from '@domain/ports';
import { Directory, File, Paths } from 'expo-file-system';
import { SaveFormat, manipulateAsync } from 'expo-image-manipulator';

export const RECEIPTS_DIR_NAME = 'receipts';
const MAX_RECEIPT_WIDTH = 1600;
const RECEIPT_JPEG_QUALITY = 0.75;

export class ExpoMediaStore implements MediaStorePort {
  constructor(private readonly platform: PlatformBridgePort) {}

  private async ensureReceiptsDir(): Promise<Directory> {
    const dir = new Directory(Paths.document, RECEIPTS_DIR_NAME);
    if (!dir.exists) {
      dir.create({ intermediates: true, idempotent: true });
    }
    await this.platform.excludeFromCloudBackup(dir.uri);
    return dir;
  }

  async saveReceiptImage(sourceUri: string): Promise<{
    sha256: string;
    relativePath: string;
    byteSize: number;
    absoluteUri: string;
  }> {
    const receiptsDir = await this.ensureReceiptsDir();
    const manipulated = await manipulateAsync(
      sourceUri,
      [{ resize: { width: MAX_RECEIPT_WIDTH } }],
      { compress: RECEIPT_JPEG_QUALITY, format: SaveFormat.JPEG }
    );

    const sha256 = await this.platform.sha256File(manipulated.uri);
    const filename = `${sha256}.jpg`;
    const relativePath = `${RECEIPTS_DIR_NAME}/${filename}`;
    const destFile = new File(receiptsDir, filename);

    if (!destFile.exists) {
      const tempFile = new File(manipulated.uri);
      tempFile.copy(destFile);
    }

    const byteSize = destFile.size ?? 0;
    return {
      sha256,
      relativePath,
      byteSize,
      absoluteUri: destFile.uri,
    };
  }

  resolveReceiptUri(relativePath: string): string {
    const clean = relativePath.replace(/^\/+/, '');
    const file = new File(Paths.document, clean);
    return file.uri;
  }

  async deleteReceiptIfUnreferenced(
    relativePath: string,
    refCount: number
  ): Promise<void> {
    if (refCount > 0) return;
    const clean = relativePath.replace(/^\/+/, '');
    const file = new File(Paths.document, clean);
    if (file.exists) {
      file.delete();
    }
  }

  async verifyReceiptParity(
    referencedRelativePaths: string[]
  ): Promise<{ missing: string[]; orphaned: string[] }> {
    const receiptsDir = await this.ensureReceiptsDir();
    const referencedSet = new Set(referencedRelativePaths);
    const onDisk = new Set<string>();

    for (const entry of receiptsDir.list()) {
      if (entry instanceof File && entry.name.endsWith('.jpg')) {
        onDisk.add(`${RECEIPTS_DIR_NAME}/${entry.name}`);
      }
    }

    const missing = Array.from(referencedSet).filter((p) => !onDisk.has(p));
    const orphaned = Array.from(onDisk).filter((p) => !referencedSet.has(p));
    return { missing, orphaned };
  }

  async garbageCollectOrphans(referencedRelativePaths: string[]): Promise<number> {
    const { orphaned } = await this.verifyReceiptParity(referencedRelativePaths);
    let deleted = 0;
    for (const relPath of orphaned) {
      const file = new File(Paths.document, relPath);
      if (file.exists) {
        file.delete();
        deleted += 1;
      }
    }
    return deleted;
  }
}
