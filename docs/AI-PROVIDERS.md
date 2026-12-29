# Подключения моделей · Rewind

Состояние на 14 декабря 2026 года. Ручная подготовка контекста остаётся доступной без подключения. Все сетевые адаптеры проверены только на одноразовых HTTP-серверах loopback с синтетическими ключами. Запросов к реальным моделям и подтверждений совместимости с конкретной учётной записью нет.

| Адаптер и спецификация | Проверка и каталог | Запрос | Поток | Данные модели |
|---|---|---|---|---|
| [OpenAI](https://developers.openai.com/api/reference/resources/responses/methods/create) | [GET /v1/models](https://developers.openai.com/api/reference/resources/models/methods/list) | /v1/responses, Bearer, store=false | [SSE](https://developers.openai.com/api/docs/guides/streaming-responses) | ID. Каталог может включать нетекстовые модели |
| [Anthropic Claude](https://platform.claude.com/docs/en/api/messages/create) | [GET /v1/models](https://platform.claude.com/docs/en/api/models/list), after_id | /v1/messages, x-api-key, anthropic-version | [SSE](https://platform.claude.com/docs/en/build-with-claude/streaming) | Имя, лимиты и флаги из capabilities при наличии |
| [Google Gemini](https://ai.google.dev/api/generate-content) | [GET /v1beta/models](https://ai.google.dev/api/models), pageToken | generateContent, [x-goog-api-key](https://ai.google.dev/gemini-api/docs/api-key) | streamGenerateContent, alt=sse | Лимиты ввода и вывода, thinking, фильтр generateContent |
| [OpenRouter](https://openrouter.ai/docs/quickstart) | [GET /api/v1/models](https://openrouter.ai/docs/api/api-reference/models/get-models) | /api/v1/chat/completions, Bearer | [SSE](https://openrouter.ai/docs/api/reference/streaming) | Модальности, параметры, контекст, лимит, тариф из каталога |
| [DeepSeek](https://api-docs.deepseek.com/api/create-chat-completion) | [GET /models](https://api-docs.deepseek.com/api/list-models) | /chat/completions, Bearer | SSE | ID. Отдельный reasoning_content отбрасывается |
| [Ollama](https://docs.ollama.com/api/chat) | [GET /api/tags](https://docs.ollama.com/api/tags) | /api/chat, опциональный Bearer | [NDJSON](https://docs.ollama.com/api/streaming) | Семейство, параметры, квантование при наличии |
| [LM Studio](https://lmstudio.ai/docs/developer/openai-compat) | GET /v1/models | [POST /v1/chat/completions](https://lmstudio.ai/docs/developer/openai-compat/chat-completions), опциональный Bearer | SSE | ID. Поддержка зависит от сервера |
| [Custom](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) | Относительно Base URL, по протоколу | chat, responses, messages, gemini или ollama | Выбор пользователя | ID вручную, лимиты и поддерживаемые параметры задаёт пользователь |
| Ручной режим | Нет запросов | Экспорт и копирование | Нет | Модель не нужна |

Все восемь поддерживают обычный текстовый ответ, прерывание текущего ожидания, таймаут и разбор доступной статистики. При проверке запрашивается каталог. Его успешное получение не доказывает доступ к генерации. Для Custom возможна ручная настройка при отсутствии каталога. Пределы чтения — 30 страниц, 20 000 записей, 12 МБ на ответ, 2 млн символов сгенерированного текста. Поддержка событий протоколом не доказывает возможность конкретной модели. Если сервер не сообщил характеристику, карточка оставляет «Нет данных».

Рабочая область отправляет только текст. Изображения, инструменты, чаты, продолжение диалога, загрузка и запуск моделей не входят в этот этап. Протоколы не взаимозаменяемы. Режимы подписок на веб-приложения не используются. [Подключение](AI-CONNECTIONS.md) · [Защита](AI-SECURITY.md) · [Результаты](STATUS-0.7.2.md)
