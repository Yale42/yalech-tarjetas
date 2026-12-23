// Pruebas de funcionamiento: usa formularios y botones como un visitante y revisa el resultado.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import path from 'node:path';

import { fileURLToPath } from 'node:url';
import os from 'node:os';
// Uso: node pruebas/funciones.mjs   (abre las páginas directo del disco; necesita google-chrome)
// Usa los formularios y botones como un visitante y revisa el resultado. Termina con «N de M pruebas pasaron».
const root = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[3] || os.tmpdir();
const port = 9339;
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, '--user-data-dir=' + path.join(base, 'yalech-pruebas-tarjetas'), 'about:blank'], { stdio: 'ignore' });
let ws, id = 0; const pending = new Map();
const send = (method, params = {}, sessionId) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });

// Próximas fechas por día de la semana (0=dom), en formato yyyy-mm-dd
const plus = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
// Una prueba puede llevar una fecha y hora (4º dato): la página la toma como «ahora»
const relojFalso = f => `(() => { const R = Date, dif = new R('${f}') - R.now();
  class D extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + dif); } static now() { return R.now() + dif; } }
  window.Date = D; })();`;
const next = (dow, plusWeeks = 1) => { const d = new Date(); d.setDate(d.getDate() + ((dow - d.getDay() + 7) % 7) + 7 * plusWeeks); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Helpers que se inyectan en la página
const HELP = `
  window.__opened = [];
  window.open = (u) => { window.__opened.push(decodeURIComponent(u)); return null; };
  window.set = (sel, v) => { const el = document.querySelector(sel); el.value = v; el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); };
  window.check = (sel) => { const el = document.querySelector(sel); el.checked = true; el.dispatchEvent(new Event('change', {bubbles:true})); };
  window.submit = (sel) => document.querySelector(sel).requestSubmit();
  window.txt = (sel) => document.querySelector(sel)?.textContent.trim();
  window.vis = (sel) => { const el = document.querySelector(sel); return !!el && el.checkVisibility(); };
`;

const tests = [
  // ---------- Tarjetas que ya existían ----------
  ['abogada/index.html', 'Tarjeta: el contacto (vCard) trae nombre, puesto, empresa, teléfono, correo y dirección', `
    const v = await __vcard();
    ({ ok: v.startsWith('BEGIN:VCARD') && v.includes('N:Salinas;Andrea;;Lic.;') && v.includes('FN:Lic. Andrea Salinas') && v.includes('ORG:Salinas & Asociados') && v.includes('TITLE:Abogada familiar') && v.includes('TEL;TYPE=CELL,VOICE:+528100000000') && v.includes('EMAIL;TYPE=WORK:contacto@ejemplo.com') && v.includes('ADR;TYPE=WORK:;;Av. Lázaro Cárdenas 2400\\\\, piso 7;') && v.trim().endsWith('END:VCARD'), info: v.split('\\r\\n').slice(2, 6).join(' | ') })`],
  ['abogada/index.html', 'Tarjeta: botones de llamar, WhatsApp, correo y mapa con sus datos', `
    const h = s => document.querySelector(s).href;
    ({ ok: h('[data-call]') === 'tel:+528100000000' && decodeURIComponent(h('[data-wa]')).includes('wa.me/528100000000?text=Hola Lic. Andrea') && h('[data-mail]') === 'mailto:contacto@ejemplo.com' && h('[data-map]').includes('maps.google.com') && decodeURIComponent(h('[data-wa-text]')).includes('primera consulta'), info: h('[data-call]') })`],
  ['abogada/index.html', 'Tarjeta: «Mi QR» dibuja el código con la dirección de la tarjeta', `
    document.querySelector('[data-qr]').click(); const svg = document.querySelector('[data-qr-box] svg');
    ({ ok: !!svg && document.querySelector('#qr').open && svg.querySelectorAll('path, rect').length > 0, info: svg ? 'QR ' + svg.getAttribute('viewBox') : 'sin QR' })`],
  ['fotografo/index.html', 'Tarjeta fotógrafo: vCard sin prefijo y «Revisar disponibilidad» con su mensaje', `
    const v = await __vcard(); const wa = decodeURIComponent(document.querySelector('.packs + .btn').href);
    ({ ok: v.includes('N:Ferrer;Diego;;;') && v.includes('FN:Diego Ferrer') && v.includes('ADR;TYPE=WORK:;;;Ciudad de México;CDMX;;México') && wa.includes('revisar tu disponibilidad'), info: wa.split('text=')[1] })`],
  ['inmobiliaria/index.html', 'Tarjeta inmobiliaria: cada propiedad pide informes de esa casa', `
    const links = [...document.querySelectorAll('.prop [data-wa-text]')].map(a => decodeURIComponent(a.href));
    ({ ok: links.length === 3 && links[0].includes('Juriquilla de $4,250,000') && links[2].includes('renta en Centro Sur'), info: links.length + ' propiedades' })`],
  // ---------- Dentista ----------
  ['dentista/index.html', 'Dentista: «Abierto ahora» según la hora (martes 10 am, martes 8 pm, sábado 3 pm, lunes 8 am)', `
    const e = s => __estado(new Date(s)).texto;
    const r = [e('2026-11-17T10:00'), e('2026-11-17T20:00'), e('2026-11-21T15:00'), e('2026-11-23T08:00')];
    ({ ok: r[0] === 'Abierto ahora · cierra 7 pm' && r[1] === 'Cerrado · abre mañana 9 am' && r[2] === 'Cerrado · abre el lunes 9 am' && r[3] === 'Cerrado · abre hoy 9 am' && !!txt('[data-abierto]'), info: r.join(' | ') })`],
  ['dentista/index.html', 'Dentista: 6 días para elegir y ninguno es domingo', `
    const d = [...document.querySelectorAll('[name=dia]')].map(i => i.value);
    ({ ok: d.length === 6 && d.every(v => !v.startsWith('domingo')), info: d.join(' · ') })`],
  ['dentista/index.html', 'Dentista: el 24 en la tarde los días saltan el 25 y el 1 de enero; el 25 dice «Día festivo»', `
    const d = [...document.querySelectorAll('[name=dia]')].map(i => i.value); const e = __estado(new Date('2026-12-25T11:00')).texto;
    ({ ok: d.length === 6 && d[0] === 'sábado, 26 de diciembre' && !d.some(v => / 25 de diciembre| 1 de enero/.test(v)) && e === 'Día festivo · abre mañana 9 am', info: d.join(' · ') + ' | ' + e })`, '2026-12-24T18:30'],
  ['dentista/index.html', 'Dentista: sin motivo avisa; con motivo, día y nombre llega la cita por WhatsApp', `
    submit('[data-cita]'); const aviso = vis('[data-cita-error]') && __opened.length === 0;
    document.querySelector('[name=motivo][value="Limpieza"]').click(); const dia = document.querySelectorAll('[name=dia]')[1]; dia.click();
    document.querySelector('[name=turno][value^="Tarde"]').click(); set('[data-cita] [name=nombre]', 'Mariana'); submit('[data-cita]'); const m = __opened[0] || '';
    ({ ok: aviso && m.includes('wa.me/523300000000') && m.includes('Motivo: Limpieza') && m.includes('Día: ' + dia.value) && m.includes('Horario: Tarde (4 a 7)') && m.includes('Nombre: Mariana'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  ['dentista/index.html', 'Dentista: tarjeta sin foto guarda el contacto sin foto', `
    const v = await __vcard();
    ({ ok: v.includes('N:Ríos;Sofía;;Dra.;') && v.includes('ORG:Clínica Sonríe') && !v.includes('PHOTO'), info: v.split('\\r\\n').slice(2, 5).join(' | ') })`],
  // ---------- Barbería ----------
  ['barberia/index.html', 'Barbería: corte + barba suma $300 y 65 min', `
    document.querySelector('[name=serv][value=Corte]').click(); document.querySelector('[name=serv][value=Barba]').click();
    ({ ok: txt('[data-total]') === '$300' && txt('[data-dur]') === '65 min aprox.', info: txt('[data-total]') + ' · ' + txt('[data-dur]') })`],
  ['barberia/index.html', 'Barbería: no ofrece lunes (descanso) y al elegir día salen sus horas', `
    const d = [...document.querySelectorAll('[name=dia]')]; const lunes = d.some(i => i.value.startsWith('lunes'));
    d[1].click(); const h = [...document.querySelectorAll('[name=hora]')].map(i => i.value);
    ({ ok: d.length === 5 && !lunes && h.length >= 4 && h.every(x => / (am|pm)$/.test(x)), info: d[1].value + ': ' + h.join(', ') })`],
  ['barberia/index.html', 'Barbería: el 31 en la noche no ofrece el 1 de enero; ese día dice «Día festivo»', `
    const d = [...document.querySelectorAll('[name=dia]')].map(i => i.value); const e = __estado(new Date('2027-01-01T12:00')).texto;
    ({ ok: d.length === 5 && d[0] === 'sábado, 2 de enero' && !d.some(v => v.includes(' 1 de enero')) && e === 'Día festivo · abre mañana 10 am', info: d.join(' · ') + ' | ' + e })`, '2026-12-31T19:30'],
  ['barberia/index.html', 'Barbería: sin hora avisa; completo, aparta por WhatsApp con servicio, total, día y hora', `
    document.querySelector('[name=serv][value=Corte]').click(); document.querySelector('[name=serv][value=Ceja]').click();
    document.querySelectorAll('[name=dia]')[1].click(); submit('[data-servicio]'); const aviso = txt('[data-servicio-error]');
    const h = document.querySelector('[name=hora]'); h.click(); set('[data-servicio] [name=nombre]', 'Luis'); submit('[data-servicio]'); const m = __opened[0] || '';
    ({ ok: aviso === 'Elige la hora.' && m.includes('Servicio: Corte + Ceja') && m.includes('Total: $230 · 50 min aprox.') && m.includes('Hora: ' + h.value) && m.includes('Nombre: Luis'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  // ---------- Electricista ----------
  ['electricista/index.html', 'Electricista: ¿llego? por colonia (sin acentos ni «Col.») y por código postal', `
    const r = ['itzimna', 'Col. García Gineres', '97130', '97300', '', 'Polanco'].map(q => __zona(q).tipo);
    ({ ok: r.join() === 'si,si,si,no,vacio,no', info: r.join(', ') })`],
  ['electricista/index.html', 'Electricista: el resultado llena la colonia del formulario; urgente llega con 🚨', `
    set('#zona-q', 'itzimna'); submit('[data-zona]'); const res = txt('[data-zona-result]'); const col = document.querySelector('[data-problema] [name=colonia]').value;
    submit('[data-problema]'); const aviso = vis('[data-problema-error]');
    document.querySelector('[name=tipo][value="Se bota la pastilla"]').click(); document.querySelector('[name=cuando][value^="Urgente"]').click(); submit('[data-problema]'); const m = __opened[0] || '';
    ({ ok: res.startsWith('Sí llego a Itzimná') && col === 'Itzimná' && aviso && m.includes('🚨') && m.includes('Problema: Se bota la pastilla') && m.includes('Colonia: Itzimná') && m.includes('foto'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  ['electricista/index.html', 'Electricista: lo que escriben en la colonia se muestra como texto', `
    set('#zona-q', '<img src=x onerror=alert(1)>'); submit('[data-zona]');
    ({ ok: !document.querySelector('[data-zona-result] img') && !document.querySelector('[data-problema] img'), info: txt('[data-zona-result]') })`],
  // ---------- Repostería ----------
  ['reposteria/index.html', 'Repostería: 50 personas, red velvet, Nutella y temática = $2,010 y 3 pisos', `
    document.querySelector('[name=personas][value="50"]').click(); document.querySelector('[name=sabor][value="Red velvet"]').click();
    set('[name=relleno]', 'Nutella'); document.querySelector('[name=deco][value="Temática"]').click();
    ({ ok: txt('[data-precio]') === '$2,010' && document.querySelector('[data-cake]').dataset.pisos === '3', info: txt('[data-precio]') + ' · pisos ' + document.querySelector('[data-cake]').dataset.pisos })`],
  ['reposteria/index.html', 'Repostería: para mañana avisa (3 días); con fecha válida llega el pedido completo', `
    const f = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    document.querySelector('[name=personas][value="20"]').click(); set('[name=mensaje]', 'Feliz cumple, Ana');
    set('[name=fecha]', f(1)); submit('[data-pastel]'); const aviso = txt('[data-pastel-error]');
    set('[name=fecha]', f(5)); submit('[data-pastel]'); const m = __opened[0] || '';
    ({ ok: aviso.includes('3 días') && m.includes('Para: 20 personas') && m.includes('Sabor: Chocolate · Relleno: Fresa con crema') && m.includes('Mensaje: «Feliz cumple, Ana»') && m.includes('Precio estimado: $750'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  ['reposteria/index.html', 'Repostería: el mensaje del pastel se dibuja como texto', `
    set('[name=mensaje]', '<b>hola</b>');
    ({ ok: !document.querySelector('[data-placa] b') && txt('[data-placa]') === '<b>hola</b>' && vis('[data-placa]'), info: txt('[data-placa]') })`],
  // ---------- Tarjeta impresa ----------
  ['imprimir.html', 'Imprimir: al elegir Barbería se llenan sus datos y el QR abre su tarjeta', `
    set('[name=tarjeta]', 'barberia/'); const bc = document.querySelector('[data-preview] .bc');
    ({ ok: txt('.bc-name') === 'Toño Barber Club' && bc.dataset.url.endsWith('/barberia/') && !!bc.querySelector('svg') && document.querySelector('[name=color]:checked').value === '#d6402f', info: bc.dataset.url.split('/').slice(-2).join('/') })`],
  ['imprimir.html', 'Imprimir: enlace no https avisa; con enlace propio salen 10 tarjetas', `
    window.print = () => { window.__printed = true; };
    set('[name=tarjeta]', 'otro'); set('[name=url]', 'javascript:alert(1)'); submit('[data-form]'); const e = vis('[data-error]') && !window.__printed;
    set('[name=url]', 'https://mitarjeta.com/'); set('[name=nombre]', '<img src=x>Ana'); submit('[data-form]'); const c = [...document.querySelectorAll('[data-sheet] .bc')];
    ({ ok: e && window.__printed && c.length === 10 && c[9].dataset.url === 'https://mitarjeta.com/' && !document.querySelector('[data-sheet] img') && c[0].querySelector('.bc-name').textContent.startsWith('<img'), info: c.length + ' tarjetas' })`],
  // ---------- Portada ----------
  ['index.html', 'Portada: 7 tarjetas en 2 carruseles (3 y 4) con contador', `
    const c = [...document.querySelectorAll('.rail-count')].map(x => x.textContent.trim());
    ({ ok: document.querySelectorAll('.item').length === 7 && c.join() === '1 de 3,1 de 4', info: c.join(' | ') })`],
  ['index.html', 'Portada: «La quiero» en Barbería abre el cotizador con el ejemplo', `
    document.querySelector('[data-ejemplo="Barbería"]').click(); document.querySelector('[data-cz-next]').click(); set('.cz [name=nombre]', 'Laura'); submit('.cz form'); const m = __opened[0] || '';
    ({ ok: m.includes('Tarjeta digital') && m.includes('Barbería') && m.includes('Laura'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
];

try {
  let info;
  for (let t = 0; t < 40; t++) { try { info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(250); } }
  ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result ?? m); pending.delete(m.id); } });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId); await send('Runtime.enable', {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);

  let pass = 0;
  const lista = process.env.ONLY ? tests.filter(t => t[0].includes(process.env.ONLY)) : tests;
  for (const [page, name, code, ahora] of lista) {
    const [file, q] = page.split('?');
    const falso = ahora ? await send('Page.addScriptToEvaluateOnNewDocument', { source: relojFalso(ahora) }, sessionId) : null;
    await send('Page.navigate', { url: 'file://' + path.join(root, file) + (q ? '?' + q : '') }, sessionId);
    await sleep(1500);
    await send('Runtime.evaluate', { expression: HELP }, sessionId);
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${code.trim().replace(/;?\s*\(\{/, ';return ({')} })()`, returnByValue: true, awaitPromise: true }, sessionId);
    if (falso) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: falso.identifier }, sessionId);
    const v = r.result?.value || { ok: false, info: r.exceptionDetails?.exception?.description || JSON.stringify(r).slice(0, 200) };
    if (v.ok) pass++;
    console.log(`${v.ok ? '✓' : '✗'} ${name}\n    ${v.info}`);
  }
  console.log(`\n${pass} de ${lista.length} pruebas pasaron`);
} finally { ws?.close(); chrome.kill(); }
