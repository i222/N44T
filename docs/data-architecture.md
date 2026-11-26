# Модель данных и архитектура хранения: AFile и FileInstance

Данный документ описывает целевую объектную и реляционную модель данных системы управления цифровыми активами (DAM / N44).

Контракт выхода сканера (JSONL) — в [`scanner-data-format.md`](./scanner-data-format.md).

---

## 1. Концептуальная иерархия (Top-Down)

Иерархия связей сущностей направлена строго **сверху вниз**:

```
                       ┌─────────────────┐
                       │    MetaAsset    │
                       └────────┬────────┘
                                │ (Будущий уровень связи версий)
                                │ 1 : N
                                ▼
                       ┌─────────────────┐
                       │      AFile      │
                       └────────┬────────┘
                                │ (Главная сущность контента)
                                │ 1 : N
                                ▼
                       ┌─────────────────┐
                       │  FileInstance   │
                       └─────────────────┘
                   (Физические копии на дисках)
```

---

## 2. Описание сущностей

### 2.1. MetaAsset (Будущий уровень версионирования)
Группирует версии файла с изменившимся контентом (например, после редактирования в графическом или текстовом редакторе).
* **`uuid`**: Уникальный идентификатор истории/цепочки версий.
* **`created_at`**: Время первоначального появления файла в системе.
* **`afile_ids`**: Список UUID связанных контентов (`AFile`).

---

### 2.2. AFile (Главная сущность контента)
`AFile` представляет сам контент (уникальный набор байт). Он абстрагирован от конкретного имени, пути или носителя и является владельцем всех пользовательских метаданных и списка своих физических копий.

#### Опознавание и идентификация:
* **`uuid`**: Уникальный системный GUID сущности контента.
* **`meta_asset_id`**: Ссылка на родительский `MetaAsset` (для группировки версий).
* **`logical_size`**: Точный размер контента в байтах.
* **`fast_hash`**: Быстрый частичный хеш (BLAKE3 от Head + Middle + Tail + Size) для отсечения несовпадающих файлов $\ge 10$ МБ.
* **`full_hash`**: Полный криптографический хеш BLAKE3 всей последовательности байт.

#### Системные и вычисляемые атрибуты контента:
* **`created_at`**: Время первого обнаружения контента системой.
* **`mime_type`**: MIME-тип данных (например, `image/jpeg`, `application/pdf`). Обычно определяется по magic bytes при чтении Head.
* **`media_type`**: Штатная категория (`Image`, `Video`, `Audio`, `Document`, `Archive`, `Code`, `Binary`, `Unknown`). Мапится из `mime_type`.
* **Нормализованные метаданные (сканер)**: Выбранные поля EXIF, track, audio, PDF и PNG text и значения `info_rules` записываются в `afile_info` (префикс секции / произвольные ключи rules). UI не пишет в `info`.

#### Пользовательские метаданные (имя, описание, теги, свои поля):
* **`name`**: Отображаемое имя AFile (nullable). При создании из скана: из JSON `name`, иначе `file_name`(+`.`+`extension`). Rematch только null-fill. UI title редактирует это поле; list display = `COALESCE(name, first instance name)`.
* **`description`**: Текстовое описание (nullable). Из JSON `description` или UI; rematch только null-fill.
* **`tags`**: Массив текстовых меток (например, `["отпуск", "2026", "природа"]`).
* **`user_fields`**: Пользовательские строковые key→value (`afile_user_fields`). Только UI.
* **`user_dt_fields`**: Пользовательские даты key→Unix seconds UTC (`afile_user_dt_fields`). Только UI.
* **`info`**: Только сканер (metadata + info_rules); read-only в UI.

#### Список физических копий (Владение инстансами):
* **`instances`**: Список объектов `FileInstance` (все известные точные копии этого контента на доступных и недоступных дисках).

---

### 2.3. FileInstance (Физическая копия)
Описывает точную физическую копию `AFile` на конкретном диске или носителе. Сам инстанс **не хранит ссылку на AFile** в доменной модели — владение сверху вниз: `AFile.instances`.

#### Атрибуты инстанса:
* **`volume_uuid`** / **`volume_label`**: Носитель / диск / флешка, где расположен файл.
* **`path`**: Путь к директории относительно корня носителя.
* **`file_name`**: Имя файла без расширения.
* **`extension`**: Расширение файла.
* **Системные параметры ФС**:
  * **`system_id`**: Inode (Linux/macOS) или FileIndex (Windows).
  * **`birthtime`**: Дата создания файла средствами ОС (если поддерживается).
  * **`mtime`**: Дата последнего изменения файла на диске.
  * **`is_sparse`**: Разреженный файл (sparse).
  * **`is_readonly`**: Флаг «только чтение» на ФС.
* **Параметры проверки и сканера**:
  * **`last_scanned_at`**: Время последнего сканирования файла сканером.
  * **`last_full_hash_at`**: Время последней полной проверки хеша (для детекции тихого повреждения данных / bit rot).
  * **`hash_status`**: Статус проверки (`Verified`, `PendingFullHash`, `Corrupted`).
  * **`xattr_state`**: Статус записи кастомного UUID в `xattr`/`ADS` на данном носителе.
  * **`is_online`**: Доступен ли носитель/файл сейчас.
  * **Controlled storage (v6):** optional `controlled_storage_id`, `control_status` (`connected` | `synchronized`), `first_synced_at`, `last_checked_at`. See [`controlled-storage.md`](./controlled-storage.md).

**Volume (v6):** optional stable `vuuid` from `<mount>/.n44/volume.id` (distinct from runtime `VOL-…` mount hash).

---

## 3. Реляционная схема базы данных (SQLite DDL)

> **Примечание по реализации**:  
> На физическом уровне базы данных нормализация требует наличия внешнего ключа `afile_uuid` в таблице `file_instances`. Однако на уровне доменной модели и API именно `AFile` содержит массив `instances`.

```sql
-- 1. Носители / Диски (Volumes)
CREATE TABLE volumes (
    volume_uuid TEXT PRIMARY KEY,       -- GUID/UUID тома (серийный номер ФС + UUID)
    label TEXT,                         -- Метка тома (например, "Flash32GB", "Macintosh HD")
    fs_type TEXT NOT NULL,              -- Тип ФС ("NTFS", "APFS", "ext4", "exFAT")
    is_removable INTEGER NOT NULL,      -- Флаг съемного носителя (0/1)
    supports_xattr INTEGER NOT NULL,    -- Поддержка xattr/ADS (0/1)
    preview_priority INTEGER NOT NULL DEFAULT 0, -- Ручной приоритет тома для live-превью (0/1)
    vuuid TEXT UNIQUE,                  -- Stable app id from .n44/volume.id (nullable until set)
    created_at INTEGER NOT NULL,
    last_mounted_at INTEGER NOT NULL
);

-- 1b. Controlled storages (places) — see docs/controlled-storage.md
CREATE TABLE controlled_storages (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    volume_uuid TEXT NOT NULL,
    place_uuid TEXT NOT NULL UNIQUE,
    root_path TEXT NOT NULL,
    description TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY(volume_uuid) REFERENCES volumes(volume_uuid) ON DELETE CASCADE,
    UNIQUE(volume_uuid, root_path)
);

-- 2. Группы версий (MetaAssets)
CREATE TABLE meta_assets (
    uuid TEXT PRIMARY KEY,              -- UUID истории версий
    created_at INTEGER NOT NULL
);

-- 3. Сущности контента (AFiles)
CREATE TABLE afiles (
    uuid TEXT PRIMARY KEY,              -- UUIDv4 контента
    meta_asset_id TEXT,                 -- Ссылка на MetaAsset (может быть NULL)
    logical_size INTEGER NOT NULL,      -- Размер в байтах
    fast_hash TEXT,                     -- Быстрый частичный хеш (BLAKE3)
    full_hash TEXT,                     -- Полный хеш BLAKE3
    mime_type TEXT,                     -- MIME-тип
    media_type TEXT,                    -- "Image", "Video", "Audio", "Document", etc.
    tags TEXT,                          -- JSON массив строк: ["tag1", "tag2"]
    name TEXT,                          -- отображаемое имя AFile (nullable)
    description TEXT,                   -- описание (nullable)
    created_at INTEGER NOT NULL,
    FOREIGN KEY(meta_asset_id) REFERENCES meta_assets(uuid) ON DELETE SET NULL
);

CREATE UNIQUE INDEX idx_afiles_full_hash ON afiles(full_hash);
CREATE INDEX idx_afiles_fast_hash ON afiles(fast_hash, logical_size);

-- 4. Scanner-only info (metadata sections + info_rules)
CREATE TABLE afile_info (
    afile_uuid TEXT NOT NULL,
    key TEXT NOT NULL,                  -- например: "exif_make", "source"
    val_string TEXT,
    val_number REAL,
    val_bool INTEGER,
    val_date INTEGER,                   -- Unix seconds
    PRIMARY KEY (afile_uuid, key),
    FOREIGN KEY (afile_uuid) REFERENCES afiles(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_info_string ON afile_info(key, val_string);
CREATE INDEX idx_info_number ON afile_info(key, val_number);

-- 4b. User string fields
CREATE TABLE afile_user_fields (
    afile_uuid TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (afile_uuid, key),
    FOREIGN KEY (afile_uuid) REFERENCES afiles(uuid) ON DELETE CASCADE
);

-- 4c. User datetime fields (Unix seconds UTC)
CREATE TABLE afile_user_dt_fields (
    afile_uuid TEXT NOT NULL,
    key TEXT NOT NULL,
    value INTEGER NOT NULL,
    PRIMARY KEY (afile_uuid, key),
    FOREIGN KEY (afile_uuid) REFERENCES afiles(uuid) ON DELETE CASCADE
);

-- 5. Физические копии (File Instances)
CREATE TABLE file_instances (
    id TEXT PRIMARY KEY,                -- UUIDv4 инстанса
    afile_uuid TEXT NOT NULL,           -- Ссылка на родительский AFile
    volume_uuid TEXT NOT NULL,          -- Ссылка на том
    path TEXT NOT NULL,                 -- Относительный путь к директории (без имени файла)
    file_name TEXT NOT NULL,            -- Имя файла без расширения
    extension TEXT,                     -- Расширение файла
    system_id INTEGER,                  -- Inode / FileIndex (может быть NULL)
    birthtime INTEGER,                  -- Время создания файла в ОС
    mtime INTEGER NOT NULL,             -- Время изменения файла на диске
    is_sparse INTEGER DEFAULT 0,        -- Sparse-файл (0/1)
    is_readonly INTEGER DEFAULT 0,      -- Только чтение на ФС (0/1)
    last_scanned_at INTEGER NOT NULL,   -- Timestamp последнего сканирования
    last_full_hash_at INTEGER,          -- Timestamp последней валидации полного хеша
    hash_status TEXT DEFAULT 'Verified',-- 'Verified', 'PendingFullHash', 'Corrupted'
    xattr_state INTEGER DEFAULT 0,      -- Записан ли xattr UUID (0/1)
    is_online INTEGER DEFAULT 1,        -- Доступен ли файл/диск прямо сейчас (0/1)
    controlled_storage_id TEXT,         -- NULL = uncontrolled
    control_status TEXT,                -- 'connected' | 'synchronized'
    first_synced_at INTEGER,
    last_checked_at INTEGER,
    -- afile_uuid: FK для реляционной БД; в доменной модели ссылка идёт сверху вниз (AFile → instances)
    FOREIGN KEY(afile_uuid) REFERENCES afiles(uuid) ON DELETE CASCADE,
    FOREIGN KEY(volume_uuid) REFERENCES volumes(volume_uuid) ON DELETE CASCADE,
    FOREIGN KEY(controlled_storage_id) REFERENCES controlled_storages(id) ON DELETE CASCADE
);

CREATE INDEX idx_instances_afile ON file_instances(afile_uuid);
CREATE INDEX idx_instances_lookup ON file_instances(volume_uuid, system_id, birthtime);
CREATE INDEX idx_instances_path ON file_instances(volume_uuid, path, file_name, extension);
CREATE UNIQUE INDEX idx_instances_controlled_afile
    ON file_instances(controlled_storage_id, afile_uuid)
    WHERE controlled_storage_id IS NOT NULL;
```

---

## 4. Формат данных сканера

Сканер отдаёт **один** универсальный JSONL-формат (без `scan_id` / `stage` / разных event-типов).

Полный контракт полей и примеры потока — в [`scanner-data-format.md`](./scanner-data-format.md).

Кратко: запись несёт атрибуты инстанса (том, путь, имя, времена, sparse/readonly), поля для `AFile` (size, hashes, mime, media type) и выбранные нормализованные значения `info`, чтобы при первом скане создать сущность контента без повторного чтения файла.
