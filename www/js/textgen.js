// Ideas de texto para estados (sin internet). Si el teléfono tiene IA (Gemini Nano), la app puede usarla además.

export const KINDS = {
  novedad: 'Producto nuevo',
  oferta: 'Oferta',
  recordatorio: 'Últimas unidades',
  envio: 'Envíos y entregas',
  gracias: 'Agradecimiento',
  top3: 'Lo más vendido',
  cumple: 'Cumpleaños',
  saludo: 'Buenos días'
};

const T = {
  novedad: [
    '✨ ¡Llegó {p}! {$}Pídelo hoy por WhatsApp.',
    '🆕 Nuevo en {n}: {p}. {$}¿Lo quieres? Escríbeme.',
    'Te presento {p} 😍 {$}Unidades limitadas.',
    '¡Recién llegado! {p} {$}Separa el tuyo con un mensaje.',
    '{p} ya está disponible 🙌 {$}Pregunta por colores y tallas.'
  ],
  oferta: [
    '🔥 OFERTA: {p} {$}¡Solo por hoy!',
    '¡Precio especial! {p} {$}Aprovecha antes de que se acabe.',
    '💥 {p} con descuento {$}Escríbeme y te lo aparto.',
    'Hoy {p} {$}Oferta válida hasta agotar existencias.',
    '¿Lo estabas esperando? {p} en promoción {$}🛒'
  ],
  recordatorio: [
    '⏳ Últimas unidades de {p}. ¡No te quedes sin el tuyo!',
    'Quedan pocos {p} 😱 Escríbeme ya.',
    'Se están agotando: {p}. Pídelo antes de que sea tarde.',
    '¡Últimas! {p} {$}'
  ],
  envio: [
    '🚚 Hacemos envíos a domicilio. Pide hoy y recibe pronto.',
    'Envíos a toda la ciudad 📦 Escríbeme para coordinar tu pedido.',
    '¿No puedes salir? Te lo llevamos 🛵 {n}',
    'Pedidos por WhatsApp, pago contra entrega 💳 {n}'
  ],
  gracias: [
    '🙏 Gracias por confiar en {n}. ¡Ustedes son lo mejor!',
    'Otra semana increíble gracias a ustedes 💚 {n}',
    'Gracias por cada pedido y cada mensaje. ¡Seguimos creciendo juntos! ✨',
    '¡Gracias por elegirnos! Tu compra apoya un negocio local 💪'
  ],
  top3: [
    '🏆 Lo más vendido de la semana en {n}',
    'Top 3 favoritos de nuestros clientes ⭐',
    'Estos vuelan 🚀 ¡Los más pedidos!',
    '¿No sabes qué elegir? Estos son los favoritos 😉'
  ],
  cumple: [
    '🎉 ¡Feliz cumpleaños, {p}! Que este año te traiga todo lo bonito.',
    '🎂 ¡Hoy celebramos a {p}! Feliz cumpleaños.',
    '¡Feliz cumple, {p}! 🥳 Que se cumplan todos tus deseos.',
    'Un año más de vida para {p} 🎈 ¡A celebrar!'
  ],
  saludo: [
    '☀️ ¡Buenos días! Hoy atendemos desde temprano. {n}',
    'Feliz inicio de semana 💪 Escríbenos, estamos para ayudarte.',
    '¡Buenos días! ¿Qué necesitas hoy? Te ayudamos por aquí 💬',
    'Arrancamos el día con todo ✨ {n}'
  ]
};

/** Devuelve ideas de texto para el tipo dado. f: {product, price, business} */
export function suggest(kind, f = {}) {
  const p = (f.product || '').trim() || (kind === 'cumple' ? 'ti' : 'nuestro producto');
  const price = (f.price || '').trim();
  const n = (f.business || '').trim();
  return (T[kind] || T.novedad).map(t => t
    .replace('{p}', p)
    .replace('{$}', price ? `Precio: ${price}. ` : '')
    .replace('{n}', n)
    .replace(/\s+/g, ' ').trim());
}

/** Instrucción para la IA del teléfono (Gemini Nano). */
export function aiPrompt(kind, f = {}) {
  return `Escribe 4 textos cortos (máximo 18 palabras cada uno) en español latinoamericano para un estado de WhatsApp de un pequeño negocio. Tema: ${KINDS[kind] || kind}. ` +
    (f.product ? `Producto: ${f.product}. ` : '') + (f.price ? `Precio: ${f.price}. ` : '') + (f.business ? `Negocio: ${f.business}. ` : '') +
    'Usa un tono cercano y 1 emoji por texto. Devuelve solo los 4 textos, uno por línea, sin numerar.';
}
