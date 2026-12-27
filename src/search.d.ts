export interface SearchRecord { title: string; all: string; initials: string; number?: string; congress?: string; id?: string; rank?: number; kind?: string; }
export interface Word { typed: string; any: string[]; }
export function normalize(text: string): string;
export function record(title: string, rest: string, extra?: Partial<SearchRecord>): SearchRecord;
export function billNumber(text: string): { id: string; words: string; congress?: string } | undefined;
export function distance(a: string, b: string, most: number): number;
export function search(groups: SearchRecord[][], text: string): { found: SearchRecord[][]; changed: [string, string][]; maybe: string; words: Word[] };
export function mentions(text: string, words: Word[], every?: boolean): boolean;
