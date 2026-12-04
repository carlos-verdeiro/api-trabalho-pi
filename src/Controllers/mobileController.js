const crypto = require('crypto');
const espModel = require('../Models/espModel');
const mobileModel = require('../Models/mobileModel');
const { ErroApi, asyncHandler } = require('../Utils/http');
const { iso, statusDoEsp } = require('../Utils/formatacao');

// POST /mobile/cadastrar
// Sem token -> cria o app e devolve app_token (201). Com token válido -> lista os ESPs (200).
const cadastrar = asyncHandler(async (req, res) => {
  if (req.mobile) {
    const esps = await mobileModel.listarEsps(req.mobile.id);
    return res.json({
      sucesso: true,
      dados: {
        dispositivos: esps.map((e) => ({
          token_esp: e.token_esp,
          nome: e.nome,
          status: statusDoEsp(e.ultimo_envio),
        })),
      },
    });
  }

  const appToken = crypto.randomBytes(32).toString('hex');
  await mobileModel.criarApp(appToken);
  return res.status(201).json({
    sucesso: true,
    mensagem: 'Dispositivo mobile cadastrado com sucesso',
    dados: { app_token: appToken },
  });
});

// GET /mobile/meu
const meus = asyncHandler(async (req, res) => {
  const esps = await mobileModel.listarEsps(req.mobile.id);
  res.json({
    sucesso: true,
    dados: {
      dispositivos: esps.map((e) => ({
        token_esp: e.token_esp,
        nome: e.nome,
        latitude: e.latitude,
        longitude: e.longitude,
        status: statusDoEsp(e.ultimo_envio),
        ultimo_envio: iso(e.ultimo_envio),
      })),
    },
  });
});

// POST /mobile/vincular   body: { codigo_auth }
const vincular = asyncHandler(async (req, res) => {
  const { codigo_auth: codigo } = req.body || {};
  if (typeof codigo !== 'string' || codigo.trim() === '') {
    throw new ErroApi(400, 'VALIDATION_ERROR', 'Campos obrigatórios ausentes ou inválidos', ['codigo_auth é obrigatório']);
  }

  const esp = await espModel.buscarPorCodigo(codigo.trim().toUpperCase());
  if (!esp) throw new ErroApi(404, 'DEVICE_NOT_FOUND', 'Dispositivo não encontrado');

  await mobileModel.vincular(req.mobile.id, esp.id);
  res.json({
    sucesso: true,
    mensagem: 'Dispositivo vinculado com sucesso',
    dados: {
      token_esp: esp.token_esp,
      nome: esp.nome,
      latitude: Number(esp.latitude),
      longitude: Number(esp.longitude),
    },
  });
});

// PATCH /mobile/:token_esp/localizacao
// Atualiza a localização atual do dispositivo; leituras anteriores preservam suas coordenadas.
const atualizarLocalizacao = asyncHandler(async (req, res) => {
  const { latitude, longitude } = req.body || {};
  const detalhes = [];

  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    detalhes.push('latitude deve ser um número entre -90 e 90');
  }
  if (typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    detalhes.push('longitude deve ser um número entre -180 e 180');
  }
  if (detalhes.length) {
    throw new ErroApi(400, 'VALIDATION_ERROR', 'Coordenadas inválidas', detalhes);
  }

  const esp = await mobileModel.buscarEspDoApp(req.mobile.id, req.params.token_esp);
  if (!esp) {
    throw new ErroApi(404, 'DEVICE_NOT_FOUND', 'Dispositivo não encontrado ou não vinculado a este aplicativo');
  }

  const atualizado = await mobileModel.atualizarLocalizacao(esp.id, latitude, longitude);
  if (!atualizado) throw new ErroApi(404, 'DEVICE_NOT_FOUND', 'Dispositivo não encontrado');

  res.json({
    sucesso: true,
    mensagem: 'Localização do dispositivo atualizada com sucesso',
    dados: {
      token_esp: atualizado.token_esp,
      nome: atualizado.nome,
      latitude: Number(atualizado.latitude),
      longitude: Number(atualizado.longitude),
    },
  });
});

// DELETE /mobile/:token_esp/desvincular
const desvincular = asyncHandler(async (req, res) => {
  const removido = await mobileModel.desvincular(req.mobile.id, req.params.token_esp);
  if (!removido) throw new ErroApi(404, 'DEVICE_NOT_FOUND', 'Dispositivo não encontrado');

  res.json({ sucesso: true, mensagem: 'Dispositivo desvinculado com sucesso' });
});

module.exports = { cadastrar, meus, vincular, atualizarLocalizacao, desvincular };
