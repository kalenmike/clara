export type IconSourceId = 'shared' | 'web' | 'panel' | 'lab'

export function iconsInSource(fileName: string, sourceText: string): string[]
export function scanIconImports(root?: string): Map<string, IconSourceId[]>
export function iconLabel(name: string): string
export function renderIconCatalog(icons: ReadonlyMap<string, readonly IconSourceId[]>): string
export function readIconCatalog(): string
