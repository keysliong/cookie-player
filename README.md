# 🍪 Cookie Player

Музыкальный плеер в стиле **Material You (Material 3 Expressive)** для **Windows** и **Android**.
Кнопки-«печеньки», плавные анимации, цвета интерфейса подстраиваются под обложку трека, а полоса прогресса извивается змейкой.

## Что умеет

| | |
|---|---|
| 🎵 Источники | **YouTube Music** (поиск, воспроизведение), **SoundCloud** (поиск, воспроизведение, скачивание) |
| 🔗 Импорт по ссылке | **Яндекс Музыка** (плейлист, альбом, исполнитель, трек), **Spotify** (плейлист, альбом, трек), YouTube-плейлисты, SoundCloud |
| 🧭 Боковое меню | Главная · Плейлисты · Плеер · Настройки (на телефоне — нижняя панель) |
| ▶️ Плеер | обложка, название, исполнитель, длительность, **синхронный текст песни** (lrclib.net), очередь |
| 〰️ Змейка | волнистый прогресс-бар, волны бегут в разные стороны; высота, скорость и толщина настраиваются |
| 🌊 Моя волна | бесконечная подборка по вашим вкусам + настроения (бодрое, спокойное, грустное…) |
| ✨ Новинки | новые треки исполнителей, которых вы часто слушаете |
| 🔁 Режимы | повтор трека / повтор списка, перемешивание, «продолжать похожими» |
| ⬇️ Скачивание | треки сохраняются на устройство и играют без интернета |
| 🏷 Значки источника | у каждого трека видно, откуда он: YouTube, SoundCloud, Яндекс, Spotify, скачан |
| 👤 Аккаунты | без входа плеер не открывается; вход по почте и паролю или через Google, своя аватарка |
| ☁️ Синхронизация | любимые, плейлисты, настройки и аватар одинаковые на Windows и Android (через Firebase) |
| 🎮 Discord | Rich Presence «Слушает …» с обложкой, временем и кнопкой |
| 🎨 Настройки | тема, AMOLED, цвет, 9 стилей палитры, контраст, 10 форм кнопок, скругления, шрифт, скорость анимаций, вкл/выкл каждого стриминга и многое другое |

## Запуск на Windows

Нужен [Node.js](https://nodejs.org) 20+.

```powershell
npm install
```

```powershell
npm start
```

Режим разработки с горячей перезагрузкой: `npm run dev`.

### Сборка установщика `.exe`

```powershell
npm run dist
```

Готовые файлы появятся в папке `release/`: установщик `Cookie Player Setup 1.0.0.exe` и переносная версия `CookiePlayer-portable-1.0.0.exe`.

## Android

Нужны Android SDK и JDK 17. Готовый APK: `android/app/build/outputs/apk/release/app-release.apk`.

APK подписывается вашим ключом. Создайте его один раз и **храните вне проекта**:

```powershell
keytool -genkeypair -v -keystore "$env:USERPROFILE\.cookie-player\release.jks" -alias cookieplayer -keyalg RSA -keysize 4096 -validity 10000
```

Затем создайте `android/keystore.properties` (в git не попадает):

```
storeFile=C:/Users/<вы>/.cookie-player/release.jks
storePassword=<пароль>
keyAlias=cookieplayer
keyPassword=<пароль>
```

Пересобрать APK после изменений:

```powershell
npm run android:apk
```

Или откройте папку `android` в Android Studio.

## Синхронизация и вход через Google (Firebase)

Без настройки аккаунты работают **локально** — на каждом устройстве свои. Чтобы Windows и Android видели одни и те же любимые и плейлисты, подключите бесплатный Firebase:

1. Зайдите на <https://console.firebase.google.com> и создайте проект.
2. **Добавьте веб-приложение** (значок `</>`). Скопируйте `src/private.config.example.js` в `src/private.config.js` и вставьте туда объект `firebaseConfig`. Этот файл в git не попадает.
3. **Authentication → Sign-in method**: включите **Email/Password** и **Google**. В **Settings → Password policy** включите требование минимум 8 символов и цифру.
4. **Firestore Database → Создать базу** → вкладка **Rules** → вставьте содержимое файла `firestore.rules` и опубликуйте.
5. Пересоберите: `npm start` (Windows) и `npm run android:apk` (Android).

Вход через Google на Windows открывает страницу входа в вашем браузере, после входа плеер подхватывает аккаунт сам.

**Google-вход на Android** требует ещё один шаг:

1. В Firebase добавьте **Android-приложение** с пакетом `com.cookieplayer.app`.
2. Укажите SHA-1 ключа подписи. Узнать его: `cd android` → `.\gradlew signingReport`.
3. Скачайте `google-services.json` и положите в `android/app/` (в git не попадает).
4. Пересоберите APK.

## Discord Rich Presence

1. Откройте <https://discord.com/developers/applications> → **New Application** → назовите **Cookie Player**.
2. Скопируйте **Application ID**.
3. По желанию: **Rich Presence → Art Assets** → загрузите `build/icon.png` под именем `logo`.
4. Впишите Application ID в `discordAppId` в `src/private.config.js` — тогда статус работает у всех без настройки. Или в плеере: **Настройки → Discord → Дополнительно**.

Discord должен быть запущен на том же компьютере.

## SoundCloud

Ссылки на треки SoundCloud играют сразу (через официальный виджет). Для **поиска и скачивания** с SoundCloud укажите свой `client_id` в **Настройки → Стриминги**.

## Про скачивание

* Треки SoundCloud скачиваются напрямую (нужен `client_id`).
* YouTube обычно запрещает прямое скачивание (просит подтвердить, что вы не бот). Тогда плеер находит тот же трек на SoundCloud и скачивает оттуда — для этого тоже нужен `client_id`.
* На Windows файлы лежат в `Музыка\Cookie Player`.

## Безопасность

Как проверялась защита приложения и что исправлено — в [SECURITY.md](SECURITY.md).

## Структура

```
electron/        главный процесс Windows: окно, сеть, загрузки, Discord RPC, Google-вход
src/core/        состояние, аккаунты и синхронизация, тема Material You, формы-печеньки, плеер
src/sources/     YouTube Music, SoundCloud, тексты, импорт ЯМузыка/Spotify, Моя волна, новинки
src/ui/          экраны и компоненты (змейка — src/ui/wave.js)
android/         проект Android (Capacitor)
scripts/         генерация иконки
```
