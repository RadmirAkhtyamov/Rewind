# Кандидат установщика ARK-Rewind 1.0.0

Этот отчёт сохраняет результаты отдельного кандидата мастера. Итоговый MSI с исправленными текстами принят в сборке `1.0.0-HY7czr`. [Нативная приёмка итогового MSI](STATUS-1.0.md#нативная-приёмка-100-hy7czr)

Кандидат Windows x64 `1.0.0-installer-ui-xUmJxo` собран на проверенных файлах приложения из `1.0.0-yrEM44`. Новый мастер использует графику ARK, показывает отдельные экраны старта, хода установки и завершения. На старте доступны RU/EN и светлая или тёмная тема. При обнаружении предыдущей версии мастер предлагает обновление. Прогресс получает события Windows Installer. Запуск приложения требует нажатия кнопки на экране завершения.

| Артефакт | Байт | SHA-256 |
|---|---:|---|
| [MSI кандидата](../release/1.0.0-installer-ui-xUmJxo/ARK-Rewind-1.0.0-x64.msi) | 169 611 264 | `156eebfa81c2b18a02479fb03c940519036dff6ac03e35f511dce396f4027fb8` |

[Манифест кандидата](../release/1.0.0-installer-ui-xUmJxo/artifacts.json) · [Упаковка](../.test-installer-ui-acceptance-20261228-1855/pack.log) · [Сверка с принятой сборкой](../.test-installer-ui-acceptance-20261228-1855/preservation.log)

## Проверки

- 65 из 65 модульных тестов и 10 проверок распакованного EXE. Чек-лист EXE включает миграцию с 0.1, Time Machine, захват и галерею, варианты, Redesign, Picker и Providers. [Журнал EXE](../.test-installer-ui-acceptance-20261228-1526/packaged-tests/checks.log)
- Сверены 74 файла, встроенный CAB, семейство обновления и общие компоненты MSI относительно `0.9.0-1Tqfef`. [Сверка MSI](../.test-installer-ui-acceptance-20261228-1855/msi-artifact.log)
- В режиме просмотра MSI проверены смена языка и темы. [Старт RU](../.test-installer-ui-acceptance-20261228-1855/preview-start-ru-dark.png) · [Старт EN](../.test-installer-ui-acceptance-20261228-1855/preview-start-en-dark.png) · [Светлая тема](../.test-installer-ui-acceptance-20261228-1855/preview-start-ru-light.png) · [Завершение RU](../.test-installer-ui-acceptance-20261228-1855/preview-finish-ru-settled.png) · [Завершение EN](../.test-installer-ui-acceptance-20261228-1855/preview-finish-en-settled.png)
- В одноразовой стандартной учётной записи Windows 11 Pro x64 пройдены чистая установка на русском, удаление чистой копии, офлайн-обновление с принятого MSI 0.9 через английский мастер и удаление после обновления. Проверены хеши 74 установленных файлов, регистрация продукта, удаление всех файлов приложения и ярлыка, сохранение проекта и профиля. После запуска проверены история и настройки профиля. [Матрица](../.test-installer-ui-acceptance-20261228-1855/results/ArkRc-bb479e0f5eb04c4da9425e48cdc9da3e/matrix.log) · [Профиль после обновления](../.test-installer-ui-acceptance-20261228-1855/results/ArkRc-bb479e0f5eb04c4da9425e48cdc9da3e/installed-after-update.log) · [Закрытие тестовой учётной записи](../.test-installer-ui-acceptance-20261228-1855/provisioning.log)
- Safe Apply и Regression прошли на установленном EXE итогового пакета. В Safe Apply отмена после перезапуска восстановила хеши десяти файлов. [Safe Apply](../.test-installer-ui-acceptance-20261228-1855/results/ArkRc-bb479e0f5eb04c4da9425e48cdc9da3e/installed-safe-apply.log) · [Regression](../.test-installer-ui-acceptance-20261228-1855/results/ArkRc-bb479e0f5eb04c4da9425e48cdc9da3e/installed-regression.log)
- На предыдущем кандидате `1.0.0-installer-ui-JJgI3d` подтверждены повторная установка, отмена, откат при ошибке CAB и отказ при понижении версии. Safe Apply в том прогоне остановился на тайм-ауте снимка и прошёл на итоговом пакете. По итогам просмотра сокращена русская подсказка на экране завершения. [Предыдущий прогон](../.test-installer-ui-acceptance-20261228-1526/results/runner.log)

[Установка RU](../.test-installer-ui-acceptance-20261228-1855/results/ArkRc-bb479e0f5eb04c4da9425e48cdc9da3e/clean-progress.png) · [Завершение EN в светлой теме](../.test-installer-ui-acceptance-20261228-1855/results/ArkRc-bb479e0f5eb04c4da9425e48cdc9da3e/offline-update-completion.png)

Кнопки, рамка окна, индикатор прогресса и служебные диалоги используют элементы Windows Installer. Локализация RU/EN охватывает авторские экраны мастера. [Итоговый комплект 1.0](STATUS-1.0.md#локальный-комплект-github-releases)
