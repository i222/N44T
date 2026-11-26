# Конфиг сканера

JSON-файл политики скана. Передаётся через `--config`.  
Пример: [`n44-scanner/scanner.config.example.json`](../n44-scanner/scanner.config.example.json).

Сессия (корень обхода, путь JSONL, режим хеша) задаётся **CLI**, не конфигом.

```bash
cp scanner.config.example.json scanner.config.json
./target/release/n44-scanner --root "/path/to/scan" --config "./scanner.config.json"
```

---

## Общая структура

```json
{
  "full_hash_threshold_mb": 100,
  "ignore_smaller_than_bytes": 0,
  "ignore_larger_than_bytes": null,
  "exclude_paths": ["**/.git/**", "**/node_modules/**"],
  "exclude_patterns": ["*.tmp", "*.log", ".DS_Store"],
  "exif": {
    "fields": ["make", "model", "captured_at", "gps"]
  },
  "audio": {
    "fields": ["artist", "album"],
    "tags": ["music"]
  },
  "info_rules": {
    "case_sensitive": false,
    "match_mode": "all",
    "rules": []
  }
}
```

Все поля опциональны (есть дефолты). Лишние ключи верхнего уровня при разборе **игнорируются**.

| Поле | Тип | Default | Описание |
| :--- | :--- | :--- | :--- |
| `full_hash_threshold_mb` | number | `100` | Порог полного хеша в МБ; ниже порога в `auto` считается `full_hash`. Минимум **10**. |
| `ignore_smaller_than_bytes` | number | `0` | Пропускать файлы размером меньше или равным указанному числу байт. |
| `ignore_larger_than_bytes` | number \| null | `null` | Пропускать файлы больше указанного числа байт; `null` выключает верхний предел. |
| `exclude_paths` | string[] | `[]` | Glob’ы каталогов/путей — не заходить внутрь. |
| `exclude_patterns` | string[] | `[]` | Glob’ы файлов — пропускать файл. |
| `exif`, `track`, `audio`, `pdf`, `png_text` | object \| null | `null` | Выбор сохраняемых метаданных и тегов секции. |
| `info_rules` | object | см. ниже | Автоматически проставить `info` / `tags` по пути, имени, типу. |

---

## Исключения

Пути нормализуются со слэшем `/`, относительно корня `--root`.

Ограничения размера задаются целым числом байт. Проверка выполняется до extract/ingest; такие файлы учитываются в счётчике `skipped`.

```json
"exclude_paths": [
  "**/.git/**",
  "**/node_modules/**",
  "**/target/**",
  "**/Library/Caches/**"
],
"exclude_patterns": [
  ".DS_Store",
  "._*",
  ".localized",
  "Thumbs.db",
  "desktop.ini",
  "*.tmp",
  "*.log",
  "*.swp",
  "*.swo",
  "*~"
]
```

- `exclude_paths` — режет ветки дерева (каталог и всё под ним).
- `exclude_patterns` — отдельные файлы по маске **имени** или относительного пути (например `.DS_Store` и `*.tmp` срабатывают в любой вложенной папке).

Счётчик `skipped` в консоли учитывает оба.

---

## Метаданные

Каждая секция имеет одинаковую форму:

```json
"exif": {
  "fields": ["make", "model", "captured_at", "gps"],
  "tags": ["exif"]
}
```

- Отсутствующая секция, `null` или пустой `fields` выключает извлечение.
- `exif.tags` по умолчанию равен `["exif"]`; у остальных секций default — `[]`.
- Явный `tags: []` отключает автоматические теги.
- Теги добавляются только если из секции скопировано хотя бы одно поле.
- Неизвестное имя поля считается ошибкой конфигурации.
- Строки обрезаются; пустые строки, `null`, массивы и объекты не сохраняются. Числа `0` и boolean `false` сохраняются.

Допустимые поля:

- `exif`: `width`, `height`, `orientation`, `make`, `model`, `lens_model`, `artist`, `software`, `captured_at`, `gps`, `has_embedded_track`;
- `track`: `width`, `height`, `duration_ms`, `make`, `model`, `software`, `author`, `created_at`, `gps`;
- `audio`: `duration_ms`, `sample_rate`, `channels`, `bit_depth`, `bitrate_kbps`, `title`, `artist`, `album`, `genre`, `track`, `disk`, `comment`, `date`;
- `pdf`: `title`, `author`, `subject`, `keywords`, `creator`, `producer`, `created`, `modified`, `page_count`, `pdf_version`, `encrypted`;
- `png_text`: `title`, `author`, `description`, `comment`, `software`, `copyright`, `created_at`, `source`.

Результат записывается в `info` с префиксом секции: например `exif_make`, `exif_artist`, `audio_artist`, `pdf_title`. Для `exif_artist` сначала используется стандартный EXIF `Artist`, затем `XPAuthor` как fallback. `gps` создаёт только валидную пару `*_gps_lat` / `*_gps_lon` и опциональный `*_gps_alt`.

Даты преобразуются в Unix seconds, длительность хранится в миллисекундах, координаты — в decimal degrees, высота — в метрах. Выбранные поля пишутся только в `info` JSONL / `afile_info`.

Для файла запускаются все подходящие включённые секции: например, M4A может дать `track` и `audio`, а PNG — `exif` и `png_text`.

---

## info_rules

Модуль `extract/info_rules` после определения `path` / `file_name` / `extension` / `media_type` накладывает правила и пишет в JSONL:

- `tags` — массив строк  
- `info` — объект: ключ → строка (например `"source": "viber"`)

Если ни одно правило не сработало, оба поля остаются `null`.

### Глобальные опции

```json
"info_rules": {
  "case_sensitive": false,
  "match_mode": "all",
  "rules": [ /* ... */ ]
}
```

| Поле | Default | Описание |
| :--- | :--- | :--- |
| `case_sensitive` | `false` | `false` — регистр не важен для glob’ов, расширений и `media_types`. |
| `match_mode` | `"all"` | `"all"` — смержить `set` **всех** совпавших правил (без дублей). `"first"` — только первое. |
| `rules` | `[]` | Список правил по порядку. |

### Правило

Условия — в **корне** правила. Блок `set` — что добавить.  
Между полями условий — **И**. Внутри списка — **ИЛИ**.  
Пустое / отсутствующее поле условия **не проверяется**.

```json
{
  "path_any": ["**/viber*/**"],
  "file_name_any": ["viber*"],
  "extensions": ["jpg", "png"],
  "media_types": ["Image"],
  "set": {
    "source": ["viber"],
    "tags": ["messenger"]
  }
}
```

| Поле | Где матчится | Примечание |
| :--- | :--- | :--- |
| `path_any` | `path` (каталог файла, с ведущим `/`) | Glob. Для `**/dir/**` матчится и сама папка `…/dir`. |
| `file_name_any` | `file_name` (имя **без** расширения) | Glob: `Screenshot*`, `viber*`. |
| `extensions` | `extension` (обычно уже lower-case) | Точное сравнение (с учётом `case_sensitive`). |
| `media_types` | `media_type` | Штатные: `Image`, `Video`, `Audio`, `Document`, `Executable/<OS>`, `Distributive` / `Distributive/<OS>`, `Archive`, `Code`, `Binary`, `Unknown`. ОС/платформа: `Windows`, `macOS`, `Linux`, `Android`, `iOS`, `Java`. Пример: `Executable/Windows`, `Distributive/macOS`, `Distributive/Java` (jar/war/ear). ISO без одной ОС → `Distributive`. |
| `set` | — | Обязателен. Что записать при совпадении. |

### set

| Ключ | Куда в JSONL |
| :--- | :--- |
| `tags` | поле `tags` |
| любой другой (`source`, …) | `info.<ключ>` как строка |

В конфиге значение ключа задаётся списком, но в JSONL всегда пишется строка.

При `match_mode: "all"` значения из нескольких правил **объединяются** (порядок — порядок правил / значений, дубли отбрасываются) и склеиваются через `, `: `"source": "viber, chat-image"`.

---

## Примеры правил

### Мессенджеры по папке

```json
{
  "path_any": ["**/viber*/**", "**/ViberDownloads/**"],
  "set": {
    "source": ["viber"],
    "tags": ["messenger"]
  }
}
```

```json
{
  "path_any": ["**/Telegram*/**", "**/Telegram Desktop/**"],
  "set": {
    "source": ["telegram"],
    "tags": ["messenger"]
  }
}
```

### Скриншоты: путь + имя + тип

```json
{
  "path_any": ["**/Screenshots/**"],
  "file_name_any": ["Screenshot*", "Screen Shot*"],
  "extensions": ["png", "jpg", "jpeg", "heic", "webp"],
  "media_types": ["Image"],
  "set": {
    "source": ["screenshot"],
    "tags": ["screenshot"]
  }
}
```

Все указанные условия должны выполниться сразу: файл в `Screenshots`, имя как `Screenshot…`, расширение из списка **и** `media_type == Image`.

### Только по media_type

```json
{
  "path_any": ["**/DCIM/**", "**/Camera/**"],
  "media_types": ["Image", "Video"],
  "set": {
    "source": ["camera"]
  }
}
```

`Image` **или** `Video` в этой папке → `source: ["camera"]`.

### Документы из Downloads

```json
{
  "path_any": ["**/Downloads/**"],
  "extensions": ["pdf", "doc", "docx", "xls", "xlsx"],
  "set": {
    "source": ["download"],
    "tags": ["document"]
  }
}
```

### Несколько правил на один файл (`match_mode: "all"`)

```json
"rules": [
  {
    "path_any": ["**/viber*/**"],
    "set": { "source": ["viber"], "tags": ["messenger"] }
  },
  {
    "path_any": ["**/viber*/**"],
    "media_types": ["Image"],
    "set": { "source": ["chat-image"] }
  }
]
```

Картинка из Viber получит:

```json
"tags": ["messenger"],
"info": { "source": "viber, chat-image" }
```

С `"match_mode": "first"` останется только первое правило.

---

## Что попадёт в JSONL

Фрагмент записи после срабатывания правила:

```json
{
  "path": "/media/ViberDownloads",
  "file_name": "photo_2024",
  "extension": "jpg",
  "mime_type": "image/jpeg",
  "media_type": "Image",
  "tags": ["messenger"],
  "info": { "source": "viber" }
}
```

Консоль показывает разбивку **по каждому значению `info.source`** (склеенная строка разбивается по `, `). Файл с несколькими source увеличивает счётчик у каждого.

---

## Советы по написанию

1. Начинайте с широкого `path_any`, затем сужайте `extensions` / `media_types` / `file_name_any`.
2. Для папок используйте `**/Name*/**` или `**/Name/**` — так ловится и сама директория, и вложенные.
3. Имя файла в правилах — **без** расширения (`Screenshot 2024-01-01`, не `….png`).
4. Расширения в конфиге лучше писать в lower-case (`jpg`, не `JPG`).
5. Держите `case_sensitive: false`, если пути с Windows/мессенджеров гуляют по регистру.
6. `match_mode: "all"` удобен для накопления тегов; `"first"` — когда правила взаимоисключающие и порядок важен.
7. Пустой `info_rules` / отсутствие блока — сканер работает как раньше, `info`/`tags` = `null`.

---

## Минимальный рабочий конфиг

Только хеш и excludes, без правил:

```json
{
  "full_hash_threshold_mb": 100,
  "exclude_paths": ["**/.git/**"],
  "exclude_patterns": [".DS_Store"]
}
```
