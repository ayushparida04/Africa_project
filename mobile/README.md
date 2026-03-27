# HabitatScan Mobile

React Native mobile app for the HabitatScan malaria prevention platform, built with Expo.

## Prerequisites

- Node.js 18+
- Expo Go app on your phone ([iOS](https://apps.apple.com/app/expo-go/id982107779) / [Android](https://play.google.com/store/apps/details?id=host.exp.exponent))

## Quick Start

```bash
cd mobile
npm install
npx expo start
```

Scan the QR code with Expo Go on your device.

## Backend Connection

By default the app tries to reach the API at:

- **Android emulator:** `http://10.0.2.2:8000/api`
- **iOS simulator / other:** `http://localhost:8000/api`

For physical devices, update `src/lib/config.ts` with your machine's LAN IP:

```ts
const DEV_HOST = '192.168.x.x'; // your LAN IP
```

If the backend is unreachable, the app falls back to mock data automatically.

## Screens

| Role              | Screen          | Features                                              |
|-------------------|-----------------|-------------------------------------------------------|
| Field Worker      | Map View        | Interactive map, habitat markers, status updates, proof photos via camera |
| Admin             | Dashboard       | Stats, charts, habitat table with expand/collapse     |
| Admin             | Training Data   | Map preview, add/delete ground truth points, retrain  |
| Pipeline Operator | Pipeline        | Run pipeline, step progress, run history              |

## Demo Credentials

- `field@malaria.org` / `password` (Field Worker)
- `admin@malaria.org` / `password` (Administrator)
- `pipeline@malaria.org` / `password` (Pipeline Operator)
