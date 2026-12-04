// Ciphertext is hex encoded in D1: keep a queued row below its 2 MiB row limit.
// Larger outbound files need a separately reviewed streaming/storage design.
export const MAX_ATTACHMENT_BYTES=256*1024;
export const MAX_PAYLOAD_BYTES=512*1024;
export const MAX_RAW_BYTES=5*1024*1024;
