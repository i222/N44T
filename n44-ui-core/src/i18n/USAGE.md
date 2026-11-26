# i18n (n44-ui-core)

Kit-agnostic строки живут только здесь. UI-компоненты используют `useI18n()`; провайдер подключён в `bootstrap.tsx`.

## Добавить ключ

1. Добавьте ключ в `en.ts` (референс, `as const`).
2. Тип `Messages` выводится из `en` — вручную не описывайте.

## Перевести на русский

1. Частичный override в `ru.ts` через `defineLocale({ ... })`.
2. TypeScript проверит совместимость с `Messages`.
3. Нет ключа в `ru` → runtime возьмёт значение из `en` (`mergeMessages`).

## Функции-сообщения

- Та же сигнатура, что в `en`.
- Нет override в `ru` → используется функция из `en`.

## Fallback

Порядок: override локали → `en`. Значение **никогда** не `undefined`.

## Миграция существующих строк

Основные экраны Fluent UI и picker MUI переведены. `mimeLabels.ts` — as-is (технические метки MIME).

## Новая локаль

1. Создайте `de.ts` (или другой код) с `defineLocale`.
2. Расширьте тип `Locale` в `types.ts`.
3. Зарегистрируйте в `I18nContext.tsx` (merge с `en`).

## Использование в компонентах

```tsx
import { useI18n } from 'n44-ui-core'

function Example() {
	const { t, locale, setLocale } = useI18n()
	return <span>{t.picker.subtitle}</span>
}
```

Локаль по умолчанию: `ru` (`localStorage`: `n44.locale`).
