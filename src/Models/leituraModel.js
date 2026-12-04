const db = require('../db');

const { SENSORES } = require('../config');

const COLUNAS_LEITURA = `l.id, l.tempo_leitura, l.inserido, l.latitude, l.longitude, ${SENSORES.map((s) => `l.${s}`).join(', ')}`;

// escopo: { tipo: 'todos' }
//       | { tipo: 'esp', id }   -> leituras de um ESP
//       | { tipo: 'app', id }   -> leituras de todos os ESPs vinculados a um app
async function listar({ escopo, inicio, fim, ordem, limite, offset }) {
  const condicoes = [];
  const params = [];
  const add = (valor) => {
    params.push(valor);
    return `$${params.length}`;
  };

  if (escopo.tipo === 'esp') {
    condicoes.push(`l.esp_id = ${add(escopo.id)}`);
  } else if (escopo.tipo === 'app') {
    condicoes.push(`l.esp_id IN (SELECT esp_id FROM vinculos WHERE app_id = ${add(escopo.id)})`);
  }
  if (inicio) condicoes.push(`l.tempo_leitura >= ${add(inicio)}`);
  if (fim) condicoes.push(`l.tempo_leitura <= ${add(fim)}`);

  const where = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
  const direcao = ordem === 'asc' ? 'ASC' : 'DESC'; // valor controlado, nunca vem direto do usuário

  const contagem = await db.query(`SELECT COUNT(*)::int AS total FROM leituras l ${where}`, params);

  const pLimite = add(limite);
  const pOffset = add(offset);
  const r = await db.query(
    `SELECT ${COLUNAS_LEITURA}
       FROM leituras l
       ${where}
      ORDER BY l.tempo_leitura ${direcao}, l.id ${direcao}
      LIMIT ${pLimite} OFFSET ${pOffset}`,
    params,
  );

  return { linhas: r.rows, total: contagem.rows[0].total };
}

async function ultima(espId) {
  const r = await db.query(
    `SELECT ${COLUNAS_LEITURA}
       FROM leituras l
      WHERE l.esp_id = $1
      ORDER BY l.tempo_leitura DESC, l.id DESC
      LIMIT 1`,
    [espId],
  );
  return r.rows[0] || null;
}

// Mapa de calor: usa a localização gravada em cada leitura, não a localização
// atual do ESP. Assim, se o dispositivo mudar de endereço, o histórico permanece
// no local onde a medição realmente aconteceu. Leituras antigas sem coordenadas
// ficam fora do mapa, mas continuam nas consultas de histórico.
async function agregarMapa({ inicio, fim, casasDecimais }) {
  const porEsp = SENSORES
    .map((s) => `AVG(l.${s}) AS ${s}, COUNT(l.${s})::int AS n_${s}`)
    .join(',\n              ');
  const medias = SENSORES
    .map((s) => `SUM(${s} * n_${s}) / NULLIF(SUM(n_${s}), 0) AS ${s}`)
    .join(',\n            ');

  const r = await db.query(
    `WITH por_esp_localidade AS (
       SELECT l.esp_id,
              ROUND(l.latitude::numeric,  $3::int) AS latitude_grade,
              ROUND(l.longitude::numeric, $3::int) AS longitude_grade,
              AVG(l.latitude)          AS latitude,
              AVG(l.longitude)         AS longitude,
              COUNT(*)::int            AS total_leituras,
              ${porEsp},
              MAX(l.tempo_leitura)     AS ultima_leitura
         FROM leituras l
        WHERE l.tempo_leitura >= $1
          AND l.tempo_leitura <= $2
          AND l.latitude IS NOT NULL
          AND l.longitude IS NOT NULL
        GROUP BY l.esp_id,
                 ROUND(l.latitude::numeric,  $3::int),
                 ROUND(l.longitude::numeric, $3::int)
     )
     SELECT AVG(latitude)                AS latitude,
            AVG(longitude)               AS longitude,
            SUM(total_leituras)::int     AS total_leituras,
            COUNT(DISTINCT esp_id)::int  AS total_dispositivos,
            MAX(ultima_leitura)          AS ultima_leitura,
            ${medias}
       FROM por_esp_localidade
      GROUP BY latitude_grade, longitude_grade
      ORDER BY 1, 2`,
    [inicio, fim, casasDecimais],
  );
  return r.rows;
}

module.exports = { listar, ultima, agregarMapa };
