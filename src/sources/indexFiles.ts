/** What the address and corner indexes share: their version and how a key becomes a file name. */
export const ADDRESS_INDEX_VERSION = 1;

/** The file's name in the bucket: spaces and hyphens spelled out, so keys are safe paths. */
export const keyFile = (key: string) => key.replace(/ /g, '_').replace(/-/g, '~');
