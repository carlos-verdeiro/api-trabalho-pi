const crypto = require('crypto');
const espModel = require('../Models/espModel');
const { ErroApi, asyncHandler } = require('../Utils/http');
const { ehNumero, parseIso } = require('../Utils/validacao');
const { iso, statusDoEsp } = require('../Utils/formatacao');
const { SENSORES, LIMITES_SENSOR, TOLERANCIA_FUTURO_MS } = require('../config');

// POST /esp32/registrar
const registrar = asyncHandler(async (req, res) => {
  const { mac, nome, latitude, longitude } = req.body || {};
  const detalhes = [];

  if (typeof mac !== 'string' || mac.trim() === '') {
    detalhes.push('mac é obrigatório');
  } else if (mac.trim().length > 64) {
    detalhes.push('mac deve ter no máximo 64 caracteres');
  }
  if (nome !== undefined && nome !== null && (typeof nome !== 'string' || nome.length > 100)) {
    detalhes.push('nome deve ser um texto de até 100 caracteres');
  }
  if (!ehNumero(latitude) || latitude < -90 || latitude > 90) {
    detalhes.push('latitude deve ser double entre -90 e 90');
  }
  if (!ehNumero(longitude) || longitude < -180 || longitude > 180) {
    detalhes.push('longitude deve ser double entre -180 e 180');
  }
  if (detalhes.length) {
    throw new ErroApi(400, 'VALIDATION_ERROR', 'Campos obrigatórios ausentes ou inválidos', detalhes);
  }

  let esp = await espModel.buscarPorMac(mac);
  if(esp){
    res.status(201).json({
      sucesso: true,
      mensagem: 'Dispositivo já cadastrado',
      dados: {
        mac: esp.mac,
        nome: esp.nome,
        latitude: esp.latitude,
        longitude: esp.longitude,
        token_esp: esp.token_esp,
        codigo_auth: esp.codigo_auth,
        inserido: iso(esp.inserido),
      },
    });
  }else{
    esp = await espModel.criar({
      mac: mac.trim(),
      nome: nome ? nome.trim() : null,
      latitude,
      longitude,
      token_esp: crypto.randomBytes(32).toString('hex'),
      codigo_auth: crypto.randomBytes(2).toString('hex').toUpperCase(),
    });

    res.status(201).json({
      sucesso: true,
      mensagem: 'Dispositivo criado com sucesso',
      dados: {
        mac: esp.mac,
        nome: esp.nome,
        latitude: esp.latitude,
        longitude: esp.longitude,
        token_esp: esp.token_esp,
        codigo_auth: esp.codigo_auth,
        inserido: iso(esp.inserido),
      },
    });
  }
});

// Converte números recebidos como number ou string decimal simples.
// Alguns firmwares serializam a leitura analógica como texto; aceitar esse
// formato evita rejeitar toda a amostra por uma diferença de serialização.
function normalizarNumero(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor === 'string') {
    const texto = valor.trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(texto)) return null;
    const numero = Number(texto);
    return Number.isFinite(numero) ? numero : null;
  }
  return null;
}

// POST /esp32/leitura   (req.esp vem do middleware autenticarEsp)
const enviarLeitura = asyncHandler(async (req, res) => {
  const { token_esp: tokenCorpo, tempo_leitura: tempoCorpo, leituras } = req.body || {};

  // O header é quem autentica; se o corpo trouxer token_esp, tem que ser o mesmo.
  if (tokenCorpo !== undefined && tokenCorpo !== req.esp.token_esp) {
    throw new ErroApi(401, 'INVALID_TOKEN', 'Token de dispositivo inválido');
  }

  const detalhes = [];
  const tempo = parseIso(tempoCorpo);
  if (!tempo) {
    detalhes.push('tempo_leitura é obrigatório e deve estar no formato ISO 8601');
  } else if (tempo.getTime() > Date.now() + TOLERANCIA_FUTURO_MS) {
    detalhes.push('tempo_leitura não pode estar no futuro');
  }

  const leiturasNormalizadas = {};
  if (leituras === null || typeof leituras !== 'object' || Array.isArray(leituras)) {
    detalhes.push('leituras deve ser um objeto JSON');
  } else {
    Object.keys(leituras).forEach((chave) => {
      if (!SENSORES.includes(chave)) detalhes.push(`sensor desconhecido: ${chave}`);
    });

    SENSORES.forEach((sensor) => {
      const valorRecebido = leituras[sensor];

      // O MQ-135 pode estar em aquecimento, desconectado ou sem leitura válida.
      // A coluna é nullable e a ausência desse sensor não deve descartar os
      // dados válidos de temperatura, umidade e material particulado.
      if (sensor === 'mq135' && (valorRecebido === undefined || valorRecebido === null || valorRecebido === '')) {
        leiturasNormalizadas[sensor] = null;
        return;
      }

      const valor = normalizarNumero(valorRecebido);
      const [min, max] = LIMITES_SENSOR[sensor];
      if (valor === null || valor < min || valor > max) {
        detalhes.push(`leituras.${sensor} deve ser um número entre ${min} e ${max}${sensor === 'mq135' ? ' ou null' : ''}`);
      } else {
        leiturasNormalizadas[sensor] = valor;
      }
    });
  }

  if (detalhes.length) {
    // Não registrar Authorization/token_esp. O log contém somente o ID interno,
    // valores ambientais e os motivos da rejeição para facilitar o diagnóstico.
    console.warn('[ESP32] Leitura rejeitada', {
      esp_id: req.esp.id,
      rota: req.originalUrl,
      mq135_recebido: leituras && Object.prototype.hasOwnProperty.call(leituras, 'mq135')
        ? leituras.mq135 : '(ausente)',
      tipo_mq135: leituras && Object.prototype.hasOwnProperty.call(leituras, 'mq135')
        ? typeof leituras.mq135 : 'undefined',
      detalhes,
    });
    throw new ErroApi(400, 'VALIDATION_ERROR', 'Dados inválidos ou leituras ausentes', detalhes);
  }

  let leitura;
  try {
    leitura = await espModel.registrarLeitura(req.esp.id, tempo, leiturasNormalizadas);
  } catch (err) {
    console.error('[ESP32] Falha ao persistir leitura', {
      esp_id: req.esp.id,
      mensagem: err.message,
      codigo: err.code,
      detalhe: err.detail,
    });
    throw err;
  }

  console.info('[ESP32] Leitura registrada', {
    esp_id: req.esp.id,
    id_leitura: leitura.id,
    mq135: leiturasNormalizadas.mq135,
  });

  res.status(201).json({
    sucesso: true,
    mensagem: 'Leitura registrada com sucesso',
    dados: {
      id_leitura: leitura.id,
      token_esp: req.esp.token_esp,
      tempo_leitura: iso(leitura.tempo_leitura),
      latitude: leitura.latitude === null ? null : Number(leitura.latitude),
      longitude: leitura.longitude === null ? null : Number(leitura.longitude),
      leituras: Object.fromEntries(SENSORES.map((sensor) => [sensor, leitura[sensor]])),
    },
  });
});

// GET /esp32/status
const status = asyncHandler(async (req, res) => {
  res.json({
    sucesso: true,
    dados: {
      token_esp: req.esp.token_esp,
      nome: req.esp.nome,
      status: statusDoEsp(req.esp.ultimo_envio),
      ultimo_envio: iso(req.esp.ultimo_envio),
    },
  });
});

module.exports = { registrar, enviarLeitura, status };
