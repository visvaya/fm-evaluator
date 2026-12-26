export interface FileTypeResult {
  attributeCount: number;
  statisticCount: number;
  totalCount: number;
  type: 'attr' | 'both' | 'complete' | 'stats';
}

/** What the file type is read from: the fields a column map names and their data types. */
export interface TypeRegistry {
  get: (schemaId: string) => null | undefined | { type: string };
  getAllIds: () => readonly string[];
}

export function detectFileType(
  columnMap: null | Readonly<Record<string, null | string | undefined>> | undefined,
  schemaRegistry: TypeRegistry
): FileTypeResult {
  let attributeCount = 0;
  let statisticCount = 0;
  let totalCount = 0;
  const mappedSchemaIds = new Set<string>();

  for (const schemaId of Object.values(columnMap ?? {})) {
    if (!schemaId) continue;

    const schemaInfo = schemaRegistry.get(schemaId);
    if (!schemaInfo) continue;

    mappedSchemaIds.add(schemaId);
    totalCount++;

    if (schemaInfo.type === 'attribute') {
      attributeCount++;
    } else if (schemaInfo.type === 'statistic') {
      statisticCount++;
    }
  }

  // Without a single attribute or statistic there is nothing to tell the kind by; 'both' keeps
  // every row.
  if (attributeCount === 0 && statisticCount === 0) {
    return { attributeCount, statisticCount, totalCount, type: 'both' };
  }

  const allSchemaIds = schemaRegistry.getAllIds();
  const allMapped = allSchemaIds.every((schemaId) => mappedSchemaIds.has(schemaId));
  if (allMapped && allSchemaIds.length > 0) {
    return { attributeCount, statisticCount, totalCount, type: 'complete' };
  }

  // Basic columns say nothing about the kind, so the shares leave them out.
  const typedCount = attributeCount + statisticCount;
  if (statisticCount === 0 || attributeCount * 10 > typedCount * 7) {
    return { attributeCount, statisticCount, totalCount, type: 'attr' };
  }
  if (attributeCount === 0 || statisticCount * 10 > typedCount * 7) {
    return { attributeCount, statisticCount, totalCount, type: 'stats' };
  }
  return { attributeCount, statisticCount, totalCount, type: 'both' };
}
