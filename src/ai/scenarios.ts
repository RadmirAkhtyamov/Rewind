export const scenarios = [
  [
    "Вернуть дизайн",
    "Restore Design",
    "Перенеси оформление {component} из A в B. Сохрани текущие события, новые пункты меню, навигацию и управление состоянием.",
    "Restore the appearance of {component} from A in B. Keep current events, new menu items, navigation and state management.",
  ],
  [
    "Вернуть логику",
    "Restore Functionality",
    "Восстанови поведение {component} из A. Сохрани оформление и доступность B. Сравни обработчики до правок.",
    "Recover behavior of {component} from A. Keep B styling and accessibility. Compare handlers first.",
  ],
  [
    "Объединить версии",
    "Merge Components",
    "Объедини реализации {component}. Сначала перечисли несовместимые свойства, предложи разрешение конфликтов.",
    "Merge both versions of {component}. List incompatible props and propose conflict resolution first.",
  ],
  [
    "Найти регрессию",
    "Find Regression",
    "Найди вероятную причину регрессии {component} между A и B. Отдели факты от гипотез и предложи минимальный тест.",
    "Find a probable regression in {component} between A and B. Separate facts from hypotheses and propose a minimal test.",
  ],
  [
    "Объяснить изменения",
    "Explain Changes",
    "Объясни изменения {file} по смыслу, затронутым контрактам и поведению. Код не изменяй.",
    "Explain {file} changes in terms of contracts and behavior. Leave code unchanged.",
  ],
  [
    "Рефакторинг",
    "Refactor Component",
    "Упрости {component}, устрани дублирование, сохрани контракты и наблюдаемое поведение B.",
    "Simplify {component}, reduce duplication and preserve B contracts and observable behavior.",
  ],
  [
    "Исправить компонент",
    "Fix Component",
    "Воспроизведи описанный дефект {component}. Предложи минимальную правку и регрессионный тест.",
    "Reproduce the reported issue in {component}. Propose a minimal fix and a regression test.",
  ],
  [
    "Выделить компонент",
    "Extract Component",
    "Выдели переиспользуемую часть {file}. Определи публичные свойства, обнови места использования и проверь стили.",
    "Extract a reusable part of {file}. Define props, update callers and verify styles.",
  ],
  [
    "Проверить зависимости",
    "Analyze Dependencies",
    "Проследи связи {component}, укажи циклы, риски и границы анализа. Не меняй файлы.",
    "Trace dependencies of {component}, report cycles, risks and limitations. Do not edit files.",
  ],
  [
    "Своя задача",
    "Custom Task",
    "Работай с {component} в {project} по приведённым требованиям.",
    "Work on {component} in {project} according to the requirements below.",
  ],
];
export const profiles = ["Codex", "Claude Code", "Cursor", "Universal"];
export const estimate = (text: string) =>
  Math.ceil(new TextEncoder().encode(text).length / 3);
export function format(out: import("./model").Output, ext: string) {
  return ext === "json"
    ? JSON.stringify(
        {
          sections: out.sections,
          estimatedTokens: out.tokens,
          masked: out.masked,
        },
        null,
        2,
      )
    : ext === "txt"
      ? out.sections.map((x) => x.title + "\n" + x.text).join("\n\n")
      : out.prompt;
}
