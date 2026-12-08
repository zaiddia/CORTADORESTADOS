# Prueba en Chromium real (con internet): voz natural, visión CLIP y mejora de fotos de www/js/ai.js
import time, subprocess, base64, json, os
from playwright.sync_api import sync_playwright
os.makedirs('out', exist_ok=True)
srv = subprocess.Popen(['python3', '-m', 'http.server', '8900', '-d', 'site'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); logs = []
    pg.on('console', lambda m: logs.append(m.type + ': ' + m.text[:300])); pg.on('pageerror', lambda e: logs.append('ERR ' + str(e)))
    pg.goto('http://localhost:8900/blank.html'); time.sleep(0.5)
    def run(name, js, timeout=900000):
        t0 = time.time()
        try:
            r = pg.evaluate(js); print(name, 'OK %.1fs' % (time.time() - t0), json.dumps(r)[:400] if not isinstance(r, str) or len(r) < 400 else '(datos)')
            return r
        except Exception as e: print(name, 'FALLÓ', str(e)[:500])
    pg.set_default_timeout(900000)
    r = None and run("voz_es", """async () => { const AI = await import('/js/ai.js'); const out = {}; for (const [v, t] of [['ef_dora','Hola, esta es una voz natural para tus estados de WhatsApp. ¡Mira las ofertas de hoy!'],['em_alex','Llegaron los zapatos nuevos. Escríbeme para hacer tu pedido.'],['pf_dora','Olá! Chegaram as novidades da semana, me chama no WhatsApp.'],['af_heart','Hi! This is a natural voice for your status updates.']]) { const t0 = performance.now(); const r = await AI.natSpeak(t, v); let s=''; for (let i=0;i<r.wav.length;i+=32768) s+=String.fromCharCode.apply(null, r.wav.subarray(i,i+32768)); out[v] = { ms: Math.round(performance.now()-t0), dur: r.dur, b64: btoa(s) }; } return out; }""")
    if r:
        for k, v in r.items():
            open(f'out/voz_{k}.wav', 'wb').write(base64.b64decode(v['b64'])); print(' ', k, v['ms'], 'ms', round(v['dur'], 2), 's')
    run('vision', """async () => { const AI = await import('/js/ai.js'); const r = await AI.visualScores('/persona.mp4', [0, 8], { maxFrames: 8 }); return r; }""")
    r = run('mejora', """async () => { const AI = await import('/js/ai.js'); const out = {}; for (const f of ['small.jpg','small2.jpg']) { const b = await (await fetch('/' + f)).blob(); const t0 = performance.now(); const nf = await AI.enhancePhoto(new File([b], f, { type: 'image/jpeg' })); const bb = new Uint8Array(await nf.arrayBuffer()); let s=''; for (let i=0;i<bb.length;i+=32768) s+=String.fromCharCode.apply(null, bb.subarray(i,i+32768)); out[f] = { ms: Math.round(performance.now()-t0), b64: btoa(s), name: nf.name }; } return out; }""")
    if r:
        for k, v in r.items(): open(f'out/mejor_{k}', 'wb').write(base64.b64decode(v['b64'])); print(' ', k, v['ms'], 'ms', v['name'])
    run('whisper', """async () => { const L = await import('/js/layers.js'); const pipe = await L.loadASR('base'); const ab = await (await fetch('/speech.mp3')).arrayBuffer(); const buf = await new OfflineAudioContext(1, 16000, 16000).decodeAudioData(ab); const ctx = new OfflineAudioContext(1, Math.ceil(buf.duration*16000), 16000); const s = ctx.createBufferSource(); s.buffer = buf; s.connect(ctx.destination); s.start(); const r = await ctx.startRendering(); const pcm = r.getChannelData(0).slice(0, 16000*20); const w = await L.transcribe(pipe, pcm, 0, 'spanish'); return w.slice(0, 25).map(x => x.w + '@' + (x.s||0).toFixed(1)).join(' '); }""")
    open('out/console.txt', 'w').write('\n'.join(logs))
    b.close()
srv.terminate()
