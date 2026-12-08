import { GemmaTokenizer } from '@huggingface/transformers';
const base = 'https://huggingface.co/lsb/stable-audio-3-small-music-onnx/resolve/main/tokenizer/';
const tj = await (await fetch(base + 'tokenizer.json')).json(), tc = await (await fetch(base + 'tokenizer_config.json')).json();
const tok = new GemmaTokenizer(tj, tc);
const e = await tok(process.argv[2], { padding: 'max_length', truncation: true, max_length: 256 });
console.log(JSON.stringify({ ids: Array.from(e.input_ids.data, Number), mask: Array.from(e.attention_mask.data, Number) }));
