
// Cálculo do índice de qualidade do ar usado no mapa de calor.
// Base: seção 5.4 da Proposta Final (Grupo 6), estendida para usar também o MQ-135
// e o DHT22 (temperatura e umidade):
//   1) normaliza a concentração de cada poluente/gás para um índice de 0 a 100
//      (interpolação linear dentro da faixa da concentração);
//   2) média ponderada dos índices (pesos da proposta);
//   3) ajuste ambiental: temperatura e umidade fora da faixa de conforto somam pontos;
//   4) regra de proteção: se um poluente regulado chegar a 80 (Péssima),
//      a classificação final não pode ser melhor que Muito Ruim.
//
// Não é um índice oficial; pesos, faixas do MQ-135 e ajuste são critérios do protótipo.
 
const { LIMITES_SENSOR } = require('../config');
 
// Cinco categorias, cada uma ocupa 20 pontos do índice (0-20, 20-40, ..., 80-100).
// O limite inferior é exclusivo, exceto na primeira ("Boa" inclui o 0).
const LEGENDA = [
  { categoria: 'Boa', min: 0, max: 20, cor: '#00E400' },
  { categoria: 'Moderada', min: 20, max: 40, cor: '#FFFF00' },
  { categoria: 'Ruim', min: 40, max: 60, cor: '#FF7E00' },
  { categoria: 'Muito Ruim', min: 60, max: 80, cor: '#FF0000' },
  { categoria: 'Péssima', min: 80, max: 100, cor: '#8F3F97' },
];
 
const PONTOS_POR_FAIXA = 20;
const INDICE_PESSIMA = 80;
// Menor valor (com 1 casa decimal) que ainda cai em "Muito Ruim" (> 60)
const PISO_MUITO_RUIM = 60.1;
 
// Sensores que entram na média ponderada.
//   chave:   mesmo nome da coluna/sensor em medias
//   limites: fim das faixas Boa, Moderada, Ruim e Muito Ruim; acima é a faixa Péssima
//   teto:    valor em que a faixa Péssima chega a 100 (fim da escala do sensor)
//   peso:    peso na média (proposta: 30% MP2.5, 20% MP10 e 10% para cada gás)
//   regulado: false = indicativo, não ativa a regra de proteção
// PM2.5 e PM10 em µg/m³ (tabela da seção 5.3).
// MQ-135: faixas ASSUMIDAS para valor em ppm (equivalente de CO2); ajuste se o ESP
// enviar outra unidade (ex.: valor bruto do ADC). Entra com o peso de um gás (10%).
// Para incluir O3, NO2, SO2 ou CO: criar o sensor/coluna, colocar o nome em SENSORES
// (config.js) e adicionar a linha aqui com os limites da tabela da seção 5.3.
const POLUENTES = [
  { chave: 'pm25', limites: [15, 50, 75, 125], teto: LIMITES_SENSOR.pm25[1], peso: 0.3, regulado: true },
  { chave: 'pm10', limites: [45, 100, 150, 250], teto: LIMITES_SENSOR.pm10[1], peso: 0.2, regulado: true },
  { chave: 'mq135', limites: [900, 1500, 2300, 3200], teto: LIMITES_SENSOR.mq135[1], peso: 0.1, regulado: false },
];
 
// Ajuste ambiental (DHT22): faixa de conforto [idealMin, idealMax] e extremos [min, max]
// em que a penalidade chega ao máximo. Dentro do conforto não soma nada.
const PONTOS_AJUSTE_POR_VARIAVEL = 5;
const AJUSTE_AMBIENTAL = [
  { chave: 'temperatura', ideal: [18, 28], extremos: [0, 40] }, // °C
  { chave: 'humidade', ideal: [40, 70], extremos: [10, 95] }, // %
];
 
const ehNumero = (v) => typeof v === 'number' && Number.isFinite(v);
 
// I = Imin + (C - Cmin) / (Cmax - Cmin) * (Imax - Imin)
function indiceDoPoluente(concentracao, poluente) {
  const { limites, teto } = poluente;
  const bordas = [0, ...limites, teto];
  const c = Math.max(0, concentracao);
 
  let faixa = limites.findIndex((limite) => c <= limite);
  if (faixa === -1) faixa = limites.length; // faixa Péssima
 
  const cmin = bordas[faixa];
  const cmax = bordas[faixa + 1];
  const imin = faixa * PONTOS_POR_FAIXA;
  const imax = imin + PONTOS_POR_FAIXA;
  const cLimitada = Math.min(c, cmax); // acima do teto do sensor o índice fica em 100
 
  return imin + ((cLimitada - cmin) / (cmax - cmin)) * (imax - imin);
}
 
// Pontos somados ao índice por temperatura/umidade fora da faixa de conforto.
function ajusteAmbiental(medias) {
  let pontos = 0;
  AJUSTE_AMBIENTAL.forEach(({ chave, ideal, extremos }) => {
    const valor = medias[chave];
    if (ehNumero(valor)) {
      let fracao = 0;
      if (valor < ideal[0]) fracao = (ideal[0] - valor) / (ideal[0] - extremos[0]);
      else if (valor > ideal[1]) fracao = (valor - ideal[1]) / (extremos[1] - ideal[1]);
      pontos += Math.min(1, fracao) * PONTOS_AJUSTE_POR_VARIAVEL;
    }
  });
  return pontos;
}
 
// medias: { temperatura, humidade, pm25, pm10, mq135 }  (valores podem ser null)
// Retorna o índice final de 0 a 100 (1 casa decimal) ou null se não houver nenhum
// poluente/gás medido. Se faltar algum sensor, os pesos dos que existem são
// reescalados para somar 100%. Temperatura e umidade sozinhas não geram índice.
function calcularIndice(medias) {
  let somaPonderada = 0;
  let somaPesos = 0;
  let maiorIndiceRegulado = 0;
 
  POLUENTES.forEach((poluente) => {
    const concentracao = medias[poluente.chave];
    if (ehNumero(concentracao)) {
      const indice = indiceDoPoluente(concentracao, poluente);
      somaPonderada += poluente.peso * indice;
      somaPesos += poluente.peso;
      if (poluente.regulado) maiorIndiceRegulado = Math.max(maiorIndiceRegulado, indice);
    }
  });
 
  let resultado = null;
  if (somaPesos > 0) {
    resultado = Math.min(100, somaPonderada / somaPesos + ajusteAmbiental(medias));
    // Regra de proteção: um poluente em Péssima não pode ser mascarado pela média
    if (maiorIndiceRegulado >= INDICE_PESSIMA && resultado < PISO_MUITO_RUIM) {
      resultado = PISO_MUITO_RUIM;
    }
    resultado = Math.round(resultado * 10) / 10;
  }
  return resultado;
}
 
function categoriaDoIndice(indice) {
  return LEGENDA.find((faixa) => indice <= faixa.max) || LEGENDA[LEGENDA.length - 1];
}
 
module.exports = {
  LEGENDA, POLUENTES, indiceDoPoluente, ajusteAmbiental, calcularIndice, categoriaDoIndice,
};
 