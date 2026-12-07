import { LANG } from './i18n.js';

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

const T_es = {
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

const T_pt = {
  novedad: ['✨ Chegou {p}! {$}Peça hoje pelo WhatsApp.', '🆕 Novidade em {n}: {p}. {$}Quer? Me chama.', 'Apresento {p} 😍 {$}Unidades limitadas.', 'Acabou de chegar! {p} {$}Reserve o seu com uma mensagem.', '{p} já está disponível 🙌 {$}Pergunte por cores e tamanhos.'],
  oferta: ['🔥 OFERTA: {p} {$}Só hoje!', 'Preço especial! {p} {$}Aproveite antes que acabe.', '💥 {p} com desconto {$}Me chama que eu separo pra você.', 'Hoje {p} {$}Oferta válida enquanto durar o estoque.', 'Estava esperando? {p} em promoção {$}🛒'],
  recordatorio: ['⏳ Últimas unidades de {p}. Não fique sem o seu!', 'Restam poucos {p} 😱 Me chama já.', 'Estão acabando: {p}. Peça antes que seja tarde.', 'Últimas! {p} {$}'],
  envio: ['🚚 Entregamos em casa. Peça hoje e receba logo.', 'Entregas em toda a cidade 📦 Me chama para combinar seu pedido.', 'Não pode sair? A gente leva 🛵 {n}', 'Pedidos pelo WhatsApp, pagamento na entrega 💳 {n}'],
  gracias: ['🙏 Obrigado por confiar em {n}. Vocês são demais!', 'Mais uma semana incrível graças a vocês 💚 {n}', 'Obrigado por cada pedido e cada mensagem. Seguimos crescendo juntos! ✨', 'Obrigado por nos escolher! Sua compra apoia um negócio local 💪'],
  top3: ['🏆 Os mais vendidos da semana em {n}', 'Top 3 favoritos dos nossos clientes ⭐', 'Estes voam 🚀 Os mais pedidos!', 'Não sabe o que escolher? Estes são os favoritos 😉'],
  cumple: ['🎉 Feliz aniversário, {p}! Que este ano traga tudo de bom.', '🎂 Hoje celebramos {p}! Feliz aniversário.', 'Parabéns, {p}! 🥳 Que todos os seus desejos se realizem.', 'Mais um ano de vida para {p} 🎈 Vamos comemorar!'],
  saludo: ['☀️ Bom dia! Hoje atendemos desde cedo. {n}', 'Feliz início de semana 💪 Fale com a gente, estamos aqui para ajudar.', 'Bom dia! Do que você precisa hoje? Ajudamos por aqui 💬', 'Começando o dia com tudo ✨ {n}']
};

const T_en = {
  novedad: ['✨ {p} just arrived! {$}Order today on WhatsApp.', '🆕 New at {n}: {p}. {$}Want it? Message me.', 'Meet {p} 😍 {$}Limited stock.', 'Just in! {p} {$}Reserve yours with a message.', '{p} is now available 🙌 {$}Ask about colors and sizes.'],
  oferta: ['🔥 SALE: {p} {$}Today only!', 'Special price! {p} {$}Grab it before it\'s gone.', '💥 {p} on sale {$}Message me and I\'ll hold it for you.', 'Today {p} {$}While stocks last.', 'Been waiting for this? {p} on promo {$}🛒'],
  recordatorio: ['⏳ Last units of {p}. Don\'t miss yours!', 'Only a few {p} left 😱 Message me now.', 'Selling out: {p}. Order before it\'s too late.', 'Last ones! {p} {$}'],
  envio: ['🚚 We deliver to your door. Order today, get it soon.', 'Delivery all over town 📦 Message me to arrange your order.', 'Can\'t go out? We\'ll bring it to you 🛵 {n}', 'Orders on WhatsApp, pay on delivery 💳 {n}'],
  gracias: ['🙏 Thank you for trusting {n}. You\'re the best!', 'Another amazing week thanks to you 💚 {n}', 'Thanks for every order and every message. We keep growing together! ✨', 'Thanks for choosing us! Your purchase supports a local business 💪'],
  top3: ['🏆 This week\'s best sellers at {n}', 'Our customers\' top 3 favorites ⭐', 'These fly off the shelf 🚀 Most ordered!', 'Can\'t decide? These are the favorites 😉'],
  cumple: ['🎉 Happy birthday, {p}! May this year bring you everything good.', '🎂 Today we celebrate {p}! Happy birthday.', 'Happy birthday, {p}! 🥳 May all your wishes come true.', 'Another year for {p} 🎈 Let\'s celebrate!'],
  saludo: ['☀️ Good morning! We\'re open early today. {n}', 'Happy start of the week 💪 Message us, we\'re here to help.', 'Good morning! What do you need today? We can help right here 💬', 'Starting the day strong ✨ {n}']
};

const T = { es: T_es, pt: T_pt, en: T_en };
const W = {
  es: { you: 'ti', prod: 'nuestro producto', price: 'Precio', lang: 'español latinoamericano' },
  pt: { you: 'você', prod: 'nosso produto', price: 'Preço', lang: 'português do Brasil' },
  en: { you: 'you', prod: 'our product', price: 'Price', lang: 'English' }
};

/** Devuelve ideas de texto para el tipo dado. f: {product, price, business} */
export function suggest(kind, f = {}) {
  const L = T[LANG] ? LANG : 'es', w = W[L], TT = T[L];
  const p = (f.product || '').trim() || (kind === 'cumple' ? w.you : w.prod);
  const price = (f.price || '').trim();
  const n = (f.business || '').trim();
  return (TT[kind] || TT.novedad).map(t => t
    .replace('{p}', p)
    .replace('{$}', price ? `${w.price}: ${price}. ` : '')
    .replace('{n}', n)
    .replace(/\s+/g, ' ').trim());
}

/** Instrucción para la IA del teléfono (Gemini Nano). */
export function aiPrompt(kind, f = {}) {
  return `Escribe 4 textos cortos (máximo 18 palabras cada uno) en ${(W[LANG] || W.es).lang} para un estado de WhatsApp de un pequeño negocio. Tema: ${KINDS[kind] || kind}. ` +
    (f.product ? `Producto: ${f.product}. ` : '') + (f.price ? `Precio: ${f.price}. ` : '') + (f.business ? `Negocio: ${f.business}. ` : '') +
    `Usa un tono cercano y 1 emoji por texto. Escribe los textos en ${(W[LANG] || W.es).lang}. Devuelve solo los 4 textos, uno por línea, sin numerar.`;
}
