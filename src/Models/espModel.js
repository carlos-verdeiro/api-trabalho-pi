const db = require('../db');

const COLUNAS = 'id, mac, nome, latitude, longitude, token_esp, inserido, ultimo_envio, codigo_auth';

// Retorna o ESP criado, ou null se o MAC já estava registrado
async function criar({ mac, nome, latitude, longitude, token_esp, codigo_auth}) {
  const r = await db.query(
    `INSERT INTO esps (mac, nome, latitude, longitude, token_esp, codigo_auth)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (mac) DO NOTHING
     RETURNING ${COLUNAS}`,
    [mac, nome, latitude, longitude, token_esp, codigo_auth],
  );
  return r.rows[0] || null;
}

async function buscarPorToken(token) {
  const r = await db.query(`SELECT ${COLUNAS} FROM esps WHERE token_esp = $1`, [token]);
  return r.rows[0] || null;
}

async function buscarPorCodigo(codigo) {
  const r = await db.query(`SELECT ${COLUNAS} FROM esps WHERE codigo_auth = $1`, [codigo]);
  return r.rows[0] || null;
}

async function buscarPorMac(mac) {
  const r = await db.query(`SELECT ${COLUNAS} FROM esps WHERE mac = $1`, [mac]);
  return r.rows[0] || null;
}

// Grava a leitura e atualiza o ultimo_envio do ESP na mesma instrução (atômico)
async function registrarLeitura(espId, tempoLeitura, leituras) {
  const {
    temperatura, humidade, pm25, pm10, mq135,
  } = leituras;
  const r = await db.query(
    `WITH nova AS (
       INSERT INTO leituras (esp_id, tempo_leitura, temperatura, humidade, pm25, pm10, mq135, latitude, longitude)
       SELECT e.id, $2, $3, $4, $5, $6, $7, e.latitude, e.longitude
         FROM esps e
        WHERE e.id = $1
       RETURNING id, tempo_leitura, temperatura, humidade, pm25, pm10, mq135, latitude, longitude
     ), atualiza AS (
       UPDATE esps SET ultimo_envio = NOW() WHERE id = $1
     )
     SELECT * FROM nova`,
    [espId, tempoLeitura, temperatura, humidade, pm25, pm10, mq135],
  );
  return r.rows[0];
}

module.exports = { criar, buscarPorToken, buscarPorMac, registrarLeitura, buscarPorCodigo};
