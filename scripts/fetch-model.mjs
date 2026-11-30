// Downloads the bundled Whisper model once and verifies its pinned SHA-256.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const FILE = new URL('../assets/models/ggml-base.en-q5_1.bin', import.meta.url);
const SHA = '4baf70dd0d7c4247ba2b81fafd9c01005ac77c2f9ef064e00dcf195d0e2fdd2f';
const URL_ = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en-q5_1.bin';
const sha = (b) => createHash('sha256').update(b).digest('hex');
if (existsSync(FILE) && sha(readFileSync(FILE)) === SHA) { console.log('model ok'); process.exit(0); }
const res = await fetch(URL_);
if (!res.ok) throw new Error(`[HTTP_${res.status}] model download failed: ${URL_}`);
const buf = Buffer.from(await res.arrayBuffer());
if (sha(buf) !== SHA) throw new Error(`[MODEL_CHECKSUM] got ${sha(buf)}, want ${SHA}`);
writeFileSync(FILE, buf);
console.log(`model downloaded and verified (${buf.length} bytes)`);
