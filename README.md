# TeikerJOB — рабочий календарь

Личное Android-приложение (Capacitor + чистый JS) для учёта рабочих дней.

## Возможности

- 📅 Календарь по месяцам с навигацией и свайпами
- ✅ Отметка статусов дня: **Рабочий**, Отгул, Отпуск, Больничный, Командировка
- 🕒 Часы в смене (по умолчанию из настроек), переработка с коэффициентом
- 💰 Расчёт заработка за месяц по отметкам (ставка за смену)
- 📝 Заметки к любой дате
- 📊 Сводка за месяц: отмечено/по графику, часы, заработок, прогресс-бар
- ⚙️ Настройки: тема (тёмная/светлая), рабочие дни недели, первый день недели, ставка, норма часов, коэффициент переработки, валюта
- 💾 Экспорт/импорт JSON и CSV (бэкап данных)
- 🔄 **Автообновление через GitHub Releases**: приложение проверяет `releases/latest` в репозитории и предлагает скачать новый APK
- 📶 Работает офлайн, данные хранятся только на устройстве (localStorage)

## Установка APK

Готовый файл: `TeikerJOB-1.0.0.apk` — открыть на телефоне и разрешить установку из неизвестных источников.

Скачать также можно из [Releases](https://github.com/Teikereu/TeikerJOB/releases/latest).

## Как выпустить обновление

1. Поднимите версию в `www/version.json` (и `APP_VERSION` в `www/app.js`, `CACHE` в `www/sw.js`).
2. Закоммитьте и отправьте в `main`.
3. CI (`.github/workflows/android.yml`) соберёт подписанный APK и создаст GitHub Release `v<версия>` с ассетом `TeikerJOB-<версия>.apk`.
4. Установленные приложения увидят новый релиз при следующей проверке и предложат обновиться.

Для CI нужны секреты репозитория:
- `KEYSTORE_BASE64` — keystore в base64 (`base64 -w0 android/teikerjob-release.jks`)
- `KEYSTORE_PASSWORD` — пароль keystore
- `KEY_ALIAS` — `teikerjob`

### Включение CI (один раз)

Workflow лежит в `ci/android.yml`. Чтобы GitHub Actions заработал, скопируйте его в `.github/workflows/android.yml`, закоммитьте и добавьте секреты:

```powershell
gh auth refresh -h github.com -s workflow   # токену gh нужно право записи workflow-файлов
New-Item -ItemType Directory -Force .github/workflows | Out-Null
Copy-Item ci/android.yml .github/workflows/android.yml
# commit + push обычным git
```

Пока workflow не включён, релиз можно собрать и опубликовать локально:

```powershell
node scripts/push-repo.mjs                      # залить исходники (без workflow)
node scripts/create-release.mjs ..\TeikerJOB-<версия>.apk   # создать Release с APK
```

## Локальная сборка

```powershell
npm install
npx cap sync android
cd android
./gradlew assembleRelease
```

Нужны JDK 21 и Android SDK (platform 35, build-tools 35.0.0). Файл `android/keystore.properties` (не в git) задаёт `storeFile`, `storePassword`, `keyAlias`, `keyPassword`.

## Структура

- `www/` — веб-приложение (index.html, styles.css, app.js, sw.js, manifest)
- `android/` — Android-проект Capacitor
- `.github/workflows/android.yml` — CI: сборка и релиз APK
- `scripts/` — служебные скрипты (иконки, публикация)
