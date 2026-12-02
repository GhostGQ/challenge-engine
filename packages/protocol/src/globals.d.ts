// The package builds without DOM types. This is the only browser API it needs.
declare const TextEncoder: new () => { encode(text: string): { readonly length: number } };
