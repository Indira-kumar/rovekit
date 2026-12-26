import { MAX_DOCUMENT, type Original } from './model'

export async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) {
    throw new Error('File checks require Web Crypto. Open RoveKit on localhost or over HTTPS.')
  }
  const digest = await subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function makeOriginal(bytes: Uint8Array): Promise<Original> {
  if (bytes.byteLength > MAX_DOCUMENT) throw new Error('Choose a document of 5 MiB or less.')
  // Copy just the caller's view before hashing so later edits cannot change the encoded bytes.
  const copy = new Uint8Array(bytes)
  let binary = ''
  const chunk = 0x8000
  for (let start = 0; start < copy.length; start += chunk) {
    binary += String.fromCharCode(...copy.subarray(start, start + chunk))
  }
  return { base64: btoa(binary), size: copy.length, sha256: await sha256(copy) }
}

export function decodeOriginal({ base64, size }: Original): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(size) || size < 0 || size > MAX_DOCUMENT) {
    throw new Error('Document size must be between 0 and 5 MiB.')
  }
  if (base64.length !== Math.ceil(size / 3) * 4) {
    throw new Error('Document base64 length does not match its size.')
  }
  let binary: string
  try {
    binary = atob(base64)
  } catch {
    throw new Error('Invalid base64 document bytes.')
  }
  // atob also accepts whitespace and nonzero padding bits.
  if (binary.length !== size) throw new Error('Decoded document size does not match.')
  if (btoa(binary) !== base64) throw new Error('Expected canonical base64 document bytes.')
  const bytes = new Uint8Array(size)
  for (let i = 0; i < size; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}
