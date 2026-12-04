# API — localização dos ESP32

## Atualizar a localização de um ESP vinculado

`PATCH /mobile/{token_esp}/localizacao`

Autenticação obrigatória: `Authorization: Bearer <app_token>`. O ESP precisa estar vinculado ao aplicativo autenticado.

Corpo JSON (coordenadas em graus decimais):

```json
{
  "latitude": -22.125000,
  "longitude": -51.388000
}
```

A API valida latitude entre -90 e 90 e longitude entre -180 e 180. A resposta devolve a localização atualizada.

## Histórico de localização

A tabela `esps` mantém a localização atual do dispositivo. No recebimento de cada `POST /esp32/leitura`, a API copia essa latitude e longitude para as colunas `latitude` e `longitude` da própria linha em `leituras`. Dessa forma, mudar o ESP de endereço não altera a posição das medições antigas.

O endpoint público `GET /mobile/mapa` agrupa as leituras usando essas coordenadas registradas por medição, e não a localização atual da tabela `esps`. Leituras existentes antes desta alteração ficam com coordenadas `NULL` e não são plotadas no mapa, pois a API não tem como determinar retroativamente onde o dispositivo estava. Elas continuam disponíveis no histórico de medições.

A migração é aplicada pelo `src/schema.sql` durante a inicialização da API (`db.init`); não é necessário executar um `ALTER TABLE` manualmente, desde que a API tenha permissão para alterar o schema.

## Vinculação do aplicativo

`POST /mobile/vincular` recebe `{ "codigo_auth": "A1B2" }`. A resposta agora também devolve `dados.token_esp`, nome e localização atual, para que o aplicativo armazene o identificador correto do dispositivo. O código de autenticação é apenas o código de pareamento; as chamadas posteriores usam o `token_esp` e o `app_token` conforme seus respectivos contratos.

## Recebimento de leituras e MQ-135

`POST /esp32/leitura` continua exigindo `temperatura`, `humidade`, `pm25` e `pm10`. O campo `mq135` é opcional: pode ser omitido ou enviado como `null` quando o sensor estiver aquecendo, desconectado ou sem leitura válida. A ausência do MQ-135 não descarta os demais valores; o banco grava `NULL` nessa coluna e as médias do mapa ignoram esse valor.

Os valores numéricos podem ser enviados como números JSON ou como strings numéricas decimais (por exemplo, `1234` ou `"1234"`). A API normaliza ambos para número antes da validação e persistência. Strings vazias são aceitas como ausência somente para `mq135`; nos demais sensores, os campos continuam obrigatórios.

Leituras rejeitadas geram um aviso no log do servidor com `esp_id`, valor/tipo do MQ-135 e os motivos da validação. Falhas na persistência registram o erro do PostgreSQL. O token de autenticação não é incluído nos logs. Leituras salvas geram uma linha de confirmação com o ID interno e o valor do MQ-135.

## Mapa de calor e histórico de localização

O agrupamento do mapa utiliza `latitude` e `longitude` copiadas para cada leitura no instante de coleta. Quando um ESP muda de local, as medições anteriores permanecem associadas às coordenadas originais. Leituras antigas sem coordenadas não são exibidas no mapa.

