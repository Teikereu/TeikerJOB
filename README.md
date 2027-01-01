# TeikerJOB — рабочий календарь

Личное Android-приложение (Capacitor + чистый JS) для учёта рабочих дней.

## Возможности

- 📅 Календарь по месяцам с навигацией и свайпами, hero-карточка с кольцом прогресса месяца
- ✅ Отметка статусов дня: **Рабочий**, Отгул, Отпуск, Больничный, Командировка
- 🕐 **Смены 24 часа**: быстрые пресеты часов 4/8/12/16/24 в карточке дня
- 🔁 **Графики смен**: 5/2 · 8 ч, 2/2 · 12 ч, 1/3 · 24 ч (сутки через трое), 1/2 · 24 ч (сутки через двое) + произвольный цикл и дата старта
- ⚡ «Заполнить месяц по графику» — автоматическая отметка смен на месяц
- 💰 Расчёт заработка за месяц по отметкам (ставка за смену, норма часов, коэффициент переработки)
- 📝 Заметки к любой дате
- 📊 Статистика: итоги за всё время, смены за 6 месяцев, разбивка по статусам, отчёт за месяц в буфер
- ⚙️ Настройки: тема (тёмная/светлая), график, первый день недели, ставка, часы смены, коэффициент, валюта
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

### CI включён и работает

Workflow `.github/workflows/android.yml` запускается на каждый пуш в `main`: собирает подписанный APK и пересоздаёт GitHub Release `v<версия>` с ассетом `TeikerJOB-<версия>.apk` (~1,5–2 минуты).

Секреты репозитория (уже прописаны): `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`.

Чтобы выпустить обновление:

1. Поднимите версию в `www/version.json`, `APP_VERSION` в `www/app.js` и `CACHE` в `www/sw.js`.
2. Отправьте изменения в `main` (git push или `node scripts/push-repo.mjs`; если менялся workflow — с `PUSH_WORKFLOWS=1`).
3. Дождитесь окончания Actions — релиз обновится, а установленные приложения увидят новую версию при следующей проверке.

Локальная публикация без CI (запасной вариант):

```powershell
node scripts/create-release.mjs ..\TeikerJOB-<версия>.apk   # создать Release с APK вручную
```

`ci/android.yml` — резервная копия workflow на случай, если файл в `.github/workflows` недоступен.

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
