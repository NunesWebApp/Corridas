# Prompt para o Google AI Studio — Corridas de Rua (PWA)

Copie tudo o que está entre as linhas e cole no Google AI Studio (modo Build / criar app).

---

Crie um aplicativo web PWA completo chamado "Corridas de Rua", em português (pt-BR), para controle de corridas de rua. Comece vazio, sem nenhuma corrida cadastrada e sem dados de exemplo.

## Funcionalidades

1. **Cadastro de corrida**: data, distância em km (aceitar vírgula ou ponto decimal), tempo total (mm:ss ou h:mm:ss) OU pace (min/km) — se informar o pace, calcule o tempo; se informar o tempo, calcule o pace. Tipo de treino: Treino, Leve, Longão, Intervalado, Ritmo ou Prova. Campo opcional de observações/percurso.
2. **Painel de resumo** com cartões: km desta semana (semana começando na segunda-feira), pace médio geral, total de km, melhor pace, maior distância e número de corridas.
3. **Meta mensal opcional** em km, com barra de progresso do mês atual.
4. **Gráfico de barras** do volume semanal (km) das últimas 8 semanas, com rótulos de valor e data (dd/mm). Sem bibliotecas externas de gráfico se possível; canvas puro é suficiente.
5. **Histórico** de corridas em ordem decrescente de data, mostrando distância, tipo, data, tempo, pace formatado como 5'45"/km e observações. Permitir editar e excluir (com confirmação) cada corrida.
6. **Persistência local**: salvar tudo em localStorage (corridas e meta mensal), sobrevivendo ao fechar e reabrir o app. Nenhum dado sai do aparelho; sem login, sem backend.
7. **Estado vazio** amigável quando não houver corridas.

## PWA (obrigatório)

- `manifest.webmanifest` com name "Corridas de Rua", short_name "Corridas", lang "pt-BR", display "standalone", orientation "portrait", theme_color e background_color "#101830", ícones 192x192 e 512x512 (incluindo purpose "maskable").
- Service worker (`sw.js`) com cache dos arquivos do app (cache-first com atualização em segundo plano), para funcionar offline depois da primeira abertura.
- Meta tags para iOS: apple-mobile-web-app-capable, apple-mobile-web-app-status-bar-style e apple-touch-icon.
- Registro do service worker no carregamento da página.

## Visual

- Tema escuro: fundo azul-marinho bem escuro (#101830), cartões um tom acima (#1a2342), destaques em dourado (#d4af37), texto claro (#f5f5f0) e texto secundário acinzentado (#a8b0c8).
- Layout mobile-first, largura máxima de 640px, cartões arredondados, tipografia do sistema.
- Formulário confortável no celular: campos grandes, teclado numérico para distância.

## Regras de cálculo

- Pace = tempo total ÷ distância, exibido como m'ss"/km.
- Semana começa na segunda-feira.
- Distâncias exibidas com 2 casas decimais e vírgula (ex.: 5,01 km).
- Validar: data, distância maior que zero e tempo ou pace informados; mostrar alerta claro se faltar algo.

Entregue os arquivos prontos para publicar em qualquer hospedagem estática com HTTPS (index.html, manifest.webmanifest, sw.js e ícones), sem dependências de build.

---

## Depois de gerar no AI Studio

1. Baixe/exporte os arquivos do app.
2. Publique numa hospedagem estática gratuita com HTTPS (ex.: GitHub Pages, Netlify, Vercel ou Firebase Hosting).
3. Abra o endereço no Safari do iPhone, toque em Compartilhar → "Adicionar à Tela de Início". Pronto: vira app instalável e funciona offline.

Observação: um PWA no iPhone não acessa o Apple Health, então as corridas do Strava/Polar não entram automaticamente — o lançamento é manual. A sincronização automática continua no espaço Corridas de Rua do Muse.
