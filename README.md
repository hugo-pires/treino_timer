# treino_timer

Cronómetro de intervalos para treino, em forma de PWA instalável no Android — sem
Android Studio, sem build nativo. Adiciona ao ecrã principal a partir do Chrome e
comporta-se como uma app normal (ícone próprio, ecrã completo, funciona offline).

## Conceito

Um **plano** é uma lista de exercícios nomeados, cada um definido de uma de duas
formas:

- **Tempo** — conta o tempo decrescente (ex: "Prancha" 45s), avança sozinho.
- **Repetições** — só informativo (ex: "Flexões" × 12); não há forma de o
  sistema verificar quantas repetições fizeste de facto, por isso não conta
  nada — mostra o número e esperas pelo botão "Concluído" para avançar, ao
  teu próprio ritmo. Autodisciplina, não automação.

Descanso configurável entre exercícios e possibilidade de repetir o circuito
inteiro N vezes. Planos podem ser guardados com nome e reutilizados.

Cada exercício usado (nome + tipo + valor por omissão) fica automaticamente
guardado num **catálogo** reutilizável — ao construir um plano novo, basta
tocar num exercício do catálogo para o acrescentar à sequência, em vez de o
escrever de novo. Cada treino completo (não os interrompidos a meio) fica
registado num **histórico** com data, plano, duração real e exercícios
feitos.

Grafismo inspirado na app "Timer Plus": anel de progresso circular grande, tema
escuro, uma cor de destaque por fase (preparação / trabalho / descanso).

## Ficheiros

- `index.html` / `style.css` / `app.js` — a app (vanilla JS, sem dependências,
  sem build step).
- `manifest.json` + `service-worker.js` — tornam a app instalável e utilizável
  offline (cache do app shell).
- `fonts/` — Barlow Condensed, Manrope e Fraunces (só caracteres latinos), com as
  licenças OFL.
- `tests/` — testes no browser.
- `icons/` — ícones gerados com Pillow (`icon-192.png`, `icon-512.png`,
  `icon-maskable-512.png`).

## Separadores

Barra inferior com quatro separadores (escondida durante o treino; o último
separador aberto é lembrado):

- **Treino** — planos guardados como cartões com botão "Começar" (um toque
  inicia o treino). O último plano usado aparece primeiro e destacado. Se há um
  plano em edição ainda não guardado, aparece num cartão à parte.
- **Plano** — construtor: exercícios, preparação, descanso, repetições do
  circuito, nome e guardar.
- **Catálogo** — exercícios guardados: "+ plano", editar (actualiza só o
  catálogo) e apagar. Não aceita dois exercícios com o mesmo nome.
- **Histórico** — resumo (treinos esta semana, total, tempo total) e a lista de
  treinos concluídos; exportar e importar os dados.

## Possível extensão: exercícios com carga

Não implementado (o treino é sem pesos). Se vier a ser preciso, a ideia é um
terceiro tipo de exercício "Carga" (além de Tempo/Repetições) com `reps` e
`weight` (kg), campo opcional que não obriga a migrar dados existentes, e o
histórico a guardar peso × repetições por série.

## Correr localmente

```
cd treino_timer/
python3 -m http.server 8000 --bind 127.0.0.1
```

Abre `http://localhost:8000` no browser do PC.

## Onde está alojado

GitHub Pages, a partir do ramo `master`: <https://hugo-pires.github.io/treino_timer/>.
A página e o repositório são **públicos**; os planos e o histórico não, porque ficam só
no telemóvel. Enviar para o `master` publica logo a versão nova.

Passar a alojamento privado (Tailscale Serve) está em aberto. Os dados pertencem ao
endereço: ao mudar, exportar no endereço antigo e importar no novo **antes** de
desinstalar a app antiga.

## Instalar no telemóvel Android

1. Abre o endereço acima no Chrome do telemóvel.
2. Menu ⋮ → "Adicionar ao ecrã principal" / "Instalar app".

## Cópia dos dados

Separador Histórico, em baixo. **Exportar** descarrega um ficheiro JSON com planos,
catálogo e histórico. **Importar** junta esse ficheiro ao que já existe e nunca substitui:
o que for igual é ignorado, e um plano ou exercício com o mesmo nome mas conteúdo
diferente entra como "Nome (importado)". O plano em edição não vai na cópia.

Limpar os dados do site no Chrome apaga tudo: convém exportar de vez em quando.

## Publicar uma alteração

Aumentar a versão em `CACHE_NAME` (`service-worker.js`) sempre que mudar qualquer ficheiro
da app; sem isso, os telemóveis ficam com a versão antiga. Um ficheiro novo entra também na
lista `ASSETS`.

## Testes

```
uv run --no-project --with playwright playwright install chromium   # só da primeira vez
uv run --no-project --with pytest --with playwright pytest tests
```

Correm num Chromium sem janela, com relógio simulado. Não substituem uma experiência no
telemóvel (som, vibração, ecrã aceso).

## Notas técnicas

- Sem dependências externas, sem framework — só HTML/CSS/JS. Não faz pedidos a outros
  servidores.
- O tempo vem do relógio e não da contagem de tiques: se o Chrome travar a página em
  segundo plano, ao voltar a app está no passo certo. Com a página travada não há bips.
- A duração no histórico inclui as pausas.
- Áudio dos beeps gerado via Web Audio API (osciladores), sem ficheiros de som.
- Vibração via Vibration API, mantém o ecrã aceso durante o treino via Wake
  Lock API (com fallback silencioso se o browser não suportar).
- Planos, catálogo de exercícios e histórico guardados em `localStorage` —
  não sincroniza entre dispositivos.
