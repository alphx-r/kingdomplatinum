/* ══════════════════════════════════════════════════════════════
   WEATHERCAST — MOTOR DE CÁLCULO CLIMÁTICO (compartilhado)

   Única fonte da lógica de clima da Região Nendo. Tanto o
   weathercast.html (exibição e edição direta pela staff) quanto o mapa
   (configuração + aba de explicação) carregam este mesmo arquivo — a
   fórmula mora aqui, e só aqui. Nenhum dos dois HTMLs deve reimplementar
   nada disso; eles só alimentam este motor com dados (locais, config,
   pontos climáticos, eventos) e leem o resultado.

   Uso:
     WeathercastCalc.configurar({ locais, pinsClimaticos, overrides,
       limiteLatitude, estacaoAtiva });
     WeathercastCalc.climaDoLocal(local, data);
     WeathercastCalc.climaNaHora(local, data, hora);
     WeathercastCalc.explicarLocal(local, data, hora); // pro adm
   ══════════════════════════════════════════════════════════════ */
(function(global){

/* ── ESTADO (alimentado via configurar()) ───────────────────── */
let LOCAIS = [];
// Dois pins arrastáveis no mapa (ADM → Mapa → 🧭 Pins Norte/Sul), cada um
// com posição (x,y) e um ajuste relativo em °C. Substituem o antigo
// sistema de "zonas climáticas marcadas" (múltiplos pontos com raio).
let PINS_CLIMATICOS = { norte: null, sul: null }; // {x,y,ajuste} cada
let WEATHER_OVERRIDES = [];
let ESTACAO_ATIVA = null;   // força UMA estação para qualquer data (só ferramentas/simulação; o site não usa)
// Estação trocada à mão pela staff: { estacao, inicio, fim } (datas inclusivas). Fora do período vale o calendário.
let ESTACAO_MANUAL = null;
// Ligação com o mapa (clima_mapa.js → ClimaMapa.ligar): { pontoDe(local) -> {x,y,camada,altitude,eventosArea}|null, opts(estacao) }.
// Com ela, o local que existe no mapa e fica dentro de uma zona desenhada usa o clima do ponto dele no mapa
// (zonas, microclimas, altitude, camada, eventos por área) — o mesmo que o /mapa mostra.
let MAPA = null;

const GRADIENTE_ZONAS_EXCLUIDAS = new Set(['Vulcânica', 'Subterrânea', 'Caverna Gelada', 'Caverna Quente', 'Caverna Úmida']);
const TETO_AJUSTE_SUPERFICIE = 10;
const RAIO_INFLUENCIA_VIZINHOS = 22;

const LIMITE_LATITUDE = {
  ativo: true,
  eixo: 'y',
  norte: { pos: 0,   ceiling: 12, floor: -30 },
  sul:   { pos: 100, ceiling: 45, floor: 2   }
};

const BIOMA_TO_ZONA = {
  'Urbano':'Temperada', 'Florestal':'Temperada', 'Planície':'Temperada', 'Rios e Lagos':'Temperada',
  'Assombrado':'Fria', 'Montanhoso':'Fria',
  'Polar':'Polar',
  'Árido':'Desértica',
  'Caverna':'Subterrânea',
  'Pantanoso':'Tropical', 'Praia':'Tropical', 'Recifes':'Tropical',
  'Costeiro':'Oceânica', 'Marítimo':'Oceânica', 'Pelágico':'Oceânica',
  'Vulcânico':'Vulcânica'
};

const CONDICOES = {
  sol:        { nome:'Céu Limpo',            flavor:'Sol forte e poucas nuvens no céu.',                tempMod: 2 },
  parcial:    { nome:'Parcialmente Nublado',  flavor:'Sol intercalado com passagens de nuvens.',         tempMod: 0 },
  nublado:    { nome:'Nublado',               flavor:'Céu encoberto o dia inteiro.',                     tempMod:-1 },
  neblina:    { nome:'Neblina',               flavor:'Névoa reduz a visibilidade pela manhã.',           tempMod:-1 },
  chuva:      { nome:'Chuva',                 flavor:'Chuva constante ao longo do dia.',                 tempMod:-2 },
  tempestade: { nome:'Tempestade',            flavor:'Trovoadas fortes e rajadas de vento.',             tempMod:-3 },
  neve:       { nome:'Neve',                  flavor:'Neve cobrindo o chão aos poucos.',                 tempMod:-3 },
  vento:      { nome:'Ventania',              flavor:'Rajadas fortes o dia todo.',                       tempMod:-1 },
  cinzas:     { nome:'Cinzas no Ar',          flavor:'Uma fina camada de cinza cobre a região.',         tempMod: 0 },
  escuro:     { nome:'Escuridão',             flavor:'Nenhuma luz externa alcança este ponto.',          tempMod: 0 },
  lua:        { nome:'Céu Estrelado',         flavor:'Noite clara e fria.',                              tempMod:-2 },
  // TESTE (/encontros-teste): climas novos pedidos para ligar a raridade dos Pokémon ao clima
  garoa:      { nome:'Garoa',                 flavor:'Chuva fina e intermitente ao longo do dia.',       tempMod:-1 },
  granizo:    { nome:'Granizo',               flavor:'Pancadas de granizo com nuvens carregadas.',       tempMod:-3 },
  areia:      { nome:'Tempestade de Areia',   flavor:'Ventos fortes levantam areia e poeira.',           tempMod: 1 }
};

const ZONA_PERFIL = {
  'Tropical': { bg:['#2e6b4a','#123322'], estacoes:{
    primavera:{ tempMin:23, tempMax:29, umid:75, vento:12, condPesos:{ sol:40, parcial:25, chuva:20, vento:15 } },
    verao:    { tempMin:25, tempMax:33, umid:82, vento:14, condPesos:{ chuva:35, tempestade:15, sol:25, parcial:15, vento:10 } },
    outono:   { tempMin:22, tempMax:28, umid:78, vento:13, condPesos:{ sol:30, parcial:25, chuva:25, vento:20 } },
    inverno:  { tempMin:19, tempMax:26, umid:65, vento:11, condPesos:{ sol:45, parcial:30, vento:15, chuva:10 } }
  }},
  'Temperada': { bg:['#3c5c3a','#182818'], estacoes:{
    primavera:{ tempMin:12, tempMax:20, umid:60, vento:14, condPesos:{ sol:30, parcial:25, chuva:20, vento:15, nublado:5, garoa:10, granizo:3 } },
    verao:    { tempMin:21, tempMax:31, umid:55, vento:12, condPesos:{ sol:40, parcial:30, vento:15, chuva:10, tempestade:5, granizo:3 } },
    outono:   { tempMin:9,  tempMax:17, umid:68, vento:16, condPesos:{ nublado:25, chuva:22, vento:20, parcial:15, sol:10, garoa:12 } },
    inverno:  { tempMin:-2, tempMax:8,  umid:70, vento:15, condPesos:{ nublado:30, neve:20, chuva:10, garoa:8, vento:20, sol:15 } }
  }},
  'Fria': { bg:['#3d5266','#182430'], estacoes:{
    primavera:{ tempMin:4,   tempMax:12, umid:65, vento:16, condPesos:{ parcial:30, neblina:25, vento:20, sol:15, chuva:5, garoa:8, granizo:5 } },
    verao:    { tempMin:12,  tempMax:20, umid:58, vento:14, condPesos:{ sol:30, parcial:30, vento:20, chuva:15, neblina:5 } },
    outono:   { tempMin:2,   tempMax:10, umid:70, vento:18, condPesos:{ neblina:30, nublado:25, vento:20, chuva:12, sol:5, garoa:10 } },
    inverno:  { tempMin:-10, tempMax:-1, umid:72, vento:20, condPesos:{ neve:35, neblina:25, vento:20, nublado:15, sol:5 } }
  }},
  'Polar': { bg:['#3d5a6e','#101a2b'], estacoes:{
    primavera:{ tempMin:-10, tempMax:-2,  umid:68, vento:24, condPesos:{ neve:30, sol:25, vento:25, neblina:20 } },
    verao:    { tempMin:-2,  tempMax:6,   umid:60, vento:20, condPesos:{ sol:35, neve:15, vento:25, neblina:25 } },
    outono:   { tempMin:-12, tempMax:-3,  umid:70, vento:26, condPesos:{ neve:35, vento:30, neblina:20, sol:15 } },
    inverno:  { tempMin:-25, tempMax:-14, umid:65, vento:30, condPesos:{ neve:45, vento:35, neblina:20 } }
  }},
  // Referência: Saara (normais de In Salah). Faixas = média do DIA; a variação do dia é de ±8 °C (AMPLITUDE_DIA).
  'Desértica': { bg:['#a6672f','#4a2e17'], estacoes:{
    primavera:{ tempMin:23, tempMax:30, umid:30, vento:16, condPesos:{ sol:55, vento:20, parcial:17, areia:8 } },
    verao:    { tempMin:33, tempMax:38, umid:25, vento:18, condPesos:{ sol:65, vento:20, areia:15 } },
    outono:   { tempMin:24, tempMax:31, umid:35, vento:17, condPesos:{ sol:50, vento:22, parcial:18, areia:10 } },
    inverno:  { tempMin:12, tempMax:19, umid:40, vento:15, condPesos:{ sol:45, vento:30, parcial:25 } }
  }},
  'Oceânica': { bg:['#3c7fa0','#154864'], estacoes:{
    primavera:{ tempMin:15, tempMax:22, umid:70, vento:20, condPesos:{ parcial:30, sol:25, vento:25, chuva:12, garoa:10 } },
    verao:    { tempMin:20, tempMax:27, umid:65, vento:18, condPesos:{ sol:35, parcial:30, vento:20, chuva:15 } },
    outono:   { tempMin:14, tempMax:21, umid:75, vento:24, condPesos:{ vento:30, nublado:25, chuva:18, parcial:20, garoa:10 } },
    inverno:  { tempMin:8,  tempMax:15, umid:78, vento:26, condPesos:{ tempestade:20, vento:30, nublado:25, chuva:18, garoa:8 } }
  }},
  'Subterrânea': { bg:['#332c47','#151221'], estacoes:{
    primavera:{ tempMin:13, tempMax:17, umid:75, vento:4, condPesos:{ escuro:30, neblina:30, vento:15, nublado:25 } },
    verao:    { tempMin:14, tempMax:18, umid:73, vento:4, condPesos:{ escuro:30, neblina:28, vento:15, nublado:27 } },
    outono:   { tempMin:13, tempMax:17, umid:76, vento:4, condPesos:{ escuro:30, neblina:30, vento:14, nublado:26 } },
    inverno:  { tempMin:11, tempMax:15, umid:78, vento:5, condPesos:{ escuro:32, neblina:28, vento:16, nublado:24 } }
  }},
  // Vulcão adormecido: sem cinzas no sorteio. A condição 'cinzas' continua existindo para eventos da staff.
  'Vulcânica': { bg:['#a1451f','#4a1b0b'], estacoes:{
    primavera:{ tempMin:28, tempMax:38, umid:18, vento:8, condPesos:{ sol:50, parcial:20, neblina:20, vento:10 } },
    verao:    { tempMin:32, tempMax:44, umid:15, vento:9, condPesos:{ sol:60, parcial:15, neblina:15, vento:10 } },
    outono:   { tempMin:26, tempMax:36, umid:20, vento:8, condPesos:{ sol:45, parcial:20, neblina:20, vento:15 } },
    inverno:  { tempMin:22, tempMax:32, umid:22, vento:8, condPesos:{ sol:45, parcial:20, neblina:25, vento:10 } }
  }}
};

/* ── ZONAS EXTRAS (PROTÓTIPO — só o /mapa-teste usa) ─────────────
   Inspiradas na classificação climática de Köppen-Geiger (a usada hoje pela
   climatologia). Nenhum local real usa estes nomes, então o Weather Cast atual
   não muda: só as zonas DESENHADAS no mapa de teste podem escolhê-las.     */
const ZONA_PERFIL_EXTRA = {
  'Equatorial': { koppen:'Af', bg:['#1f6f45','#0b2e1c'], estacoes:{
    primavera:{ tempMin:23, tempMax:31, umid:85, vento:8,  condPesos:{ chuva:35, tempestade:20, parcial:25, nublado:15, sol:5 } },
    verao:    { tempMin:24, tempMax:32, umid:87, vento:8,  condPesos:{ chuva:35, tempestade:25, parcial:20, nublado:15, sol:5 } },
    outono:   { tempMin:23, tempMax:31, umid:85, vento:8,  condPesos:{ chuva:35, tempestade:20, parcial:25, nublado:15, sol:5 } },
    inverno:  { tempMin:22, tempMax:30, umid:83, vento:8,  condPesos:{ chuva:30, tempestade:15, parcial:30, nublado:15, sol:10 } } }},
  'Monções': { koppen:'Am', bg:['#2f7a5b','#103326'], estacoes:{
    primavera:{ tempMin:24, tempMax:33, umid:70, vento:12, condPesos:{ sol:35, parcial:30, chuva:20, tempestade:15 } },
    verao:    { tempMin:25, tempMax:31, umid:90, vento:20, condPesos:{ chuva:40, tempestade:35, nublado:20, vento:5 } },
    outono:   { tempMin:23, tempMax:31, umid:80, vento:14, condPesos:{ chuva:35, tempestade:15, parcial:30, nublado:20 } },
    inverno:  { tempMin:19, tempMax:29, umid:60, vento:10, condPesos:{ sol:50, parcial:35, neblina:10, chuva:5 } } }},
  'Savana': { koppen:'Aw', bg:['#8a8a2e','#3a3a10'], estacoes:{
    primavera:{ tempMin:20, tempMax:34, umid:45, vento:14, condPesos:{ sol:45, parcial:30, vento:15, tempestade:10 } },
    verao:    { tempMin:22, tempMax:32, umid:75, vento:12, condPesos:{ chuva:35, tempestade:25, parcial:25, sol:15 } },
    outono:   { tempMin:19, tempMax:31, umid:55, vento:12, condPesos:{ parcial:35, sol:35, chuva:20, vento:10 } },
    inverno:  { tempMin:15, tempMax:30, umid:35, vento:13, condPesos:{ sol:60, vento:25, parcial:15 } } }},
  'Semiárida': { koppen:'BSh/BSk', bg:['#9c7b45','#43321a'], estacoes:{
    primavera:{ tempMin:12, tempMax:27, umid:35, vento:18, condPesos:{ sol:45, vento:30, parcial:20, chuva:5 } },
    verao:    { tempMin:19, tempMax:35, umid:28, vento:16, condPesos:{ sol:55, vento:25, tempestade:10, parcial:10 } },
    outono:   { tempMin:10, tempMax:25, umid:35, vento:18, condPesos:{ sol:40, vento:35, parcial:20, chuva:5 } },
    inverno:  { tempMin:0,  tempMax:14, umid:45, vento:20, condPesos:{ sol:35, vento:35, nublado:20, neve:10 } } }},
  'Desértica fria': { koppen:'BWk', bg:['#8c7a63','#3a3126'], estacoes:{
    primavera:{ tempMin:2,  tempMax:20, umid:22, vento:20, condPesos:{ sol:50, vento:35, parcial:15 } },
    verao:    { tempMin:14, tempMax:33, umid:18, vento:18, condPesos:{ sol:60, vento:30, lua:10 } },
    outono:   { tempMin:0,  tempMax:18, umid:25, vento:20, condPesos:{ sol:45, vento:40, parcial:15 } },
    inverno:  { tempMin:-14,tempMax:2,  umid:35, vento:22, condPesos:{ sol:40, vento:35, neve:15, nublado:10 } } }},
  'Mediterrânea': { koppen:'Csa/Csb', bg:['#b08a3c','#4a3812'], estacoes:{
    primavera:{ tempMin:11, tempMax:22, umid:60, vento:14, condPesos:{ sol:45, parcial:30, chuva:15, vento:10 } },
    verao:    { tempMin:19, tempMax:32, umid:42, vento:12, condPesos:{ sol:75, parcial:15, vento:10 } },
    outono:   { tempMin:13, tempMax:24, umid:62, vento:14, condPesos:{ sol:35, parcial:30, chuva:25, tempestade:10 } },
    inverno:  { tempMin:6,  tempMax:15, umid:75, vento:16, condPesos:{ chuva:40, nublado:30, parcial:20, sol:10 } } }},
  'Subtropical úmida': { koppen:'Cfa/Cwa', bg:['#3f7d5c','#173326'], estacoes:{
    primavera:{ tempMin:15, tempMax:25, umid:70, vento:12, condPesos:{ parcial:30, sol:30, chuva:30, tempestade:10 } },
    verao:    { tempMin:22, tempMax:33, umid:78, vento:10, condPesos:{ tempestade:25, chuva:25, sol:30, parcial:20 } },
    outono:   { tempMin:14, tempMax:24, umid:72, vento:12, condPesos:{ sol:35, parcial:30, chuva:25, neblina:10 } },
    inverno:  { tempMin:4,  tempMax:15, umid:70, vento:14, condPesos:{ nublado:30, sol:30, chuva:25, neblina:15 } } }},
  'Continental': { koppen:'Dfa/Dfb', bg:['#4b6a52','#1b2a20'], estacoes:{
    primavera:{ tempMin:3,  tempMax:16, umid:62, vento:16, condPesos:{ parcial:30, chuva:30, sol:25, vento:15 } },
    verao:    { tempMin:16, tempMax:28, umid:65, vento:12, condPesos:{ sol:35, parcial:25, tempestade:20, chuva:20 } },
    outono:   { tempMin:2,  tempMax:13, umid:70, vento:16, condPesos:{ nublado:30, chuva:30, vento:20, sol:20 } },
    inverno:  { tempMin:-16,tempMax:-4, umid:75, vento:18, condPesos:{ neve:45, nublado:25, vento:20, sol:10 } } }},
  'Subártica (taiga)': { koppen:'Dfc', bg:['#35594a','#12231c'], estacoes:{
    primavera:{ tempMin:-8, tempMax:5,  umid:65, vento:16, condPesos:{ neve:30, nublado:30, parcial:25, sol:15 } },
    verao:    { tempMin:8,  tempMax:20, umid:68, vento:12, condPesos:{ parcial:30, chuva:30, sol:30, neblina:10 } },
    outono:   { tempMin:-6, tempMax:4,  umid:75, vento:18, condPesos:{ nublado:30, neve:30, chuva:20, vento:20 } },
    inverno:  { tempMin:-32,tempMax:-18,umid:70, vento:14, condPesos:{ neve:45, sol:25, nublado:20, vento:10 } } }},
  'Tundra': { koppen:'ET', bg:['#6a8a8f','#26393c'], estacoes:{
    primavera:{ tempMin:-15,tempMax:-3, umid:70, vento:26, condPesos:{ neve:35, vento:35, neblina:20, sol:10 } },
    verao:    { tempMin:0,  tempMax:10, umid:75, vento:22, condPesos:{ neblina:30, nublado:25, chuva:20, vento:15, sol:10 } },
    outono:   { tempMin:-12,tempMax:-2, umid:75, vento:28, condPesos:{ neve:35, vento:35, nublado:20, neblina:10 } },
    inverno:  { tempMin:-32,tempMax:-20,umid:68, vento:30, condPesos:{ neve:40, vento:40, lua:20 } } }},
  'Alta montanha': { koppen:'H', bg:['#7b7f8c','#2c2e36'], estacoes:{
    primavera:{ tempMin:-6, tempMax:6,  umid:60, vento:30, condPesos:{ neve:25, vento:30, neblina:25, sol:20 } },
    verao:    { tempMin:2,  tempMax:14, umid:55, vento:26, condPesos:{ sol:30, tempestade:20, neblina:25, vento:25 } },
    outono:   { tempMin:-8, tempMax:4,  umid:62, vento:32, condPesos:{ neve:30, vento:35, neblina:25, sol:10 } },
    inverno:  { tempMin:-20,tempMax:-8, umid:60, vento:38, condPesos:{ neve:45, vento:40, neblina:15 } } }},
};
/* ── PERFIS DE CAVERNA ────────────────────────────────────────
   Locais na camada subterrânea usam 'Subterrânea' (caverna comum) ou um destes,
   escolhido no PokéNav (Clima → Camada e altitude). Não são zonas desenháveis.   */
const CAVERNA_PERFIL = {
  'Caverna Gelada': { rotulo:'Gelada', bg:['#2c4660','#0f1b2b'], estacoes:{
    primavera:{ tempMin:-10, tempMax:-3, umid:70, vento:6, condPesos:{ escuro:30, neblina:30, neve:20, nublado:20 } },
    verao:    { tempMin:-7,  tempMax:-1, umid:68, vento:6, condPesos:{ escuro:30, neblina:32, neve:13, nublado:25 } },
    outono:   { tempMin:-11, tempMax:-4, umid:72, vento:7, condPesos:{ escuro:30, neblina:28, neve:22, nublado:20 } },
    inverno:  { tempMin:-16, tempMax:-8, umid:70, vento:8, condPesos:{ escuro:30, neve:30, neblina:25, nublado:15 } }
  }},
  'Caverna Quente': { rotulo:'Quente / magmática', bg:['#6b2a14','#2a0e06'], estacoes:{
    primavera:{ tempMin:34, tempMax:44, umid:25, vento:5, condPesos:{ escuro:50, neblina:25, nublado:25 } },
    verao:    { tempMin:37, tempMax:48, umid:22, vento:5, condPesos:{ escuro:53, neblina:22, nublado:25 } },
    outono:   { tempMin:33, tempMax:43, umid:26, vento:5, condPesos:{ escuro:50, neblina:25, nublado:25 } },
    inverno:  { tempMin:30, tempMax:40, umid:28, vento:5, condPesos:{ escuro:48, neblina:27, nublado:25 } }
  }},
  'Caverna Úmida': { rotulo:'Úmida / alagada', bg:['#22434a','#0c1b1f'], estacoes:{
    primavera:{ tempMin:14, tempMax:18, umid:92, vento:3, condPesos:{ escuro:30, neblina:35, garoa:20, nublado:15 } },
    verao:    { tempMin:15, tempMax:19, umid:90, vento:3, condPesos:{ escuro:30, neblina:33, garoa:20, nublado:17 } },
    outono:   { tempMin:14, tempMax:18, umid:93, vento:3, condPesos:{ escuro:30, neblina:35, garoa:20, nublado:15 } },
    inverno:  { tempMin:12, tempMax:16, umid:94, vento:4, condPesos:{ escuro:32, neblina:35, garoa:18, nublado:15 } }
  }}
};
const perfilZona = z => ZONA_PERFIL[z] || ZONA_PERFIL_EXTRA[z] || CAVERNA_PERFIL[z];
const zonaCaverna = p => (p && CAVERNA_PERFIL[p]) ? p : 'Subterrânea';
// ajuste fixo de temperatura de um local (°C, campo "Ajuste de temperatura" do PokéNav)
function comAjusteTemp(f, aj){
  const n = Number(aj);
  if (aj === '' || aj == null || !Number.isFinite(n) || !n) return f;
  return Object.assign({}, f, { tempMin: f.tempMin + n, tempMax: f.tempMax + n });
}

/* ── SENSAÇÃO TÉRMICA (protótipo) ───────────────────────────────
   Mesmas fórmulas dos serviços meteorológicos: no frio com vento, o índice de
   resfriamento pelo vento (wind chill, NWS/Environment Canada); no calor, o
   índice de calor (heat index, NOAA/Rothfusz); no meio, a própria temperatura. */
function sensacaoTermica(temp, umid, ventoKmh){
  const T = Number(temp), U = Number(umid), V = Number(ventoKmh) || 0;
  if (!Number.isFinite(T)) return null;
  if (T <= 10 && V > 4.8){
    const v = Math.pow(V, 0.16);
    return { valor: Math.round(13.12 + 0.6215 * T - 11.37 * v + 0.3965 * T * v), motivo: 'vento' };
  }
  if (T >= 27 && Number.isFinite(U) && U >= 40){
    const F = T * 9 / 5 + 32, R = U;
    let HI = -42.379 + 2.04901523 * F + 10.14333127 * R - 0.22475541 * F * R - 0.00683783 * F * F - 0.05481717 * R * R + 0.00122874 * F * F * R + 0.00085282 * F * R * R - 0.00000199 * F * F * R * R;
    if (R > 85 && F >= 80 && F <= 87) HI += ((R - 85) / 10) * ((87 - F) / 5);
    return { valor: Math.round((HI - 32) * 5 / 9), motivo: 'umidade' };
  }
  return { valor: Math.round(T), motivo: '' };
}

/* ── CONFIGURAÇÃO ────────────────────────────────────────────── */
// Chame isso depois de carregar os dados do Supabase (locais, pontos
// climáticos, overrides, config de gradiente, estação ativa). Os dois
// HTMLs (weathercast e weathercast_adm) usam a mesma assinatura.
function configurar({ locais, pinsClimaticos, overrides, limiteLatitude, estacaoAtiva, estacaoManual, mapa } = {}){
  if (mapa !== undefined) MAPA = mapa;
  if (locais) LOCAIS = locais;
  if (pinsClimaticos) PINS_CLIMATICOS = pinsClimaticos;
  if (overrides) WEATHER_OVERRIDES = overrides;
  if (limiteLatitude) Object.assign(LIMITE_LATITUDE, limiteLatitude);
  if (estacaoAtiva !== undefined) ESTACAO_ATIVA = estacaoAtiva || null;
  if (estacaoManual !== undefined) ESTACAO_MANUAL = manualValido(estacaoManual);
}

/* ── UTILITÁRIOS ─────────────────────────────────────────────── */
// Semente de todos os sorteios do clima: FNV-1a + embaralhamento final. O hash antigo (h*31 + letra) mudava sempre
// o mesmo tanto de um dia para o outro, e o clima alternava (chuva, sol, chuva, sol). Mudar isto muda toda a previsão.
function hashStr(str){
  let h = 2166136261;
  for (let i=0;i<str.length;i++){ h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return h >>> 0;
}

function fmtData(d){
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dia}`;
}

function zonaDoLocal(local){
  const z = zonaNoMapa(local);
  if (z) return z;
  return local.zona_climatica || BIOMA_TO_ZONA[local.bioma_primario] || 'Temperada';
}
// ponto do local no mapa (só se o Weather Cast foi ligado ao mapa e o local existe lá)
function pontoNoMapa(local){
  if (!MAPA || !local || typeof local._faixaFn === 'function' || typeof MAPA.pontoDe !== 'function') return null;
  try { return MAPA.pontoDe(local) || null; } catch(e){ return null; }
}
function zonaNoMapa(local){
  const p = pontoNoMapa(local);
  if (!p) return null;
  if (p.camada === 'subterraneo') return zonaCaverna(p.perfil_sub);
  const o = MAPA.opts(estacaoEm());
  const m = misturaDeZonas({ x: p.x, y: p.y }, o.zonas, o.escala, o.faixaKm);
  return m.length ? m[0].zona : null;
}

function estacaoPorMesFallback(){
  const agora = new Date();
  const mesBR = parseInt(new Intl.DateTimeFormat('pt-BR', { timeZone:'America/Sao_Paulo', month:'numeric' }).format(agora), 10);
  return estacaoDoMes(mesBR);
}
// Calendário do jogo: um mês por estação (jan = primavera, fev = verão, mar = outono, abr = inverno, e repete)
const ESTACOES_CAL = ['primavera', 'verao', 'outono', 'inverno'];
const estacaoDoMes = mes => ESTACOES_CAL[(Number(mes) - 1) % 4] || 'primavera';
// Estação de uma data (Date ou 'AAAA-MM-DD'): a trocada pela staff, se a data cai no período dela; senão a do mês da data.
function estacaoEm(data){
  if (ESTACAO_ATIVA) return ESTACAO_ATIVA;
  const s = typeof data === 'string' ? data : fmtData(data || brDe());
  const m = ESTACAO_MANUAL;
  return m && m.inicio <= s && s <= m.fim ? m.estacao : estacaoDoMes(+s.slice(5, 7));
}
const DATA_OK = /^\d{4}-\d{2}-\d{2}$/;
function manualValido(v){
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch(e){ return null; } }
  return v && ESTACOES_CAL.includes(v.estacao) && DATA_OK.test(v.inicio) && DATA_OK.test(v.fim) && v.inicio <= v.fim ? { estacao: v.estacao, inicio: v.inicio, fim: v.fim } : null;
}
// linhas da tabela config (estacao_ativa, estacao_manual) → { ativa, manual }
function lerConfigEstacao(linhas){
  const de = k => { const r = (linhas || []).find(x => x && x.chave === k); return r ? r.valor : null; };
  return { ativa: de('estacao_ativa'), manual: manualValido(de('estacao_manual')) };
}
const fimDoMes = s => { const [y, m] = s.split('-').map(Number); return `${s.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
// O que gravar quando a staff escolhe uma estação até uma data. null = o calendário já dá essa estação no período todo.
function manualPara(estacao, fim, hoje){
  hoje = hoje || fmtData(brDe());
  if (estacao === estacaoDoMes(+hoje.slice(5, 7)) && fim <= fimDoMes(hoje)) return null;
  return manualValido({ estacao, inicio: hoje, fim });
}

/* ── RELÓGIO DO JOGO (horário de Brasília) ───────────────────────
   Devolve um Date cujos getHours/getDate/… dão a hora de Brasília, qualquer que seja o fuso do aparelho.
   Passe para climaDoLocal/climaNaHora/fmtData; não use getTime() dele para contar tempo real. */
const FMT_BR = new Intl.DateTimeFormat('en-US', { timeZone:'America/Sao_Paulo', year:'numeric', month:'numeric', day:'numeric', hour:'numeric', minute:'numeric', second:'numeric', hourCycle:'h23' });
function brDe(quando){
  const d = quando == null ? new Date() : new Date(quando), p = {};
  FMT_BR.formatToParts(d).forEach(x => { p[x.type] = +x.value; });
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/* ── GRADIENTE DE LATITUDE ───────────────────────────────────── */
function limiteDeLatitude(local, zona){
  if (!LIMITE_LATITUDE.ativo || GRADIENTE_ZONAS_EXCLUIDAS.has(zona)) return null;
  const pos = LIMITE_LATITUDE.eixo === 'x' ? local.pos_x : local.pos_y;
  if (pos == null) return null;
  const t = Math.max(0, Math.min(1, Number(pos) / 100));
  const { norte, sul } = LIMITE_LATITUDE;
  return {
    ceiling: Math.round(norte.ceiling + (sul.ceiling - norte.ceiling) * t),
    floor:   Math.round(norte.floor   + (sul.floor   - norte.floor)   * t)
  };
}

/* ── PINS NORTE/SUL (gradiente por proximidade relativa) ─────
   Cada local recebe um ajuste interpolado entre o pin_norte e o
   pin_sul, de acordo com o quão perto está de cada um — não é mais
   limitado a um raio, vale pro mapa inteiro. t=0 → colado no
   pin_norte (ajuste = norte.ajuste). t=1 → colado no pin_sul
   (ajuste = sul.ajuste). Local exatamente no meio do caminho entre
   os dois pins recebe a média dos dois ajustes.                  */
function ajustePins(local){
  const { norte, sul } = PINS_CLIMATICOS;
  if (!norte || !sul || local.pos_x == null || local.pos_y == null){
    return { ajuste: 0, t: null, dNorte: null, dSul: null };
  }
  const dNorte = Math.hypot(local.pos_x - norte.x, local.pos_y - norte.y);
  const dSul   = Math.hypot(local.pos_x - sul.x,   local.pos_y - sul.y);
  const soma = dNorte + dSul;
  const t = soma > 0 ? dNorte / soma : 0.5; // 0=em cima do norte, 1=em cima do sul
  const ajuste = norte.ajuste + (sul.ajuste - norte.ajuste) * t;
  return { ajuste, t, dNorte, dSul };
}

function ajusteSuperficieMapa(local, zona){
  if (GRADIENTE_ZONAS_EXCLUIDAS.has(zona)) return { ajuste: 0, travado: false, pins: null };
  const pins = ajustePins(local);
  const ajuste = Math.max(-TETO_AJUSTE_SUPERFICIE, Math.min(TETO_AJUSTE_SUPERFICIE, pins.ajuste));
  return { ajuste, travado: ajuste !== pins.ajuste, pins };
}

/* ── PERFIL DO LOCAL (zona × estação + ajustes) ─────────────── */
function perfilDoLocal(local, estacao){
  const zona = zonaDoLocal(local);
  const porZona = perfilZona(zona) || ZONA_PERFIL['Temperada'];
  const porEstacao = porZona.estacoes[estacao] || porZona.estacoes.primavera;
  const superficie = ajusteSuperficieMapa(local, zona);
  return {
    zona, bg: porZona.bg, ...porEstacao,
    tempMin: porEstacao.tempMin + superficie.ajuste,
    tempMax: porEstacao.tempMax + superficie.ajuste,
    gradiente: superficie.ajuste,
    _superficie: superficie,
    _base: { tempMin: porEstacao.tempMin, tempMax: porEstacao.tempMax }
  };
}

// Semente do sorteio do clima de um local. Fica nas coordenadas da imagem de 1400×819 (a atual tem 300 px a mais de
// cada lado e 8 px a menos em cima), para a previsão de cada local não mudar por causa da troca da imagem.
function chaveSorteio(local){
  if (local.pos_x == null || local.pos_y == null) return local.nome;
  const mil = v => (Math.round(v * 1000) / 1000).toFixed(2);
  return `${mil((Number(local.pos_x) * 20 - 300) / 14)},${mil((Number(local.pos_y) * 8.19 + 8) / 8.19)}`;
}

function distanciaEntreLocais(a, b){
  if (a.pos_x == null || a.pos_y == null || b.pos_x == null || b.pos_y == null) return null;
  // RAIO_INFLUENCIA_VIZINHOS foi calibrado em % da imagem de 1400×819; a atual tem 2000 px de largura na mesma escala
  const dx = (a.pos_x - b.pos_x) * 2000 / 1400, dy = a.pos_y - b.pos_y;
  return Math.sqrt(dx*dx + dy*dy);
}

function localCanonicoPorPosicao(local){
  if (local.pos_x == null || local.pos_y == null || !LOCAIS.length) return local;
  const px = Number(local.pos_x), py = Number(local.pos_y);
  const colados = LOCAIS.filter(l =>
    l.pos_x != null && l.pos_y != null &&
    Number(l.pos_x) === px && Number(l.pos_y) === py
  );
  if (colados.length <= 1) return local;
  colados.sort((a,b)=> (a.id ?? 0) - (b.id ?? 0) || a.nome.localeCompare(b.nome));
  return colados[0];
}

function faixaBlendadaComVizinhos(localOriginal, estacao){
  const local = localCanonicoPorPosicao(localOriginal);
  const proprio = perfilDoLocal(local, estacao);
  if (local.pos_x == null || local.pos_y == null || !LOCAIS.length){
    return { ...proprio, _vizinhos: [] };
  }
  let somaW = 1, tMin = proprio.tempMin, tMax = proprio.tempMax, umid = proprio.umid, vento = proprio.vento;
  const vizinhos = [];
  for (const outro of LOCAIS){
    if (outro === local) continue;
    const dist = distanciaEntreLocais(local, outro);
    if (dist == null || dist >= RAIO_INFLUENCIA_VIZINHOS) continue;
    if (dist === 0) continue;
    const w = Math.max(0, 1 - dist / RAIO_INFLUENCIA_VIZINHOS);
    if (w <= 0) continue;
    const pOutro = perfilDoLocal(outro, estacao);
    tMin += pOutro.tempMin * w; tMax += pOutro.tempMax * w;
    umid += pOutro.umid * w;    vento += pOutro.vento * w;
    somaW += w;
    vizinhos.push({ nome: outro.nome, distancia: dist, peso: w });
  }
  return {
    zona: proprio.zona, bg: proprio.bg, condPesos: proprio.condPesos, gradiente: proprio.gradiente,
    tempMin: tMin / somaW, tempMax: tMax / somaW, umid: umid / somaW, vento: vento / somaW,
    _base: proprio._base, _superficie: proprio._superficie, _vizinhos: vizinhos, _local: local
  };
}

/* ── SORTEIO DA CONDIÇÃO, COM DURAÇÃO E VIZINHANÇA ───────────────
   Dois números de 0 a 1 por ponto e dia: um decide se há precipitação, o outro qual condição. Cada número é uma
   soma de inovações normais dos últimos dias, com peso a^k (a = PERSISTENCIA da zona), passada pela curva normal:
   dias seguidos ficam parecidos, mas a chance de cada condição continua sendo exatamente o peso da zona.
   As inovações vêm de uma grade de CELULA_KM sobre o mapa, mais uma parte só do ponto (PARTE_LOCAL): locais perto
   uns dos outros têm tempo parecido. Tudo sai de hashStr: nada é gravado, e qualquer dia pode ser
   consultado em qualquer ordem. Trocar SORTEIO_V muda toda a previsão. */
const SORTEIO_V = 'b1';
const PERSISTENCIA = { 'Temperada':0.65, 'Tropical':0.65, 'Fria':0.65, 'Vulcânica':0.65, 'Oceânica':0.80, 'Polar':0.75, 'Desértica':0.20 };
const PERSISTENCIA_PADRAO = 0.65, PERSISTENCIA_TIPO = 0.35;
const CELULA_KM = 24, PARTE_LOCAL = 0.10, DIAS_MEMORIA = 21;
const PRECIPITACAO = ['garoa', 'chuva', 'granizo', 'tempestade', 'neve'];
// ordem fixa: com o mesmo número sorteado, pontos vizinhos com pesos parecidos caem na mesma condição
const SEM_PRECIPITACAO = ['sol', 'lua', 'parcial', 'nublado', 'neblina', 'escuro', 'cinzas', 'vento', 'areia'];
// média de um valor por zona, pela mistura do ponto (na transição, passa aos poucos de uma zona para a outra)
function porMistura(faixa, tabela, padrao){
  const v = z => tabela[z] != null ? tabela[z] : padrao;
  const m = faixa && faixa._mistura;
  return m && m.length ? m.reduce((s, z) => s + v(z.zona) * z.peso, 0) : v(faixa && faixa.zona);
}
const memoria = new Map();
function guardar(k, f){
  let v = memoria.get(k);
  if (v === undefined){ v = f(); if (memoria.size > 60000) memoria.clear(); memoria.set(k, v); }
  return v;
}
const normalDe = k => guardar(k, () => {
  const u = (hashStr(k + '|a') + 0.5) / 4294967296, v = (hashStr(k + '|b') + 0.5) / 4294967296;
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
});
function acumuladaNormal(x){
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804 * Math.exp(-x * x / 2) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - d : d;
}
const diaAbsoluto = data => Math.round(Date.UTC(data.getFullYear(), data.getMonth(), data.getDate()) / 864e5);
function uniformeDoDia(local, data, canal, a, emGrade){
  const chave = chaveSorteio(local), dia = diaAbsoluto(data), pre = SORTEIO_V + canal;
  return guardar(`U${pre}|${chave}|${dia}|${a.toFixed(6)}`, () => {
    let cantos = null;
    if (emGrade && local.pos_x != null && local.pos_y != null){
      const [x, y] = chave.split(',').map(Number), X = x * 3.5 / CELULA_KM, Y = y * 2.0475 / CELULA_KM;   // % da imagem de 1400×819 → km
      const i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j;
      const w = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v], n = Math.sqrt(w.reduce((s, p) => s + p * p, 0));
      cantos = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].map((c, k) => [`${pre}|${c[0]},${c[1]}|`, w[k] / n * Math.sqrt(1 - PARTE_LOCAL)]);
    }
    const proprio = cantos ? Math.sqrt(PARTE_LOCAL) : 1;
    let soma = 0, norma = 0, p = 1;
    for (let k = 0; k < DIAS_MEMORIA; k++, p *= a){
      let inov = proprio * normalDe(`${pre}|L${chave}|${dia - k}`);
      if (cantos) for (const [c, peso] of cantos) inov += peso * normalDe(c + (dia - k));
      soma += p * inov; norma += p * p;
    }
    // 6 casas: a última casa de log/cos/exp pode variar entre navegadores e não deve decidir o clima
    return Math.max(0, Math.min(0.999999, Math.round(acumuladaNormal(soma / Math.sqrt(norma)) * 1e6) / 1e6));
  });
}
function sortearCondicao(faixa, local, data){
  const P = faixa.condPesos, somaDe = ks => ks.reduce((s, k) => s + (P[k] || 0), 0);
  const molhado = somaDe(PRECIPITACAO), total = molhado + somaDe(SEM_PRECIPITACAO);
  if (!total) return 'parcial';
  const caverna = ZONAS_CAVERNA.has(faixa.zona), c = caverna ? 'sub' : '';   // o tempo de uma caverna não acompanha o da superfície
  const ks = uniformeDoDia(local, data, c + 'molhado', porMistura(faixa, PERSISTENCIA, PERSISTENCIA_PADRAO), !caverna) < molhado / total ? PRECIPITACAO : SEM_PRECIPITACAO;
  const usadas = ks.filter(k => P[k] > 0);
  let r = uniformeDoDia(local, data, c + 'tipo', PERSISTENCIA_TIPO, !caverna) * somaDe(usadas);
  for (const k of usadas){ if (r < P[k]) return k; r -= P[k]; }
  return usadas[usadas.length - 1];
}

/* ── EVENTOS FORÇADOS (weathercast_overrides) ───────────────── */
// Protótipo do mapa de rotas: evento natural de UMA área desenhada (zona ou microclima),
// passado em opts.eventosArea do climaNoPonto. Vale só se nenhum outro evento vale ali.
function eventoDaArea(local, dataStr){
  const l = local && local._eventosArea;
  if (!l || !l.length) return null;
  return l.find(o => o.ativo !== false && o.data_inicio <= dataStr && dataStr <= o.data_fim) || null;
}
// Cavernas: o tempo da superfície não entra. Evento "Nendo inteira" só vale lá se a staff marcou que alcança as
// cavernas (escopo_valor 'cavernas'); evento da própria zona de caverna ou do local vale sempre.
const ZONAS_CAVERNA = new Set(['Subterrânea'].concat(Object.keys(CAVERNA_PERFIL)));
const globalVale = (o, zona) => o.escopo === 'global' && (!ZONAS_CAVERNA.has(zona) || o.escopo_valor === 'cavernas');
function overrideParaLocalData(local, data){
  if (!WEATHER_OVERRIDES.length && !(local && local._eventosArea && local._eventosArea.length)) return null;
  const dataStr = fmtData(data);
  const zona = zonaDoLocal(local);
  const ativos = WEATHER_OVERRIDES.filter(o =>
    o.ativo !== false && o.data_inicio <= dataStr && dataStr <= o.data_fim
  );
  if (!ativos.length) return eventoDaArea(local, dataStr);
  return ativos.find(o => o.escopo === 'local' && o.escopo_valor === local.nome)
      || ativos.find(o => o.escopo === 'zona' && o.escopo_valor === zona)
      || ativos.find(o => globalVale(o, zona))
      || eventoDaArea(local, dataStr)
      || null;
}

/* ── EVENTOS REGIONAIS (Nendo inteira, com efeito diferente por lugar) ─────────
   A definição fica aqui; a staff só liga, muda as datas e desliga, no Weather Cast. Gravado em weathercast_overrides:
   escopo 'local' com escopo_valor '#id' (nenhum local tem esse nome, então versões antigas do site ignoram) e a
   duração da recuperação, em dias, dentro de `nota` ({"recuperacao":14}).
   Não troca o clima de uma vez: soma chances às do próprio lugar, na proporção `peso` × força. A força é 1 de data_inicio a
   data_fim e depois cai um pouco por dia até 0 (recuperação). O sorteio usa os mesmos números de sempre, então cada
   lugar volta sozinho ao clima que teria. `ritmo` = parte da recuperação que o grupo leva (o interior melhora antes).
   Ordem: clima forçado pela staff > grupos com locais próprios > evento natural da área > litoral e interior. Cavernas ficam de fora.
     semVoo: Fly e Flying Táxi não entram nem saem enquanto o evento está com força total
     cond: chances · vento: km/h a mais · umid: % a mais · seco/molhado: temperatura (média do dia) sem e com chuva */
const EVENTOS_REGIONAIS = {
  mar_dourado: {
    nome: 'Mar Dourado', titulo: 'Mudança súbita de clima em Nendo', meses: 3, recuperacao: 14,
    texto: 'Um fenômeno que não é natural tomou conta do clima da região: o tempo vira de calor extremo a tempestades severas.',
    cuidados: ['Hidrate-se', 'Busque abrigo seguro', 'Evite áreas de risco', 'Acompanhe as atualizações'],
    mar: { img: '/weathercast/mar_dourado.webp', grupo: 'koen', x: 50.5, y: 92 },   // pintura da água (imagem do mapa inteiro) e lugar da etiqueta, em %
    grupos: {
      koen: { nome: 'Koen City', locais: ['Koen City', 'Koen City Docks'], nota: 'Mar Dourado', peso: 0.8, ritmo: 1, vento: 20, umid: 10,
        texto: 'O mar ficou dourado. Os Pokémon estão fugindo do oceano, e os ataques na região são frequentes.',
        cond: { chuva: 30, tempestade: 20, vento: 30, nublado: 15, granizo: 5 } },
      extremos: { nome: 'Kraka Town', locais: ['Kraka Town'], nota: 'Climas extremos', peso: 1, ritmo: 1, vento: 10, umid: 0, semVoo: true,
        texto: 'O tempo vira sem aviso: dias de calor acima de 41 °C e dias de tempestade severa, com raios e risco de granizo. Sem acesso por Fly e Flying Táxi.',
        cond: { sol: 55, tempestade: 35, granizo: 10 },
        seco: { nota: 'Calor extremo', tempMin: 36.5, tempMax: 37.5, umid: 18 }, molhado: { nota: 'Tempestade severa', tempMin: 17, tempMax: 21, umid: 92, vento: 30 } },
      yukon: { nome: 'Yukon City', locais: ['Yukon City'], nota: 'Frio extremo', peso: 1, ritmo: 1, vento: 20, umid: 5, semVoo: true,
        texto: 'Frio muito abaixo do normal, com nevascas e ventania. Sem acesso por Fly e Flying Táxi.',
        cond: { neve: 50, vento: 30, nublado: 12, granizo: 8 },
        seco: { nota: 'Frio extremo', tempMin: -18, tempMax: -14, umid: 70 }, molhado: { nota: 'Nevasca', tempMin: -18, tempMax: -14, umid: 88, vento: 10 } },
      litoral: { nome: 'Litoral', nota: 'Mar Dourado', peso: 0.8, ritmo: 0.85, vento: 20, umid: 10,
        texto: 'O mar ficou dourado em toda a costa de Nendo, e os Pokémon estão fugindo do oceano. Chuva constante, ventania forte e tempestades.',
        cond: { chuva: 35, tempestade: 15, vento: 35, nublado: 12, granizo: 3 } },
      interior: { nome: 'Interior', locais: ['Shallow Valley'], geral: true, nota: 'Chuvas e ventania', peso: 0.55, ritmo: 0.6, vento: 12, umid: 6,
        texto: 'Mais chuva e vento que o normal, com dias de trégua.',
        cond: { chuva: 40, garoa: 10, vento: 35, nublado: 10, tempestade: 5 } },
    }
  }
};
const semAcento = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
const diaDeStr = s => { const [y, m, d] = String(s).split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
// linha do banco → { id, def, linha, inicio, fim, recuperacao } (null = não é evento regional)
function lerRegional(o){
  const id = o && o.escopo === 'local' && String(o.escopo_valor || '')[0] === '#' ? o.escopo_valor.slice(1) : '', def = EVENTOS_REGIONAIS[id];
  if (!def) return null;
  let n = null; try { n = JSON.parse(o.nota); } catch(e){}
  const rec = n && n.recuperacao != null ? Number(n.recuperacao) : NaN;
  return { id, def, linha: o, inicio: o.data_inicio, fim: o.data_fim, recuperacao: Number.isFinite(rec) && rec >= 0 ? rec : def.recuperacao };
}
// força do evento (0 a 1) num dia, para um grupo com esse ritmo
function forcaRegional(R, dataStr, ritmo){
  if (!R || R.linha.ativo === false || dataStr < R.inicio) return 0;
  if (dataStr <= R.fim) return 1;
  return Math.max(0, 1 - (diaDeStr(dataStr) - diaDeStr(R.fim)) / (R.recuperacao * (ritmo || 1) + 1));
}
// eventos regionais que ainda têm efeito no dia, com fase 'ativo' ou 'recuperacao'
function eventosRegionais(data, linhas){
  const s = typeof data === 'string' ? data : fmtData(data || brDe());
  return (linhas || WEATHER_OVERRIDES).map(lerRegional).filter(R => forcaRegional(R, s) > 0).map(R => Object.assign(R, { fase: s <= R.fim ? 'ativo' : 'recuperacao', forca: forcaRegional(R, s) }));
}
function regionalNoPonto(local, faixa, dataStr){
  if (!WEATHER_OVERRIDES.length || ZONAS_CAVERNA.has(faixa.zona)) return null;
  const R = eventosRegionais(dataStr)[0]; if (!R) return null;
  const nome = semAcento(local.nome), gs = Object.entries(R.def.grupos);
  const g = gs.find(([, x]) => (x.locais || []).some(n => semAcento(n) === nome));
  const mar = (faixa._mistura || [{ zona: faixa.zona, peso: 1 }]).reduce((s, z) => s + (z.zona === 'Oceânica' ? z.peso : 0), 0);
  const costa = mar >= 0.25 || ((faixa._micro && faixa._micro.micros) || []).some(m => m.tipo === 'litoral');
  const id = g ? g[0] : costa ? 'litoral' : 'interior', def = R.def.grupos[id], forca = forcaRegional(R, dataStr, def.ritmo);
  return forca > 0 ? { R, id, def, forca, proprio: !!g && !def.geral } : null;
}
// faixa do lugar + evento regional (não altera a original)
function aplicarRegional(faixa, g){
  const { def, forca } = g, w = def.peso * forca, tot = o => Object.values(o).reduce((a, b) => a + b, 0) || 1;
  const f = Object.assign({}, faixa, { condPesos: {} }), a = faixa.condPesos, ta = tot(a), tb = tot(def.cond);
  new Set(Object.keys(a).concat(Object.keys(def.cond))).forEach(k => { const v = (a[k] || 0) / ta * 100 * (1 - w) + (def.cond[k] || 0) / tb * 100 * w; if (v > 0) f.condPesos[k] = v; });
  f.vento = faixa.vento + def.vento * forca; f.umid = Math.min(95, faixa.umid + def.umid * forca);
  return f;
}
// evento do dia, na mesma forma dos forçados; a temperatura extrema depende de ter saído chuva ou não, e mexe na faixa f
function eventoRegionalDoDia(g, f, icon){
  const { R, def, forca } = g, seco = !PRECIPITACAO.includes(icon), t = seco ? def.seco : def.molhado, mix = (a, b) => a + (b - a) * forca;
  if (t){ f.tempMin = mix(f.tempMin, t.tempMin); f.tempMax = mix(f.tempMax, t.tempMax); f.umid = mix(f.umid, t.umid); f.vento += (t.vento || 0) * forca; }
  const fim = forca < 1;
  return { regional: R.id, grupo: g.id, forca, escopo: 'regional', condicao: icon, data_inicio: R.inicio, data_fim: R.fim, recuperando: fim,
    nota: fim ? (['koen', 'litoral'].includes(g.id) ? `${R.def.nome} sumindo` : 'Voltando ao normal') : (t && t.nota) || def.nota,
    bloqueia: def.semVoo && !fim ? ['fly', 'taxi'] : null,
    // o calor extremo atrapalha viagens como a onda de calor; chuva, vento e tempestade seguem a tabela normal do PokéNav
    efeito: g.id === 'extremos' && seco && forca > 0.5 ? { terra: 0.8, fly: 0.9, taxi: 1, surf: 1, balsa: 1, trem: 0.9, mergulho: 1 } : undefined };
}

/* ── CHUVA × NEVE ────────────────────────────────────────────────
   Conferência final do clima sorteado, na superfície: neve com 4 °C ou mais vira chuva; chuva, garoa ou
   tempestade com −3 °C ou menos vira neve. Entre os dois, vale o que saiu. Eventos não são trocados. */
const NEVE_MAX = 4, CHUVA_MIN = -3;
function precipitacaoCerta(icon, temp){
  if (icon === 'neve' && temp >= NEVE_MAX) return 'chuva';
  if (['chuva', 'garoa', 'tempestade'].includes(icon) && temp <= CHUVA_MIN) return 'neve';
  return icon;
}

/* ── CLIMA FINAL DO DIA / DA HORA ────────────────────────────── */
function climaDoLocal(local, data, estacaoOverride){
  const estacao = estacaoOverride || estacaoEm(data);
  const pm = pontoNoMapa(local);
  if (pm){
    // os pins norte/sul do banco estão no sistema do mapa antigo; no ponto do mapa valem os convertidos (MAPA.pins)
    const salvo = PINS_CLIMATICOS;
    if (MAPA.pins) PINS_CLIMATICOS = MAPA.pins;
    let r = null;
    try {
      r = climaNoPonto({ x: pm.x, y: pm.y }, data, Object.assign(MAPA.opts(estacao), {
        estacao, camada: pm.camada || 'superficie', altitude: pm.altitude != null && pm.altitude !== '' ? Number(pm.altitude) : null,
        eventosArea: pm.eventosArea || null, nomeLocal: local.nome, perfilSub: pm.perfil_sub || null, ajusteTemp: pm.ajuste_temp
      }));
    } finally { PINS_CLIMATICOS = salvo; }
    if (r){ r.viaMapa = { x: pm.x, y: pm.y, id: pm.id }; return r; }
  }
  const posKey = chaveSorteio(local);
  const seedBase = `${posKey}-${fmtData(data)}`;
  // _faixaFn: usado só pelo protótipo de zonas climáticas desenhadas (climaNoPonto);
  // os locais normais continuam exatamente no cálculo de sempre.
  let faixa = typeof local._faixaFn === 'function' ? local._faixaFn(estacao) : faixaBlendadaComVizinhos(local, estacao);

  let forcado = overrideParaLocalData(local, data);
  const reg = !forcado || forcado.escopo === 'area' ? regionalNoPonto(local, faixa, fmtData(data)) : null;
  const regional = reg && (!forcado || reg.proprio) ? reg : null;
  if (regional){ forcado = null; faixa = aplicarRegional(faixa, regional); }
  let iconEscolhido = (forcado && CONDICOES[forcado.condicao])
    ? forcado.condicao
    : sortearCondicao(faixa, local, data);
  if (regional) forcado = eventoRegionalDoDia(regional, faixa, iconEscolhido);

  // Onda de calor/frio (dT): soma à faixa do PRÓPRIO local, já com microclima, altitude e ajuste. Temperatura digitada pela staff vale como está.
  const dT = (forcado && Number(forcado.dT)) || 0;
  const tMin = (forcado && forcado.temp_min != null) ? Number(forcado.temp_min) : faixa.tempMin + dT;
  const tMax = (forcado && forcado.temp_max != null) ? Number(forcado.temp_max) : faixa.tempMax + dT;

  const hVar = hashStr(seedBase + '-temp');
  const spread = Math.max(1, tMax - tMin);
  const baseTemp = tMin + (hVar % 100)/100 * spread;
  const modDe = k => (CONDICOES[k] || CONDICOES.parcial).tempMod;
  if ((!forcado || regional) && !ZONAS_CAVERNA.has(faixa.zona)) iconEscolhido = precipitacaoCerta(iconEscolhido, Math.round(baseTemp + modDe(iconEscolhido)));
  if (regional) forcado.condicao = iconEscolhido;
  const condicaoDef = CONDICOES[iconEscolhido] || CONDICOES.parcial;
  const condicao = { nome: condicaoDef.nome, icon: iconEscolhido, flavor: condicaoDef.flavor, tempMod: condicaoDef.tempMod };
  let temp = Math.round(baseTemp + condicao.tempMod);

  const semEventoDeTemp = !(forcado && (forcado.temp_min != null || forcado.temp_max != null || dT));
  let limite = null, travouLimite = false;
  if (semEventoDeTemp && !faixa._semTrava){
    limite = limiteDeLatitude(local, faixa.zona);
    if (limite){
      const antesDoLimite = temp;
      temp = Math.max(limite.floor, Math.min(limite.ceiling, temp));
      travouLimite = temp !== antesDoLimite;
    }
  }

  const hUmid = hashStr(seedBase + '-umid');
  const umidade = Math.max(5, Math.min(98, Math.round(faixa.umid + ((hUmid % 21) - 10))));

  const hVento = hashStr(seedBase + '-vento');
  const vento = Math.max(2, Math.round(faixa.vento + ((hVento % 11) - 5)));

  return {
    perfil: { bg: faixa.bg }, zona: faixa.zona, gradiente: faixa.gradiente, estacao, condicao, temp, umidade, vento,
    forcado: forcado ? { escopo: forcado.escopo, nota: forcado.nota || null, regional: forcado.regional || null, grupo: forcado.grupo || null, recuperando: !!forcado.recuperando } : null,
    _debug: { faixa, limite, travouLimite, baseTemp, forcado }
  };
}

// Períodos do dia, os mesmos do rolador (EncontrosCalc.periodoDaHora): amanhecer 5–7h, dia 7–17h, entardecer 17–19h, noite 19–5h
function periodoDaHora(hora){
  const h = ((Number(hora) % 24) + 24) % 24;
  return h < 5 || h >= 19 ? 'noite' : h < 7 ? 'amanhecer' : h < 17 ? 'dia' : 'entardecer';
}
const ehNoite = hora => periodoDaHora(hora) === 'noite';
// Variação do dia, em °C para cima e para baixo da média (o deserto esquenta e esfria mais)
const AMPLITUDE_DIA = { 'Desértica': 8 }, AMPLITUDE_PADRAO = 4;
const HORA_MIN = 5, HORA_MAX = 15;   // mais frio ao amanhecer, mais quente no meio da tarde
// −1 (mais frio) a 1 (mais quente)
function cicloDoDia(hora){
  const h = (Number(hora) - HORA_MIN + 24) % 24, sobe = HORA_MAX - HORA_MIN;
  return h <= sobe ? -Math.cos(Math.PI * h / sobe) : Math.cos(Math.PI * (h - sobe) / (24 - sobe));
}
// Pequena variação sorteada (±1,5 °C) que muda aos poucos: um valor a cada 6 horas, ligado suavemente ao seguinte
function variacaoDaHora(local, data, hora){
  const n = diaAbsoluto(data) * 4 + Math.floor(hora / 6), u = (hora % 6) / 6, s = u * u * (3 - 2 * u);
  const no = k => guardar(`H|${chaveSorteio(local)}|${k}`, () => hashStr(`${chaveSorteio(local)}|hora|${k}`) % 1001 / 1000 * 3 - 1.5);
  return no(n) * (1 - s) + no(n + 1) * s;
}
function climaNaHora(local, data, hora){
  const base = climaDoLocal(local, data);
  // caverna não sente o sol: só ±1 °C no dia, sem variação sorteada
  const caverna = base.subterraneo || ZONAS_CAVERNA.has(base.zona);
  const oscil = cicloDoDia(hora) * (caverna ? 1 : porMistura(base._debug.faixa, AMPLITUDE_DIA, AMPLITUDE_PADRAO));
  // a madrugada ainda é do dia anterior: a média passa de um dia para o outro até o amanhecer, sem salto à meia-noite
  let media = base.temp;
  if (hora < HORA_MIN){   // vale também na caverna: a média dela muda aos poucos, não de uma vez
    const ontem = new Date(data.getFullYear(), data.getMonth(), data.getDate() - 1, 12), s = (hora + 1) / (HORA_MIN + 1);
    media = climaDoLocal(local, ontem).temp * (1 - s) + base.temp * s;
  }
  const temp = Math.round(media + oscil + (caverna ? 0 : variacaoDaHora(local, data, hora)));
  let icon = base.condicao.icon;
  if (icon === 'sol' && ehNoite(hora)) icon = 'lua';   // só o desenho: a condição do dia continua sendo 'sol'
  return { temp, icon, _base: base, _oscil: oscil };
}


/* ── ZONAS CLIMÁTICAS DESENHADAS (PROTÓTIPO — só o /mapa-teste usa) ──
   Em vez de depender do bioma de cada pin e da média com os pins vizinhos,
   o mapa ganha POLÍGONOS de zona climática (ex.: o contorno do deserto). O
   clima de QUALQUER ponto sai da zona onde ele está; perto da borda de outra
   zona, numa FAIXA DE TRANSIÇÃO (em km), os perfis se misturam pela distância:
   na borda exata é meio a meio, e a influência some no fim da faixa. Misturam
   temperatura, umidade, vento E as chances de cada condição (o deserto perto
   da floresta tropical ganha chance de chuva; perto da zona fria, de neve).
   Pins norte/sul, trava de latitude e eventos forçados continuam valendo.
   Nada aqui muda climaDoLocal para os locais normais. */
function distSegmento(p, a, b){
  const dx = b[0]-a[0], dy = b[1]-a[1], l2 = dx*dx + dy*dy;
  const u = l2 ? Math.max(0, Math.min(1, ((p[0]-a[0])*dx + (p[1]-a[1])*dy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + dx*u), p[1] - (a[1] + dy*u));
}
function dentroPoligono(p, poly){
  let d = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++){
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0]-a[0]) * (p[1]-a[1]) / (b[1]-a[1]) + a[0]) d = !d;
  }
  return d;
}
// zonas: [{ id, zona, nome?, ajustes?, pts:[[x%,y%],...] }] · escala: { W, H, kmPorPx } (tamanho da imagem)
//   transicao_km (opcional): até onde ESTA zona influencia as vizinhas; vazio = faixaKm (geral). Como a largura é sempre
//   a da zona que influencia, na borda continua meio a meio e o clima não dá saltos.
//   ajustes (opcional): { primavera:{ tempMin, tempMax, umid }, verao:{...}, ... } — valores finais
//   da zona naquela estação (o que ficar vazio segue o tipo + pins norte/sul).
// Devolve a mistura no ponto: [{ id, zona, nome, ajustes, peso }] (pesos somam 1), ou [] se não há zona
// perto. .sobrepostas = outras zonas que também cobrem o ponto (vale a desenhada por último).
// Zona com faixa própria: a distância é medida até a parte VISÍVEL dela (o contorno menos as zonas desenhadas depois).
// Assim o peso cresce e cai sem degrau mesmo onde há sobreposição. Zona sem faixa própria mantém a conta de sempre.
let VISIVEIS = { chave: [], seg: new Map() };   // só refaz quando algum contorno muda; nada é buscado fora daqui
function segmentosVisiveis(polys, i){
  const ch = []; polys.forEach(z => { ch.push(z.km.length); z.km.forEach(p => ch.push(p[0], p[1])); });
  const v = VISIVEIS; if (v.chave.length !== ch.length || ch.some((x, k) => x !== v.chave[k])) VISIVEIS = { chave: ch, seg: new Map() };
  const pronto = VISIVEIS.seg.get(i); if (pronto) return pronto;
  const A = polys[i].km, acima = polys.slice(i + 1).map(z => z.km), todos = [A].concat(acima), out = [];
  const visivel = p => dentroPoligono(p, A) && !acima.some(q => dentroPoligono(p, q));
  const cruza = (a, b, c, d) => {   // posição (0 a 1) em a-b dos pontos em que c-d toca
    const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], n = r[0] * s[1] - r[1] * s[0], w = [c[0] - a[0], c[1] - a[1]], l2 = r[0] * r[0] + r[1] * r[1];
    if (Math.abs(n) < 1e-9) return [c, d].filter(p => distSegmento(p, a, b) < 1e-6).map(p => ((p[0] - a[0]) * r[0] + (p[1] - a[1]) * r[1]) / l2);
    const t = (w[0] * s[1] - w[1] * s[0]) / n, u = (w[0] * r[1] - w[1] * r[0]) / n;
    return t > 0 && t < 1 && u >= -1e-9 && u <= 1 + 1e-9 ? [t] : [];
  };
  todos.forEach(q => q.forEach((a, k) => {
    const b = q[(k + 1) % q.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!l) return;
    const ts = [0, 1]; todos.forEach(o => o.forEach((c, m) => { const d = o[(m + 1) % o.length];
      if (Math.max(c[0], d[0]) < Math.min(a[0], b[0]) || Math.min(c[0], d[0]) > Math.max(a[0], b[0]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1]) || Math.min(c[1], d[1]) > Math.max(a[1], b[1])) return;
      ts.push(...cruza(a, b, c, d)); }));
    ts.sort((x, y) => x - y);
    const em = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], nx = -(b[1] - a[1]) / l * 1e-3, ny = (b[0] - a[0]) / l * 1e-3;   // 1 m para cada lado
    for (let t = 1; t < ts.length; t++){
      if ((ts[t] - ts[t-1]) * l < 1e-6) continue;
      const m = em((ts[t] + ts[t-1]) / 2);
      if (visivel([m[0] + nx, m[1] + ny]) || visivel([m[0] - nx, m[1] - ny])) out.push([em(ts[t-1]), em(ts[t])]);
    }
  }));
  VISIVEIS.seg.set(i, out); return out;
}
const larguraKm = (v, geral) => v != null && v !== '' && Number(v) > 0 ? Number(v) : geral;   // faixa própria da área ou a geral
function misturaDeZonas(ponto, zonas, escala, faixaKm){
  const { W = 2000, H = 819, kmPorPx = 0.25 } = escala || {};
  const P = [ponto.x / 100 * W * kmPorPx, ponto.y / 100 * H * kmPorPx];
  const B = Math.max(1, Number(faixaKm) || 30);
  const polys = (zonas || []).filter(z => z && perfilZona(z.zona) && (z.pts || []).length >= 3)
    .map(z => ({ id: z.id, zona: z.zona, nome: z.nome || '', ajustes: z.ajustes || null, B: larguraKm(z.transicao_km, B), propria: larguraKm(z.transicao_km, 0) > 0, km: z.pts.map(q => [q[0] / 100 * W * kmPorPx, q[1] / 100 * H * kmPorPx]) }));
  // dentro de mais de uma (sobreposição): vale a desenhada por último
  let casa = -1;
  const dentro = [];
  polys.forEach((z, i) => { if (dentroPoligono(P, z.km)) { casa = i; dentro.push(z); } });
  const pesos = [];
  polys.forEach((z, i) => {
    let w;
    if (i === casa) w = 1;
    else {
      // fora dela: distância até a borda dela · coberta por uma zona desenhada depois (ex.: um
      // oásis dentro do deserto): distância até a borda da zona de cima
      const borda = dentro.includes(z) ? polys[casa].km : z.km;
      let d = Infinity;
      if (z.propria) segmentosVisiveis(polys, i).forEach(s => { d = Math.min(d, distSegmento(P, s[0], s[1])); });
      else for (let k = 0; k < borda.length; k++) d = Math.min(d, distSegmento(P, borda[k], borda[(k + 1) % borda.length]));
      if (d >= z.B) return;
      const s = 1 - d / z.B; w = s * s * (3 - 2 * s); // suave na saída da faixa
    }
    pesos.push({ id: z.id, zona: z.zona, nome: z.nome, ajustes: z.ajustes, w });
  });
  const tot = pesos.reduce((a, b) => a + b.w, 0);
  if (!tot) return [];
  const out = pesos.map(({ w, ...z }) => Object.assign(z, { peso: w / tot })).sort((a, b) => b.peso - a.peso);
  out.sobrepostas = dentro.slice(0, -1).map(z => z.nome || z.zona);
  return out;
}
function faixaPorMistura(ponto, mistura, estacao){
  let tMin = 0, tMax = 0, umid = 0, vento = 0, grad = 0;
  const cond = {};
  let sup = null;
  mistura.forEach(({ zona, peso, ajustes }) => {
    const p = perfilDoLocal({ pos_x: ponto.x, pos_y: ponto.y, zona_climatica: zona }, estacao);
    const aj = ajustes && ajustes[estacao];
    const ok = v => v !== '' && v != null && Number.isFinite(Number(v));
    if (aj && ok(aj.tempMin)) p.tempMin = Number(aj.tempMin);
    if (aj && ok(aj.tempMax)) p.tempMax = Number(aj.tempMax);
    if (aj && ok(aj.umid)) p.umid = Number(aj.umid);
    tMin += p.tempMin * peso; tMax += p.tempMax * peso; umid += p.umid * peso; vento += p.vento * peso; grad += p.gradiente * peso;
    if (!sup) sup = p._superficie;
    const tot = Object.values(p.condPesos).reduce((a, b) => a + b, 0) || 1;
    Object.keys(p.condPesos).forEach(k => { cond[k] = (cond[k] || 0) + p.condPesos[k] / tot * 100 * peso; });
  });
  Object.keys(cond).forEach(k => { cond[k] = Math.round(cond[k] * 10) / 10; if (!cond[k]) delete cond[k]; });
  // zona dominante com temperatura própria nesta estação: a trava de latitude não corta
  const ajDom = mistura[0].ajustes && mistura[0].ajustes[estacao];
  const semTrava = !!(ajDom && ['tempMin', 'tempMax'].some(k => ajDom[k] !== '' && ajDom[k] != null));
  const dom = mistura[0].zona, base = perfilZona(dom).estacoes[estacao] || perfilZona(dom).estacoes.primavera;
  return {
    zona: dom, bg: perfilZona(dom).bg, condPesos: cond, gradiente: grad,
    tempMin: tMin, tempMax: tMax, umid, vento,
    _base: { tempMin: base.tempMin, tempMax: base.tempMax }, _superficie: sup, _vizinhos: [], _mistura: mistura, _semTrava: semTrava
  };
}
/* ── MICROCLIMAS, ALTITUDE E CAMADA (protótipo) ─────────────────
   MICROCLIMA: área pintada por cima das zonas que não troca o clima, só o
   MODIFICA (ajustes relativos): o mesmo "Pântano" serve dentro de uma zona
   Tropical ou Temperada. Entra suave a partir da borda (faixa de entrada em km).
   ALTITUDE: −6,5 °C a cada 1.000 m (gradiente real), mais vento, e chuva vira
   neve quando a máxima fica perto de zero. Vem do microclima "Montanha"
   (máxima no miolo, diminuindo até a borda) ou da altitude do próprio local.
   CAMADA: um ponto SUBTERRÂNEO usa o clima de caverna, seja qual for a zona
   em cima (a caverna sob o pico não divide o clima do pico).               */
const MICROCLIMAS = {
  pantano:       { label:'Pântano',                   dTemp: 0,   dUmid: 20, amp: 0.8,  cond:{ neblina:15, chuva:10, nublado:5, sol:-15, vento:-5 } },
  floresta_fria: { label:'Floresta fria / coníferas', dTemp:-3,   dUmid: 8,  amp: 0.9,  cond:{ neblina:10, nublado:5, sol:-10 } },
  floresta:      { label:'Floresta densa',            dTemp:-1.5, dUmid: 10, amp: 0.85, cond:{ neblina:5, chuva:5, sol:-10 } },
  lago:          { label:'Lago / margem',             dTemp: 0,   dUmid: 12, amp: 0.85, cond:{ neblina:10, sol:-5 } },
  cidade:        { label:'Cidade',                    dTemp: 1.5, dUmid:-3,  amp: 1,    cond:{} },
  montanha:      { label:'Montanha (altitude)',       dTemp: 0,   dUmid: 0,  amp: 1,    cond:{ vento:10, neblina:5, granizo:3 }, altitude: 1500 },
  // extras (efeitos descritos pela climatologia de microclimas)
  litoral:       { label:'Litoral / brisa marítima',  dTemp: 0,   dUmid: 8,  amp: 0.7,  cond:{ vento:10, neblina:5, garoa:5 } },
  manguezal:     { label:'Manguezal',                 dTemp: 0.5, dUmid: 18, amp: 0.8,  cond:{ neblina:10, chuva:5, sol:-10 } },
  oasis:         { label:'Oásis',                     dTemp:-3,   dUmid: 25, amp: 0.8,  cond:{ sol:-5, vento:-10 } },
  geotermal:     { label:'Fontes termais / geotermal', dTemp: 6,  dUmid: 15, amp: 0.7,  cond:{ neblina:20, neve:-20 } },
  vale:          { label:'Vale / baixada (inversão térmica)', dTemp:-1, dUmid: 8, amp: 1.2, cond:{ neblina:20, vento:-10 } },
  canion:        { label:'Cânion / garganta',         dTemp: 2,   dUmid:-8,  amp: 1.15, cond:{ vento:15, sol:5 } },
  geleira:       { label:'Geleira',                   dTemp:-6,   dUmid:-5,  amp: 0.8,  cond:{ vento:15, neve:15, neblina:5 } },
  campo:         { label:'Campo aberto / pradaria',   dTemp: 0.5, dUmid:-5,  amp: 1.1,  cond:{ vento:15, sol:5 } },
  recife:        { label:'Recife / mar raso',         dTemp: 1,   dUmid: 6,  amp: 0.6,  cond:{ sol:5 } },
  neblina_costa: { label:'Costa de neblina (deserto costeiro)', dTemp:-4, dUmid: 20, amp: 0.7, cond:{ neblina:30, sol:-15 } },
  tundra:        { label:'Tundra',                    dTemp:-4,   dUmid:-8,  amp: 1.1,  cond:{ vento:15, neve:10, sol:-5 } },
};
const GRADIENTE_ALTITUDE = 6.5 / 1000; // °C por metro
// micro: [{ tipo, alt?, transicao_km?, pts }] (transicao_km = entrada própria; vazio = entradaKm) · devolve [{ tipo, nome, alt, peso }] com peso 0..1 (entrada suave)
function microNoPonto(ponto, micro, escala, entradaKm){
  const { W = 2000, H = 819, kmPorPx = 0.25 } = escala || {};
  const P = [ponto.x / 100 * W * kmPorPx, ponto.y / 100 * H * kmPorPx];
  const F = Math.max(0.1, Number(entradaKm) || 8);
  const out = [];
  (micro || []).forEach(m => {
    if (!m || !MICROCLIMAS[m.tipo] || (m.pts || []).length < 3) return;
    const km = m.pts.map(q => [q[0] / 100 * W * kmPorPx, q[1] / 100 * H * kmPorPx]);
    if (!dentroPoligono(P, km)) return;
    let d = Infinity;
    for (let k = 0; k < km.length; k++) d = Math.min(d, distSegmento(P, km[k], km[(k + 1) % km.length]));
    const u = Math.min(1, d / larguraKm(m.transicao_km, F)), w = u * u * (3 - 2 * u);
    if (w > 0.001) out.push({ id: m.id, tipo: m.tipo, nome: m.nome || '', alt: m.alt, peso: w });
  });
  return out;
}
// Aplica microclimas e altitude sobre uma faixa já calculada (não altera a original).
function aplicarMicro(faixa, micros, altitudeLocal){
  const f = Object.assign({}, faixa, { condPesos: Object.assign({}, faixa.condPesos) });
  let dT = 0, dU = 0, amp = 1, alt = 0;
  (micros || []).forEach(m => {
    const def = MICROCLIMAS[m.tipo], w = m.peso;
    dT += def.dTemp * w; dU += def.dUmid * w; amp *= 1 - (1 - def.amp) * w;
    Object.keys(def.cond).forEach(k => { f.condPesos[k] = (f.condPesos[k] || 0) + def.cond[k] * w; });
    if (m.tipo === 'montanha') alt = Math.max(alt, (Number(m.alt) || def.altitude) * w);
  });
  if (altitudeLocal != null && altitudeLocal !== '' && Number.isFinite(Number(altitudeLocal))) alt = Number(altitudeLocal); // a do local manda
  const dAlt = -alt * GRADIENTE_ALTITUDE;
  const meio = (f.tempMin + f.tempMax) / 2 + dT + dAlt, meia = (f.tempMax - f.tempMin) / 2 * amp;
  f.tempMin = meio - meia; f.tempMax = meio + meia;
  f.umid = Math.max(5, Math.min(98, f.umid + dU));
  if (alt > 0) { f.vento = f.vento + alt / 150; f.condPesos.vento = (f.condPesos.vento || 0) + Math.min(20, alt / 150); }
  // com frio de altitude/microclima, a precipitação vira neve (e o contrário no calor)
  const c = f.condPesos;
  if (f.tempMax <= 3) { c.neve = (c.neve || 0) + (c.chuva || 0) + (c.tempestade || 0) * 0.5; c.tempestade = (c.tempestade || 0) * 0.5; c.chuva = 0; }
  else if (f.tempMin > 2 && c.neve) { c.chuva = (c.chuva || 0) + c.neve; c.neve = 0; }
  Object.keys(c).forEach(k => { c[k] = Math.max(0, Math.round(c[k] * 10) / 10); if (!c[k]) delete c[k]; });
  f._micro = { micros: micros || [], altitude: alt, dAlt, dTemp: dT, dUmid: dU };
  return f;
}
// Clima de um ponto qualquer do mapa (x,y em %).
// opts: { zonas, escala, faixaKm, estacao, micro, microEntradaKm, altitude, camada:'superficie'|'subterraneo', eventosArea,
//         trava:'zona'|'fora'|'nunca', nomeLocal }
// nomeLocal (opcional): nome do local onde o ponto fica, para valerem os eventos forçados de escopo 'local'.
// Sem zona por perto (e na superfície) → null.
function climaNoPonto(ponto, data, opts){
  opts = opts || {};
  if (opts.camada === 'subterraneo'){
    const zs = zonaCaverna(opts.perfilSub);
    const mistura = [{ zona: zs, nome: zs === 'Subterrânea' ? 'Subterrâneo' : zs, peso: 1 }];
    const local = { nome: opts.nomeLocal || 'ponto-sub', pos_x: ponto.x, pos_y: ponto.y, zona_climatica: zs, _faixaFn: est => comAjusteTemp(faixaPorMistura(ponto, mistura, est), opts.ajusteTemp) };
    const dia = climaDoLocal(local, data, opts.estacao);
    return Object.assign(dia, { mistura, faixa: dia._debug.faixa, micro: [], subterraneo: true, _local: local });
  }
  const mistura = misturaDeZonas(ponto, opts.zonas, opts.escala, opts.faixaKm);
  if (!mistura.length) return null;
  const micro = microNoPonto(ponto, opts.micro, opts.escala, opts.microEntradaKm);
  const comMicro = micro.length || (opts.altitude != null && opts.altitude !== '');
  const local = {
    nome: opts.nomeLocal || 'ponto', pos_x: ponto.x, pos_y: ponto.y, zona_climatica: mistura[0].zona, _eventosArea: opts.eventosArea || null,
    _faixaFn: est => {
      let f = faixaPorMistura(ponto, mistura, est);
      if (comMicro) f = aplicarMicro(f, micro, opts.altitude);
      // trava de latitude com zonas: 'zona' (padrão) = só a faixa própria da zona a dispensa;
      // 'fora' / 'nunca' = dentro de zona desenhada ela não vale
      if (opts.trava === 'fora' || opts.trava === 'nunca') f = Object.assign({}, f, { _semTrava: true });
      return comAjusteTemp(f, opts.ajusteTemp);
    }
  };
  const dia = climaDoLocal(local, data, opts.estacao);
  return Object.assign(dia, { mistura, micro, faixa: dia._debug.faixa, _local: local });
}
// Faixa (sem sorteio) de um ponto numa estação — usada pela camada de temperatura.
function faixaNoPonto(ponto, estacao, opts){
  opts = opts || {};
  const mistura = misturaDeZonas(ponto, opts.zonas, opts.escala, opts.faixaKm);
  if (!mistura.length) return null;
  const f = faixaPorMistura(ponto, mistura, estacao);
  const micro = microNoPonto(ponto, opts.micro, opts.escala, opts.microEntradaKm);
  return micro.length ? aplicarMicro(f, micro, null) : f;
}

/* ── EXPLICAÇÃO (pro ADM — aba "por que essa temperatura") ──── */
// Monta um relato passo a passo de como a temperatura final de um local
// foi composta, pra exibir na aba de diagnóstico do adm.
function explicarLocal(local, data, hora){
  const dia = climaDoLocal(local, data);
  const { faixa, limite, travouLimite, baseTemp, forcado } = dia._debug;
  const passos = [];

  if (dia.viaMapa){
    const mix = (faixa._mistura || dia.mistura || []).map(z => `${z.nome ? z.nome + ' (' + z.zona + ')' : z.zona} ${(z.peso*100).toFixed(0)}%`).join(' + ');
    passos.push({ etapa: 'Mapa (zonas desenhadas)', detalhe: dia.subterraneo ? 'Local na camada subterrânea do mapa: clima de caverna.' : `Ponto do local no mapa → ${mix || faixa.zona}.` });
    const mi = faixa._micro;
    if (mi && (mi.micros.length || mi.altitude)){
      const ml = mi.micros.map(m => `${(MICROCLIMAS[m.tipo]||{}).label || m.tipo} ${(m.peso*100).toFixed(0)}%`).join('; ');
      passos.push({ etapa: 'Microclimas e altitude', detalhe: `${ml || 'nenhum microclima'}${mi.altitude ? ` · altitude ${Math.round(mi.altitude)} m (${mi.dAlt.toFixed(1)}°C)` : ''} → ${mi.dTemp>=0?'+':''}${mi.dTemp.toFixed(1)}°C, umidade ${mi.dUmid>=0?'+':''}${mi.dUmid.toFixed(0)}.` });
    }
  }
  passos.push({
    etapa: 'Zona × estação',
    detalhe: `Zona "${faixa.zona}" na estação "${dia.estacao}" → faixa base ${faixa._base.tempMin.toFixed(1)}°C a ${faixa._base.tempMax.toFixed(1)}°C.`
  });

  if (faixa._superficie && faixa._superficie.pins && faixa._superficie.pins.t != null){
    const { t, dNorte, dSul } = faixa._superficie.pins;
    const pctSul = (t*100).toFixed(0), pctNorte = (100-t*100).toFixed(0);
    passos.push({
      etapa: 'Pins Norte/Sul',
      detalhe: `${pctNorte}% pin_norte / ${pctSul}% pin_sul (dist. ${dNorte.toFixed(1)} / ${dSul.toFixed(1)}) → ajuste ${faixa.gradiente>=0?'+':''}${faixa.gradiente.toFixed(1)}°C${faixa._superficie.travado ? ' (travado no teto de ±'+TETO_AJUSTE_SUPERFICIE+'°C)' : ''}.`
    });
  } else {
    passos.push({ etapa: 'Pins Norte/Sul', detalhe: 'Local sem posição cadastrada, ou pins ainda não configurados.' });
  }

  if (faixa._vizinhos && faixa._vizinhos.length){
    const lista = faixa._vizinhos.map(v => `${v.nome} (peso ${(v.peso*100).toFixed(0)}%)`).join('; ');
    passos.push({ etapa: 'Mistura com vizinhos', detalhe: `Faixa ajustada pela proximidade de: ${lista}.` });
  } else {
    passos.push({ etapa: 'Mistura com vizinhos', detalhe: 'Nenhum vizinho próximo o bastante pra influenciar.' });
  }

  passos.push({
    etapa: 'Sorteio do dia',
    detalhe: `Dentro da faixa ${faixa.tempMin.toFixed(1)}–${faixa.tempMax.toFixed(1)}°C, sorteio determinístico (data+posição) deu ${baseTemp.toFixed(1)}°C, + condição "${dia.condicao.nome}" (${dia.condicao.tempMod>=0?'+':''}${dia.condicao.tempMod}°C).`
  });

  if (forcado){
    passos.push({ etapa: 'Evento forçado (ADM)', detalhe: `Escopo "${forcado.escopo}"${forcado.nota ? ': ' + forcado.nota : ''}.` });
  }

  if (limite){
    passos.push({
      etapa: 'Trava de latitude',
      detalhe: travouLimite
        ? `Resultado ultrapassava a faixa permitida pra essa latitude (${limite.floor}°C a ${limite.ceiling}°C) e foi travado.`
        : `Dentro da faixa permitida pra essa latitude (${limite.floor}°C a ${limite.ceiling}°C) — não precisou travar.`
    });
  }

  let tempFinal = dia.temp;
  if (hora != null){
    const hc = climaNaHora(local, data, hora);
    tempFinal = hc.temp;
    passos.push({ etapa: 'Variação por hora', detalhe: `Às ${hora}h, oscilação de ciclo diário aplicada sobre os ${dia.temp}°C do dia → ${hc.temp}°C.` });
  }

  return { local: local.nome, temperaturaFinal: tempFinal, passos, clima: dia };
}

// Explicação de um PONTO do mapa (ou local com camada/altitude em opts, as mesmas de climaNoPonto), em dados,
// com o id de cada área desenhada que entra na conta. null = sem clima do mapa ali.
function explicarPonto(ponto, data, opts, hora){
  opts = opts || {};
  const dia = climaNoPonto(ponto, data, opts);
  if (!dia) return null;
  const est = dia.estacao, f = dia.faixa, mi = f._micro, dbg = dia._debug, ev = dbg.forcado;
  const { W = 2000, H = 819, kmPorPx = 0.25 } = opts.escala || {}, k = q => [q[0] / 100 * W * kmPorPx, q[1] / 100 * H * kmPorPx], P = k([ponto.x, ponto.y]);
  const zonas = dia.mistura.map(m => {
    const z = (opts.zonas || []).find(q => q.id === m.id), km = z ? z.pts.map(k) : null, fx = faixaPorMistura(ponto, [Object.assign({}, m, { peso: 1 })], est), aj = m.ajustes && m.ajustes[est];
    return { id: m.id || null, zona: m.zona, nome: m.nome === m.zona ? '' : m.nome, peso: m.peso, tempMin: fx.tempMin, tempMax: fx.tempMax, umid: fx.umid,
      proprio: !!(aj && ['tempMin', 'tempMax', 'umid'].some(c => aj[c] !== '' && aj[c] != null)), dentro: !!km && dentroPoligono(P, km),
      dist: km ? Math.min(...km.map((a, i) => distSegmento(P, a, km[(i + 1) % km.length]))) : null };
  });
  const tot = Object.values(f.condPesos).reduce((a, b) => a + b, 0) || 1, base = faixaPorMistura(ponto, dia.mistura, est), doLocal = opts.altitude != null && opts.altitude !== '';
  return {
    dia, estacao: est, subterraneo: !!dia.subterraneo, zonas, cobertas: dia.mistura.sobrepostas || [],
    base: { tempMin: base.tempMin, tempMax: base.tempMax, umid: base.umid },
    micros: dia.micro.map(m => { const d = MICROCLIMAS[m.tipo]; return { id: m.id, tipo: m.tipo, nome: m.nome, peso: m.peso, dTemp: d.dTemp * m.peso, dUmid: d.dUmid * m.peso, alt: m.tipo === 'montanha' ? (Number(m.alt) || d.altitude) * m.peso : 0 }; }),
    altitude: mi ? mi.altitude : 0, dAlt: mi ? mi.dAlt : 0, altitudeDoLocal: !dia.subterraneo && doLocal, ajusteTemp: Number(opts.ajusteTemp) || 0,
    faixa: { tempMin: f.tempMin, tempMax: f.tempMax, umid: f.umid },
    chances: Object.keys(f.condPesos).map(c => ({ k: c, pct: f.condPesos[c] / tot * 100 })).filter(c => c.pct >= 0.5).sort((a, b) => b.pct - a.pct),
    evento: ev || null, sorteada: dbg.baseTemp, trava: dbg.travouLimite ? dbg.limite : null,
    hora: climaNaHora(dia._local, data, hora == null ? 12 : hora)
  };
}

/* ── EXPORT ──────────────────────────────────────────────────── */
/* ── EVENTOS DO CÉU (acontecem sozinhos, só pela data; iguais para Nendo inteira) ──────────
   Lua nova / Lua cheia: ciclo sinódico de 29,53 dias (lua nova de 06/01/2000 18:14 UTC).
   Eclipse (bem raro): numa lua nova (solar) ou cheia (lunar), sorteio fixo por lunação: ~1 por ano.
   Chuva de meteoros (pouco comum): cada chuva anual tem ~35% de chance de ser forte no ano (~2 a 3 por ano), 2 noites.
   Onde dá para VER depende do local: visibilidadeCeu() (clima do dia, caverna, altitude, cidade, floresta, luar).
   Usado pelo rolador (eventos automáticos da raridade por condição) e pela página do Weather Cast. */
const CICLO_LUA = 29.530588853, REF_LUA = Date.UTC(2000, 0, 6, 18, 14);
const CHANCE_ECLIPSE = 4, CHANCE_METEOROS = 35;   // em %, por lua nova/cheia e por chuva/ano
const CHUVAS_METEOROS = [
  ['01-03', 'Quadrântidas'], ['04-21', 'Líridas'], ['05-05', 'Eta Aquáridas'], ['08-12', 'Perseidas'],
  ['10-21', 'Oriônidas'], ['11-17', 'Leônidas'], ['12-13', 'Gemínidas'],
];
const fnvCeu = hashStr;
function luaDoDia(data){
  const t = (data.getTime() - REF_LUA) / 86400000;
  const dias = ((t % CICLO_LUA) + CICLO_LUA) % CICLO_LUA;
  const lunacao = Math.floor(t / CICLO_LUA + 0.5);   // muda na lua cheia, então a nova e a cheia seguintes têm o mesmo número
  if (dias < 1 || dias > CICLO_LUA - 1) return { id:'lua_nova', dias, lunacao: Math.round(t / CICLO_LUA) };
  if (Math.abs(dias - CICLO_LUA / 2) < 1) return { id:'lua_cheia', dias, lunacao };
  return { id:null, dias, lunacao };
}
const mdDe = d => String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
function eventosDoCeu(data){
  data = data || new Date();
  const out = [], lua = luaDoDia(data);
  if (lua.id === 'lua_nova') out.push({ id:'lua_nova', nome:'Lua nova', ico:'🌑' });
  if (lua.id === 'lua_cheia') out.push({ id:'lua_cheia', nome:'Lua cheia', ico:'🌕' });
  // eclipse só no dia mais perto da lua exata (meio dia de cada lado)
  const pertoExato = lua.id === 'lua_nova' ? (lua.dias < 0.5 || lua.dias > CICLO_LUA - 0.5) : lua.id === 'lua_cheia' ? Math.abs(lua.dias - CICLO_LUA / 2) < 0.5 : false;
  if (pertoExato && fnvCeu('eclipse|' + lua.id + '|' + lua.lunacao) % 100 < CHANCE_ECLIPSE) {
    const solar = lua.id === 'lua_nova';
    out.push({ id:'eclipse', tipo: solar ? 'solar' : 'lunar', nome: solar ? 'Eclipse solar' : 'Eclipse lunar', ico: solar ? '🌘' : '🌒', icone: solar ? 'eclipse_solar' : 'eclipse_lunar',
      quando: solar ? 'de dia' : 'à noite' });
  }
  const md = mdDe(data), ontem = new Date(data.getTime() - 86400000), mdOntem = mdDe(ontem);
  const ch = CHUVAS_METEOROS.find(c => (c[0] === md && fnvCeu('meteoros|' + c[1] + '|' + data.getFullYear()) % 100 < CHANCE_METEOROS) ||
                                      (c[0] === mdOntem && fnvCeu('meteoros|' + c[1] + '|' + ontem.getFullYear()) % 100 < CHANCE_METEOROS));
  if (ch) out.push({ id:'chuva_meteoros', nome:'Chuva de meteoros (' + ch[1] + ')', ico:'☄️', icone:'meteoros', quando:'à noite' });
  return out;
}
// Próximos eclipses e chuvas de meteoros a partir de hoje (luas ficam de fora; dias seguidos contam uma vez)
function proximosEventosDoCeu(dias, desde){
  const out = [], base = desde || new Date();
  let antes = new Set();
  for (let i = 0; i <= (dias || 60); i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, 12), agora = new Set();
    eventosDoCeu(d).forEach(e => {
      if (e.id === 'lua_nova' || e.id === 'lua_cheia') return;
      agora.add(e.nome);
      if (!antes.has(e.nome)) out.push(Object.assign({ data: d, dias: 1 }, e));
      else { const u = out.filter(x => x.nome === e.nome).pop(); if (u) u.dias++; }
    });
    antes = agora;
  }
  return out;
}
/* Visibilidade de um evento do céu num local.
   ctx: { condicao (ícone do clima do dia), subterraneo, altitude (m), micro: [tipos], cidade (bool), data }
   Devolve { nivel 0..3, rotulo, motivos:[texto] }  (3 Ótima · 2 Boa · 1 Parcial · 0 Não dá para ver) */
const VIS_ROTULO = ['Não dá para ver', 'Parcial', 'Boa', 'Ótima'];
function visibilidadeCeu(ev, ctx){
  ctx = ctx || {};
  const id = typeof ev === 'string' ? ev : ev.id, mot = [];
  const fim = n => ({ nivel: n, rotulo: VIS_ROTULO[n], motivos: mot });
  if (ctx.subterraneo) { mot.push('Debaixo da terra o céu não aparece'); return fim(0); }
  const alt = ctx.altitude != null && ctx.altitude !== '' ? Number(ctx.altitude) : null;
  const alto = alt != null && alt >= 1500;
  const micro = (ctx.micro || []).map(m => typeof m === 'string' ? m : m.tipo);
  let n = 3;
  const c = ctx.condicao || 'sol';
  if (['chuva', 'tempestade', 'neve', 'granizo'].includes(c)) {
    if (alt != null && alt >= 3000) { n = 1; mot.push('Acima da tempestade, mas com nuvens em volta'); }
    else { n = 0; mot.push('Céu fechado pela ' + ({ chuva:'chuva', tempestade:'tempestade', neve:'neve', granizo:'chuva de granizo' })[c]); }
  } else if (c === 'areia') { n = 0; mot.push('Tempestade de areia tapa o céu'); }
  else if (c === 'cinzas') { n = 0; mot.push('Cinzas no ar tapam o céu'); }
  else if (['nublado', 'neblina', 'garoa', 'escuro'].includes(c)) {
    if (alto) { n = 2; mot.push('Acima das nuvens baixas pela altitude'); }
    else { n = 1; mot.push(c === 'neblina' ? 'Neblina atrapalha' : 'Nuvens cobrem boa parte do céu'); }
  } else if (c === 'parcial') { n = 2; mot.push('Algumas nuvens no caminho'); }
  else mot.push('Céu limpo');
  if (n > 0) {
    if (alto && !mot.some(m => /altitude/.test(m))) { if (n < 3) n++; mot.push('Altitude ajuda (ar mais limpo)'); }
    const noturno = id === 'chuva_meteoros' || (ev && ev.tipo === 'lunar');
    if (noturno && (ctx.cidade || micro.includes('cidade'))) { n--; mot.push('Luzes da cidade apagam o céu noturno'); }
    if (id === 'chuva_meteoros' && (micro.includes('floresta') || micro.includes('taiga') || micro.includes('pantano'))) { n--; mot.push('Copas das árvores tapam parte do céu'); }
    if (id === 'chuva_meteoros' && ctx.data) {
      const l = luaDoDia(ctx.data);
      if (Math.abs(l.dias - CICLO_LUA / 2) < 3) { n--; mot.push('Luar forte esconde os meteoros mais fracos'); }
    }
    if (n > 0 && n < 3 && (micro.includes('montanha') || micro.includes('tundra') || micro.includes('campo'))) { n++; mot.push('Horizonte aberto ajuda'); }
  }
  return fim(Math.max(0, Math.min(3, n)));
}

global.WeathercastCalc = {
  configurar,
  eventosDoCeu, proximosEventosDoCeu, luaDoDia, visibilidadeCeu, CHUVAS_METEOROS,
  hashStr, chaveSorteio, fmtData, zonaDoLocal, estacaoPorMesFallback,
  climaDoLocal, climaNaHora, explicarLocal, explicarPonto,
  EVENTOS_REGIONAIS, lerRegional, forcaRegional, eventosRegionais,
  overrideParaLocalData, globalVale, precipitacaoCerta,
  periodoDaHora, ehNoite, PERSISTENCIA,
  brDe, estacaoEm, estacaoDoMes, fimDoMes, manualPara, lerConfigEstacao,
  get estacaoManual(){ return ESTACAO_MANUAL; },
  ZONA_PERFIL_EXTRA, CAVERNA_PERFIL, perfilZona, sensacaoTermica,
  misturaDeZonas, faixaPorMistura, climaNoPonto, faixaNoPonto, microNoPonto, aplicarMicro, MICROCLIMAS,
  BIOMA_TO_ZONA, CONDICOES, ZONA_PERFIL, LIMITE_LATITUDE, RAIO_INFLUENCIA_VIZINHOS,
  get LOCAIS(){ return LOCAIS; },
  get MAPA(){ return MAPA; }
};

})(typeof window !== 'undefined' ? window : globalThis);
