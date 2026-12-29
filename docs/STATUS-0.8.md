# ARK-Rewind 0.8 · Regression

27 декабря 2026 · локальная приёмка Windows x64 завершена на `0.8.0-aLsx72`. Пройдены 61/61 модульный тест и 38 команд проверки и упаковки. [Требования и чек-лист](tasks/v0.8.md) · [Предыдущая приёмка](STATUS-0.7.4.md) · [Сводка](../.test-acceptance80-final/checks.log).

В проекте доступен экран «Дополнительно → Регрессия». Запись сохраняется после просмотра шагов. Повтор использует отдельную сессию Chromium и сохраняет результаты шагов и кадры в профиле ARK. Для визуальных проверок используются механизмы захвата и сравнения Visual History.

## Сборка

[ARK-Rewind.exe 0.8.0-aLsx72](../release/0.8.0-aLsx72/win-unpacked/ARK-Rewind.exe) создан через `npm.cmd run pack` в отдельном каталоге. Для запуска используется вся папка `win-unpacked`. Electron 45.7.0, Windows x64, 74 файла, 429 434 117 байт. [Упаковка](../.test-acceptance80/pack-final.log) · [SHA-256 EXE и app.asar](../.test-acceptance80/build-final-hashes.log).

Первая упаковка прервалась, когда параллельная сборка для предварительной проверки заменила ресурсы в `out`. Итоговая упаковка выполнена последовательно с отдельным каталогом. [Журнал первой попытки](../.test-acceptance80/pack-first.log).

Модульный набор на итоговых исходниках прошёл 61/61. [Журнал](../.test-acceptance80/unit-final.log).

## Regression на упакованном EXE

Сценарий «Панель · раскрытие сводки» записан через интерфейс на HTTP-фикстуре и загружен после перезапуска ARK. Семь шагов охватывают стартовый путь, клик по ссылке, переход документа, клик по кнопке, переход через `history.pushState`, проверку видимости и контрольный PNG. Профиль Custom 800 × 600, 1×. [Журнал](../.test-acceptance80-final/regression.log) · [Черновик](screenshots/v0.8/01-recording-review-dark.png).

| Прогон | Результат |
|---|---|
| Без изменений | Все семь шагов пройдены за 1,248 с. Отличие PNG 0%. [Скриншот](screenshots/v0.8/02-passed-dark.png) |
| Новый цвет сводки | Функциональные шаги пройдены. Отличие PNG 14,6998% при пороге 0,1% и допуске канала 8/255. Время 1,116 с. После отдельного подтверждения новый эталон дал 0% отличий при повторе. [Кадры](screenshots/v0.8/03-visual-dark.png) · [Исходный экспорт из UI](examples/regression-visual-report.json) |
| Скрытая сводка | Шестой шаг остановился с функциональным расхождением после 5,003 с ожидания видимости. Контрольный снимок пропущен. [Скриншот](screenshots/v0.8/04-functional-dark.png) · [Экспорт из UI](../.test-regression-Sz3fcf/regression-functional-report.json) |
| Граничные случаи | Отдельно проверены отсутствующий и неоднозначный элемент, ручная остановка, таймаут, HTTP 503, отказ подключения, блокировка перенаправления на второй origin, несовместимый профиль и отсутствующий эталон. [Недоступный эталон](screenshots/v0.8/05-baseline-unavailable.png) · [Экспорт из UI](../.test-regression-Sz3fcf/regression-unavailable-report.json) |
| Темы и управление | Тёмная тема RU и светлая EN, открытие кадров с клавиатуры, вывод отчёта при компактной области 900×600 и 450×300 CSS-пикселей. [Светлая тема](screenshots/v0.8/06-report-light-en.png) |

Тест подтвердил непостоянную сессию записи, отсутствие передачи тестовой cookie основного профиля, новое состояние cookie на каждом повторе и ноль обращений ко второму origin. В сценарии и отчётах проверено отсутствие текста DOM и синтетического ввода, значения поля и cookie. Контрольный кадр совпал на неизменённой версии при разных значениях замаскированного поля. SHA-256 единственного исходника фикстуры до и после совпал. [Журнал](../.test-acceptance80-final/regression.log) · [SHA-256 копий скриншотов и экспорта](../.test-acceptance80-final/regression-artifacts.log).

Тестовые профили Regression находятся в [profile](../.test-regression-Sz3fcf/profile/) и в [копии с отсутствующим эталоном](../.test-regression-Sz3fcf/profile-missing-baseline/).

Строгая проверка типов и форматирование прошли. [Типы](../.test-acceptance80-final/strict-types.log) · [Форматирование](../.test-acceptance80-final/format-final.log).

В первой пробе изображения из видимого окна записи и скрытого offscreen-повтора отличались на неизменённой странице из-за отрисовки при системном масштабе 125%. Для обоих действий используется одна конфигурация нативного окна Chromium. Окно повтора показывается без захвата фокуса, ARK поднимает главное окно поверх него. Оба окна закрываются после завершения или остановки.

## Упакованная регрессия

| Набор | Проверки на `0.8.0-aLsx72` |
|---|---|
| Базовый UI и миграция | Повторный запуск, сохранение настроек и истории, миграция 0.1 → 0.8.0. [UI](../.test-acceptance80-final/ui.log) · [Миграция](../.test-acceptance80-final/upgrade.log) |
| Time Machine | Сравнение, выборочное восстановление, отмена и пакетная запись. [Журнал](../.test-acceptance80-final/machine.log) |
| Захват и Visual History | 83 кадра в галерее, полный захват, таймаут, устаревшие точки, сравнение и экспорт PNG. Медиана захвата 5,09 с при параллельном наборе проверок. [Захват](../.test-acceptance80-final/capture.log) · [Галерея](../.test-acceptance80-final/visual.log) |
| Git и варианты | Ветки, Worktree, перенос с отменой, сравнение, архив и корзина на одноразовых Git-фикстурах. [Журнал](../.test-acceptance80-final/branches.log) |
| Studio | 30 состояний и 60 кадров. Проверены экспорт, воспроизведение MP4, WebM и GIF, отмена, перезапуск, режим без FFmpeg и 1 020 клипов. Дополнительный экспорт 1920×1080, 2560×1440 и 3840×2160 пройден. [Фикстура](../.test-acceptance80-final/studio-capture.log) · [Экспорт](../.test-acceptance80-final/studio.log) · [Воспроизведение](../.test-acceptance80-final/playback.log) · [AUDIT](../.test-acceptance80-final/studio-audit.log) · [EXTRA](../.test-acceptance80-final/studio-extra.log) |
| DPI и Dashboard | 13 экранов × 7 разрешений × 5 значений DPI. В 455 сочетаниях замечаний геометрии нет. [Аудит](../.test-acceptance80-final/audit.log) · [Матрица](../.test-audit65-Rc7sBk/dpi.json) · [Сводка](../.test-acceptance80-final/audit-matrix.log) · [Dashboard](../.test-acceptance80-final/dashboard.log) |
| Desktop, действия и ARK UI | Повторный запуск, учебный профиль, перетаскивание, защита черновиков, ручной захват, темы и клавиатура. [Desktop](../.test-acceptance80-final/desktop.log) · [Действия](../.test-acceptance80-final/actions.log) · [Redesign](../.test-acceptance80-final/redesign.log) |
| Workspace | Рабочее и архивное деревья с 5 000 файлами, клавиши и обновление предпросмотра. Дерево открылось за 424 мс с 29 кнопками в DOM. Правка на диске отобразилась за 441 мс. [Журнал](../.test-acceptance80-final/workspace.log) |
| AI Context | UI, три формата экспорта, офлайн-сценарий, нагрузка до 10 000 файлов и 150 манифестов с проверкой крайних снимков после очистки. [UI](../.test-acceptance80-final/ai-ui.log) · [Офлайн](../.test-acceptance80-final/ai-flow.log) · [Нагрузка](../.test-acceptance80-final/ai-bench.log) · [Манифесты](../.test-acceptance80-final/manifests.log) |
| Visual Component Picker | Выбор, точность, нагрузка, ручная связь, совместимость со старыми PNG и полное декодирование видео. [Picker](../.test-acceptance80-final/picker.log) · [Точность](../.test-acceptance80-final/picker-accuracy.log) · [Нагрузка](../.test-acceptance80-final/picker-bench.log) · [Границы](../.test-acceptance80-final/picker-boundaries.log) · [Совместимость](../.test-acceptance80-final/picker-legacy.log) · [Декодирование](../.test-acceptance80-final/picker-video-decode.log) |
| Providers, Component Restore и Safe Apply | Ручной режим, запрос с одноразовым согласием на loopback, экспорт предложения, выбор цели, конфликты, применение и отмена. В Safe Apply предпросмотр совпал с записью, а отмена после перезапуска восстановила хеши десяти файлов Orbit. [Providers](../.test-acceptance80-final/provider.log) · [Component Restore](../.test-acceptance80-final/component.log) · [Safe Apply](../.test-acceptance80-final/safe-apply.log) |

### Нагрузка

| Нагрузочная фикстура | Замер |
|---|---|
| Запуск EXE | Первое окно на новом профиле через 1,77 с, повторный запуск через 1,70 с, рабочий набор в простое 396,16 МиБ. [Журнал](../.test-acceptance80-final/performance.log) |
| Движок, 50 000 файлов | Первая точка за 70,18 с, медиана частичной записи 2,99 с, чтение полного дерева через API за 650,6 мс. [Журнал](../.test-acceptance80-final/performance.log) |
| Лента, 5 000 снимков | Открытие за 2,04 с, выбор базы за 124,4 мс, 9 кнопок в DOM. Медиана семи переключений при отдельной проверке — 192 мс. [Нагрузка](../.test-acceptance80-final/performance.log) · [Навигация](../.test-acceptance80-final/navigation.log) |

[Сводка проверок](../.test-acceptance80-final/checks.log) · [Журналы профилей](../.test-acceptance80-final/profiles.txt) · [Нагрузочные профили](../.test-acceptance80-final/benchmark-profiles.txt).

## Область применения

- Один настроенный HTTP origin на loopback. Сценарий работает со стабильными идентификаторами в верхнем документе и путями без query и fragment. За закрытым Shadow DOM и внутри iframe выбор цели недоступен. Для повторов нужен уже запущенный сервер.
- Клики действуют на работающую страницу и могут вызывать её обычные действия на сервере. Сравнение исходников до и после относится к одноразовой фикстуре. PNG сохраняют видимую страницу с замаскированными редактируемыми контролами.
- Порог и допуск фиксированы в формате 1. Кадры разных размеров или профилей показываются с результатом «Проверка недоступна». Матрица DPI проверяет интерфейс ARK при эмуляции, захват Regression проверен на HTTP-фикстуре на Windows x64.
