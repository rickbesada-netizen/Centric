# Centric

A free family and friends location app for Android and iPhone. Everyone chooses what each group sees.

- **Map:** live spots, speed, battery, place alerts, meet halfway
- **Messages:** group chat, check-ins, "are you OK?"
- **Trail:** 30 days of stops and drives. You are told when someone opens yours.
- **You:** exact spot, area only or nothing, per group and with a timer. Home-by timers, SOS texts, groups.
- **SOS:** a 5 second countdown, then an alert with your spot to every group, plus buttons to call and text

## Set up

1. Make a new project at supabase.com (free tier). Open **SQL Editor**, paste `cloud/setup.sql`, press **Run**.
2. Put the project address and its **publishable** key in `src/config.ts`. Never put the secret key there.
3. Accounts are a mobile number and a texted code. In **Authentication > Sign In / Providers**, turn **Email** off and **Phone** on.
   - **Free trial:** put placeholder text in the SMS provider boxes and list people under **Test Phone Numbers and OTPs**, such as `61412345678=482913`, with an end date. No texts are sent. Anyone who knows a number and its code can get in, so use a different random code for each person.
   - **Real texts:** use an account with Twilio, Vonage or MessageBird, paid per text. Before a public release, remove the test numbers, limit texts to the countries you serve, and turn on CAPTCHA.
4. Add a repository secret `SIGNING_PASSWORD`, 20 or more random characters. Keep a copy and don't change it, or everyone has to reinstall.

Each push to `main` runs the tests, tries the app on a virtual phone, and puts `centric.apk` and `centric-unsigned.ipa` under Releases. Until step 2 the app opens in demo mode.

## How it works

- `src/track.ts` runs in the background, saves location points and finds drives. Points wait on the phone when there is no signal.
- Every upload also collects new alerts, so there is no push service to set up. Alerts can take a minute or two with the app closed, longer on an iPhone that isn't moving.
- `cloud/setup.sql` keeps tables out of reach of the web API. The app can only call the `hm_` functions, which apply each person's sharing choice before anything leaves the database.
- Whoever runs the Supabase project can read everything stored in it. The data is not end-to-end encrypted.

## Updates

Android phones look for a new release when the app opens and a few times a day on Wi-Fi. The first update asks for permission; after that, on Android 12 or newer, updates install by themselves while the app is closed. Every push to `main` that passes all the tests goes out to everyone. iPhones only get told that a new version exists.

Google Play does not allow apps to update themselves, so remove `modules/updater` before publishing there. The store does the updating from then on.

## Before a public release

Push alerts (Firebase and Apple keys), a privacy policy, an age and parental consent plan, a paid SMS provider, Google's background location review, and an Apple developer account.

## Tests

`npm test`, `npx tsc`, and `bash cloud/test.sh` (needs Postgres).

Map: OpenFreeMap, data from OpenStreetMap contributors.
