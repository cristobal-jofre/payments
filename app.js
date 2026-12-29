import * as L from './logica.js';

// ---------- Estado ----------
const leer = (k, x) => { try { return JSON.parse(localStorage.getItem(k)) ?? x; } catch { return x; } };
const escribir = (k, v) => localStorage.setItem(k, JSON.stringify(v));

const INICIAL = {
  gastos: [], tarjetas: ['Tenpo', 'Banco de Chile'],
  categorias: ['Supermercado', 'Comida', 'Transporte', 'Casa', 'Salud', 'Suscripciones', 'Ocio', 'Otros'],
};
let cfg = leer('cfg', null);
let datos = leer('datos', INICIAL);
let cola = leer('cola', []);
let vista = 'inicio';
let mes = L.mesDe(L.hoyLocal());
let problema = '';
let sincronizando = false, repetir = false;

// ---------- Utilidades de pantalla ----------
function h(tag, props = {}, ...hijos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'ancho') e.style.width = v; // por CSSOM, compatible con la CSP
    else if (k === 'crece') e.style.flexGrow = v;
    else if (['value', 'checked', 'disabled'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...hijos.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
const TRAZOS = {
  inicio: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6', categorias: 'M4 6h16M4 12h11M4 18h6', cuotas: 'M4 6h16v13H4zM4 10h16M8 3v4M16 3v4M8 14h3',
  meses: 'M5 20V11M12 20V4M19 20v-6', mas: 'M12 5v14M5 12h14', atras: 'M15 5l-7 7 7 7', sigue: 'M9 5l7 7-7 7', cerrar: 'M6 6l12 12M18 6L6 18',
  ajustes: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5v5M8 14.5v5',
};
function icono(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', TRAZOS[n]); s.append(p);
  return s;
}
const plata = (n) => (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('es-CL', { useGrouping: 'always' });
const fechaDe = (iso) => new Date(iso + 'T12:00:00');
const nombreMes = (m, corto) => fechaDe(m + '-01').toLocaleDateString('es-CL', { month: corto ? 'short' : 'long' }).replace('.', '') + ' ' + m.slice(0, 4);
const nombreDia = (f) => fechaDe(f).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' });
const colorTarjeta = (t) => { const i = datos.tarjetas.indexOf(t); return i === 0 || i === 1 ? 't' + i : 't2'; };
const nuevoId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

let relojAviso;
function avisar(texto, accion, hacer) {
  const a = document.getElementById('aviso');
  a.replaceChildren(h('span', {}, texto));
  if (accion) a.append(h('button', { onclick: () => { a.replaceChildren(); hacer(); } }, accion));
  clearTimeout(relojAviso);
  relojAviso = setTimeout(() => a.replaceChildren(), accion ? 7000 : 3000);
}

// ---------- Conexión ----------
function direccionValida(u) {
  try {
    const x = new URL(u);
    const local = ['localhost', '127.0.0.1'].includes(x.hostname) && x.origin === location.origin;
    return local || (x.protocol === 'https:' && x.hostname === 'script.google.com' && /^\/macros\/s\/[\w-]+\/exec$/.test(x.pathname));
  } catch { return false; }
}

async function llamar(cuerpo, c = cfg) {
  let r;
  try {
    // text/plain evita la consulta previa del navegador, que Apps Script no responde.
    r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...cuerpo, clave: c.clave }), redirect: 'follow', credentials: 'omit', signal: AbortSignal.timeout(30000) });
  } catch { return { ok: false, error: 'red' }; }
  try { return await r.json(); } catch { return { ok: false, error: 'direccion' }; }
}
const MENSAJES = {
  red: 'Sin conexión con tu hoja. Lo que anotes queda en el teléfono y se envía después.',
  clave: 'La clave de la app ya no es válida. Cámbiala en Ajustes.',
  permiso: 'Esa es la clave del atajo. Aquí va la clave de la app.',
  direccion: 'La dirección de la hoja no responde como se esperaba. Revísala en Ajustes.',
  interno: 'Tu hoja tuvo un problema al responder. Inténtalo de nuevo en un rato.',
};
const mensaje = (e) => MENSAJES[e] || e;

const paraEnviar = ({ accion, nuevo, gasto, id, borrado, nombre }) =>
  accion === 'borrar' ? { accion, id, borrado } : { accion, nuevo, gasto, nombre };

async function sincronizar() {
  if (!cfg) return;
  if (sincronizando) { repetir = true; return; }
  sincronizando = true; pintarEstado();
  const conexion = cfg;
  let error = '';
  try {
    while (cola.length) {
      const r = await llamar(paraEnviar(cola[0]), conexion);
      if (!r.ok) { error = r.error; break; }
      cola.shift(); escribir('cola', cola);
    }
    if (!error) {
      const r = await llamar({ accion: 'listar' }, conexion);
      if (!r.ok) error = r.error;
      else if (cfg === conexion) {
        datos = cola.reduce(L.aplicar, { gastos: r.gastos, tarjetas: r.tarjetas, categorias: r.categorias });
        escribir('datos', datos);
      }
    }
  } finally { sincronizando = false; }
  problema = error;
  pintar();
  if (repetir) { repetir = false; if (!error) sincronizar(); }
}

function cambiar(op) {
  datos = L.aplicar(datos, op); cola.push(op);
  escribir('cola', cola); escribir('datos', datos);
  pintar(); sincronizar();
}

// ---------- Vistas ----------
function encabezadoMes() {
  const actual = L.mesDe(L.hoyLocal());
  return h('header', { class: 'tope' },
    h('div', { class: 'mes' },
      h('button', { class: 'icono', 'aria-label': 'Mes anterior', onclick: () => { mes = L.sumarMeses(mes, -1); pintar(); } }, icono('atras')),
      h('h1', {}, nombreMes(mes)),
      h('button', { class: 'icono', 'aria-label': 'Mes siguiente', disabled: mes >= actual, onclick: () => { mes = L.sumarMeses(mes, 1); pintar(); } }, icono('sigue'))),
    botonAjustes());
}
const botonAjustes = () => h('button', { class: 'icono', 'aria-label': 'Ajustes', onclick: abrirAjustes }, icono('ajustes'));
const encabezado = (t) => h('header', { class: 'tope' }, h('h1', {}, t), botonAjustes());

function barraTarjetas(grupos) {
  const pos = grupos.filter((g) => g.monto > 0);
  return pos.length ? h('div', { class: 'barra', 'aria-hidden': 'true' }, pos.map((g) => h('i', { class: colorTarjeta(g.nombre), crece: g.monto }))) : null;
}

function filaGasto(m) {
  const g = m.gasto;
  const detalle = [g.categoria, g.cuotas > 1 && `cuota ${m.numero} de ${g.cuotas}`].filter(Boolean).join(' · ');
  return h('li', {}, h('button', { class: 'fila', onclick: () => abrirGasto(g) },
    h('span', { class: 'punto ' + colorTarjeta(g.tarjeta) }),
    h('span', { class: 'cuerpo' },
      h('span', {}, g.comercio || 'Sin comercio'),
      h('span', { class: 'suave chico' }, [g.tarjeta || 'Sin tarjeta', detalle].filter(Boolean).join(' · ')),
      g.revisar ? h('span', { class: 'revisar' }, 'Por revisar: ' + g.revisar.toLowerCase()) : null),
    h('span', { class: 'monto' }, plata(m.monto))));
}

function porDia(movs) {
  const salida = []; let dia = '', ul;
  for (const m of movs) {
    if (m.gasto.fecha !== dia) { dia = m.gasto.fecha; ul = h('ul', { class: 'lista' }); salida.push(h('h3', { class: 'dia may' }, nombreDia(dia)), ul); }
    ul.append(filaGasto(m));
  }
  return salida;
}

const VISTAS = {
  inicio() {
    const movs = L.movimientosDelMes(datos.gastos, mes);
    const grupos = datos.tarjetas.map((nombre) => ({ nombre, monto: L.total(movs.filter((m) => m.gasto.tarjeta === nombre)) }));
    const otras = movs.filter((m) => !datos.tarjetas.includes(m.gasto.tarjeta));
    if (otras.length) grupos.push({ nombre: 'Sin tarjeta', monto: L.total(otras) });
    const compras = movs.filter((m) => m.numero === 1), previas = movs.filter((m) => m.numero > 1);
    const pendientes = datos.gastos.filter((g) => g.revisar);
    return [encabezadoMes(),
      h('p', { class: 'total' }, plata(L.total(movs))),
      barraTarjetas(grupos),
      h('ul', { class: 'lista' }, grupos.map((g) => h('li', { class: 'fila' }, h('span', { class: 'punto ' + colorTarjeta(g.nombre) }), h('span', { class: 'cuerpo' }, g.nombre), h('span', { class: 'monto' }, plata(g.monto))))),
      pendientes.length ? h('button', { class: 'nota', onclick: () => abrirGasto(pendientes[0]) }, pendientes.length === 1 ? 'Revisar 1 gasto dudoso' : `Revisar ${pendientes.length} gastos dudosos`) : null,
      h('h2', {}, 'Compras del mes'),
      compras.length ? porDia(compras) : h('p', { class: 'vacio' }, 'Aún no hay compras este mes. Toca “Agregar” para anotar la primera.'),
      previas.length ? [h('h2', {}, 'Cuotas de compras anteriores'), h('ul', { class: 'lista' }, previas.map(filaGasto))] : null];
  },
  categorias() {
    const movs = L.movimientosDelMes(datos.gastos, mes);
    const grupos = L.agrupar(movs, 'categoria'), max = Math.max(1, ...grupos.map((g) => g.monto));
    return [encabezadoMes(), h('h2', {}, 'Gasto por categoría'),
      grupos.length ? h('ul', { class: 'lista' }, grupos.map((g) => h('li', { class: 'fila' }, h('div', { class: 'cuerpo' },
        h('div', { class: 'reparte' }, h('span', { class: 'cuerpo' }, g.nombre || 'Sin categoría'), h('span', { class: 'monto' }, plata(g.monto))),
        h('div', { class: 'medida', 'aria-hidden': 'true' }, h('i', { ancho: Math.max(0, g.monto / max * 100) + '%' }))))))
        : h('p', { class: 'vacio' }, 'Cuando anotes gastos con categoría, aquí verás en qué se va la plata.')];
  },
  cuotas() {
    const actual = L.mesDe(L.hoyLocal());
    const lista = L.cuotasVigentes(datos.gastos, actual), futuro = L.comprometido(datos.gastos, actual);
    const deuda = lista.reduce((s, c) => s + c.deuda, 0), max = Math.max(1, ...futuro.map((f) => f.monto));
    if (!lista.length) return [encabezado('Cuotas'), h('p', { class: 'vacio' }, 'No tienes cuotas vigentes. Si ya estás pagando una compra, agrégala con su fecha original y el total de cuotas.')];
    return [encabezado('Cuotas'),
      h('p', { class: 'total' }, plata(deuda)), h('p', { class: 'suave' }, 'Te falta pagar después de este mes'),
      futuro.length ? [h('h2', {}, 'Comprometido por mes'), h('ul', { class: 'lista' }, futuro.map((f) => h('li', { class: 'fila' }, h('div', { class: 'cuerpo' },
        h('div', { class: 'reparte' }, h('span', { class: 'cuerpo may' }, nombreMes(f.mes)), h('span', { class: 'monto' }, plata(f.monto))),
        h('div', { class: 'medida', 'aria-hidden': 'true' }, h('i', { ancho: f.monto / max * 100 + '%' }))))))] : null,
      h('h2', {}, 'Compras en cuotas'),
      h('ul', { class: 'lista' }, lista.map((c) => h('li', {}, h('button', { class: 'fila', onclick: () => abrirGasto(c.gasto) },
        h('span', { class: 'punto ' + colorTarjeta(c.gasto.tarjeta) }),
        h('span', { class: 'cuerpo' }, h('span', {}, c.gasto.comercio || 'Sin comercio'),
          h('span', { class: 'suave chico' }, c.quedan ? `${c.quedan === 1 ? 'Queda' : 'Quedan'} ${c.quedan} de ${c.gasto.cuotas}, hasta ${nombreMes(c.termina, true)}` : 'Este mes es la última'),
          h('span', { class: 'suave chico' }, `Por pagar: ${plata(c.deuda)}`)),
        h('span', { class: 'monto' }, plata(c.valor), h('span', { class: 'suave chico' }, ' /mes'))))))];
  },
  meses() {
    const actual = L.mesDe(L.hoyLocal());
    const filas = L.mesesConGastos(datos.gastos, actual).map((m) => { const mv = L.movimientosDelMes(datos.gastos, m); return { m, t: L.total(mv), g: L.agrupar(mv, 'tarjeta') }; });
    const max = Math.max(1, ...filas.map((f) => f.t));
    return [encabezado('Meses'), h('ul', { class: 'lista' }, filas.map((f) => h('li', {}, h('button', { class: 'fila', onclick: () => { mes = f.m; ir('inicio'); } },
      h('span', { class: 'cuerpo' },
        h('span', { class: 'reparte' }, h('span', { class: 'cuerpo may' }, nombreMes(f.m) + (f.m === actual ? ' (en curso)' : '')), h('span', { class: 'monto' }, plata(f.t))),
        h('span', { ancho: Math.max(2, f.t / max * 100) + '%' }, barraTarjetas(f.g)))))))];
  },
};
const PESTANAS = [['inicio', 'Inicio'], ['categorias', 'Categorías'], ['cuotas', 'Cuotas'], ['meses', 'Meses']];
function ir(v) { vista = v; pintar(); scrollTo(0, 0); }

function textoEstado() {
  if (problema) return mensaje(problema);
  if (cola.length && !sincronizando) return `${cola.length} ${cola.length === 1 ? 'cambio' : 'cambios'} por enviar a tu hoja.`;
  return '';
}
function pintarEstado() {
  const e = document.getElementById('estado');
  if (!e) return;
  const t = textoEstado();
  e.replaceChildren(...(t ? [h('p', { class: 'nota chico' }, t + (problema && cola.length ? ` (${cola.length} por enviar)` : ''))] : []));
}
function pintar() {
  const app = document.getElementById('app');
  if (!cfg) { app.replaceChildren(bienvenida()); return; }
  app.replaceChildren(
    h('main', {}, VISTAS[vista](), h('div', { id: 'estado', role: 'status' })),
    h('button', { class: 'agregar', onclick: () => abrirGasto() }, icono('mas'), 'Agregar'),
    h('div', { class: 'pie' }, h('nav', { 'aria-label': 'Secciones' }, PESTANAS.map(([id, t]) =>
      h('button', { 'aria-current': vista === id ? 'page' : null, onclick: () => ir(id) }, icono(id), t)))));
  pintarEstado();
}

// ---------- Conectar ----------
function formularioConexion(alConectar) {
  const url = h('input', { class: 'entrada', id: 'c-url', type: 'url', autocomplete: 'off', autocapitalize: 'off', placeholder: 'https://script.google.com/…/exec', value: cfg?.url || '' });
  const clave = h('input', { class: 'entrada', id: 'c-clave', type: 'password', autocomplete: 'off', autocapitalize: 'off' });
  const error = h('p', { class: 'error', role: 'alert' });
  const boton = h('button', { class: 'boton', type: 'submit' }, 'Conectar');
  return h('form', { class: 'campo', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); error.textContent = '';
    const c = { url: url.value.trim(), clave: clave.value.trim() };
    if (!direccionValida(c.url)) { error.textContent = 'La dirección debe empezar con https://script.google.com/macros/s/ y terminar en /exec.'; url.focus(); return; }
    if (c.clave.length < 32) { error.textContent = 'La clave está incompleta. Cópiala entera, son 64 caracteres.'; clave.focus(); return; }
    boton.disabled = true; boton.textContent = 'Conectando…';
    const r = await llamar({ accion: 'listar' }, c);
    boton.disabled = false; boton.textContent = 'Conectar';
    if (!r.ok) { error.textContent = r.error === 'clave' ? 'Esa clave no corresponde a esta hoja.' : r.error === 'red' ? 'No se pudo llegar a tu hoja. Revisa tu conexión y que el acceso de la implementación sea “Cualquier persona”.' : mensaje(r.error); return; }
    cfg = c; escribir('cfg', cfg); problema = '';
    navigator.storage?.persist?.();
    alConectar(); pintar(); sincronizar();
  } }, h('label', { for: 'c-url' }, 'Dirección de tu hoja'), url, h('label', { for: 'c-clave' }, 'Clave de la app'), clave, error, boton);
}
const bienvenida = () => h('main', {}, h('h1', {}, 'Conecta tu hoja de gastos'),
  h('p', { class: 'suave separa' }, 'Tus gastos se guardan en tu propia hoja de Google. Pega los dos datos que obtuviste al instalarla; solo se piden esta vez.'), formularioConexion(() => {}));

// ---------- Hojas (diálogo) ----------
const hoja = document.getElementById('hoja');
function abrirHoja(titulo, ...contenido) {
  hoja.replaceChildren(h('div', { class: 'form' }, h('header', { class: 'tope' }, h('h1', { id: 'hoja-titulo' }, titulo),
    h('button', { class: 'icono', type: 'button', 'aria-label': 'Cerrar', onclick: () => hoja.close() }, icono('cerrar'))), ...contenido));
  if (!hoja.open) hoja.showModal();
  hoja.scrollTop = 0;
}

function abrirAjustes() {
  const seguro = h('div', { class: 'campo' });
  const desconectar = () => {
    if (cola.length && !seguro.childElementCount) {
      seguro.append(h('p', { class: 'error' }, `Hay ${cola.length} ${cola.length === 1 ? 'cambio' : 'cambios'} sin enviar que se perderán.`), h('button', { class: 'boton borrar', type: 'button', onclick: salir }, 'Quitar de todos modos'));
    } else salir();
  };
  const salir = () => { ['cfg', 'datos', 'cola'].forEach((k) => localStorage.removeItem(k)); cfg = null; datos = INICIAL; cola = []; problema = ''; hoja.close(); pintar(); };
  const trabado = problema && !['red', 'clave', 'permiso', 'direccion', 'interno'].includes(problema);
  abrirHoja('Ajustes',
    trabado ? h('div', { class: 'campo' }, h('p', { class: 'nota' }, `Tu hoja rechazó un cambio: ${problema}.`),
      h('button', { class: 'boton segundo', type: 'button', onclick: () => { cola.shift(); escribir('cola', cola); problema = ''; hoja.close(); sincronizar(); } }, 'Descartar ese cambio')) : null,
    h('button', { class: 'boton segundo', type: 'button', onclick: () => { hoja.close(); sincronizar(); avisar('Actualizando…'); } }, 'Actualizar ahora'),
    h('section', {}, h('h2', {}, 'Cambiar la conexión'), formularioConexion(() => { hoja.close(); avisar('Conectado'); })),
    h('section', { class: 'acciones' }, h('p', { class: 'suave chico' }, 'Quitar los datos de este teléfono no borra tu hoja de Google.'), seguro,
      h('button', { class: 'boton borrar', type: 'button', onclick: desconectar }, 'Quitar mis datos de este teléfono')));
}

const soloDigitos = (s) => s.replace(/\D/g, '').slice(0, 9);
function campoPlata(props, valor) {
  const poner = (e) => { const d = soloDigitos(e.value); e.value = d ? plata(Number(d)) : ''; };
  const e = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: '$0', ...props, oninput: () => poner(e) });
  if (valor) { e.value = String(Math.abs(valor)); poner(e); }
  return e;
}
const valorPlata = (e) => Number(soloDigitos(e.value));

function abrirGasto(g) {
  const nuevo = !g;
  const base = g || { fecha: mes === L.mesDe(L.hoyLocal()) ? L.hoyLocal() : mes + '-01', comercio: '', monto: 0, tarjeta: leer('ultimaTarjeta', datos.tarjetas[0]), categoria: '', cuotas: 1, valorCuota: 0 };
  let categoriaTocada = !!base.categoria;

  const monto = campoPlata({ class: 'entrada grande', id: 'g-monto' }, base.monto);
  const comercio = h('input', { class: 'entrada', id: 'g-comercio', maxlength: 80, autocomplete: 'off', autocapitalize: 'sentences', enterkeyhint: 'done', list: 'comercios', value: base.comercio });
  const fecha = h('input', { class: 'entrada', id: 'g-fecha', type: 'date', required: true, value: base.fecha });
  const cuotas = h('input', { class: 'entrada', id: 'g-cuotas', type: 'text', inputmode: 'numeric', maxlength: 2, value: String(base.cuotas) });
  const valorCuota = campoPlata({ class: 'entrada', id: 'g-valor' }, base.valorCuota);
  const devolucion = h('input', { type: 'checkbox', checked: base.monto < 0 });
  const zonaCuota = h('div', { class: 'campo' }, h('label', { for: 'g-valor' }, 'Valor de cada cuota, solo si tiene interés'), valorCuota, h('p', { class: 'suave chico' }));
  const error = h('p', { class: 'error', role: 'alert' });

  const opcion = (grupo, valor, texto, marcada, extra) => h('label', { class: 'opcion' }, h('input', { type: 'radio', name: grupo, value: valor, checked: marcada }), extra, texto);
  const tarjetas = h('div', { class: 'opciones anchas' }, datos.tarjetas.map((t) => opcion('tarjeta', t, t, t === base.tarjeta, h('span', { class: 'punto ' + colorTarjeta(t) }))));
  const cats = h('div', { class: 'opciones', onchange: () => { categoriaTocada = true; } });
  const pintarCats = (sel) => {
    const lista = sel && !datos.categorias.includes(sel) ? [...datos.categorias, sel] : datos.categorias;
    cats.replaceChildren(opcion('categoria', '', 'Sin categoría', !sel), ...lista.map((c) => opcion('categoria', c, c, c === sel)),
      h('button', { class: 'opcion', type: 'button', onclick: nuevaCategoria }, icono('mas'), 'Nueva'));
  };
  function nuevaCategoria() {
    const e = h('input', { class: 'entrada', maxlength: 30, 'aria-label': 'Nombre de la nueva categoría', placeholder: 'Nombre de la categoría', enterkeyhint: 'done' });
    const crear = () => {
      const n = e.value.trim().replace(/\s+/g, ' ');
      if (!n) { pintarCats(''); return; }
      const ya = datos.categorias.find((c) => L.normal(c) === L.normal(n));
      if (!ya) cambiar({ accion: 'categoria', nombre: n });
      categoriaTocada = true; pintarCats(ya || n);
    };
    e.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); crear(); } });
    cats.replaceChildren(e, h('button', { class: 'boton segundo', type: 'button', onclick: crear }, 'Crear categoría'));
    e.focus();
  }
  pintarCats(base.categoria);

  const numCuotas = () => Number(soloDigitos(cuotas.value)) || 1;
  const verCuotas = () => {
    const n = numCuotas(), m = valorPlata(monto);
    zonaCuota.hidden = n < 2; zonaCuota.classList.toggle('oculto', n < 2);
    zonaCuota.lastChild.textContent = m && n > 1 && !valorPlata(valorCuota) ? `Sin interés serían ${plata(Math.trunc(m / n))} al mes.` : '';
  };
  [cuotas, monto, valorCuota].forEach((e) => e.addEventListener('input', verCuotas)); verCuotas();
  comercio.addEventListener('input', () => { if (!categoriaTocada) pintarCats(L.categoriaRecordada(datos.gastos, comercio.value)); });

  const fallo = (campo, t) => { error.textContent = t; campo.setAttribute('aria-invalid', 'true'); campo.focus(); };
  const guardar = (e) => {
    e.preventDefault(); error.textContent = '';
    [monto, fecha, cuotas].forEach((x) => x.removeAttribute('aria-invalid'));
    const f = new FormData(e.target), n = numCuotas(), m = valorPlata(monto);
    if (!m) return fallo(monto, 'Escribe el monto en pesos.');
    if (!fecha.value) return fallo(fecha, 'Elige la fecha de la compra.');
    if (n > 60) return fallo(cuotas, 'El máximo es 60 cuotas.');
    if (!f.get('tarjeta')) { error.textContent = 'Elige con qué tarjeta pagaste.'; return; }
    const gasto = { id: g?.id || nuevoId(), fecha: fecha.value, comercio: comercio.value.trim(), monto: devolucion.checked ? -m : m, tarjeta: f.get('tarjeta'), categoria: f.get('categoria') || '', cuotas: n, valorCuota: n > 1 && !devolucion.checked ? valorPlata(valorCuota) : 0 };
    escribir('ultimaTarjeta', gasto.tarjeta);
    hoja.close();
    cambiar({ accion: 'guardar', nuevo, creado: new Date().toISOString(), gasto });
    avisar(nuevo ? 'Gasto guardado' : 'Cambios guardados');
  };
  const borrar = () => {
    hoja.close(); cambiar({ accion: 'borrar', id: g.id, borrado: true });
    avisar('Gasto borrado', 'Deshacer', () => cambiar({ accion: 'borrar', id: g.id, borrado: false, gasto: g }));
  };
  const comercios = [...new Set(datos.gastos.map((x) => x.comercio).filter(Boolean))].slice(-60);

  abrirHoja(nuevo ? 'Nuevo gasto' : 'Editar gasto',
    g?.revisar ? h('p', { class: 'nota' }, `Por revisar: ${g.revisar.toLowerCase()}. Corrige lo que haga falta y guarda, o bórralo si está repetido.`) : null,
    h('form', { class: 'pila', novalidate: true, onsubmit: guardar },
      h('div', { class: 'campo' }, h('label', { for: 'g-monto' }, 'Monto'), monto),
      h('fieldset', { class: 'campo' }, h('legend', {}, 'Tarjeta'), tarjetas),
      h('div', { class: 'campo' }, h('label', { for: 'g-comercio' }, 'Comercio'), comercio, h('datalist', { id: 'comercios' }, comercios.map((c) => h('option', { value: c })))),
      h('fieldset', { class: 'campo' }, h('legend', {}, 'Categoría'), cats),
      h('div', { class: 'dos' }, h('div', { class: 'campo' }, h('label', { for: 'g-fecha' }, 'Fecha de compra'), fecha), h('div', { class: 'campo' }, h('label', { for: 'g-cuotas' }, 'Cuotas'), cuotas)),
      zonaCuota,
      h('label', { class: 'linea' }, devolucion, 'Es una devolución (resta del total)'),
      error,
      h('div', { class: 'acciones fijas' }, h('button', { class: 'boton', type: 'submit' }, nuevo ? 'Guardar gasto' : 'Guardar cambios'),
        nuevo ? null : h('button', { class: 'boton borrar', type: 'button', onclick: borrar }, 'Borrar gasto'))));
  if (nuevo) monto.focus();
}

// ---------- Arranque ----------
pintar(); sincronizar();
addEventListener('online', sincronizar);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sincronizar(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
