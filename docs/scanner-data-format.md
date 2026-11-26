# Формат данных сканера (JSONL)

Канонический контракт выхода сканера файловой системы.

Модель основной базы (`AFile`, `FileInstance`, `MetaAsset`, `info`) — в [`data-architecture.md`](./data-architecture.md).  
Каскад идентификации (xattr → system id → хеши) реализован в сканере и обработчике; исторический spike не входит в публичную документацию.

---

## 1. Принципы

1. **Один формат** — одна JSON-запись на файл, без `event_type` / `scan_id` / `stage`.
2. **JSON Lines** — каждая строка stdout/pipe/лога = один объект.
3. **Универсальность** — тот же контракт для первого и повторного скана; состояние по `null` / заполненным хешам.
4. **Сразу поля для AFile** — при чтении контента сканер отдаёт `mime_type`, `media_type` и выбранные нормализованные значения в `info`, чтобы не открывать файл второй раз.

Сессия сканирования (какой том, корень обхода) — вне записи: параметры процесса / заголовок сессии, не в каждой строке.

---

## 2. Запись (пример)

```json
{
  "volume_uuid": "VOL-NTFS-9876-5432",
  "path": "/Photos/2026",
  "file_name": "IMG_0001",
  "extension": "jpg",
  "logical_size": 4194304,
  "system_id": 142857,
  "birthtime_ns": 1784890000000000000,
  "mtime_ns": 1784892200000000000,
  "scanned_at": 1784893000,
  "xattr_uuid": "a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d",
  "fast_hash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "full_hash": "4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a",
  "mime_type": "image/jpeg",
  "media_type": "Image",
  "tags": ["exif"],
  "info": {
    "exif_width": 4032,
    "exif_height": 3024,
    "exif_captured_at": 1704110400
  },
  "is_sparse": false,
  "is_readonly": false
}
```

---

## 3. Поля

| Поле | Тип | Куда | Описание |
| :--- | :--- | :--- | :--- |
| `volume_uuid` | string | Instance | UUID тома / носителя |
| `path` | string | Instance | Путь к директории относительно корня тома |
| `file_name` | string | Instance | Имя без расширения |
| `extension` | string \| null | Instance | Расширение (обычно lower-case) |
| `logical_size` | integer | AFile + Instance | Размер контента в байтах |
| `system_id` | integer \| null | Instance | Inode / FileIndex; `null` если ФС не даёт |
| `birthtime_ns` | integer \| null | Instance | Дата рождения, наносекунды |
| `mtime_ns` | integer | Instance | Дата изменения, наносекунды |
| `scanned_at` | integer | Instance | Unix time сканирования (секунды) |
| `xattr_uuid` | string \| null | lookup / Instance | UUID из xattr/ADS |
| `fast_hash` | string \| null | AFile | Частичный BLAKE3 (Head+Mid+Tail+Size); `null` если не считали |
| `full_hash` | string \| null | AFile | Полный BLAKE3; `null` если не считали |
| `mime_type` | string \| null | AFile | MIME (magic bytes / расширение) |
| `media_type` | string \| null | AFile | `Image`, `Video`, `Audio`, `Document`, `Archive`, `Code`, `Binary`, `Unknown` |
| `name` | string \| null | AFile | Опциональное отображаемое имя; если нет — при create берётся `file_name`(+`.`+`extension`); rematch только null-fill |
| `description` | string \| null | AFile | Опциональное описание; rematch только null-fill |
| `tags` | string[] \| null | AFile | Теги из правил и успешно извлечённых metadata-секций |
| `info` | object \| null | AFile info | Только сканер: info_rules + выбранные metadata-поля (UI не пишет) |
| `is_sparse` | boolean | Instance | Sparse-файл |
| `is_readonly` | boolean | Instance | Только чтение на ФС |

### Хеши как индикатор готовности

* `fast_hash == null` и `full_hash == null` — только атрибуты ФС (discovery).
* `fast_hash` заполнен, `full_hash == null` — частичный хеш (обычно файлы ≥ 10 МБ).
* `full_hash` заполнен — полный хеш готов (`fast_hash` может быть заполнен или `null`).

### Метаданные и info

* Настраиваемые секции записывают только выбранные непустые значения в `info`: например `exif_make`, `audio_artist`, `pdf_title`.
* Значения `info` — скаляры: строка, число или boolean. Правила `info_rules` пишут строку; несколько совпавших значений склеиваются через `, `. Metadata-даты передаются как Unix seconds и при ingest попадают в `afile_info.val_date`.
* Теги секции добавляются только при успешном копировании хотя бы одного её поля.
* Пользовательские поля (`user_fields` / `user_dt_fields`) в JSONL не пишутся — только UI / БД.

---

## 4. Пример JSONL-потока

```jsonl
{"volume_uuid":"VOL-NTFS-9876","path":"/Photos/2026","file_name":"IMG_0001","extension":"jpg","logical_size":4194304,"system_id":142857,"birthtime_ns":1784890000000000000,"mtime_ns":1784892200000000000,"scanned_at":1784893000,"xattr_uuid":"a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d","fast_hash":null,"full_hash":null,"mime_type":null,"media_type":null,"is_sparse":false,"is_readonly":false}
{"volume_uuid":"VOL-NTFS-9876","path":"/Videos","file_name":"movie","extension":"mkv","logical_size":2147483648,"system_id":998822,"birthtime_ns":1784800000000000000,"mtime_ns":1784810000000000000,"scanned_at":1784893005,"xattr_uuid":null,"fast_hash":"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855","full_hash":null,"mime_type":"video/x-matroska","media_type":"Video","is_sparse":false,"is_readonly":false}
{"volume_uuid":"VOL-NTFS-9876","path":"/Photos/2026","file_name":"IMG_0002","extension":"jpg","logical_size":3145728,"system_id":142858,"birthtime_ns":1784890000000000000,"mtime_ns":1784892200000000000,"scanned_at":1784893010,"xattr_uuid":null,"fast_hash":null,"full_hash":"4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a","mime_type":"image/jpeg","media_type":"Image","tags":["exif"],"info":{"exif_width":4032,"exif_height":3024},"is_sparse":false,"is_readonly":false}
```

---

## 5. Куда пишет обработчик

```
[ Сканер ] ── JSONL ──> [ Обработчик / БД ]
                              │
                              ├─ первый раз по контенту
                              │     → создать AFile (size, hashes, mime, media_*)
                              │     → добавить FileInstance в AFile.instances
                              │
                              └─ уже известен
                                    → обновить / привязать FileInstance
                                    → AFile не трогать (кроме дозаполнения null-полей)
```

Lookup: `xattr_uuid` → system_id + времена → `fast_hash` / `full_hash`.

Порог: файлы **&lt; 10 МБ** — полный хеш сразу; **≥ 10 МБ** — сначала `fast_hash`, полный — по необходимости.
